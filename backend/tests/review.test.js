// Hermetic tests for M4.2 Verified Reviews & Pro Merit Recalculation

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

describe('Verified Reviews & Pro Merit API (M4.2)', () => {
  let server;
  const validJobId = '11111111-1111-1111-1111-111111111111';
  const validReviewId = '33333333-3333-3333-3333-333333333333';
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

  describe('POST /api/jobs/:jobId/reviews', () => {
    it('should return 401 when unauthenticated', async () => {
      const res = await request(server)
        .post(`/api/jobs/${validJobId}/reviews`)
        .send({ rating: 5, comment: 'Great work' })
        .expect(401);

      expect(res.body.error).toBe('Access token required');
      expect(db.connect).not.toHaveBeenCalled();
    });

    it('should return 400 for invalid non-UUID jobId without connecting to DB', async () => {
      const res = await request(server)
        .post('/api/jobs/invalid-id/reviews')
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ rating: 5, comment: 'Great work' })
        .expect(400);

      expect(res.body.error).toBe('Invalid job ID');
      expect(db.connect).not.toHaveBeenCalled();
    });

    it.each([0, 6, 4.5, '5', true, false, [5], null, undefined])(
      'should reject invalid rating (%p) with 400 before opening DB connection',
      async (badRating) => {
        const res = await request(server)
          .post(`/api/jobs/${validJobId}/reviews`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ rating: badRating, comment: 'Test' })
          .expect(400);

        expect(res.body.error).toBe('Invalid rating');
        expect(db.connect).not.toHaveBeenCalled();
      }
    );

    it.each([123, true, {}, ['nice']])(
      'should reject non-string comment (%p) with 400 before opening DB connection',
      async (badComment) => {
        const res = await request(server)
          .post(`/api/jobs/${validJobId}/reviews`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ rating: 5, comment: badComment })
          .expect(400);

        expect(res.body.error).toBe('Invalid comment');
        expect(db.connect).not.toHaveBeenCalled();
      }
    );

    it('should create verified review for completed & paid job, atomically recalculate pros.rating, and preserve completed_jobs', async () => {
      const executedSql = [];
      const createdAt = '2026-12-03T03:00:00.000Z';

      const mockClient = createMockClient(async (sql, params) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        executedSql.push({ sql: normalized, params });

        if (normalized.startsWith('SELECT') && normalized.includes('FROM jobs')) {
          return {
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'completed',
              paid_at: '2026-12-03T02:00:00.000Z',
              assigned_pro_id: proId
            }]
          };
        }
        if (normalized.includes('SELECT id FROM reviews')) {
          return { rows: [] };
        }
        if (normalized.startsWith('INSERT INTO reviews')) {
          expect(params).toEqual([validJobId, homeownerId, proId, 5, 'Spotless driveway!']);
          return {
            rows: [{
              id: validReviewId,
              job_id: validJobId,
              reviewer_id: homeownerId,
              reviewee_id: proId,
              rating: 5,
              comment: 'Spotless driveway!',
              created_at: createdAt
            }]
          };
        }
        if (normalized.includes('AVG(rating)')) {
          return {
            rows: [{ avg_rating: '4.67', review_count: 3 }]
          };
        }
        if (normalized.startsWith('UPDATE pros')) {
          // Ensure completed_jobs is NOT overwritten by review_count
          expect(normalized).not.toMatch(/completed_jobs\s*=/i);
          expect(params).toEqual([proId, 4.67]);
          return {
            rows: [{ user_id: proId, rating: '4.67', completed_jobs: 12 }]
          };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const res = await request(server)
        .post(`/api/jobs/${validJobId}/reviews`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ rating: 5, comment: '  Spotless driveway!  ' })
        .expect(201);

      expect(res.body).toEqual({
        success: true,
        data: {
          id: validReviewId,
          job_id: validJobId,
          reviewer_id: homeownerId,
          reviewee_id: proId,
          rating: 5,
          comment: 'Spotless driveway!',
          created_at: createdAt
        },
        pro_metrics: {
          pro_id: proId,
          rating: 4.67,
          completed_jobs: 12,
          review_count: 3
        }
      });

      expect(executedSql[0].sql).toBe('BEGIN');
      expect(executedSql[executedSql.length - 1].sql).toBe('COMMIT');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should fall back to accepted quote pro_id when job.assigned_pro_id is null', async () => {
      const mockClient = createMockClient(async (sql) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.startsWith('SELECT') && normalized.includes('FROM jobs')) {
          return {
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'completed',
              paid_at: '2026-12-03T02:00:00.000Z',
              assigned_pro_id: null
            }]
          };
        }
        if (normalized.includes('FROM quotes')) {
          return { rows: [{ pro_id: proId }] };
        }
        if (normalized.includes('SELECT id FROM reviews')) {
          return { rows: [] };
        }
        if (normalized.startsWith('INSERT INTO reviews')) {
          return {
            rows: [{
              id: validReviewId,
              job_id: validJobId,
              reviewer_id: homeownerId,
              reviewee_id: proId,
              rating: 4,
              comment: null,
              created_at: '2026-12-03T03:00:00.000Z'
            }]
          };
        }
        if (normalized.includes('AVG(rating)')) {
          return { rows: [{ avg_rating: '4.00', review_count: 1 }] };
        }
        if (normalized.startsWith('UPDATE pros')) {
          return { rows: [{ user_id: proId, rating: '4.00', completed_jobs: 1 }] };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const res = await request(server)
        .post(`/api/jobs/${validJobId}/reviews`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ rating: 4 })
        .expect(201);

      expect(res.body.pro_metrics).toEqual({
        pro_id: proId,
        rating: 4,
        completed_jobs: 1,
        review_count: 1
      });
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it.each([
      { label: 'null', paidAt: null },
      { label: 'empty string', paidAt: '' },
      { label: 'whitespace string', paidAt: '   ' }
    ])(
      'should reject review when job is completed but paid_at is $label (Strict Verified Review Gate)',
      async ({ paidAt }) => {
        const mockClient = createMockClient(async (sql) => {
          if (sql.includes('FROM jobs')) {
            return {
              rows: [{
                id: validJobId,
                homeowner_id: homeownerId,
                status: 'completed',
                paid_at: paidAt,
                assigned_pro_id: proId
              }]
            };
          }
          return { rows: [] };
        });
        db.connect.mockResolvedValueOnce(mockClient);

        const res = await request(server)
          .post(`/api/jobs/${validJobId}/reviews`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ rating: 5, comment: 'Unpaid job review attempt' })
          .expect(400);

        expect(res.body.message).toBe('Reviews can only be submitted for completed and paid jobs');
        expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
        expect(mockClient.release).toHaveBeenCalledTimes(1);
      }
    );

    it.each(['open', 'in_progress', 'cancelled'])(
      'should reject review when job status is %s',
      async (status) => {
        const mockClient = createMockClient(async (sql) => {
          if (sql.includes('FROM jobs')) {
            return {
              rows: [{
                id: validJobId,
                homeowner_id: homeownerId,
                status,
                paid_at: null,
                assigned_pro_id: proId
              }]
            };
          }
          return { rows: [] };
        });
        db.connect.mockResolvedValueOnce(mockClient);

        const res = await request(server)
          .post(`/api/jobs/${validJobId}/reviews`)
          .set('Authorization', `Bearer ${ownerToken}`)
          .send({ rating: 5 })
          .expect(400);

        expect(res.body.message).toBe('Reviews can only be submitted for completed and paid jobs');
        expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
        expect(mockClient.release).toHaveBeenCalledTimes(1);
      }
    );

    it('should return 409 Conflict when review already exists (pre-check)', async () => {
      const mockClient = createMockClient(async (sql) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.includes('FROM jobs')) {
          return {
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'completed',
              paid_at: '2026-12-03T02:00:00.000Z',
              assigned_pro_id: proId
            }]
          };
        }
        if (normalized.includes('SELECT id FROM reviews')) {
          return { rows: [{ id: validReviewId }] };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const res = await request(server)
        .post(`/api/jobs/${validJobId}/reviews`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ rating: 5 })
        .expect(409);

      expect(res.body.error).toBe('Duplicate review');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should return 409 Conflict when concurrent INSERT throws PG 23505', async () => {
      const mockClient = createMockClient(async (sql) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        if (normalized.includes('FROM jobs')) {
          return {
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'completed',
              paid_at: '2026-12-03T02:00:00.000Z',
              assigned_pro_id: proId
            }]
          };
        }
        if (normalized.includes('SELECT id FROM reviews')) {
          return { rows: [] };
        }
        if (normalized.includes('INSERT INTO reviews')) {
          const pgErr = new Error('duplicate key value violates unique constraint "reviews_job_id_unique"');
          pgErr.code = '23505';
          throw pgErr;
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const res = await request(server)
        .post(`/api/jobs/${validJobId}/reviews`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ rating: 5 })
        .expect(409);

      expect(res.body.error).toBe('Duplicate review');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should return 403 when non-owner tries to review another homeowner job', async () => {
      const mockClient = createMockClient(async (sql) => {
        if (sql.includes('FROM jobs')) {
          return {
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'completed',
              paid_at: '2026-12-03T02:00:00.000Z',
              assigned_pro_id: proId
            }]
          };
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const res = await request(server)
        .post(`/api/jobs/${validJobId}/reviews`)
        .set('Authorization', `Bearer ${otherToken}`)
        .send({ rating: 5 })
        .expect(403);

      expect(res.body.error).toBe('Forbidden');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should return 404 when job does not exist', async () => {
      const mockClient = createMockClient(async () => ({ rows: [] }));
      db.connect.mockResolvedValueOnce(mockClient);

      const res = await request(server)
        .post(`/api/jobs/${validJobId}/reviews`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ rating: 5 })
        .expect(404);

      expect(res.body.error).toBe('Job not found');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });

    it('should roll back and release client on unexpected DB error (500)', async () => {
      const mockClient = createMockClient(async (sql) => {
        if (sql.includes('FROM jobs')) {
          return {
            rows: [{
              id: validJobId,
              homeowner_id: homeownerId,
              status: 'completed',
              paid_at: '2026-12-03T02:00:00.000Z',
              assigned_pro_id: proId
            }]
          };
        }
        if (sql.includes('SELECT id FROM reviews')) {
          return { rows: [] };
        }
        if (sql.includes('INSERT INTO reviews')) {
          throw new Error('Simulated review insert error');
        }
        return { rows: [] };
      });
      db.connect.mockResolvedValueOnce(mockClient);

      const res = await request(server)
        .post(`/api/jobs/${validJobId}/reviews`)
        .set('Authorization', `Bearer ${ownerToken}`)
        .send({ rating: 5 })
        .expect(500);

      expect(res.body.error).toBe('Failed to submit review');
      expect(mockClient.query).toHaveBeenCalledWith('ROLLBACK');
      expect(mockClient.release).toHaveBeenCalledTimes(1);
    });
  });

  describe('GET /api/pros/:proId/reviews (Public)', () => {
    it('should return 400 for invalid non-UUID proId', async () => {
      const res = await request(server)
        .get('/api/pros/not-a-uuid/reviews')
        .expect(400);

      expect(res.body.error).toBe('Invalid pro ID');
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should return 404 when pro does not exist', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await request(server)
        .get(`/api/pros/${proId}/reviews`)
        .expect(404);

      expect(res.body.error).toBe('Pro not found');
    });

    it('should return public verified reviews newest-first with average_rating and strip any sensitive fields', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ user_id: proId, rating: '4.50' }] })
        .mockImplementationOnce(async (sql, params) => {
          expect(sql).toMatch(/ORDER BY r\.created_at DESC/i);
          expect(sql).not.toMatch(/password_hash/i);
          expect(sql).not.toMatch(/\bu\.email\b/i);
          expect(sql).not.toMatch(/\bu\.phone\b/i);
          expect(sql).not.toMatch(/\bu\.address\b/i);
          expect(params).toEqual([proId]);

          return {
            rows: [
              {
                id: 'rev-2',
                job_id: 'job-2',
                job_title: 'Gutter Cleaning',
                service_name: 'Gutter Cleaning',
                reviewer_name: 'Alice D.',
                rating: 5,
                comment: 'Fast and clean',
                created_at: '2026-12-03T02:00:00.000Z',
                // Inject sensitive fields to verify defense-in-depth stripping
                email: 'alice@private.local',
                password_hash: '$2a$10$secret',
                phone: '940-555-0100',
                address: { street: '123 Secret Ln' }
              },
              {
                id: 'rev-1',
                job_id: 'job-1',
                job_title: 'Driveway Wash',
                service_name: 'Pressure Washing',
                reviewer_name: 'Bob M.',
                rating: 4,
                comment: 'Good job',
                created_at: '2026-12-01T10:00:00.000Z'
              }
            ]
          };
        });

      const res = await request(server)
        .get(`/api/pros/${proId}/reviews`)
        .expect(200);

      expect(res.body).toEqual({
        success: true,
        count: 2,
        average_rating: 4.5,
        data: [
          {
            id: 'rev-2',
            job_id: 'job-2',
            job_title: 'Gutter Cleaning',
            service_name: 'Gutter Cleaning',
            reviewer_name: 'Alice D.',
            rating: 5,
            comment: 'Fast and clean',
            created_at: '2026-12-03T02:00:00.000Z'
          },
          {
            id: 'rev-1',
            job_id: 'job-1',
            job_title: 'Driveway Wash',
            service_name: 'Pressure Washing',
            reviewer_name: 'Bob M.',
            rating: 4,
            comment: 'Good job',
            created_at: '2026-12-01T10:00:00.000Z'
          }
        ]
      });

      expect(res.body.data[0].email).toBeUndefined();
      expect(res.body.data[0].password_hash).toBeUndefined();
      expect(res.body.data[0].phone).toBeUndefined();
      expect(res.body.data[0].address).toBeUndefined();
    });

    it('should return average_rating 0 when pro has no reviews yet', async () => {
      db.query
        .mockResolvedValueOnce({ rows: [{ user_id: proId, rating: '0.00' }] })
        .mockResolvedValueOnce({ rows: [] });

      const res = await request(server)
        .get(`/api/pros/${proId}/reviews`)
        .expect(200);

      expect(res.body).toEqual({
        success: true,
        count: 0,
        average_rating: 0,
        data: []
      });
    });
  });
});
