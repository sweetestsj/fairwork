jest.mock('../config/database', () => ({
  query: jest.fn(),
  connect: jest.fn()
}));

const fs = require('fs');
const http = require('http');
const path = require('path');
const jwt = require('jsonwebtoken');
const request = require('supertest');
const app = require('../server');
const db = require('../config/database');

const JWT_SECRET = process.env.JWT_SECRET || 'fairwork_secret_key';
const EXPECTED_UPLOAD_DIR = path.resolve(__dirname, '../uploads');

function signToken(payload) {
  return jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });
}

describe('Pro Credentials & Verification Status API', () => {
  let server;
  const createdFiles = [];
  const proUserId = '33333333-3333-3333-3333-333333333333';
  const proToken = signToken({ id: proUserId, name: 'Test Pro', email: 'pro@example.com', role: 'pro' });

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

  afterEach(() => {
    while (createdFiles.length > 0) {
      const filePath = createdFiles.pop();
      try {
        if (filePath && fs.existsSync(filePath)) {
          fs.unlinkSync(filePath);
        }
      } catch (_err) {
        // Ignore cleanup errors
      }
    }
  });

  describe('POST /api/pros/credentials', () => {
    it('should require authentication', async () => {
      const response = await request(server)
        .post('/api/pros/credentials')
        .expect(401);

      expect(response.body).toHaveProperty('error', 'Access token required');
    });

    it('should reject 0 uploaded files with 400 JSON error', async () => {
      const response = await request(server)
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${proToken}`)
        .expect(400);

      expect(response.body).toHaveProperty('error', 'No files uploaded');
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should reject invalid MIME type with 400 JSON error (not 500 HTML)', async () => {
      const response = await request(server)
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${proToken}`)
        .attach('certificate_of_insurance', Buffer.from('plain text file'), {
          filename: 'notes.txt',
          contentType: 'text/plain'
        })
        .expect(400);

      expect(response.headers['content-type']).toMatch(/application\/json/);
      expect(response.body).toHaveProperty('error', 'File upload failed');
      expect(response.body.message).toMatch(/Only PDF, JPG, and PNG/i);
      expect(db.query).not.toHaveBeenCalled();
    });

    it('should reject MIME-spoofed malware.exe with Content-Type application/pdf as 400 JSON and write 0 files', async () => {
      const beforeFiles = fs.existsSync(EXPECTED_UPLOAD_DIR)
        ? fs.readdirSync(EXPECTED_UPLOAD_DIR)
        : [];

      const response = await request(server)
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${proToken}`)
        .attach('certificate_of_insurance', Buffer.from('MZ spoofed executable'), {
          filename: 'malware.exe',
          contentType: 'application/pdf'
        })
        .expect(400);

      expect(response.headers['content-type']).toMatch(/application\/json/);
      expect(response.body).toHaveProperty('error', 'File upload failed');
      expect(response.body.message).toMatch(/Only PDF, JPG, and PNG/i);
      expect(db.query).not.toHaveBeenCalled();

      const afterFiles = fs.existsSync(EXPECTED_UPLOAD_DIR)
        ? fs.readdirSync(EXPECTED_UPLOAD_DIR)
        : [];
      expect(afterFiles).toEqual(beforeFiles);
    });

    it('should reject mismatched extension photo.png with Content-Type application/pdf as 400 JSON and write 0 files', async () => {
      const beforeFiles = fs.existsSync(EXPECTED_UPLOAD_DIR)
        ? fs.readdirSync(EXPECTED_UPLOAD_DIR)
        : [];

      const response = await request(server)
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${proToken}`)
        .attach('certificate_of_insurance', Buffer.from([0x89, 0x50, 0x4e, 0x47]), {
          filename: 'photo.png',
          contentType: 'application/pdf'
        })
        .expect(400);

      expect(response.headers['content-type']).toMatch(/application\/json/);
      expect(response.body).toHaveProperty('error', 'File upload failed');
      expect(response.body.message).toMatch(/Only PDF, JPG, and PNG/i);
      expect(db.query).not.toHaveBeenCalled();

      const afterFiles = fs.existsSync(EXPECTED_UPLOAD_DIR)
        ? fs.readdirSync(EXPECTED_UPLOAD_DIR)
        : [];
      expect(afterFiles).toEqual(beforeFiles);
    });

    it('should accept valid .jpg and .jpeg uploads with image/jpeg MIME type', async () => {
      db.query.mockImplementationOnce(async (_sql, params) => {
        const [uid, coiPath, regPath] = params;
        expect(coiPath.startsWith(EXPECTED_UPLOAD_DIR)).toBe(true);
        expect(regPath.startsWith(EXPECTED_UPLOAD_DIR)).toBe(true);
        expect(path.extname(coiPath)).toBe('.jpg');
        expect(path.extname(regPath)).toBe('.jpeg');
        createdFiles.push(coiPath, regPath);

        return {
          rows: [{
            user_id: uid,
            certificate_of_insurance: coiPath,
            business_registration: regPath,
            verified: false
          }]
        };
      });

      const response = await request(server)
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${proToken}`)
        .attach('certificate_of_insurance', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), {
          filename: 'coi.jpg',
          contentType: 'image/jpeg'
        })
        .attach('business_registration', Buffer.from([0xff, 0xd8, 0xff, 0xe0]), {
          filename: 'registration.JPEG',
          contentType: 'image/jpeg'
        })
        .expect(200);

      expect(response.body).toHaveProperty('message', 'Credentials uploaded successfully');
      expect(response.body.profile.verified).toBe(false);
    });

    it('should clean up newly uploaded files and return 503 when DB throws ENOTFOUND', async () => {
      const beforeFiles = fs.existsSync(EXPECTED_UPLOAD_DIR)
        ? fs.readdirSync(EXPECTED_UPLOAD_DIR)
        : [];
      let uploadedPath;

      db.query.mockImplementationOnce(async (_sql, params) => {
        uploadedPath = params[1];
        const err = new Error('getaddrinfo ENOTFOUND postgres');
        err.code = 'ENOTFOUND';
        err.syscall = 'getaddrinfo';
        throw err;
      });

      const consoleSpy = jest.spyOn(console, 'error').mockImplementation(() => {});
      try {
        const response = await request(server)
          .post('/api/pros/credentials')
          .set('Authorization', `Bearer ${proToken}`)
          .attach('certificate_of_insurance', Buffer.from('%PDF-1.4 db fail test'), {
            filename: 'coi.pdf',
            contentType: 'application/pdf'
          })
          .expect(503);

        expect(response.body).toHaveProperty('error', 'Service unavailable');
      } finally {
        consoleSpy.mockRestore();
      }

      expect(uploadedPath).toBeTruthy();
      expect(fs.existsSync(uploadedPath)).toBe(false);

      const afterFiles = fs.existsSync(EXPECTED_UPLOAD_DIR)
        ? fs.readdirSync(EXPECTED_UPLOAD_DIR)
        : [];
      expect(afterFiles).toEqual(beforeFiles);
    });

    it('should upload both credentials to canonical backend/uploads dir and upsert pros row', async () => {
      db.query.mockImplementationOnce(async (sql, params) => {
        expect(sql).toMatch(/INSERT INTO pros \(user_id, certificate_of_insurance, business_registration, verified\)/i);
        expect(sql).toMatch(/ON CONFLICT \(user_id\) DO UPDATE SET/i);
        expect(sql).toMatch(/COALESCE\(EXCLUDED\.certificate_of_insurance, pros\.certificate_of_insurance\)/i);
        expect(sql).toMatch(/COALESCE\(EXCLUDED\.business_registration, pros\.business_registration\)/i);
        expect(sql).toMatch(/verified = FALSE/i);

        const [uid, coiPath, regPath] = params;
        expect(uid).toBe(proUserId);
        expect(coiPath.startsWith(EXPECTED_UPLOAD_DIR)).toBe(true);
        expect(regPath.startsWith(EXPECTED_UPLOAD_DIR)).toBe(true);
        createdFiles.push(coiPath, regPath);

        return {
          rows: [{
            user_id: uid,
            certificate_of_insurance: coiPath,
            business_registration: regPath,
            verified: false
          }]
        };
      });

      const response = await request(server)
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${proToken}`)
        .attach('certificate_of_insurance', Buffer.from('%PDF-1.4 mock coi'), {
          filename: 'coi.pdf',
          contentType: 'application/pdf'
        })
        .attach('business_registration', Buffer.from([0x89, 0x50, 0x4e, 0x47]), {
          filename: 'registration.png',
          contentType: 'image/png'
        })
        .expect(200);

      expect(response.body).toHaveProperty('message', 'Credentials uploaded successfully');
      expect(response.body.profile.verified).toBe(false);
      expect(response.body.profile.certificate_of_insurance).toBeTruthy();
      expect(response.body.profile.business_registration).toBeTruthy();
    });

    it('should preserve existing sibling credential via COALESCE and reset verified=false on single-file re-upload', async () => {
      const existingRegPath = '/uploads/existing-business-reg.pdf';

      db.query.mockImplementationOnce(async (sql, params) => {
        const [uid, coiPath, regPath] = params;
        expect(uid).toBe(proUserId);
        expect(coiPath.startsWith(EXPECTED_UPLOAD_DIR)).toBe(true);
        expect(regPath).toBeNull();
        createdFiles.push(coiPath);

        // Simulate COALESCE(EXCLUDED.business_registration, pros.business_registration)
        return {
          rows: [{
            user_id: uid,
            certificate_of_insurance: coiPath,
            business_registration: regPath || existingRegPath,
            verified: false
          }]
        };
      });

      const response = await request(server)
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${proToken}`)
        .attach('certificate_of_insurance', Buffer.from('%PDF-1.4 updated coi'), {
          filename: 'new-coi.pdf',
          contentType: 'application/pdf'
        })
        .expect(200);

      expect(response.body.profile.business_registration).toBe(existingRegPath);
      expect(response.body.profile.certificate_of_insurance).toContain('certificate_of_insurance-');
      expect(response.body.profile.verified).toBe(false);
    });
  });

  describe('GET /api/pros/me/verification', () => {
    it('should return verification status when pro profile exists', async () => {
      db.query.mockResolvedValueOnce({
        rows: [{
          user_id: proUserId,
          business_name: 'Denton Yard Pros',
          certificate_of_insurance: 'uploads/coi.pdf',
          business_registration: 'uploads/reg.pdf',
          verified: false
        }]
      });

      const response = await request(server)
        .get('/api/pros/me/verification')
        .set('Authorization', `Bearer ${proToken}`)
        .expect(200);

      expect(response.body.profile).toMatchObject({
        user_id: proUserId,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
        verified: false
      });
    });

    it('should return 404 when profile not found', async () => {
      db.query.mockResolvedValueOnce({ rows: [] });

      await request(server)
        .get('/api/pros/me/verification')
        .set('Authorization', `Bearer ${proToken}`)
        .expect(404);
    });
  });
});