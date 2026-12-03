const http = require('http');
const jwt = require('jsonwebtoken');
const request = require('supertest');

// Mock the Pro model (keep real authenticateToken + requireAdmin middleware!)
jest.mock('../models/Pro', () => ({
  getProProfile: jest.fn(),
  upsertProProfile: jest.fn(),
  updateCredentials: jest.fn(),
  verifyProCredentials: jest.fn()
}));

const app = require('../server');
const Pro = require('../models/Pro');

const JWT_SECRET = process.env.JWT_SECRET || 'fairwork_secret_key';

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

describe('PATCH /api/pros/:userId/verify (Admin Verification Endpoint)', () => {
  let server;
  const adminToken = signToken({ id: 'admin-1', name: 'Admin User', email: 'admin@fairwork.local', role: 'admin' });
  const homeownerToken = signToken({ id: 'homeowner-1', name: 'Homeowner', email: 'ho@example.com', role: 'homeowner' });
  const proToken = signToken({ id: 'pro-1', name: 'Pro User', email: 'pro@example.com', role: 'pro' });
  const targetUserId = '22222222-2222-2222-2222-222222222222';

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
    jest.clearAllMocks();
  });

  it('should return 401 when unauthenticated', async () => {
    const response = await request(server)
      .patch(`/api/pros/${targetUserId}/verify`)
      .send({ verified: true })
      .expect(401);

    expect(response.body).toHaveProperty('error', 'Access token required');
    expect(Pro.verifyProCredentials).not.toHaveBeenCalled();
  });

  it('should return 403 for non-admin homeowner token', async () => {
    const response = await request(server)
      .patch(`/api/pros/${targetUserId}/verify`)
      .set('Authorization', `Bearer ${homeownerToken}`)
      .send({ verified: true })
      .expect(403);

    expect(response.body).toHaveProperty('error', 'Admin access required');
    expect(Pro.verifyProCredentials).not.toHaveBeenCalled();
  });

  it('should return 403 for non-admin pro token', async () => {
    const response = await request(server)
      .patch(`/api/pros/${targetUserId}/verify`)
      .set('Authorization', `Bearer ${proToken}`)
      .send({ verified: true })
      .expect(403);

    expect(response.body).toHaveProperty('error', 'Admin access required');
    expect(Pro.verifyProCredentials).not.toHaveBeenCalled();
  });

  it('should return 400 when verified is not a boolean', async () => {
    const response = await request(server)
      .patch(`/api/pros/${targetUserId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verified: 'yes' })
      .expect(400);

    expect(response.body).toHaveProperty('error', 'Invalid verification status');
    expect(Pro.verifyProCredentials).not.toHaveBeenCalled();
  });

  it('should verify pro credentials with admin access', async () => {
    Pro.verifyProCredentials.mockResolvedValue({
      user_id: targetUserId,
      verified: true
    });

    const response = await request(server)
      .patch(`/api/pros/${targetUserId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verified: true })
      .expect(200);

    expect(response.body).toHaveProperty('message', 'Pro credentials verified successfully');
    expect(response.body.profile).toMatchObject({ user_id: targetUserId, verified: true });
    expect(Pro.verifyProCredentials).toHaveBeenCalledWith(targetUserId, true);
  });

  it('should allow admin to revoke verification with verified: false', async () => {
    Pro.verifyProCredentials.mockResolvedValue({
      user_id: targetUserId,
      verified: false
    });

    const response = await request(server)
      .patch(`/api/pros/${targetUserId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verified: false })
      .expect(200);

    expect(response.body.profile).toMatchObject({ user_id: targetUserId, verified: false });
    expect(Pro.verifyProCredentials).toHaveBeenCalledWith(targetUserId, false);
  });

  it('should return 404 when pro profile is not found', async () => {
    Pro.verifyProCredentials.mockResolvedValue(null);

    const response = await request(server)
      .patch(`/api/pros/${targetUserId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verified: true })
      .expect(404);

    expect(response.body).toHaveProperty('error', 'Profile not found');
  });

  it('should handle database errors gracefully', async () => {
    const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
    Pro.verifyProCredentials.mockRejectedValue(new Error('Database connection failed'));

    const response = await request(server)
      .patch(`/api/pros/${targetUserId}/verify`)
      .set('Authorization', `Bearer ${adminToken}`)
      .send({ verified: true })
      .expect(500);

    expect(response.body).toHaveProperty('error', 'Failed to verify credentials');
    consoleSpy.mockRestore();
  });
});