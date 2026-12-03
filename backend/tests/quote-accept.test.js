// Hermetic tests for quote listing, pro quotes, and transactional quote acceptance via real Express routes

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

describe('Quote Listing, Pro Quotes & Acceptance API', () => {
  let server;
  const validJobId = '12345678-1234-1234-1234-123456789012';
  const validQuoteId = '22222222-2222-2222-2222-222222222222';
  const homeownerId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';
  const otherHomeownerId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
  const proId = '87654321-4321-4321-4321-210987654321';

  const homeownerToken = signToken({ id: homeownerId, name: 'Job Owner', email: 'owner@example.com', role: 'homeowner' });
  const otherHomeownerToken = signToken({ id: otherHomeownerId, name: 'Other Homeowner', email: 'other@example.com', role: 'homeowner' });
  const proToken = signToken({ id: proId, name: 'Denton Pro', email: 'pro@example.com', role: 'pro' });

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

  describe('GET /api/jobs/:jobId/quotes', () => {
    it('should return 401 for unauthenticated access', async () => {
      const response = await request(server)
        .get(`/api/jobs/${validJobId}/quotes`)
        .expect(401);

      expect(response.body.error).toBe('Access token required');
    });

    it('should return 404 when job does not exist', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const response = await request(server)
        .get(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(404);

      expect(response.body.error).toBe('Job not found');
    });

    it('should return all quotes (including accepted/declined) with pro verified & pro_name for owning homeowner', async () => {
      db.query.mockImplementation((sql, params) => {
        if (sql.includes('FROM jobs j')) {
          return Promise.resolve({
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'in_progress'
            }]
          });
        }
        if (sql.includes('FROM quotes q')) {
          // Verify all statuses are returned (no q.status = 'active' filter) and verified + pro_name selected
          expect(sql).not.toMatch(/q\.status\s*=\s*'active'/i);
          expect(sql).toMatch(/p\.verified/i);
          expect(sql).toMatch(/AS pro_name/i);
          expect(sql).not.toMatch(/q\.pro_id\s*=\s*\$2/i);
          expect(params).toEqual([validJobId]);

          return Promise.resolve({
            rows: [
              {
                id: validQuoteId,
                job_id: validJobId,
                pro_id: proId,
                amount: 185.00,
                description: 'Complete pressure wash',
                status: 'accepted',
                submitted_at: '2026-12-01T12:00:00Z',
                business_name: 'Denton Wash Co',
                verified: true,
                rating: 4.9,
                completed_jobs: 32,
                pro_name: 'Denton Pro'
              },
              {
                id: '33333333-3333-3333-3333-333333333333',
                job_id: validJobId,
                pro_id: 'cccccccc-cccc-cccc-cccc-cccccccccccc',
                amount: 210.00,
                description: 'Standard driveway wash',
                status: 'declined',
                submitted_at: '2026-12-01T11:00:00Z',
                business_name: 'DFW Clean LLC',
                verified: true,
                rating: 4.7,
                completed_jobs: 14,
                pro_name: 'Other Pro'
              }
            ]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(server)
        .get(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.count).toBe(2);
      expect(response.body.data).toHaveLength(2);
      expect(response.body.data[0]).toMatchObject({
        business_name: 'Denton Wash Co',
        verified: true,
        pro_name: 'Denton Pro',
        status: 'accepted'
      });
      expect(response.body.data[1].status).toBe('declined');
    });

    it('should return only the requesting pro own quote(s) when called by a pro', async () => {
      db.query.mockImplementation((sql, params) => {
        if (sql.includes('FROM jobs j')) {
          return Promise.resolve({
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'open'
            }]
          });
        }
        if (sql.includes('FROM quotes q')) {
          expect(sql).toMatch(/AND q\.pro_id = \$2/i);
          expect(params).toEqual([validJobId, proId]);
          return Promise.resolve({
            rows: [{
              id: validQuoteId,
              job_id: validJobId,
              pro_id: proId,
              amount: 185.00,
              description: 'My bid',
              status: 'active',
              business_name: 'Denton Wash Co',
              verified: true,
              rating: 4.9,
              completed_jobs: 32,
              pro_name: 'Denton Pro'
            }]
          });
        }
        return Promise.resolve({ rows: [] });
      });

      const response = await request(server)
        .get(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', `Bearer ${proToken}`)
        .expect(200);

      expect(response.body.success).toBe(true);
      expect(response.body.count).toBe(1);
      expect(response.body.data[0].pro_id).toBe(proId);
    });

    it('should return 403 for another homeowner who does not own the job', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{
          id: validJobId,
          homeowner_id: homeownerId,
          status: 'open'
        }]
      });

      const response = await request(server)
        .get(`/api/jobs/${validJobId}/quotes`)
        .set('Authorization', `Bearer ${otherHomeownerToken}`)
        .expect(403);

      expect(response.body.error).toBe('Forbidden');
    });
  });

  describe('GET /api/quotes/mine', () => {
    it('should return 401 when unauthenticated', async () => {
      await request(server)
        .get('/api/quotes/mine')
        .expect(401);
    });

    it('should return 403 for homeowners', async () => {
      const response = await request(server)
        .get('/api/quotes/mine')
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(403);

      expect(response.body.error).toBe('Pro access required');
    });

    it('should return logged-in pro quotes with job summary fields', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/FROM quotes q/i);
        expect(sql).toMatch(/JOIN jobs j ON q\.job_id = j\.id/i);
        expect(sql).toMatch(/JOIN services s ON j\.service_id = s\.id/i);
        expect(params).toEqual([proId]);

        return {
          rows: [{
            id: validQuoteId,
            job_id: validJobId,
            pro_id: proId,
            amount: 175.00,
            description: 'Saturday morning slot',
            status: 'active',
            submitted_at: '2026-12-01T12:00:00Z',
            title: 'Back Patio Wash',
            job_status: 'open',
            category: 'Exterior Cleaning',
            service_name: 'Pressure Washing',
            location: { city: 'Denton', zip: '76201' },
            budget: 200
          }]
        };
      });

      const response = await request(server)
        .get('/api/quotes/mine')
        .set('Authorization', `Bearer ${proToken}`)
        .expect(200);

      expect(response.body).toMatchObject({
        success: true,
        count: 1
      });
      expect(response.body.data[0]).toMatchObject({
        id: validQuoteId,
        title: 'Back Patio Wash',
        job_status: 'open',
        category: 'Exterior Cleaning',
        service_name: 'Pressure Washing',
        budget: 200
      });
    });
  });

  describe('POST /api/quotes/:quoteId/accept', () => {
    function createMockClient(queryHandler) {
      return {
        query: jest.fn(queryHandler),
        release: jest.fn()
      };
    }

    it('should return 401 for unauthenticated access', async () => {
      const response = await request(server)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .expect(401);

      expect(response.body.error).toBe('Access token required');
    });

    it('should return 400 for invalid non-UUID quoteId', async () => {
      const response = await request(server)
        .post('/api/quotes/not-a-uuid/accept')
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(400);

      expect(response.body.error).toBe('Invalid quote ID');
      expect(db.connect).not.toHaveBeenCalled();
    });

    it('should atomically accept quote, decline siblings, and set job in_progress for owning homeowner', async () => {
      const executedSql = [];
      const mockClient = createMockClient(async (sql, params) => {
        executedSql.push({ sql: sql.replace(/\s+/g, ' ').trim(), params });
        if (sql.includes('FROM quotes q')) {
          return { rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, status: 'active' }] };
        }
        if (sql.includes('FROM jobs')) {
          return { rows: [{ id: validJobId, homeowner_id: homeownerId, status: 'open' }] };
        }
        if (sql.includes('UPDATE jobs')) {
          return { rows: [{ id: validJobId }], rowCount: 1 };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const response = await request(server)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(200);

      expect(response.body).toEqual({
        success: true,
        message: 'Quote accepted successfully',
        data: {
          job_id: validJobId,
          quote_id: validQuoteId,
          pro_id: proId,
          status: 'in_progress'
        }
      });

      expect(db.connect).toHaveBeenCalledTimes(1);
      expect(executedSql[0].sql).toBe('BEGIN');
      const jobUpdateIdx = executedSql.findIndex((q) => /UPDATE jobs SET status = 'in_progress'/i.test(q.sql));
      const acceptQuoteIdx = executedSql.findIndex((q) => /UPDATE quotes SET status = 'accepted' WHERE id = \$1/i.test(q.sql));
      const declineQuotesIdx = executedSql.findIndex((q) => /UPDATE quotes SET status = 'declined' WHERE job_id = \$1 AND id <> \$2/i.test(q.sql));
      expect(jobUpdateIdx).toBeGreaterThan(0);
      expect(acceptQuoteIdx).toBeGreaterThan(jobUpdateIdx);
      expect(declineQuotesIdx).toBeGreaterThan(jobUpdateIdx);
      const jobUpdate = executedSql[jobUpdateIdx];
      expect(jobUpdate.sql).toMatch(/accepted_quote_id = \$2, assigned_pro_id = \$3/i);
      expect(jobUpdate.sql).toMatch(/WHERE id = \$1 AND status = 'open'/i);
      expect(jobUpdate.params).toEqual([validJobId, validQuoteId, proId]);
      expect(executedSql[executedSql.length - 1].sql).toBe('COMMIT');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should return 409 Conflict and roll back when concurrent UPDATE jobs affects 0 rows', async () => {
      const executedSql = [];
      const mockClient = createMockClient(async (sql) => {
        executedSql.push(sql.replace(/\s+/g, ' ').trim());
        if (sql.includes('FROM quotes q')) {
          return { rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, status: 'active' }] };
        }
        if (sql.includes('FROM jobs')) {
          return { rows: [{ id: validJobId, homeowner_id: homeownerId, status: 'open' }] };
        }
        if (sql.includes('UPDATE jobs')) {
          return { rows: [], rowCount: 0 };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const response = await request(server)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(409);

      expect(response.body.success).toBe(false);
      expect(response.body.error).toBe('Job conflict');
      expect(executedSql.some((s) => s.startsWith('UPDATE quotes'))).toBe(false);
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should return 404 when quote does not exist and roll back transaction', async () => {
      const mockClient = createMockClient(async (sql) => {
        if (sql.includes('FROM quotes q')) {
          return { rows: [] };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const response = await request(server)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(404);

      expect(response.body.error).toBe('Quote not found');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should return 403 when non-owning homeowner tries to accept a quote', async () => {
      const mockClient = createMockClient(async (sql) => {
        if (sql.includes('FROM quotes q')) {
          return { rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, status: 'active' }] };
        }
        if (sql.includes('FROM jobs')) {
          return { rows: [{ id: validJobId, homeowner_id: homeownerId, status: 'open' }] };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const response = await request(server)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', `Bearer ${otherHomeownerToken}`)
        .expect(403);

      expect(response.body.error).toBe('Forbidden');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should return 400 when parent job is not open', async () => {
      const mockClient = createMockClient(async (sql) => {
        if (sql.includes('FROM quotes q')) {
          return { rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, status: 'active' }] };
        }
        if (sql.includes('FROM jobs')) {
          return { rows: [{ id: validJobId, homeowner_id: homeownerId, status: 'in_progress' }] };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const response = await request(server)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(400);

      expect(response.body.error).toBe('Invalid job status');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should return 400 when quote is not active', async () => {
      const mockClient = createMockClient(async (sql) => {
        if (sql.includes('FROM quotes q')) {
          return { rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, status: 'declined' }] };
        }
        if (sql.includes('FROM jobs')) {
          return { rows: [{ id: validJobId, homeowner_id: homeownerId, status: 'open' }] };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const response = await request(server)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(400);

      expect(response.body.error).toBe('Invalid quote status');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should roll back and release client when mid-transaction DB error occurs', async () => {
      const mockClient = createMockClient(async (sql) => {
        if (sql.includes('FROM quotes q')) {
          return { rows: [{ id: validQuoteId, job_id: validJobId, pro_id: proId, status: 'active' }] };
        }
        if (sql.includes('FROM jobs')) {
          return { rows: [{ id: validJobId, homeowner_id: homeownerId, status: 'open' }] };
        }
        if (sql.includes('UPDATE jobs')) {
          throw new Error('Simulated DB write failure');
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const response = await request(server)
        .post(`/api/quotes/${validQuoteId}/accept`)
        .set('Authorization', `Bearer ${homeownerToken}`)
        .expect(500);

      expect(response.body.error).toBe('Failed to accept quote');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });
  });
});