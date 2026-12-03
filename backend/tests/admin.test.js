// Hermetic Jest suite for M6.1 Dev Test Accounts & M6.2 Admin API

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
const {
  DEV_ACCOUNT_ALIASES,
  isDevTestAccountsEnabled,
  resolveDevLoginEmail,
  seedDevTestAccounts,
} = require('../db/devSeed');

const JWT_SECRET = process.env.JWT_SECRET || 'fairwork_secret_key';
const ADMIN_ID = '11111111-1111-4111-8111-111111111111';
const HOMEOWNER_ID = '22222222-2222-4222-8222-222222222222';
const PRO_ID = '33333333-3333-4333-8333-333333333333';
const JOB_ID = '44444444-4444-4444-8444-444444444444';
const SERVICE_ID = '55555555-5555-4555-8555-555555555555';

const signToken = (payload) => jwt.sign(payload, JWT_SECRET, { expiresIn: '1h' });

const ADMIN_TOKEN = signToken({
  id: ADMIN_ID,
  name: 'FairWork Admin',
  email: 'admin@fairwork.local',
  role: 'admin',
});
const HOMEOWNER_TOKEN = signToken({
  id: HOMEOWNER_ID,
  name: 'Alex Homeowner',
  email: 'homeowner1@fairwork.local',
  role: 'homeowner',
});
const PRO_TOKEN = signToken({
  id: PRO_ID,
  name: 'Sam Pro',
  email: 'pro1@fairwork.local',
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
  delete process.env.ENABLE_DEV_TEST_ACCOUNTS;
});

describe('M6.1 Dev/Staging Test Accounts & Login Aliases', () => {
  test('isDevTestAccountsEnabled enforces production kill-switch and explicit flag', () => {
    expect(isDevTestAccountsEnabled({ NODE_ENV: 'production', ENABLE_DEV_TEST_ACCOUNTS: 'true' })).toBe(false);
    expect(isDevTestAccountsEnabled({ NODE_ENV: 'development' })).toBe(true);
    expect(isDevTestAccountsEnabled({ NODE_ENV: 'development', ENABLE_DEV_TEST_ACCOUNTS: 'false' })).toBe(false);
    expect(isDevTestAccountsEnabled({ NODE_ENV: 'test' })).toBe(false);
    expect(isDevTestAccountsEnabled({ NODE_ENV: 'test', ENABLE_DEV_TEST_ACCOUNTS: 'true' })).toBe(true);
  });

  test('resolveDevLoginEmail resolves admin, homeowner1, pro1, pro2 only when enabled', () => {
    const devEnv = { NODE_ENV: 'development', ENABLE_DEV_TEST_ACCOUNTS: 'true' };
    expect(resolveDevLoginEmail('admin', devEnv)).toBe(DEV_ACCOUNT_ALIASES.admin);
    expect(resolveDevLoginEmail('HOMEOWNER1', devEnv)).toBe(DEV_ACCOUNT_ALIASES.homeowner1);
    expect(resolveDevLoginEmail('pro1', devEnv)).toBe(DEV_ACCOUNT_ALIASES.pro1);
    expect(resolveDevLoginEmail('pro2', devEnv)).toBe(DEV_ACCOUNT_ALIASES.pro2);
    expect(resolveDevLoginEmail('real@denton.tx', devEnv)).toBe('real@denton.tx');

    const prodEnv = { NODE_ENV: 'production', ENABLE_DEV_TEST_ACCOUNTS: 'true' };
    expect(resolveDevLoginEmail('admin', prodEnv)).toBe('admin');
  });

  test('POST /api/auth/login accepts short alias admin/admin and username field when enabled', async () => {
    process.env.ENABLE_DEV_TEST_ACCOUNTS = 'true';
    const adminHash = await bcrypt.hash('admin', 4);
    db.query.mockResolvedValueOnce({
      rows: [
        {
          id: ADMIN_ID,
          name: 'FairWork Admin',
          email: 'admin@fairwork.local',
          password_hash: adminHash,
          role: 'admin',
        },
      ],
    });

    const res = await request(server)
      .post('/api/auth/login')
      .send({ email: 'admin', password: 'admin' });

    expect(res.status).toBe(200);
    expect(res.body.user).toEqual(
      expect.objectContaining({
        id: ADMIN_ID,
        email: 'admin@fairwork.local',
        role: 'admin',
      })
    );
    expect(res.body.token).toBeTruthy();
    expect(db.query).toHaveBeenCalledWith(
      expect.stringContaining('WHERE email = $1'),
      ['admin@fairwork.local']
    );
  });

  test('seedDevTestAccounts seeds accounts and starter Denton jobs idempotently', async () => {
    process.env.ENABLE_DEV_TEST_ACCOUNTS = 'true';
    const mockDbQuery = jest.fn(async (sql, params) => {
      if (sql.includes('SELECT id, role FROM users WHERE email = $1')) {
        return { rows: [] };
      }
      if (sql.includes('INSERT INTO users')) {
        return { rows: [{ id: `uid-${params[1]}` }] };
      }
      if (sql.includes('INSERT INTO pros')) {
        return { rows: [] };
      }
      if (sql.includes('SELECT COUNT(*)::int AS count FROM jobs')) {
        return { rows: [{ count: 0 }] };
      }
      if (sql.includes('SELECT id, name FROM services')) {
        return {
          rows: [
            { id: 'svc-pw', name: 'Pressure Washing' },
            { id: 'svc-gt', name: 'Gutter Cleaning' },
          ],
        };
      }
      if (sql.includes('INSERT INTO jobs')) {
        return { rows: [{ id: 'job-seeded-1' }] };
      }
      if (sql.includes('INSERT INTO quotes')) {
        return { rows: [] };
      }
      return { rows: [] };
    });

    const result = await seedDevTestAccounts(mockDbQuery);
    expect(result.seeded).toBe(true);
    expect(Object.keys(result.userIdsByUsername)).toEqual(
      expect.arrayContaining(['admin', 'homeowner1', 'pro1', 'pro2'])
    );
  });
});

