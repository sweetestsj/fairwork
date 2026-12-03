// Hermetic tests for M4.1 Job Completion, 6% Platform Fee ($3 Min) & 100% Pro Tips

jest.mock('../config/database', () => ({
  query: jest.fn(),
  connect: jest.fn()
}));

const http = require('http');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../server');
const db = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'fairwork_secret_key';

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

function createMockClient(queryHandler) {
  return {
    query: jest.fn(queryHandler),
    release: jest.fn()
  };
}

describe('Job Completion & Settlement API (POST /api/jobs/:id/complete)', () => {
  let server;
  const validJobId = '11111111-1111-1111-1111-111111111111';
  const validQuoteId = '22222222-2222-2222-2222-222222222222';
  const homeownerId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const otherHomeownerId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const proId = '87654321-4321-4321-4321-210987654321';

  const ownerToken = signToken({ id: homeownerId, name: 'Jane Owner', email: 'owner@example.com', role: 'homeowner' });
  const otherToken = signToken({ id: otherHomeownerId, name: 'Other User', email: 'other@example.com', role: 'homeowner' });

  beforeAll((done) => {
    server = http.createServer(app);
    server.keepAliveTimeout = 0;
    server.listen(0, '127.0.0.1', done);
  });

  afterAll((done) => {
    if (typeof server.closeAllConnections === 'function') {
      server.closeAllConnections();
    }
    server.close(done);
  });

  beforeEach(() => {
    db.query.mockReset();
    db.connect.mockReset();
  });

  it('should return 401 when unauthenticated', async () => {
    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .send({})
      .expect(401);

    expect(res.body.error).toBe('Access token required');
    expect(db.connect).not.toHaveBeenCalled();
  });

  it('should return 400 for invalid non-UUID job ID without opening a DB connection', async () => {
    const res = await request(server)
      .post('/api/jobs/not-a-uuid/complete')
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Invalid job ID');
    expect(db.connect).not.toHaveBeenCalled();
  });

  it.each([
    { amount: '25.00', agreed: 2500, fee: 300, payout: 2200, total: 2500 },
    { amount: '50.00', agreed: 5000, fee: 300, payout: 4700, total: 5000 },
    { amount: '50.01', agreed: 5001, fee: 300, payout: 4701, total: 5001 },
    { amount: '51.00', agreed: 5100, fee: 306, payout: 4794, total: 5100 },
    { amount: '175.50', agreed: 17550, fee: 1053, payout: 16497, total: 17550 },
    { amount: '200.00', agreed: 20000, fee: 1200, payout: 18800, total: 20000 }
  ])(
    'should compute exact 6% fee ($3.00 min) settlement for quote $$$amount with zero tip',
    async ({ amount, agreed, fee, payout, total }) => {
      const executedSql = [];
      const paidAt = '2026-12-03T02:30:00.000Z';

      const mockClient = createMockClient(async (sql, params) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        executedSql.push({ sql: normalized, params });

        if (normalized.startsWith('SELECT') && normalized.includes('FROM jobs')) {
          return {
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'in_progress',
              accepted_quote_id: validQuoteId,
              assigned_pro_id: proId
            }]
          };
        }
        if (normalized.startsWith('SELECT') && normalized.includes('FROM quotes')) {
          return {
            rows: [{
              id: validQuoteId,
              job_id: validJobId,
              pro_id: proId,
              amount,
              status: 'accepted'
            }]
          };
        }
        if (normalized.startsWith('UPDATE jobs')) {
          return {
            rowCount: 1,
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'completed',
              accepted_quote_id: params[1],
              assigned_pro_id: params[2],
              agreed_amount_cents: params[3],
              platform_fee_cents: params[4],
              tip_cents: params[5],
              pro_payout_cents: params[6],
              total_charged_cents: params[7],
              completed_at: paidAt,
              paid_at: paidAt
            }]
          };
        }
        if (normalized.startsWith('UPDATE pros')) {
          return { rowCount: 1, rows: [] };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const res = await request(server)
        .post(`/api/jobs/${validJobId}/complete`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({})
        .expect(200);

      expect(res.body).toMatchObject({
        success: true,
        data: {
          id: validJobId,
          status: 'completed',
          accepted_quote_id: validQuoteId,
          assigned_pro_id: proId,
          agreed_amount_cents: agreed,
          platform_fee_cents: fee,
          tip_cents: 0,
          pro_payout_cents: payout,
          total_charged_cents: total,
          paid_at: paidAt
        },
        settlement: {
          agreed_amount_cents: agreed,
          platform_fee_cents: fee,
          tip_cents: 0,
          pro_payout_cents: payout,
          total_charged_cents: total,
          paid_at: paidAt
        }
      });

      expect(executedSql[0].sql).toBe('BEGIN');
      expect(executedSql.some((q) => /UPDATE pros SET completed_jobs = COALESCE\(completed_jobs, 0\) \+ 1/i.test(q.sql) && q.params[0] === proId)).toBe(true);
      expect(executedSql[executedSql.length - 1].sql).toBe('COMMIT');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    }
  );

  it('should clamp micro-job base payout to 0 and pass 100% of tip to Pro ($2 job + $5 tip -> $5 payout)', async () => {
    const paidAt = '2026-12-03T02:31:00.000Z';
    const mockClient = createMockClient(async (sql, params) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT') && normalized.includes('FROM jobs')) {
        return {
          rows: [{
            id: validJobId,
            homeowner_id: homeownerId,
            status: 'in_progress',
            accepted_quote_id: validQuoteId,
            assigned_pro_id: proId
          }]
        };
      }
      if (normalized.startsWith('SELECT') && normalized.includes('FROM quotes')) {
        return {
          rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, amount: '2.00', status: 'accepted' }]
        };
      }
      if (normalized.startsWith('UPDATE jobs')) {
        return {
          rowCount: 1,
          rows: [{
            id: validJobId,
            status: 'completed',
            agreed_amount_cents: params[3],
            platform_fee_cents: params[4],
            tip_cents: params[5],
            pro_payout_cents: params[6],
            total_charged_cents: params[7],
            completed_at: paidAt,
            paid_at: paidAt
          }]
        };
      }
      return { rowCount: 1, rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ tip_cents: 500 })
      .expect(200);

    expect(res.body.settlement).toEqual({
      agreed_amount_cents: 200,
      platform_fee_cents: 300,
      tip_cents: 500,
      pro_payout_cents: 500,
      total_charged_cents: 700,
      paid_at: paidAt
    });
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it.each([
    { label: 'tip_cents (integer)', body: { tip_cents: 2000 }, expectedTip: 2000 },
    { label: 'tip_amount (number)', body: { tip_amount: 15.5 }, expectedTip: 1550 },
    { label: 'tip_amount (numeric string)', body: { tip_amount: '12.25' }, expectedTip: 1225 },
    { label: 'matching tip_cents + tip_amount', body: { tip_cents: 1000, tip_amount: 10 }, expectedTip: 1000 }
  ])('should charge 0% fee on tips for $label and credit 100% to Pro', async ({ body, expectedTip }) => {
    const paidAt = '2026-12-03T02:32:00.000Z';
    const mockClient = createMockClient(async (sql, params) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT') && normalized.includes('FROM jobs')) {
        return {
          rows: [{
            id: validJobId,
            homeowner_id: homeownerId,
            status: 'in_progress',
            accepted_quote_id: null,
            assigned_pro_id: null
          }]
        };
      }
      if (normalized.startsWith('SELECT') && normalized.includes('FROM quotes')) {
        return {
          rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, amount: '250.00', status: 'accepted' }]
        };
      }
      if (normalized.startsWith('UPDATE jobs')) {
        return {
          rowCount: 1,
          rows: [{
            id: validJobId,
            status: 'completed',
            accepted_quote_id: params[1],
            assigned_pro_id: params[2],
            agreed_amount_cents: params[3],
            platform_fee_cents: params[4],
            tip_cents: params[5],
            pro_payout_cents: params[6],
            total_charged_cents: params[7],
            completed_at: paidAt,
            paid_at: paidAt
          }]
        };
      }
      return { rowCount: 1, rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(body)
      .expect(200);

    // $250.00 = 25000 cents, 6% = 1500 cents, base payout = 23500, 100% of tip added
    expect(res.body.settlement).toEqual({
      agreed_amount_cents: 25000,
      platform_fee_cents: 1500,
      tip_cents: expectedTip,
      pro_payout_cents: 23500 + expectedTip,
      total_charged_cents: 25000 + expectedTip,
      paid_at: paidAt
    });
    expect(res.body.data.accepted_quote_id).toBe(validQuoteId);
    expect(res.body.data.assigned_pro_id).toBe(proId);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it.each([
    { label: 'negative tip_cents', body: { tip_cents: -100 } },
    { label: 'fractional tip_cents', body: { tip_cents: 12.5 } },
    { label: 'string tip_cents', body: { tip_cents: '500' } },
    { label: 'boolean tip_cents', body: { tip_cents: true } },
    { label: 'array tip_cents', body: { tip_cents: [500] } },
    { label: 'null tip_cents', body: { tip_cents: null } },
    { label: 'PG INT4 overflow tip_cents (2147483648)', body: { tip_cents: 2147483648 } },
    { label: 'MAX_SAFE_INTEGER tip_cents', body: { tip_cents: Number.MAX_SAFE_INTEGER } },
    { label: 'negative tip_amount', body: { tip_amount: -5 } },
    { label: 'PG INT4 overflow tip_amount (21474836.48)', body: { tip_amount: 21474836.48 } },
    { label: 'negative zero string tip_amount (-0)', body: { tip_amount: '-0' } },
    { label: 'negative zero decimal string tip_amount (-0.00)', body: { tip_amount: '-0.00' } },
    { label: 'plus-signed string tip_amount (+10)', body: { tip_amount: '+10' } },
    { label: 'hex string tip_amount (0x10)', body: { tip_amount: '0x10' } },
    { label: 'binary string tip_amount (0b10)', body: { tip_amount: '0b10' } },
    { label: 'octal string tip_amount (0o10)', body: { tip_amount: '0o10' } },
    { label: 'scientific notation string tip_amount (1e2)', body: { tip_amount: '1e2' } },
    { label: 'boolean tip_amount', body: { tip_amount: false } },
    { label: 'array tip_amount', body: { tip_amount: [10] } },
    { label: 'object tip_amount', body: { tip_amount: {} } },
    { label: 'null tip_amount', body: { tip_amount: null } },
    { label: 'empty string tip_amount', body: { tip_amount: '' } },
    { label: 'whitespace tip_amount', body: { tip_amount: '   ' } },
    { label: 'non-numeric tip_amount', body: { tip_amount: 'ten' } },
    { label: 'mismatched tip_cents and tip_amount', body: { tip_cents: 500, tip_amount: 10 } }
  ])('should reject invalid tip ($label) with 400 before opening a DB connection', async ({ body }) => {
    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send(body)
      .expect(400);

    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Invalid tip');
    expect(db.connect).not.toHaveBeenCalled();
  });

  it('should reject post-addition PG INT4 overflow (tip_cents=2147483647 on $100.00 job) with 400, ROLLBACK, and zero UPDATE jobs', async () => {
    const executedSql = [];
    const mockClient = createMockClient(async (sql) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      executedSql.push(normalized);
      if (normalized.startsWith('SELECT') && normalized.includes('FROM jobs')) {
        return {
          rows: [{
            id: validJobId,
            homeowner_id: homeownerId,
            status: 'in_progress',
            accepted_quote_id: validQuoteId,
            assigned_pro_id: proId
          }]
        };
      }
      if (normalized.startsWith('SELECT') && normalized.includes('FROM quotes')) {
        return {
          rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, amount: '100.00', status: 'accepted' }]
        };
      }
      return { rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({ tip_cents: 2147483647 })
      .expect(400);

    expect(res.body.success).toBe(false);
    expect(executedSql.some((s) => s.startsWith('UPDATE jobs'))).toBe(false);
    expect(executedSql.some((s) => s.startsWith('UPDATE pros'))).toBe(false);
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('should normalize tip_cents: -0 to +0 in both HTTP completion and validation helpers', async () => {
    const {
      PG_MAX_INT4,
      parseStrictNonNegativeNumber,
      parseOptionalTipCents,
      calculateSettlement
    } = require('../utils/validation');

    expect(PG_MAX_INT4).toBe(2147483647);
    expect(Object.is(parseStrictNonNegativeNumber(-0), 0)).toBe(true);
    expect(Object.is(parseOptionalTipCents({ tip_cents: -0 }).tipCents, 0)).toBe(true);
    expect(Object.is(parseOptionalTipCents({ tip_amount: -0 }).tipCents, 0)).toBe(true);
    const directSettlement = calculateSettlement('100.00', -0);
    expect(directSettlement).not.toBeNull();
    expect(Object.is(directSettlement.tip_cents, 0)).toBe(true);
    expect(calculateSettlement('100.00', PG_MAX_INT4)).toBeNull();
    expect(calculateSettlement('100.00', Number.MAX_SAFE_INTEGER)).toBeNull();

    const paidAt = '2026-12-03T02:33:00.000Z';
    const mockClient = createMockClient(async (sql, params) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      if (normalized.startsWith('SELECT') && normalized.includes('FROM jobs')) {
        return {
          rows: [{
            id: validJobId,
            homeowner_id: homeownerId,
            status: 'in_progress',
            accepted_quote_id: validQuoteId,
            assigned_pro_id: proId
          }]
        };
      }
      if (normalized.startsWith('SELECT') && normalized.includes('FROM quotes')) {
        return {
          rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, amount: '100.00', status: 'accepted' }]
        };
      }
      if (normalized.startsWith('UPDATE jobs')) {
        // Verify parameter passed to SQL is +0, never -0
        expect(Object.is(params[5], 0)).toBe(true);
        return {
          rowCount: 1,
          rows: [{
            id: validJobId,
            status: 'completed',
            accepted_quote_id: params[1],
            assigned_pro_id: params[2],
            agreed_amount_cents: params[3],
            platform_fee_cents: params[4],
            tip_cents: params[5],
            pro_payout_cents: params[6],
            total_charged_cents: params[7],
            completed_at: paidAt,
            paid_at: paidAt
          }]
        };
      }
      return { rowCount: 1, rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    // Send raw JSON string containing -0 so JSON.parse yields genuine -0 in req.body.tip_cents
    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .set('Content-Type', 'application/json')
      .send('{"tip_cents": -0}')
      .expect(200);

    expect(Object.is(res.body.settlement.tip_cents, 0)).toBe(true);
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('should return 409 Conflict on double completion without incrementing pros.completed_jobs', async () => {
    const executedSql = [];
    const mockClient = createMockClient(async (sql) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      executedSql.push(normalized);
      if (normalized.startsWith('SELECT') && normalized.includes('FROM jobs')) {
        return {
          rows: [{
            id: validJobId,
            homeowner_id: homeownerId,
            status: 'completed',
            paid_at: '2026-12-03T01:00:00.000Z'
          }]
        };
      }
      return { rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(409);

    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Job already completed');
    expect(executedSql.some((s) => s.includes('UPDATE pros'))).toBe(false);
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('should return 409 Conflict on concurrent completion race (UPDATE jobs rowCount === 0) without incrementing pros.completed_jobs', async () => {
    const executedSql = [];
    const mockClient = createMockClient(async (sql) => {
      const normalized = sql.replace(/\s+/g, ' ').trim();
      executedSql.push(normalized);
      if (normalized.startsWith('SELECT') && normalized.includes('FROM jobs')) {
        return {
          rows: [{
            id: validJobId,
            homeowner_id: homeownerId,
            status: 'in_progress',
            accepted_quote_id: validQuoteId,
            assigned_pro_id: proId
          }]
        };
      }
      if (normalized.startsWith('SELECT') && normalized.includes('FROM quotes')) {
        return {
          rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, amount: '150.00', status: 'accepted' }]
        };
      }
      if (normalized.startsWith('UPDATE jobs')) {
        return { rowCount: 0, rows: [] };
      }
      return { rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(409);

    expect(res.body.success).toBe(false);
    expect(res.body.error).toBe('Job conflict');
    expect(executedSql.some((s) => s.includes('UPDATE pros'))).toBe(false);
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('should return 403 when non-owner tries to complete the job', async () => {
    const mockClient = createMockClient(async (sql) => {
      if (sql.includes('FROM jobs')) {
        return {
          rows: [{ id: validJobId, homeowner_id: homeownerId, status: 'in_progress' }]
        };
      }
      return { rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${otherToken}`)
      .send({})
      .expect(403);

    expect(res.body.error).toBe('Forbidden');
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it.each(['open', 'cancelled'])('should return 400 when job status is %s', async (status) => {
    const mockClient = createMockClient(async (sql) => {
      if (sql.includes('FROM jobs')) {
        return {
          rows: [{ id: validJobId, homeowner_id: homeownerId, status }]
        };
      }
      return { rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(400);

    expect(res.body.error).toBe('Invalid job status');
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('should return 400 when no accepted quote exists for the job', async () => {
    const mockClient = createMockClient(async (sql) => {
      if (sql.includes('FROM jobs')) {
        return {
          rows: [{ id: validJobId, homeowner_id: homeownerId, status: 'in_progress', accepted_quote_id: null }]
        };
      }
      if (sql.includes('FROM quotes')) {
        return { rows: [] };
      }
      return { rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(400);

    expect(res.body.error).toBe('Accepted quote not found');
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('should return 404 when job does not exist', async () => {
    const mockClient = createMockClient(async () => ({ rows: [] }));
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(404);

    expect(res.body.error).toBe('Job not found');
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('should roll back and release client on mid-transaction DB failure (500)', async () => {
    const mockClient = createMockClient(async (sql) => {
      if (sql.includes('FROM jobs')) {
        return {
          rows: [{ id: validJobId, homeowner_id: homeownerId, status: 'in_progress', accepted_quote_id: validQuoteId, assigned_pro_id: proId }]
        };
      }
      if (sql.includes('FROM quotes')) {
        return {
          rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, amount: '120.00', status: 'accepted' }]
        };
      }
      if (sql.includes('UPDATE jobs')) {
        return { rowCount: 1, rows: [{ id: validJobId, status: 'completed', paid_at: '2026-12-03T02:35:00.000Z' }] };
      }
      if (sql.includes('UPDATE pros')) {
        throw new Error('Simulated pros update failure');
      }
      return { rows: [] };
    });
    db.connect.mockResolvedValueOnce(mockClient);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(500);

    expect(res.body.error).toBe('Failed to complete job');
    expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
    expect(mockClient.release).toHaveBeenCalledTimes(1);
  });

  it('should return 503 when DB connection fails with ENOTFOUND', async () => {
    const netErr = new Error('getaddrinfo ENOTFOUND postgres');
    netErr.code = 'ENOTFOUND';
    netErr.syscall = 'getaddrinfo';
    db.connect.mockRejectedValueOnce(netErr);

    const res = await request(server)
      .post(`/api/jobs/${validJobId}/complete`)
      .set('Authorization', `Bearer ${ownerToken}`)
      .send({})
      .expect(503);

    expect(res.body.error).toBe('Service unavailable');
  });
});
