// Comprehensive hermetic tests for Jobs M1-M3 CRUD, auth, JSONB location normalization, and filters

jest.mock('../config/database', () => ({
  query: jest.fn(),
  connect: jest.fn()
}));

const http = require('http');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../server');
const db = require('../config/database');
const Job = require('../models/job');

const JWT_SECRET = process.env.JWT_SECRET || 'fairwork_secret_key';

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

describe('Jobs CRUD & Contract Stabilization API', () => {
  let server;
  const homeownerId = '11111111-1111-1111-1111-111111111111';
  const otherHomeownerId = '22222222-2222-2222-2222-222222222222';
  const serviceId = '33333333-3333-3333-3333-333333333333';
  const jobId = '44444444-4444-4444-4444-444444444444';

  const ownerToken = signToken({ id: homeownerId, name: 'Jane Denton', email: 'jane@example.com', role: 'homeowner' });
  const otherToken = signToken({ id: otherHomeownerId, name: 'Other Owner', email: 'other@example.com', role: 'homeowner' });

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

  describe('POST /api/jobs', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(server)
        .post('/api/jobs')
        .send({
          title: 'Wash Driveway',
          description: 'Concrete 2-car driveway',
          service_id: serviceId,
          budget: 200,
          location: { city: 'Denton', zip: '76201' }
        })
        .expect(401);

      expect(res.body.error).toBe('Access token required');
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should take homeowner_id strictly from JWT (ignoring spoofed body homeowner_id) and serialize object location for JSONB', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/INSERT INTO jobs/i);
        const [title, description, svcId, hoId, budget, locationJson] = params;
        expect(title).toBe('Pressure Wash Driveway');
        expect(description).toBe('Two-car driveway and front walkway');
        expect(svcId).toBe(serviceId);
        expect(hoId).toBe(homeownerId);
        expect(budget).toBe(250);
        // Serialized cleanly as JSON string without double-encoding
        expect(locationJson).toBe(JSON.stringify({ city: 'Denton', zip: '76201' }));
        expect(JSON.parse(locationJson)).toEqual({ city: 'Denton', zip: '76201' });

        return {
          rows: [{
            id: jobId,
            homeowner_id: hoId,
            service_id: svcId,
            title,
            description,
            budget,
            location: JSON.parse(locationJson),
            status: 'open',
            created_at: '2026-12-01T10:00:00Z',
            updated_at: '2026-12-01T10:00:00Z'
          }]
        };
      });

      const res = await request(server)
        .post('/api/jobs')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          homeowner_id: otherHomeownerId, // spoof attempt must be ignored
          service_id: serviceId,
          title: 'Pressure Wash Driveway',
          description: 'Two-car driveway and front walkway',
          budget: 250,
          location: { city: 'Denton', zip: '76201' }
        })
        .expect(201);

      expect(res.body.success).toBe(true);
      expect(res.body.data.homeowner_id).toBe(homeownerId);
      expect(res.body.data.location).toEqual({ city: 'Denton', zip: '76201' });
    });

    it('should normalize plain string location to { address } JSONB object without double-encoding', async () => {
      db.query.mockImplementationOnce(async (_sql, params) => {
        const locationJson = params[5];
        expect(locationJson).toBe(JSON.stringify({ address: '123 Oak St, Denton TX 76201' }));
        expect(JSON.parse(locationJson)).toEqual({ address: '123 Oak St, Denton TX 76201' });

        return {
          rows: [{
            id: jobId,
            homeowner_id: homeownerId,
            service_id: serviceId,
            title: 'Gutter Clean',
            description: 'Single-story home gutters',
            budget: 180,
            location: JSON.parse(locationJson),
            status: 'open'
          }]
        };
      });

      const res = await request(server)
        .post('/api/jobs')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          serviceId,
          title: 'Gutter Clean',
          description: 'Single-story home gutters',
          budget: 180,
          location: '  123 Oak St, Denton TX 76201  '
        })
        .expect(201);

      expect(res.body.data.location).toEqual({ address: '123 Oak St, Denton TX 76201' });
    });

    it('should reject invalid location type with 400', async () => {
      const res = await request(server)
        .post('/api/jobs')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          service_id: serviceId,
          title: 'Gutter Clean',
          description: 'Single-story home gutters',
          location: 12345
        })
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(db.query).not.toHaveBeenCalled();
    });

    it.each([true, false, [], [100], '', '   ', 0, -50, 0.001, 0.004, 21474836.48, 100000000, Number.MAX_SAFE_INTEGER])(
      'should reject non-numeric/coercible, sub-cent, or out-of-range budget (%p) with 400',
      async (invalidBudget) => {
        const res = await request(server)
          .post('/api/jobs')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            service_id: serviceId,
            title: 'Gutter Clean',
            description: 'Single-story home gutters',
            budget: invalidBudget
          })
          .expect(400);

        expect(res.body.success).toBe(false);
        expect(res.body.message).toMatch(/Budget/i);
        expect(db.query).not.toHaveBeenCalled();
      }
    );

    it.each([0.01, 21474836.47])(
      'should accept exact boundary budget (%p) on POST /api/jobs with 201',
      async (boundaryBudget) => {
        db.query.mockResolvedValueOnce({
          rows: [{
            id: jobId,
            homeowner_id: homeownerId,
            service_id: serviceId,
            title: 'Boundary Budget Job',
            description: 'Valid boundary budget',
            budget: boundaryBudget,
            location: null,
            status: 'open'
          }]
        });

        const res = await request(server)
          .post('/api/jobs')
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({
            service_id: serviceId,
            title: 'Boundary Budget Job',
            description: 'Valid boundary budget',
            budget: boundaryBudget
          })
          .expect(201);

        expect(res.body.success).toBe(true);
        expect(res.body.data.budget).toBe(boundaryBudget);
      }
    );
  });

  describe('GET /api/jobs & GET /api/jobs/:id', () => {
    it('should default GET /api/jobs to status=open and select canonical fields including quote_count and homeowner_name', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/j\.homeowner_id/i);
        expect(sql).toMatch(/j\.service_id/i);
        expect(sql).toMatch(/s\.name AS service_name/i);
        expect(sql).toMatch(/j\.location/i);
        expect(sql).toMatch(/j\.accepted_quote_id/i);
        expect(sql).toMatch(/j\.assigned_pro_id/i);
        expect(sql).toMatch(/j\.agreed_amount_cents/i);
        expect(sql).toMatch(/j\.platform_fee_cents/i);
        expect(sql).toMatch(/j\.tip_cents/i);
        expect(sql).toMatch(/j\.pro_payout_cents/i);
        expect(sql).toMatch(/j\.total_charged_cents/i);
        expect(sql).toMatch(/j\.completed_at/i);
        expect(sql).toMatch(/j\.paid_at/i);
        expect(sql).toMatch(/AS homeowner_name/i);
        expect(sql).toMatch(/AS provider_name/i);
        expect(sql).toMatch(/AS quote_count/i);
        expect(sql).toMatch(/j\.status = 'open'/i);
        expect(params).toEqual([]);

        return {
          rows: [{
            id: jobId,
            homeowner_id: homeownerId,
            service_id: serviceId,
            service_name: 'Pressure Washing',
            category: 'Exterior Cleaning',
            title: 'Wash Patio',
            description: 'Back patio',
            budget: 200,
            location: { city: 'Denton', zip: '76201' },
            status: 'open',
            homeowner_name: 'Jane Denton',
            provider_name: 'Jane Denton',
            quote_count: 2
          }]
        };
      });

      const res = await request(server)
        .get('/api/jobs')
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.count).toBe(1);
      expect(res.body.data[0]).toMatchObject({
        homeowner_id: homeownerId,
        service_id: serviceId,
        service_name: 'Pressure Washing',
        homeowner_name: 'Jane Denton',
        provider_name: 'Jane Denton',
        quote_count: 2
      });
    });

    it('should omit status filter when status=all is passed', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).not.toMatch(/j\.status\s*=/i);
        expect(params).toEqual([]);
        return { rows: [] };
      });

      await request(server)
        .get('/api/jobs?status=all')
        .expect(200);
    });

    it('should default to all statuses when homeownerId is passed without status', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/WHERE j\.homeowner_id = \$1/i);
        expect(sql).not.toMatch(/j\.status\s*=/i);
        expect(params).toEqual([homeownerId]);
        return {
          rows: [
            { id: 'j1', homeowner_id: homeownerId, status: 'open' },
            { id: 'j2', homeowner_id: homeownerId, status: 'in_progress' },
            { id: 'j3', homeowner_id: homeownerId, status: 'completed' }
          ]
        };
      });

      const res = await request(server)
        .get(`/api/jobs?homeownerId=${homeownerId}`)
        .expect(200);

      expect(res.body.count).toBe(3);
    });

    it('should filter by both homeownerId and explicit status when both are provided', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/j\.homeowner_id = \$1/i);
        expect(sql).toMatch(/j\.status = \$2/i);
        expect(params).toEqual([homeownerId, 'completed']);
        return { rows: [] };
      });

      await request(server)
        .get(`/api/jobs?homeownerId=${homeownerId}&status=completed`)
        .expect(200);
    });

    it.each(['in_progress', 'completed', 'cancelled'])(
      'should return 200 on GET /api/jobs/:id for %s jobs',
      async (jobStatus) => {
        db.query.mockImplementationOnce(async (sql, params) => {
          expect(sql).toMatch(/WHERE j\.id = \$1/i);
          expect(sql).not.toMatch(/AND j\.status = 'open'/i);
          expect(params).toEqual([jobId]);
          return {
            rows: [{
              id: jobId,
              homeowner_id: homeownerId,
              service_id: serviceId,
              service_name: 'Window Cleaning',
              category: 'Exterior Cleaning',
              title: 'Clean Windows',
              description: 'All exterior windows',
              budget: 150,
              location: { city: 'Corinth', zip: '76210' },
              status: jobStatus,
              homeowner_name: 'Jane Denton',
              provider_name: 'Jane Denton',
              quote_count: 1
            }]
          };
        });

        const res = await request(server)
          .get(`/api/jobs/${jobId}`)
          .expect(200);

        expect(res.body.success).toBe(true);
        expect(res.body.data.status).toBe(jobStatus);
        expect(res.body.data.homeowner_id).toBe(homeownerId);
      }
    );

    it('should return 400 (not 500) when datePosted query param is invalid', async () => {
      const res = await request(server)
        .get('/api/jobs?datePosted=not-a-date')
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(res.body.message).toBe('Invalid datePosted filter');
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should throw a statusCode=400 error when Job.getAllJobs is called directly with invalid datePosted', async () => {
      const jobModel = new Job(db);
      await expect(jobModel.getAllJobs({ datePosted: 'not-a-date' })).rejects.toMatchObject({
        message: 'Invalid datePosted filter',
        statusCode: 400
      });
      expect(db.query).not.toHaveBeenCalled();
    });
  });

  describe('PUT /api/jobs/:id', () => {
    it('should return 401 when unauthenticated', async () => {
      await request(server)
        .put(`/api/jobs/${jobId}`)
        .send({ title: 'Updated' })
        .expect(401);
    });

    it('should return 404 when job does not exist', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      await request(server)
        .put(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ title: 'Updated' })
        .expect(404);
    });

    it('should return 403 when caller does not own the job', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: jobId, homeowner_id: homeownerId, status: 'open' }]
      });

      await request(server)
        .put(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ title: 'Hijack Attempt' })
        .expect(403);
    });

    it('should return 400 when job is not open', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: jobId, homeowner_id: homeownerId, status: 'in_progress' }]
      });

      const res = await request(server)
        .put(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ title: 'Late Edit' })
        .expect(400);

      expect(res.body.message).toMatch(/Only open jobs/i);
    });

    it('should return 400 for empty update payload', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: jobId, homeowner_id: homeownerId, status: 'open' }]
      });

      await request(server)
        .put(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({})
        .expect(400);
    });

    it('should update open job including budget and location JSONB without crashing', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{ id: jobId, homeowner_id: homeownerId, service_id: serviceId, status: 'open' }]
        })
        .mockImplementationOnce(async (sql, params) => {
          expect(sql).toMatch(/UPDATE jobs/i);
          expect(sql).toMatch(/WHERE id = \$\d+ AND status = 'open'/i);
          expect(params).toContain('Updated Driveway Wash');
          expect(params).toContain(325);
          expect(params).toContain(JSON.stringify({ address: '456 Elm St, Lewisville TX' }));
          expect(params[params.length - 1]).toBe(jobId);

          return {
            rows: [{
              id: jobId,
              homeowner_id: homeownerId,
              service_id: serviceId,
              title: 'Updated Driveway Wash',
              description: 'Full pressure wash',
              budget: 325,
              location: { address: '456 Elm St, Lewisville TX' },
              status: 'open'
            }]
          };
        });

      const res = await request(server)
        .put(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({
          title: 'Updated Driveway Wash',
          budget: 325,
          location: '456 Elm St, Lewisville TX'
        })
        .expect(200);

      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        id: jobId,
        title: 'Updated Driveway Wash',
        budget: 325,
        location: { address: '456 Elm St, Lewisville TX' }
      });
    });

    it.each([true, false, [], [100], '', '   ', 0, -25, 0.001, 0.004, 21474836.48, 100000000, Number.MAX_SAFE_INTEGER])(
      'should reject non-numeric/coercible, sub-cent, or out-of-range budget (%p) on PUT with 400',
      async (invalidBudget) => {
        db.query.mockResolvedValueOnce({
          rows: [{ id: jobId, homeowner_id: homeownerId, status: 'open' }]
        });

        const res = await request(server)
          .put(`/api/jobs/${jobId}`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ budget: invalidBudget })
          .expect(400);

        expect(res.body.success).toBe(false);
        expect(res.body.message).toMatch(/Budget/i);
        expect(db.query).toHaveBeenCalledTimes(1);
      }
    );
  });

  describe('DELETE /api/jobs/:id', () => {
    it('should return 401 when unauthenticated', async () => {
      await request(server)
        .delete(`/api/jobs/${jobId}`)
        .expect(401);
    });

    it('should return 404 when job does not exist', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      await request(server)
        .delete(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(404);
    });

    it('should return 403 when non-owner tries to cancel job', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: jobId, homeowner_id: homeownerId, status: 'open' }]
      });

      await request(server)
        .delete(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${otherToken}`)
        .expect(403);
    });

    it('should return 400 when trying to cancel a non-open job', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{ id: jobId, homeowner_id: homeownerId, status: 'in_progress' }]
      });

      const res = await request(server)
        .delete(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(400);

      expect(res.body.message).toMatch(/Only open jobs/i);
    });

    it('should soft-cancel an open job for the owning homeowner', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{ id: jobId, homeowner_id: homeownerId, status: 'open' }]
        })
        .mockImplementationOnce(async (sql, params) => {
          expect(sql).toMatch(/SET status = 'cancelled'/i);
          expect(params).toEqual([jobId]);
          return {
            rows: [{ id: jobId, homeowner_id: homeownerId, status: 'cancelled' }]
          };
        });

      const res = await request(server)
        .delete(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(200);

      expect(res.body).toMatchObject({
        success: true,
        message: 'Job cancelled successfully',
        data: { id: jobId, status: 'cancelled' }
      });
    });

    it('should return 400 (not 200 with data: null) when concurrent UPDATE affects 0 rows', async () => {
      db.query
        .mockResolvedValueOnce({
          rows: [{ id: jobId, homeowner_id: homeownerId, status: 'open' }]
        })
        .mockResolvedValueOnce({
          rows: []
        });

      const res = await request(server)
        .delete(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .expect(400);

      expect(res.body).toEqual({
        success: false,
        message: 'Only open jobs can be cancelled'
      });
    });
  });
});
