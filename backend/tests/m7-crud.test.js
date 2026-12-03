// Hermetic Jest suite for Sprint 3 M7.1 Missing Pro & Homeowner CRUD endpoints

jest.mock('../config/database', () => ({
  query: jest.fn(),
  pool: {
    connect: jest.fn(),
    end: jest.fn(),
  },
}));

const http = require('http');
const request = require('supertest');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const db = require('../config/database');
const app = require('../server');

const JWT_SECRET = process.env.JWT_SECRET || 'fairwork_secret_key';
const HOMEOWNER_ID = '11111111-1111-4111-8111-111111111111';
const PRO_ID = '22222222-2222-4222-8222-222222222222';
const OTHER_PRO_ID = '33333333-3333-4333-8333-333333333333';
const JOB_ID = '44444444-4444-4444-8444-444444444444';
const QUOTE_ID = '55555555-5555-4555-8555-555555555555';

const signToken = (payload) => jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });

const HOMEOWNER_TOKEN = signToken({
  id: HOMEOWNER_ID,
  name: 'Alex Homeowner',
  email: 'alex@denton.tx',
  role: 'homeowner',
});
const PRO_TOKEN = signToken({
  id: PRO_ID,
  name: 'Sam Pro',
  email: 'sam@dfw.tx',
  role: 'pro',
});
const OTHER_PRO_TOKEN = signToken({
  id: OTHER_PRO_ID,
  name: 'Other Pro',
  email: 'other@dfw.tx',
  role: 'pro',
});

let server;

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

