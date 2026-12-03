// Hermetic tests for M5.1 Merit-Ranked Pro Directory, M4.4 Public Pro Profile & Route Precedence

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

describe('Merit-Ranked Pro Directory & Public Pro Profile API (M5.1 / M4.4)', () => {
  let server;
  const proId1 = '11111111-1111-1111-1111-111111111111';
  const proId2 = '22222222-2222-2222-2222-222222222222';
  const serviceUuid = '33333333-3333-3333-3333-333333333333';

  const proToken = signToken({ id: proId1, name: 'Top Pro', email: 'top@example.com', role: 'pro' });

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

  describe('GET /api/pros (Public Merit-Ranked Directory)', () => {
    it('should return merit-ranked pros with strict ORDER BY clause and zero credentials/PII', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        expect(normalized).toMatch(
          /ORDER BY p\.verified DESC, p\.rating DESC, p\.completed_jobs DESC, p\.created_at ASC$/i
        );
        expect(normalized).not.toMatch(/certificate_of_insurance/i);
        expect(normalized).not.toMatch(/business_registration/i);
        expect(normalized).not.toMatch(/password_hash/i);
        expect(normalized).not.toMatch(/\bu\.email\b/i);
        expect(normalized).not.toMatch(/\bu\.phone\b/i);
        expect(normalized).not.toMatch(/\bu\.address\b/i);
        expect(params).toEqual([]);

        return {
          rows: [
            {
              user_id: proId1,
              name: 'Top Denton Pro',
              business_name: 'Denton Exterior Pros',
              license_number: 'TX-1001',
              verified: true,
              rating: '4.95',
              completed_jobs: 42,
              review_count: 35,
              created_at: '2026-01-10T00:00:00.000Z',
              // Inject sensitive fields to verify defense-in-depth stripping
              certificate_of_insurance: '/uploads/coi-secret.pdf',
              business_registration: '/uploads/reg-secret.pdf',
              password_hash: '$2a$10$secret',
              email: 'secret@example.com',
              phone: '940-555-9999',
              address: { city: 'Denton' }
            },
            {
              user_id: proId2,
              name: 'Newer Pro',
              business_name: 'DFW Handyman',
              license_number: null,
              verified: false,
              rating: '4.50',
              completed_jobs: 5,
              review_count: 4,
              created_at: '2026-06-01T00:00:00.000Z'
            }
          ]
        };
      });

      const res = await request(server)
        .get('/api/pros')
        .expect(200);

      expect(res.body).toEqual({
        success: true,
        count: 2,
        data: [
          {
            user_id: proId1,
            name: 'Top Denton Pro',
            business_name: 'Denton Exterior Pros',
            license_number: 'TX-1001',
            verified: true,
            rating: 4.95,
            completed_jobs: 42,
            review_count: 35,
            created_at: '2026-01-10T00:00:00.000Z'
          },
          {
            user_id: proId2,
            name: 'Newer Pro',
            business_name: 'DFW Handyman',
            license_number: null,
            verified: false,
            rating: 4.5,
            completed_jobs: 5,
            review_count: 4,
            created_at: '2026-06-01T00:00:00.000Z'
          }
        ]
      });

      for (const secretField of [
        'certificate_of_insurance',
        'business_registration',
        'password_hash',
        'email',
        'phone',
        'address'
      ]) {
        expect(res.body.data[0][secretField]).toBeUndefined();
      }
    });

    it('should filter by ?category= using EXISTS over jobs/services/quotes', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/EXISTS\s*\(/i);
        expect(sql).toMatch(/JOIN services s ON j\.service_id = s\.id/i);
        expect(sql).toMatch(/s\.category ILIKE \$1/i);
        expect(params).toEqual(['%Exterior Cleaning%']);
        return { rows: [] };
      });

      const res = await request(server)
        .get('/api/pros?category=Exterior%20Cleaning')
        .expect(200);

      expect(res.body).toEqual({ success: true, count: 0, data: [] });
    });

    it('should filter by ?service= UUID using s.id = $1', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/EXISTS\s*\(/i);
        expect(sql).toMatch(/s\.id = \$1/i);
        expect(params).toEqual([serviceUuid]);
        return { rows: [] };
      });

      await request(server)
        .get(`/api/pros?service=${serviceUuid}`)
        .expect(200);
    });

    it('should filter by ?service= name using s.name ILIKE $1', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/EXISTS\s*\(/i);
        expect(sql).toMatch(/s\.name ILIKE \$1/i);
        expect(params).toEqual(['%Pressure Washing%']);
        return { rows: [] };
      });

      await request(server)
        .get('/api/pros?service=Pressure%20Washing')
        .expect(200);
    });

    it('should filter by ?verified=true and ?verified=false', async () => {
      db.query
        .mockImplementationOnce(async (sql, params) => {
          expect(sql).toMatch(/p\.verified = TRUE/i);
          expect(params).toEqual([]);
          return { rows: [] };
        })
        .mockImplementationOnce(async (sql, params) => {
          expect(sql).toMatch(/p\.verified = FALSE/i);
          expect(params).toEqual([]);
          return { rows: [] };
        });

      await request(server).get('/api/pros?verified=true').expect(200);
      await request(server).get('/api/pros?verified=false').expect(200);
    });

    it('should return 400 for invalid ?verified=maybe filter without querying DB', async () => {
      const res = await request(server)
        .get('/api/pros?verified=maybe')
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe('Invalid filter');
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should filter by ?q= search across business_name and user name', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/COALESCE\(p\.business_name, ''\) ILIKE \$1/i);
        expect(sql).toMatch(/COALESCE\(u\.name, ''\) ILIKE \$1/i);
        expect(params).toEqual(['%Denton%']);
        return { rows: [] };
      });

      await request(server)
        .get('/api/pros?q=Denton')
        .expect(200);
    });

    it('should combine all 4 filters (?category, ?service, ?verified, ?q) with exact $1..$3 parameterization', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        const normalized = sql.replace(/\s+/g, ' ').trim();
        expect(normalized).toMatch(/s\.category ILIKE \$1/i);
        expect(normalized).toMatch(/s\.name ILIKE \$2/i);
        expect(normalized).toMatch(/p\.verified = TRUE/i);
        expect(normalized).toMatch(/COALESCE\(p\.business_name, ''\) ILIKE \$3/i);
        expect(normalized).toMatch(/COALESCE\(u\.name, ''\) ILIKE \$3/i);
        expect(normalized).not.toMatch(/\$4/);
        expect(normalized).toMatch(
          /ORDER BY p\.verified DESC, p\.rating DESC, p\.completed_jobs DESC, p\.created_at ASC$/i
        );
        expect(params).toEqual(['%Exterior Cleaning%', '%Pressure Washing%', '%Denton%']);
        return { rows: [] };
      });

      const res = await request(server)
        .get('/api/pros?category=Exterior%20Cleaning&service=Pressure%20Washing&verified=true&q=Denton')
        .expect(200);

      expect(res.body).toEqual({ success: true, count: 0, data: [] });
    });

    it.each([
      { label: 'verified[toString]=foo', qs: 'verified[toString]=foo' },
      { label: 'verified[valueOf]=foo', qs: 'verified[valueOf]=foo' },
      { label: 'category[toString]=foo', qs: 'category[toString]=foo' },
      { label: 'service[toString]=foo', qs: 'service[toString]=foo' },
      { label: 'q[toString]=foo', qs: 'q[toString]=foo' },
      { label: 'repeated verified array', qs: 'verified=true&verified=false' },
      { label: 'repeated category array', qs: 'category=a&category=b' }
    ])('should reject qs parameter smuggling ($label) with 400 and 0 DB calls', async ({ qs }) => {
      const res = await request(server)
        .get(`/api/pros?${qs}`)
        .expect(400);

      expect(res.body.success).toBe(false);
      expect(res.body.error).toBe('Invalid filter');
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should return 503 when DB throws ENOTFOUND', async () => {
      const netErr = new Error('getaddrinfo ENOTFOUND postgres');
      netErr.code = 'ENOTFOUND';
      netErr.syscall = 'getaddrinfo';
      db.query.mockRejectedValueOnce(netErr);

      const res = await request(server)
        .get('/api/pros')
        .expect(503);

      expect(res.body.error).toBe('Service unavailable');
    });
  });

  describe('GET /api/pros/:id (Public Pro Profile)', () => {
    it('should return 400 for invalid non-UUID id without querying DB', async () => {
      const res = await request(server)
        .get('/api/pros/not-a-uuid')
        .expect(400);

      expect(res.body.error).toBe('Invalid pro ID');
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should return 404 when pro profile does not exist', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      const res = await request(server)
        .get(`/api/pros/${proId1}`)
        .expect(404);

      expect(res.body.error).toBe('Pro not found');
    });

    it('should return 200 public pro profile and strip any sensitive credentials/PII', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{
          user_id: proId1,
          name: 'Top Denton Pro',
          business_name: 'Denton Exterior Pros',
          license_number: 'TX-1001',
          verified: true,
          rating: '4.90',
          completed_jobs: 28,
          review_count: 20,
          created_at: '2026-01-10T00:00:00.000Z',
          certificate_of_insurance: '/uploads/coi.pdf',
          business_registration: '/uploads/reg.pdf',
          password_hash: '$2a$10$hash',
          email: 'pro@private.local',
          phone: '940-555-1212',
          address: { zip: '76201' }
        }]
      });

      const res = await request(server)
        .get(`/api/pros/${proId1}`)
        .expect(200);

      expect(res.body).toEqual({
        success: true,
        data: {
          user_id: proId1,
          name: 'Top Denton Pro',
          business_name: 'Denton Exterior Pros',
          license_number: 'TX-1001',
          verified: true,
          rating: 4.9,
          completed_jobs: 28,
          review_count: 20,
          created_at: '2026-01-10T00:00:00.000Z'
        }
      });

      expect(res.body.data.certificate_of_insurance).toBeUndefined();
      expect(res.body.data.business_registration).toBeUndefined();
      expect(res.body.data.password_hash).toBeUndefined();
      expect(res.body.data.email).toBeUndefined();
      expect(res.body.data.phone).toBeUndefined();
      expect(res.body.data.address).toBeUndefined();
    });
  });

  describe('Route-Ordering Non-Collision (/me and /me/verification vs /:id)', () => {
    it('should route unauthenticated GET /api/pros/me to authenticateToken (401), NOT /:id (400)', async () => {
      const res = await request(server)
        .get('/api/pros/me')
        .expect(401);

      expect(res.body.error).toBe('Access token required');
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should route authenticated GET /api/pros/me to authenticated owner profile handler (200)', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{
          user_id: proId1,
          business_name: 'Denton Exterior Pros',
          license_number: 'TX-1001',
          certificate_of_insurance: '/uploads/coi.pdf',
          business_registration: '/uploads/reg.pdf',
          verified: true,
          rating: '4.90',
          completed_jobs: 28
        }]
      });

      const res = await request(server)
        .get('/api/pros/me')
        .set('Authorization', `Bearer ${proToken}`)
        .expect(200);

      expect(res.body.message).toBe('Profile retrieved successfully');
      expect(res.body.profile.user_id).toBe(proId1);
    });

    it('should route unauthenticated GET /api/pros/me/verification to authenticateToken (401), NOT /:id', async () => {
      const res = await request(server)
        .get('/api/pros/me/verification')
        .expect(401);

      expect(res.body.error).toBe('Access token required');
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should route authenticated GET /api/pros/me/verification to owner verification handler (200)', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{
          user_id: proId1,
          business_name: 'Denton Exterior Pros',
          verified: true,
          certificate_of_insurance: '/uploads/coi.pdf',
          business_registration: '/uploads/reg.pdf'
        }]
      });

      const res = await request(server)
        .get('/api/pros/me/verification')
        .set('Authorization', `Bearer ${proToken}`)
        .expect(200);

      expect(res.body.message).toBe('Verification status retrieved successfully');
      expect(res.body.profile.verified).toBe(true);
    });
  });
});
