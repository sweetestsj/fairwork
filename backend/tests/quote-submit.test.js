// Hermetic tests for quote submission via real Express routes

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

describe('Quote Submission API (POST /api/jobs/:jobId/quotes)', () => {
  let server;
  const validJobId = '12345678-1234-1234-1234-123456789012';
  const validProId = '87654321-4321-4321-4321-210987654321';
  const validHomeownerId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

  const proToken = signToken({ id: validProId, name: 'Verified Pro', email: 'pro@example.com', role: 'pro' });
  const homeownerToken = signToken({ id: validHomeownerId, name: 'Homeowner', email: 'ho@example.com', role: 'homeowner' });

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
  });

  it('should return 401 when unauthenticated', async () => {
    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .send({ amount: 150, description: 'Full driveway wash' })
      .expect(401);

    expect(response.body.error).toBe('Access token required');
  });

  it('should successfully submit a quote for a verified pro on an open job', async () => {
    db.query.mockImplementation((sql) => {
      if (sql.includes('FROM jobs j')) {
        return Promise.resolve({
          rows: [{
            id: validJobId,
            homeowner_id: validHomeownerId,
            title: 'Driveway Pressure Wash',
            description: '2-car driveway',
            status: 'open'
          }]
        });
      }
      if (sql.includes('FROM pros WHERE user_id')) {
        return Promise.resolve({
          rows: [{
            user_id: validProId,
            business_name: 'Denton Wash Co',
            verified: true
          }]
        });
      }
      if (sql.includes('SELECT id FROM quotes')) {
        return Promise.resolve({ rows: [] });
      }
      if (sql.includes('INSERT INTO quotes')) {
        return Promise.resolve({
          rows: [{
            id: '99999999-9999-9999-9999-999999999999',
            job_id: validJobId,
            pro_id: validProId,
            amount: 150.00,
            description: 'Full driveway wash with eco-safe soap',
            status: 'active',
            submitted_at: new Date().toISOString()
          }]
        });
      }
      return Promise.resolve({ rows: [] });
    });

    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        amount: 150.00,
        description: 'Full driveway wash with eco-safe soap'
      })
      .expect(201);

    expect(response.body.success).toBe(true);
    expect(response.body.message).toBe('Quote submitted successfully');
    expect(response.body.data).toMatchObject({
      job_id: validJobId,
      pro_id: validProId,
      amount: 150.00,
      status: 'active'
    });
  });

  it('should reject quote submission for non-open job', async () => {
    db.query.mockImplementation((sql) => {
      if (sql.includes('FROM jobs j')) {
        return Promise.resolve({
          rows: [{
            id: validJobId,
            homeowner_id: validHomeownerId,
            title: 'Driveway Pressure Wash',
            status: 'in_progress'
          }]
        });
      }
      return Promise.resolve({ rows: [] });
    });

    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        amount: 150.00,
        description: 'Quote on in_progress job'
      })
      .expect(400);

    expect(response.body.error).toBe('Invalid job status');
  });

  it('should reject quote submission for non-existent job', async () => {
    db.query.mockResolvedValueOnce({ rows: [] });

    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        amount: 150.00,
        description: 'Quote on missing job'
      })
      .expect(404);

    expect(response.body.error).toBe('Job not found');
  });

  it('should reject quote submission for unverified pro', async () => {
    db.query.mockImplementation((sql) => {
      if (sql.includes('FROM jobs j')) {
        return Promise.resolve({
          rows: [{
            id: validJobId,
            homeowner_id: validHomeownerId,
            title: 'Test Job',
            status: 'open'
          }]
        });
      }
      if (sql.includes('FROM pros WHERE user_id')) {
        return Promise.resolve({
          rows: [{
            user_id: validProId,
            business_name: 'Unverified Pro',
            verified: false
          }]
        });
      }
      return Promise.resolve({ rows: [] });
    });

    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        amount: 100.00,
        description: 'Unverified pro bid'
      })
      .expect(403);

    expect(response.body.error).toBe('Unverified pro');
  });

  it('should reject quote submission with invalid amount', async () => {
    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        amount: -100.00,
        description: 'Negative bid'
      })
      .expect(400);

    expect(response.body.error).toBe('Invalid amount');
  });

  it.each([
    true,
    false,
    [],
    [150],
    {},
    null,
    '',
    '   ',
    0,
    '-0',
    '+10',
    '0x10',
    '0b10',
    '0o10',
    '1e2',
    'NaN',
    'Infinity',
    0.001,
    0.004,
    '0.001',
    21474836.48,
    '21474836.48',
    100000000,
    '100000000',
    Number.MAX_SAFE_INTEGER
  ])(
    'should strictly reject invalid/coercible or out-of-range quote amount (%p) with 400 Invalid amount and 0 DB calls',
    async (invalidAmount) => {
      const response = await request(server)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', `Bearer ${proToken}`)
        .send({
          amount: invalidAmount,
          description: 'Invalid amount bid'
        })
        .expect(400);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Invalid amount');
      expect(db.query).not.toHaveBeenCalled();
    }
  );

  it.each([0.01, 21474836.47])(
    'should accept exact boundary quote amount (%p) with 201 Created',
    async (boundaryAmount) => {
      db.query.mockImplementation((sql) => {
        if (sql.includes('FROM jobs j')) {
          return Promise.resolve({
            rows: [{
              id: validJobId,
              homeowner_id: validHomeownerId,
              title: 'Boundary Test Job',
              description: 'Boundary test scope',
              status: 'open'
            }]
          });
        }
        if (sql.includes('FROM pros WHERE user_id')) {
          return Promise.resolve({
            rows: [{
              user_id: validProId,
              business_name: 'Denton Wash Co',
              verified: true
            }]
          });
        }
        if (sql.includes('SELECT id FROM quotes')) {
          return Promise.resolve({ rows: [] });
        }
        if (sql.includes('INSERT INTO quotes')) {
          return Promise.resolve({
            rows: [{
              id: '99999999-9999-9999-9999-999999999999',
              job_id: validJobId,
              pro_id: validProId,
              amount: boundaryAmount,
              description: 'Boundary quote',
              status: 'active',
              submitted_at: new Date().toISOString()
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(server)
        .post(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', `Bearer ${proToken}`)
        .send({
          amount: boundaryAmount,
          description: 'Boundary quote'
        })
        .expect(201);

      expect(response.body.success).toBe(true);
      expect(response.body.data.amount).toBe(boundaryAmount);
    }
  );

  it('should reject quote submission with empty description', async () => {
    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        amount: 100.00,
        description: '   '
      })
      .expect(400);

    expect(response.body.error).toBe('Invalid description');
  });

  it('should reject quote submission for non-pro user (homeowner)', async () => {
    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${homeownerToken}`)
      .send({
        amount: 100.00,
        description: 'Homeowner trying to bid'
      })
      .expect(403);

    expect(response.body.error).toBe('Pro access required');
  });

  it('should prevent duplicate active quotes for same pro and job', async () => {
    db.query.mockImplementation((sql) => {
      if (sql.includes('FROM jobs j')) {
        return Promise.resolve({
          rows: [{
            id: validJobId,
            homeowner_id: validHomeownerId,
            title: 'Test Job',
            status: 'open'
          }]
        });
      }
      if (sql.includes('FROM pros WHERE user_id')) {
        return Promise.resolve({
          rows: [{
            user_id: validProId,
            business_name: 'Test Pro',
            verified: true
          }]
        });
      }
      if (sql.includes('SELECT id FROM quotes')) {
        return Promise.resolve({ rows: [{ id: 'existing-quote-id' }] });
      }
      return Promise.resolve({ rows: [] });
    });

    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        amount: 100.00,
        description: 'Duplicate bid'
      })
      .expect(409);

    expect(response.body.error).toBe('Duplicate quote');
  });

  it('should return 409 Conflict when concurrent INSERT INTO quotes throws Postgres 23505', async () => {
    db.query.mockImplementation((sql) => {
      if (sql.includes('FROM jobs j')) {
        return Promise.resolve({
          rows: [{
            id: validJobId,
            homeowner_id: validHomeownerId,
            title: 'Test Job',
            status: 'open'
          }]
        });
      }
      if (sql.includes('FROM pros WHERE user_id')) {
        return Promise.resolve({
          rows: [{
            user_id: validProId,
            business_name: 'Test Pro',
            verified: true
          }]
        });
      }
      if (sql.includes('SELECT id FROM quotes')) {
        return Promise.resolve({ rows: [] });
      }
      if (sql.includes('INSERT INTO quotes')) {
        const pgErr = new Error('duplicate key value violates unique constraint "quotes_job_id_pro_id_unique"');
        pgErr.code = '23505';
        return Promise.reject(pgErr);
      }
      return Promise.resolve({ rows: [] });
    });

    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        amount: 125.00,
        description: 'Concurrent duplicate bid'
      })
      .expect(409);

    expect(response.body.success).toBe(false);
    expect(response.body.error).toBe('Duplicate quote');
  });

  it('should return 503 Service unavailable when INSERT INTO quotes throws ENOTFOUND', async () => {
    db.query.mockImplementation((sql) => {
      if (sql.includes('FROM jobs j')) {
        return Promise.resolve({
          rows: [{
            id: validJobId,
            homeowner_id: validHomeownerId,
            title: 'Test Job',
            status: 'open'
          }]
        });
      }
      if (sql.includes('FROM pros WHERE user_id')) {
        return Promise.resolve({
          rows: [{
            user_id: validProId,
            business_name: 'Test Pro',
            verified: true
          }]
        });
      }
      if (sql.includes('SELECT id FROM quotes')) {
        return Promise.resolve({ rows: [] });
      }
      if (sql.includes('INSERT INTO quotes')) {
        const netErr = new Error('getaddrinfo ENOTFOUND postgres');
        netErr.code = 'ENOTFOUND';
        netErr.syscall = 'getaddrinfo';
        return Promise.reject(netErr);
      }
      return Promise.resolve({ rows: [] });
    });

    const response = await request(server)
      .post(`/api/jobs/${validJobId}/quotes`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        amount: 125.00,
        description: 'DB unreachable bid'
      })
      .expect(503);

    expect(response.body.success).toBe(false);
    expect(response.body.error).toBe('Service unavailable');
  });
});