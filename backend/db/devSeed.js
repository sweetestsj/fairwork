const bcrypt = require('bcryptjs');

const DEV_ACCOUNT_ALIASES = Object.freeze({
  admin: 'admin@fairwork.local',
  homeowner1: 'homeowner1@fairwork.local',
  pro1: 'pro1@fairwork.local',
  pro2: 'pro2@fairwork.local',
});

const DEV_TEST_ACCOUNTS = Object.freeze([
  {
    username: 'admin',
    name: 'FairWork Admin',
    email: DEV_ACCOUNT_ALIASES.admin,
    password: 'admin',
    role: 'admin',
  },
  {
    username: 'homeowner1',
    name: 'Alex Homeowner',
    email: DEV_ACCOUNT_ALIASES.homeowner1,
    password: 'homeowner1',
    role: 'homeowner',
  },
  {
    username: 'pro1',
    name: 'Sam Verified Pro',
    email: DEV_ACCOUNT_ALIASES.pro1,
    password: 'pro1',
    role: 'pro',
    proProfile: {
      business_name: 'Denton County Premier Wash',
      license_number: 'TX-COI-1001',
      verified: true,
      rating: 4.9,
      completed_jobs: 12,
      certificate_of_insurance: 'dev-seed-coi-pro1.pdf',
      business_registration: 'dev-seed-reg-pro1.pdf',
    },
  },
  {
    username: 'pro2',
    name: 'Jordan Pending Pro',
    email: DEV_ACCOUNT_ALIASES.pro2,
    password: 'pro2',
    role: 'pro',
    proProfile: {
      business_name: 'Cross Timbers Handyman LLC',
      license_number: 'TX-COI-2002',
      verified: false,
      rating: 0.0,
      completed_jobs: 0,
      certificate_of_insurance: 'dev-seed-coi-pro2.pdf',
      business_registration: 'dev-seed-reg-pro2.pdf',
    },
  },
]);

/**
 * Dev/staging test accounts are strictly disabled in production and off by default
 * in automated test runs unless explicitly opted in via ENABLE_DEV_TEST_ACCOUNTS=true.
 */
function isDevTestAccountsEnabled(env = process.env) {
  const nodeEnv = String(env.NODE_ENV || '').toLowerCase();
  if (nodeEnv === 'production') {
    return false;
  }

  const explicitFlag = env.ENABLE_DEV_TEST_ACCOUNTS;
  if (explicitFlag !== undefined && explicitFlag !== '') {
    const normalized = String(explicitFlag).trim().toLowerCase();
    return normalized === 'true' || normalized === '1';
  }

  return nodeEnv === 'development';
}

/**
 * Maps short dev/staging usernames (e.g. "admin", "homeowner1", "pro1")
 * to their canonical @fairwork.local emails when dev test accounts are enabled.
 */
function resolveDevLoginEmail(identifier, env = process.env) {
  if (typeof identifier !== 'string') {
    return identifier;
  }
  const trimmed = identifier.trim();
  if (!isDevTestAccountsEnabled(env)) {
    return trimmed;
  }
  const lower = trimmed.toLowerCase();
  return DEV_ACCOUNT_ALIASES[lower] || trimmed;
}

/**
 * Idempotently seeds dev/staging test accounts (admin, homeowner1, pro1, pro2)
 * and starter Denton County sample jobs so staging is immediately testable.
 */