describe('M7.1 Quote Edit, Withdraw & Explicit Decline CRUD', () => {
  test('PUT /api/quotes/:quoteId allows owning Pro to edit active quote on open job', async () => {
    db.query
      .mockResolvedValueOnce({
        rows: [{ id: QUOTE_ID, pro_id: PRO_ID, status: 'active', job_status: 'open' }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: QUOTE_ID,
            job_id: JOB_ID,
            pro_id: PRO_ID,
            amount: 185,
            description: 'Updated price and weekend slot.',
            status: 'active',
          },
        ],
      });

    const res = await request(server)
      .put(`/api/quotes/${QUOTE_ID}`)
      .set('Authorization', `Bearer ${PRO_TOKEN}`)
      .send({ amount: 185, description: 'Updated price and weekend slot.' });

    expect(res.status).toBe(200);
    expect(res.body.data.amount).toBe(185);
    expect(res.body.data.description).toBe('Updated price and weekend slot.');
  });

  test('PUT /api/quotes/:quoteId blocks non-owner Pro (403) and accepted quote (409)', async () => {
    db.query.mockResolvedValueOnce({
      rows: [{ id: QUOTE_ID, pro_id: PRO_ID, status: 'active', job_status: 'open' }],
    });
    const wrongOwner = await request(server)
      .put(`/api/quotes/${QUOTE_ID}`)
      .set('Authorization', `Bearer ${OTHER_PRO_TOKEN}`)
      .send({ amount: 150, description: 'Hijack' });
    expect(wrongOwner.status).toBe(403);

    db.query.mockResolvedValueOnce({
      rows: [{ id: QUOTE_ID, pro_id: PRO_ID, status: 'accepted', job_status: 'in_progress' }],
    });
    const locked = await request(server)
      .put(`/api/quotes/${QUOTE_ID}`)
      .set('Authorization', `Bearer ${PRO_TOKEN}`)
      .send({ amount: 150, description: 'Too late' });
    expect(locked.status).toBe(409);
  });

  test('DELETE /api/quotes/:quoteId allows owning Pro to withdraw active quote', async () => {
    db.query
      .mockResolvedValueOnce({
        rows: [{ id: QUOTE_ID, pro_id: PRO_ID, status: 'active', job_status: 'open' }],
      })
      .mockResolvedValueOnce({
        rows: [{ id: QUOTE_ID, pro_id: PRO_ID, status: 'active' }],
      });

    const res = await request(server)
      .delete(`/api/quotes/${QUOTE_ID}`)
      .set('Authorization', `Bearer ${PRO_TOKEN}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
  });

  test('POST /api/quotes/:quoteId/decline lets owning Homeowner decline active quote and blocks others', async () => {
    db.query.mockResolvedValueOnce({
      rows: [
        {
          id: QUOTE_ID,
          job_id: JOB_ID,
          pro_id: PRO_ID,
          status: 'active',
          homeowner_id: HOMEOWNER_ID,
          job_status: 'open',
        },
      ],
    });
    const forbidden = await request(server)
      .post(`/api/quotes/${QUOTE_ID}/decline`)
      .set('Authorization', `Bearer ${PRO_TOKEN}`);
    expect(forbidden.status).toBe(403);

    db.query
      .mockResolvedValueOnce({
        rows: [
          {
            id: QUOTE_ID,
            job_id: JOB_ID,
            pro_id: PRO_ID,
            status: 'active',
            homeowner_id: HOMEOWNER_ID,
            job_status: 'open',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [{ id: QUOTE_ID, status: 'declined' }],
      });

    const ok = await request(server)
      .post(`/api/quotes/${QUOTE_ID}/decline`)
      .set('Authorization', `Bearer ${HOMEOWNER_TOKEN}`);
    expect(ok.status).toBe(200);
    expect(ok.body.data.status).toBe('declined');
  });
});

describe('M7.1 Review Read-Back, Profile Phone/Address, Password & Pro Specialties', () => {
  test('GET /api/jobs/:jobId/review returns existing review or null', async () => {
    db.query.mockResolvedValueOnce({
      rows: [
        {
          id: 'rev-1',
          job_id: JOB_ID,
          reviewer_id: HOMEOWNER_ID,
          reviewee_id: PRO_ID,
          rating: '5',
          comment: 'Great job!',
          reviewer_name: 'Alex Homeowner',
          created_at: '2026-12-03T10:00:00.000Z',
        },
      ],
    });

    const found = await request(server).get(`/api/jobs/${JOB_ID}/review`);
    expect(found.status).toBe(200);
    expect(found.body.data.rating).toBe(5);

    db.query.mockResolvedValueOnce({ rows: [] });
    const empty = await request(server).get(`/api/jobs/${JOB_ID}/review`);
    expect(empty.status).toBe(200);
    expect(empty.body.data).toBeNull();
  });

  test('PUT /api/auth/profile updates phone and address and PUT /api/auth/password verifies current password', async () => {
    db.query.mockResolvedValueOnce({
      rows: [
        {
          id: HOMEOWNER_ID,
          name: 'Alex Homeowner',
          email: 'alex@denton.tx',
          role: 'homeowner',
          phone: '940-555-0199',
          address: { city: 'Denton', zip: '76201' },
        },
      ],
    });

    const profileRes = await request(server)
      .put('/api/auth/profile')
      .set('Authorization', `Bearer ${HOMEOWNER_TOKEN}`)
      .send({ phone: '940-555-0199', address: { city: 'Denton', zip: '76201' } });
    expect(profileRes.status).toBe(200);
    expect(profileRes.body.user.phone).toBe('940-555-0199');

    const currentHash = await bcrypt.hash('oldpass123', 4);
    db.query.mockResolvedValueOnce({
      rows: [{ id: HOMEOWNER_ID, password_hash: currentHash }],
    });
    const wrongPw = await request(server)
      .put('/api/auth/password')
      .set('Authorization', `Bearer ${HOMEOWNER_TOKEN}`)
      .send({ current_password: 'wrong', new_password: 'newpassword123' });
    expect(wrongPw.status).toBe(401);

    db.query
      .mockResolvedValueOnce({ rows: [{ id: HOMEOWNER_ID, password_hash: currentHash }] })
      .mockResolvedValueOnce({ rows: [] });
    const okPw = await request(server)
      .put('/api/auth/password')
      .set('Authorization', `Bearer ${HOMEOWNER_TOKEN}`)
      .send({ current_password: 'oldpass123', new_password: 'newpassword123' });
    expect(okPw.status).toBe(200);
    expect(okPw.body.success).toBe(true);
  });

  test('PUT /api/pros/me persists service_categories, bio, and service_area', async () => {
    db.query.mockResolvedValueOnce({
      rows: [
        {
          user_id: PRO_ID,
          business_name: 'Denton Wash Co',
          license_number: 'TX-100',
          service_categories: ['Exterior Cleaning', 'Lawn & Yard'],
          bio: '10 years serving Denton County.',
          service_area: 'Denton, Lewisville, Flower Mound',
          verified: true,
        },
      ],
    });

    const res = await request(server)
      .put('/api/pros/me')
      .set('Authorization', `Bearer ${PRO_TOKEN}`)
      .send({
        business_name: 'Denton Wash Co',
        service_categories: ['Exterior Cleaning', 'Lawn & Yard'],
        bio: '10 years serving Denton County.',
        service_area: 'Denton, Lewisville, Flower Mound',
      });

    expect(res.status).toBe(200);
    expect(res.body.profile.service_categories).toEqual(['Exterior Cleaning', 'Lawn & Yard']);
    expect(res.body.profile.service_area).toBe('Denton, Lewisville, Flower Mound');
  });
});
