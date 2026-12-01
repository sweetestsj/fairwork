const request = require('supertest');
const app = require('../server');
const Pro = require('../models/Pro');
const { authenticateToken } = require('../middleware/auth');

// Mock the authentication middleware to bypass token verification
jest.mock('../middleware/auth', () => ({
  authenticateToken: (req, res, next) => {
    req.user = { id: 'test-user-id' };
    next();
  }
}));

// Mock the Pro model
jest.mock('../models/Pro');

describe('Pro Credentials API', () => {
  beforeEach(() => {
    jest.clearAllMocks();
  });

  describe('POST /api/pros/credentials', () => {
    it('should upload credentials successfully', async () => {
      const mockCredentials = {
        certificate_of_insurance: 'certificates/test-insurance.pdf',
        business_registration: 'registrations/test-registration.pdf',
        verified: false
      };

      Pro.updateCredentials.mockResolvedValue(mockCredentials);

      const response = await request(app)
        .post('/api/pros/credentials')
        .set('Content-Type', 'multipart/form-data')
        .field('certificate_of_insurance', 'certificates/test-insurance.pdf')
        .field('business_registration', 'registrations/test-registration.pdf');

      expect(response.status).toBe(200);
      expect(response.body.message).toBe('Credentials uploaded successfully');
      expect(Pro.updateCredentials).toHaveBeenCalled();
    });

    it('should handle missing files gracefully', async () => {
      const response = await request(app)
        .post('/api/pros/credentials')
        .set('Content-Type', 'multipart/form-data');

      expect(response.status).toBe(200);
      // This should not fail even without files
    });
  });

  describe('GET /api/pros/me/verification', () => {
    it('should return verification status', async () => {
      const mockProfile = {
        certificate_of_insurance: 'certificates/test-insurance.pdf',
        business_registration: 'registrations/test-registration.pdf',
        verified: false
      };

      Pro.getProProfile.mockResolvedValue(mockProfile);

      const response = await request(app)
        .get('/api/pros/me/verification');

      expect(response.status).toBe(200);
      expect(response.body.profile.certificate_of_insurance).toBe('certificates/test-insurance.pdf');
      expect(response.body.profile.business_registration).toBe('registrations/test-registration.pdf');
      expect(response.body.profile.verified).toBe(false);
      expect(Pro.getProProfile).toHaveBeenCalled();
    });

    it('should return 404 when profile not found', async () => {
      Pro.getProProfile.mockResolvedValue(null);

      const response = await request(app)
        .get('/api/pros/me/verification');

      expect(response.status).toBe(404);
    });
  });
});