async function seedDevTestAccounts(dbQuery) {
  if (!isDevTestAccountsEnabled()) {
    return { seeded: false };
  }

  const userIdsByUsername = {};

  for (const account of DEV_TEST_ACCOUNTS) {
    const existing = await dbQuery('SELECT id, role FROM users WHERE email = $1', [account.email]);
    let userId;

    if (existing.rows && existing.rows.length > 0) {
      userId = existing.rows[0].id;
    } else {
      const passwordHash = await bcrypt.hash(account.password, 10);
      const inserted = await dbQuery(
        `INSERT INTO users (name, email, password_hash, role)
         VALUES ($1, $2, $3, $4)
         ON CONFLICT (email) DO NOTHING
         RETURNING id`,
        [account.name, account.email, passwordHash, account.role]
      );
      if (inserted.rows && inserted.rows.length > 0) {
        userId = inserted.rows[0].id;
      } else {
        const refetched = await dbQuery('SELECT id FROM users WHERE email = $1', [account.email]);
        userId = refetched.rows?.[0]?.id;
      }
    }

    if (!userId) continue;
    userIdsByUsername[account.username] = userId;

    if (account.role === 'pro' && account.proProfile) {
      const p = account.proProfile;
      await dbQuery(
        `INSERT INTO pros (
           user_id, business_name, license_number,
           certificate_of_insurance, business_registration,
           verified, rating, completed_jobs
         )
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
         ON CONFLICT (user_id) DO NOTHING`,
        [
          userId,
          p.business_name,
          p.license_number,
          p.certificate_of_insurance,
          p.business_registration,
          p.verified,
          p.rating,
          p.completed_jobs,
        ]
      );
    }
  }

  // Seed starter Denton County sample jobs for homeowner1 only if they have none yet
  const homeownerId = userIdsByUsername.homeowner1;
  const pro1Id = userIdsByUsername.pro1;

  if (homeownerId) {
    const existingJobs = await dbQuery(
      'SELECT COUNT(*)::int AS count FROM jobs WHERE homeowner_id = $1',
      [homeownerId]
    );
    const jobCount = Number(existingJobs.rows?.[0]?.count ?? 0);

    if (jobCount === 0) {
      const servicesRes = await dbQuery('SELECT id, name FROM services');
      const servicesByName = new Map(
        (servicesRes.rows || []).map((row) => [row.name, row.id])
      );

      const pwServiceId = servicesByName.get('Pressure Washing') || null;
      const gutterServiceId = servicesByName.get('Gutter Cleaning') || null;

      if (pwServiceId) {
        const job1Res = await dbQuery(
          `INSERT INTO jobs (homeowner_id, service_id, title, description, budget, location, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'open')
           RETURNING id`,
          [
            homeownerId,
            pwServiceId,
            'Pressure wash 2-car driveway and front walkway',
            'Concrete 2-car driveway and front entry path have oak pollen buildup. Water spigot available on side of garage.',
            220,
            JSON.stringify({ city: 'Denton', zip: '76201' }),
          ]
        );
        const job1Id = job1Res.rows?.[0]?.id;

        if (job1Id && pro1Id) {
          await dbQuery(
            `INSERT INTO quotes (job_id, pro_id, amount, description, status)
             VALUES ($1, $2, $3, $4, 'active')
             ON CONFLICT (job_id, pro_id) DO NOTHING`,
            [
              job1Id,
              pro1Id,
              195,
              'Commercial rotary surface cleaner, oil pre-treatment, and full edge detailing. Available this Saturday morning.',
            ]
          );
        }
      }

      if (gutterServiceId) {
        await dbQuery(
          `INSERT INTO jobs (homeowner_id, service_id, title, description, budget, location, status)
           VALUES ($1, $2, $3, $4, $5, $6, 'open')`,
          [
            homeownerId,
            gutterServiceId,
            'Clean two-story roof gutters and flush downspouts',
            'Front and back gutters need oak leaves cleared and all four downspouts flushed clean.',
            185,
            JSON.stringify({ city: 'Lewisville', zip: '75057' }),
          ]
        );
      }
    }
  }

  return { seeded: true, userIdsByUsername };
}

module.exports = {
  DEV_ACCOUNT_ALIASES,
  DEV_TEST_ACCOUNTS,
  isDevTestAccountsEnabled,
  resolveDevLoginEmail,
  seedDevTestAccounts,
};