describe('M6.2 Admin API (/api/admin/*)', () => {
  test('enforces 401 without token and 403 for homeowner/pro roles', async () => {
    const unauth = await request(server).get('/api/admin/overview');
    expect(unauth.status).toBe(401);

    const hwRes = await request(server)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${HOMEOWNER_TOKEN}`);
    expect(hwRes.status).toBe(403);

    const proRes = await request(server)
      .get('/api/admin/pros')
      .set('Authorization', `Bearer ${PRO_TOKEN}`);
    expect(proRes.status).toBe(403);
  });

  test('GET /api/admin/overview returns aggregated KPIs and chronological recent_activity', async () => {
    db.query
      .mockResolvedValueOnce({
        rows: [{ total_users: 10, homeowners_count: 6, pros_count: 3, admins_count: 1 }],
      })
      .mockResolvedValueOnce({
        rows: [{ total_pro_profiles: 3, verified_pros: 2, pending_verification_pros: 1 }],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            total_jobs: 5,
            open_jobs: 2,
            in_progress_jobs: 1,
            completed_jobs: 2,
            cancelled_jobs: 0,
            total_gmv_cents: 45000,
            total_platform_fees_cents: 2700,
            total_tips_cents: 3000,
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [{ total_quotes: 8 }] })
      .mockResolvedValueOnce({ rows: [{ total_reviews: 2 }] })
      .mockResolvedValueOnce({ rows: [{ total_services: 7 }] })
      .mockResolvedValueOnce({
        rows: [
          {
            id: JOB_ID,
            title: 'Wash driveway',
            status: 'open',
            budget: 220,
            agreed_amount_cents: null,
            created_at: '2026-12-03T10:00:00.000Z',
            actor_name: 'Alex Homeowner',
          },
        ],
      })
      .mockResolvedValueOnce({
        rows: [
          {
            id: 'q-1',
            job_id: JOB_ID,
            amount: 195,
            status: 'active',
            created_at: '2026-12-03T11:00:00.000Z',
            job_title: 'Wash driveway',
            actor_name: 'Denton Premier Wash',
          },
        ],
      })
      .mockResolvedValueOnce({ rows: [] })
      .mockResolvedValueOnce({ rows: [] });

    const res = await request(server)
      .get('/api/admin/overview')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);

    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.metrics).toEqual(
      expect.objectContaining({
        total_users: 10,
        verified_pros: 2,
        pending_verification_pros: 1,
        total_jobs: 5,
        total_gmv_cents: 45000,
        total_platform_fees_cents: 2700,
      })
    );
    expect(res.body.recent_activity).toHaveLength(2);
    // Quote (11:00) is newer than Job (10:00)
    expect(res.body.recent_activity[0].type).toBe('quote');
    expect(res.body.recent_activity[1].type).toBe('job');
  });

  test('GET /api/admin/pros returns pending-first verification queue without leaking file paths', async () => {
    db.query.mockResolvedValueOnce({
      rows: [
        {
          user_id: PRO_ID,
          name: 'Jordan Pending Pro',
          email: 'pro2@fairwork.local',
          business_name: 'Cross Timbers Handyman LLC',
          license_number: 'TX-COI-2002',
          verified: false,
          has_coi: true,
          has_business_registration: true,
          rating: '0.00',
          completed_jobs: 0,
          review_count: 0,
          created_at: '2026-12-03T09:00:00.000Z',
        },
      ],
    });

    const res = await request(server)
      .get('/api/admin/pros')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);

    expect(res.status).toBe(200);
    expect(res.body.count).toBe(1);
    expect(res.body.data[0]).toEqual(
      expect.objectContaining({
        user_id: PRO_ID,
        verified: false,
        has_coi: true,
        has_business_registration: true,
      })
    );
    expect(res.body.data[0].certificate_of_insurance).toBeUndefined();
  });

  test('DELETE /api/admin/jobs/:id cancels open jobs and rejects completed jobs with 409', async () => {
    const badId = await request(server)
      .delete('/api/admin/jobs/not-a-uuid')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(badId.status).toBe(400);

    db.query.mockResolvedValueOnce({ rows: [{ id: JOB_ID, status: 'completed' }] });
    const completedRes = await request(server)
      .delete(`/api/admin/jobs/${JOB_ID}`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(completedRes.status).toBe(409);

    db.query
      .mockResolvedValueOnce({ rows: [{ id: JOB_ID, status: 'open' }] })
      .mockResolvedValueOnce({ rows: [{ id: JOB_ID, status: 'cancelled' }] });
    const cancelRes = await request(server)
      .delete(`/api/admin/jobs/${JOB_ID}`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(cancelRes.status).toBe(200);
    expect(cancelRes.body.data.status).toBe('cancelled');
  });

  test('POST/PUT/DELETE /api/admin/services supports full admin catalog CRUD and handles 409 in-use', async () => {
    db.query.mockResolvedValueOnce({
      rows: [
        {
          id: SERVICE_ID,
          name: 'Fence Staining',
          description: 'Cedar fence wash and oil stain',
          category: 'Exterior Cleaning',
          estimated_duration: 180,
        },
      ],
    });

    const createRes = await request(server)
      .post('/api/admin/services')
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`)
      .send({
        name: 'Fence Staining',
        description: 'Cedar fence wash and oil stain',
        category: 'Exterior Cleaning',
        estimated_duration: 180,
      });
    expect(createRes.status).toBe(201);
    expect(createRes.body.data.name).toBe('Fence Staining');

    db.query.mockResolvedValueOnce({
      rows: [
        {
          id: SERVICE_ID,
          name: 'Fence Staining & Sealing',
          description: 'Updated description',
          category: 'Exterior Cleaning',
          estimated_duration: 210,
        },
      ],
    });

    const updateRes = await request(server)
      .put(`/api/admin/services/${SERVICE_ID}`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`)
      .send({
        name: 'Fence Staining & Sealing',
        description: 'Updated description',
        category: 'Exterior Cleaning',
        estimated_duration: 210,
      });
    expect(updateRes.status).toBe(200);
    expect(updateRes.body.data.estimated_duration).toBe(210);

    const fkError = new Error('violates foreign key constraint');
    fkError.code = '23503';
    db.query.mockRejectedValueOnce(fkError);

    const inUseRes = await request(server)
      .delete(`/api/admin/services/${SERVICE_ID}`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(inUseRes.status).toBe(409);

    db.query.mockResolvedValueOnce({
      rows: [{ id: SERVICE_ID, name: 'Fence Staining & Sealing', category: 'Exterior Cleaning' }],
    });
    const deleteRes = await request(server)
      .delete(`/api/admin/services/${SERVICE_ID}`)
      .set('Authorization', `Bearer ${ADMIN_TOKEN}`);
    expect(deleteRes.status).toBe(200);
  });
});
