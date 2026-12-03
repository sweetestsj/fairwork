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

describe('Pro Profile Endpoints', () => {
  let server;
  const proUserId = '11111111-1111-1111-1111-111111111111';
  const proToken = signToken({ id: proUserId, name: 'Denton Pro', email: 'pro@example.com', role: 'pro' });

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

  it('should require authentication on GET and PUT /api/pros/me', async () => {
    const getResponse = await request(server)
      .get('/api/pros/me')
      .expect(401);

    const putResponse = await request(server)
      .put('/api/pros/me')
      .expect(401);

    expect(getResponse.body).toHaveProperty('error', 'Access token required');
    expect(putResponse.body).toHaveProperty('error', 'Access token required');
  });

  it('should return 200 on GET /api/pros/me when profile exists and 404 when missing', async () => {
    db.query.mockResolvedValueOnce({
      rows: [{
        user_id: proUserId,
        business_name: 'Denton Exterior Pros',
        license_number: 'TX-4421',
        certificate_of_insurance: '/uploads/coi.pdf',
        business_registration: '/uploads/reg.pdf',
        verified: true,
        rating: '4.90',
        completed_jobs: 12
      }]
    });

    const foundRes = await request(server)
      .get('/api/pros/me')
      .set('Authorization', `Bearer ${proToken}`)
      .expect(200);

    expect(foundRes.body.profile).toMatchObject({
      user_id: proUserId,
      business_name: 'Denton Exterior Pros',
      verified: true
    });

    db.query.mockResolvedValueOnce({ rows: [] });

    await request(server)
      .get('/api/pros/me')
      .set('Authorization', `Bearer ${proToken}`)
      .expect(404);
  });

  it('should reject PUT /api/pros/me when only disallowed privileged/credential fields are sent', async () => {
    const res = await request(server)
      .put('/api/pros/me')
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        verified: true,
        rating: 5.0,
        completed_jobs: 999,
        certificate_of_insurance: '/fake/coi.pdf',
        business_registration: '/fake/reg.pdf'
      })
      .expect(400);

    expect(res.body.error).toMatch(/business_name or license_number/i);
    expect(db.query).not.toHaveBeenCalled();
  });

  it('should strip privileged/credential fields on PUT /api/pros/me and preserve existing DB values on upsert', async () => {
    const existingRow = {
      user_id: proUserId,
      business_name: 'Old Name',
      license_number: 'TX-OLD',
      certificate_of_insurance: '/uploads/existing-coi.pdf',
      business_registration: '/uploads/existing-reg.pdf',
      verified: true,
      rating: '4.85',
      completed_jobs: 19
    };

    db.query.mockImplementationOnce(async (sql, params) => {
      // Verify SQL uses ON CONFLICT (user_id) DO UPDATE and NEVER touches verified, rating, completed_jobs, or credentials
      expect(sql).toMatch(/INSERT INTO pros \(user_id, business_name, license_number\)/i);
      expect(sql).toMatch(/ON CONFLICT \(user_id\) DO UPDATE/i);
      expect(sql).not.toMatch(/\bverified\b/i);
      expect(sql).not.toMatch(/\brating\b/i);
      expect(sql).not.toMatch(/\bcompleted_jobs\b/i);
      expect(sql).not.toMatch(/\bcertificate_of_insurance\b/i);
      expect(sql).not.toMatch(/\bbusiness_registration\b/i);

      const [uid, bizName, licNum, hasBiz, hasLic] = params;
      expect(uid).toBe(proUserId);
      expect(bizName).toBe('North Texas Wash Co');
      expect(licNum).toBe('TX-9901');
      expect(hasBiz).toBe(true);
      expect(hasLic).toBe(true);

      return {
        rows: [{
          ...existingRow,
          business_name: bizName,
          license_number: licNum
        }]
      };
    });

    const res = await request(server)
      .put('/api/pros/me')
      .set('Authorization', `Bearer ${proToken}`)
      .send({
        business_name: 'North Texas Wash Co',
        license_number: 'TX-9901',
        // Attempted mass-assignment spoof
        verified: false,
        rating: 5.0,
        completed_jobs: 500,
        certificate_of_insurance: null,
        business_registration: null
      })
      .expect(200);

    expect(res.body.profile).toMatchObject({
      user_id: proUserId,
      business_name: 'North Texas Wash Co',
      license_number: 'TX-9901',
      certificate_of_insurance: '/uploads/existing-coi.pdf',
      business_registration: '/uploads/existing-reg.pdf',
      verified: true,
      rating: '4.85',
      completed_jobs: 19
    });
  });
});