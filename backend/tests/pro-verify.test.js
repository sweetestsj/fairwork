const request = require('supertest');
const app = require('../server');
const Pro = require('../models/Pro');

// Mock the Pro model
jest.mock('../models/Pro', () => ({
  getProProfile: jest.fn(),
  verifyProCredentials: jest.fn()
}));

describe('Pro Verification Endpoint', () => {
  beforeEach(() => {
    // Clear all mocks before each test
    jest.clearAllMocks();
  });

  it('should verify pro credentials with admin access', async () => {
    // Mock the Pro model response
    Pro.verifyProCredentials.mockResolvedValue({
      user_id: 'user123',
      verified: true
    });

    const response = await request(app)
      .patch('/api/pros/user123/verify')
      .expect(200);

    expect(response.body).toHaveProperty('message', 'Pro credentials verified successfully');
    expect(Pro.verifyProCredentials).toHaveBeenCalledWith('user123');
  });

  it('should return 404 when pro profile is not found', async () => {
    // Mock the Pro model to return null (profile not found)
    Pro.verifyProCredentials.mockResolvedValue(null);

    const response = await request(app)
      .patch('/api/pros/user123/verify')
      .expect(404);

    expect(response.body).toHaveProperty('error', 'Profile not found');
  });

  it('should handle database errors gracefully', async () => {
    // Mock the Pro model to throw an error
    Pro.verifyProCredentials.mockRejectedValue(new Error('Database connection failed'));

    const response = await request(app)
      .patch('/api/pros/user123/verify')
      .expect(500);

    expect(response.body).toHaveProperty('error', 'Failed to verify credentials');
  });
});