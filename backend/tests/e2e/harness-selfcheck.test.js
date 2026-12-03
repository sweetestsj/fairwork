'use strict';

process.env.NODE_ENV = 'test';

const fs = require('fs');
const path = require('path');

jest.mock('../../config/database', () => require('./helpers/inMemoryPg'));
const inMemoryPg = require('./helpers/inMemoryPg');

const app = require('../../server');
const { initializeDatabase, LAUNCH_SERVICES } = require('../../db/init');
const { createE2EHarness, NON_EXISTENT_UUID } = require('./helpers/e2eClient');

jest.setTimeout(15000);

describe('E2E Harness Self-Check (inMemoryPg + baseline Express server)', () => {
  let harness;

  beforeAll(async () => {
    harness = createE2EHarness(app);
    await harness.start();
  });

  afterAll(async () => {
    await harness.close();
  });

  beforeEach(async () => {
    inMemoryPg.__reset();
    await inMemoryPg.__seedLaunchServices();
  });

  describe('1. inMemoryPg structural SQL engine verification', () => {
    test('generates UUID PKs and idempotently seeds all 7 canonical Denton County launch services', async () => {
      const res1 = await inMemoryPg.query('SELECT id, name, category, estimated_duration FROM services ORDER BY name ASC');
      expect(res1.rows).toHaveLength(7);
      const uuidRe = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
      for (const row of res1.rows) {
        expect(row.id).toMatch(uuidRe);
      }

      // Calling __seedLaunchServices again is idempotent via ON CONFLICT (name) DO NOTHING
      await inMemoryPg.__seedLaunchServices();
      const res2 = await inMemoryPg.query('SELECT COUNT(*)::int AS cnt FROM services');
      expect(res2.rows[0].cnt).toBe(7);

      const expectedNames = [
        'Drywall Patch & Repair',
        'Gutter Cleaning',
        'Junk Removal',
        'Knob & Lock Install/Replace',
        'Pressure Washing',
        'Tree & Bush Trimming',
        'Window Cleaning',
      ];
      expect(res1.rows.map((r) => r.name)).toEqual(expectedNames);
    });

    test('enforces PostgreSQL 23505 unique constraints across users, services, pros, quotes, and reviews', async () => {
      // users.email unique
      const u1 = await inMemoryPg.query(
        `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
        ['Alice', 'alice@denton.test', 'hash1', 'homeowner']
      );
      await expect(
        inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)`,
          ['Alice Dup', 'alice@denton.test', 'hash2', 'homeowner']
        )
      ).rejects.toMatchObject({ code: '23505' });

      // services.name unique
      await expect(
        inMemoryPg.query(
          `INSERT INTO services (name, description, category, estimated_duration) VALUES ($1, $2, $3, $4)`,
          ['Pressure Washing', 'dup', 'Exterior Cleaning', 60]
        )
      ).rejects.toMatchObject({ code: '23505' });

      // pros.user_id unique
      const p1 = await inMemoryPg.query(
        `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
        ['Bob Pro', 'bob@dfw.test', 'hashp', 'pro']
      );
      await inMemoryPg.query(`INSERT INTO pros (user_id, business_name) VALUES ($1, $2)`, [p1.rows[0].id, 'Bob Wash']);
      await expect(
        inMemoryPg.query(`INSERT INTO pros (user_id, business_name) VALUES ($1, $2)`, [p1.rows[0].id, 'Bob Wash 2'])
      ).rejects.toMatchObject({ code: '23505' });

      // quotes(job_id, pro_id) unique
      const svc = (await inMemoryPg.query(`SELECT id FROM services LIMIT 1`)).rows[0];
      const job = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title, budget, location) VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [u1.rows[0].id, svc.id, 'Wash driveway', 200, { city: 'Denton', zip: '76201' }]
        )
      ).rows[0];

      await inMemoryPg.query(
        `INSERT INTO quotes (job_id, pro_id, amount, description) VALUES ($1, $2, $3, $4)`,
        [job.id, p1.rows[0].id, 180, 'Quote 1']
      );
      await expect(
        inMemoryPg.query(
          `INSERT INTO quotes (job_id, pro_id, amount, description) VALUES ($1, $2, $3, $4)`,
          [job.id, p1.rows[0].id, 175, 'Quote 2']
        )
      ).rejects.toMatchObject({ code: '23505' });

      // reviews.job_id unique
      await inMemoryPg.query(
        `INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating, comment) VALUES ($1, $2, $3, $4, $5)`,
        [job.id, u1.rows[0].id, p1.rows[0].id, 5, 'Great']
      );
      await expect(
        inMemoryPg.query(
          `INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating, comment) VALUES ($1, $2, $3, $4, $5)`,
          [job.id, u1.rows[0].id, p1.rows[0].id, 4, 'Second review']
        )
      ).rejects.toMatchObject({ code: '23505' });
    });

    test('enforces PostgreSQL 23514 check constraint on reviews.rating (1..5 integer)', async () => {
      const ho = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['HO', 'ho-chk@denton.test', 'h', 'homeowner']
        )
      ).rows[0];
      const pro = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Pro', 'pro-chk@dfw.test', 'h', 'pro']
        )
      ).rows[0];
      const svc = (await inMemoryPg.query(`SELECT id FROM services LIMIT 1`)).rows[0];
      const job = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title) VALUES ($1, $2, $3) RETURNING *`,
          [ho.id, svc.id, 'Check rating job']
        )
      ).rows[0];

      for (const badRating of [0, 6, -1, 4.5]) {
        await expect(
          inMemoryPg.query(
            `INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating) VALUES ($1, $2, $3, $4)`,
            [job.id, ho.id, pro.id, badRating]
          )
        ).rejects.toMatchObject({ code: '23514' });
      }
    });

    test('enforces PostgreSQL 23503 foreign key constraints', async () => {
      await expect(
        inMemoryPg.query(`INSERT INTO pros (user_id, business_name) VALUES ($1, $2)`, [NON_EXISTENT_UUID, 'Ghost Pro'])
      ).rejects.toMatchObject({ code: '23503' });

      await expect(
        inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title) VALUES ($1, $2, $3)`,
          [NON_EXISTENT_UUID, NON_EXISTENT_UUID, 'Orphan Job']
        )
      ).rejects.toMatchObject({ code: '23503' });
    });

    test('supports real BEGIN / COMMIT / ROLLBACK transactions with deep snapshot restore', async () => {
      const client = await inMemoryPg.connect();
      try {
        await client.query('BEGIN');
        await client.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)`,
          ['Temp User', 'temp@denton.test', 'h', 'homeowner']
        );
        const mid = await client.query(`SELECT * FROM users WHERE email = $1`, ['temp@denton.test']);
        expect(mid.rows).toHaveLength(1);

        await client.query('ROLLBACK');
        const afterRollback = await inMemoryPg.query(`SELECT * FROM users WHERE email = $1`, ['temp@denton.test']);
        expect(afterRollback.rows).toHaveLength(0);

        await client.query('BEGIN');
        await client.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4)`,
          ['Committed User', 'committed@denton.test', 'h', 'homeowner']
        );
        await client.query('COMMIT');
        const afterCommit = await inMemoryPg.query(`SELECT * FROM users WHERE email = $1`, ['committed@denton.test']);
        expect(afterCommit.rows).toHaveLength(1);
      } finally {
        client.release();
      }
    });

    test('supports INSERT ON CONFLICT DO UPDATE with COALESCE(EXCLUDED.*, ...) preserving sibling columns', async () => {
      const proUser = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Pro Coalesce', 'coalesce@dfw.test', 'h', 'pro']
        )
      ).rows[0];

      // First upsert COI only
      const r1 = await inMemoryPg.query(
        `INSERT INTO pros (user_id, certificate_of_insurance, business_registration, verified)
         VALUES ($1, $2, $3, false)
         ON CONFLICT (user_id) DO UPDATE SET
           certificate_of_insurance = COALESCE(EXCLUDED.certificate_of_insurance, pros.certificate_of_insurance),
           business_registration = COALESCE(EXCLUDED.business_registration, pros.business_registration),
           verified = false,
           updated_at = CURRENT_TIMESTAMP
         RETURNING *`,
        [proUser.id, 'uploads/coi-1.pdf', null]
      );
      expect(r1.rows[0].certificate_of_insurance).toBe('uploads/coi-1.pdf');
      expect(r1.rows[0].business_registration).toBeNull();

      // Second upsert business_registration only -> must preserve COI
      const r2 = await inMemoryPg.query(
        `INSERT INTO pros (user_id, certificate_of_insurance, business_registration, verified)
         VALUES ($1, $2, $3, false)
         ON CONFLICT (user_id) DO UPDATE SET
           certificate_of_insurance = COALESCE(EXCLUDED.certificate_of_insurance, pros.certificate_of_insurance),
           business_registration = COALESCE(EXCLUDED.business_registration, pros.business_registration),
           verified = false,
           updated_at = CURRENT_TIMESTAMP
         RETURNING *`,
        [proUser.id, null, 'uploads/id-1.png']
      );
      expect(r2.rows[0].certificate_of_insurance).toBe('uploads/coi-1.pdf');
      expect(r2.rows[0].business_registration).toBe('uploads/id-1.png');
    });

    test('supports JOIN, LEFT JOIN, scalar subquery quote_count, ROUND(AVG(rating), 2), multi-key ORDER BY, JSONB, ILIKE & DATE()', async () => {
      const ho = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Jane Homeowner', 'jane@denton.test', 'h', 'homeowner']
        )
      ).rows[0];
      const uA = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Pro Alpha', 'alpha@dfw.test', 'h', 'pro']
        )
      ).rows[0];
      const uB = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Pro Beta', 'beta@dfw.test', 'h', 'pro']
        )
      ).rows[0];
      const uC = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Pro Gamma', 'gamma@dfw.test', 'h', 'pro']
        )
      ).rows[0];

      await inMemoryPg.query(
        `INSERT INTO pros (user_id, business_name, verified, rating, completed_jobs) VALUES ($1, $2, $3, $4, $5)`,
        [uA.id, 'Alpha Services', true, 4.5, 2]
      );
      await inMemoryPg.query(
        `INSERT INTO pros (user_id, business_name, verified, rating, completed_jobs) VALUES ($1, $2, $3, $4, $5)`,
        [uB.id, 'Beta Services', true, 4.5, 5]
      );
      await inMemoryPg.query(
        `INSERT INTO pros (user_id, business_name, verified, rating, completed_jobs) VALUES ($1, $2, $3, $4, $5)`,
        [uC.id, 'Gamma Unverified', false, 5.0, 20]
      );

      // Multi-key ORDER BY merit ranking: verified DESC, rating DESC, completed_jobs DESC, created_at ASC
      const ranked = await inMemoryPg.query(
        `SELECT p.user_id, p.business_name, COUNT(r.id)::int AS review_count
         FROM pros p
         JOIN users u ON p.user_id = u.id
         LEFT JOIN reviews r ON r.reviewee_id = p.user_id
         GROUP BY p.user_id, p.business_name, p.verified, p.rating, p.completed_jobs, p.created_at
         ORDER BY p.verified DESC, p.rating DESC, p.completed_jobs DESC, p.created_at ASC`
      );
      expect(ranked.rows.map((r) => r.business_name)).toEqual([
        'Beta Services',
        'Alpha Services',
        'Gamma Unverified',
      ]);
      expect(ranked.rows[0].review_count).toBe(0);

      // JSONB object & JSON string handling + scalar subquery quote_count + ILIKE + DATE()
      const svc = (await inMemoryPg.query(`SELECT id FROM services WHERE name ILIKE $1`, ['%pressure%'])).rows[0];
      const job1 = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title, budget, location)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [ho.id, svc.id, 'Driveway Wash', 250, JSON.stringify({ city: 'Denton', zip: '76201' })]
        )
      ).rows[0];
      expect(job1.location).toEqual({ city: 'Denton', zip: '76201' });

      const job2 = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title, budget, location)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [ho.id, svc.id, 'Patio Wash', 180, { city: 'Lewisville', zip: '75067' }]
        )
      ).rows[0];

      await inMemoryPg.query(
        `INSERT INTO quotes (job_id, pro_id, amount, description) VALUES ($1, $2, $3, $4)`,
        [job1.id, uA.id, 220, 'Alpha bid']
      );
      await inMemoryPg.query(
        `INSERT INTO quotes (job_id, pro_id, amount, description) VALUES ($1, $2, $3, $4)`,
        [job1.id, uB.id, 210, 'Beta bid']
      );

      const today = new Date().toISOString().slice(0, 10);
      const jobsRes = await inMemoryPg.query(
        `SELECT j.id, j.title, s.category,
                (SELECT COUNT(*)::int FROM quotes q WHERE q.job_id = j.id) AS quote_count
         FROM jobs j
         JOIN services s ON j.service_id = s.id
         WHERE s.category ILIKE $1 AND DATE(j.created_at) = $2
         ORDER BY j.created_at ASC
         FOR UPDATE`,
        ['%exterior%', today]
      );
      expect(jobsRes.rows).toHaveLength(2);
      expect(jobsRes.rows[0].quote_count).toBe(2);
      expect(jobsRes.rows[1].quote_count).toBe(0);

      // Reviews + ROUND(AVG(rating), 2) recalculation via UPDATE scalar subquery
      await inMemoryPg.query(
        `INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating, comment) VALUES ($1, $2, $3, $4, $5)`,
        [job1.id, ho.id, uA.id, 5, 'Spotless']
      );
      await inMemoryPg.query(
        `INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating, comment) VALUES ($1, $2, $3, $4, $5)`,
        [job2.id, ho.id, uA.id, 4, 'Very good']
      );
      const updatedPro = await inMemoryPg.query(
        `UPDATE pros
         SET rating = (SELECT ROUND(AVG(rating), 2) FROM reviews WHERE reviewee_id = $1),
             completed_jobs = completed_jobs + 1
         WHERE user_id = $1
         RETURNING rating, completed_jobs`,
        [uA.id]
      );
      expect(updatedPro.rows[0].rating).toBe(4.5);
      expect(updatedPro.rows[0].completed_jobs).toBe(3);

      // initializeDatabase DDL statements run cleanly as no-ops + idempotent service seed
      await expect(initializeDatabase()).resolves.toBeUndefined();
    });

    test('supports derived tables (FROM / LEFT JOIN including 0-row miss -> COALESCE 0) and non-recursive WITH CTEs (including chained CTEs)', async () => {
      const ho = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['CTE Homeowner', 'cte-ho@denton.test', 'h', 'homeowner']
        )
      ).rows[0];
      const pro1 = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['CTE Pro 1', 'cte-p1@dfw.test', 'h', 'pro']
        )
      ).rows[0];
      const pro2 = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['CTE Pro 2', 'cte-p2@dfw.test', 'h', 'pro']
        )
      ).rows[0];
      await inMemoryPg.query(
        `INSERT INTO pros (user_id, business_name, verified) VALUES ($1, $2, true), ($3, $4, true)`,
        [pro1.id, 'CTE Wash Co', pro2.id, 'CTE Drywall Co']
      );

      const svc = (await inMemoryPg.query(`SELECT id FROM services WHERE name = $1`, ['Pressure Washing'])).rows[0];
      const jobWithQuotes = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title, budget, location)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [ho.id, svc.id, 'Job With Quotes', 300, { city: 'Denton', zip: '76201' }]
        )
      ).rows[0];
      const jobNoQuotes = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title, budget, location)
           VALUES ($1, $2, $3, $4, $5) RETURNING *`,
          [ho.id, svc.id, 'Job Without Quotes', 150, { city: 'Corinth', zip: '76210' }]
        )
      ).rows[0];

      // 0-row derived table LEFT JOIN before any quotes exist must yield COALESCE 0
      const zeroQuotesRes = await inMemoryPg.query(
        `SELECT j.id, j.title, COALESCE(qc.cnt, 0)::int AS quote_count
         FROM jobs j
         LEFT JOIN (SELECT job_id, COUNT(*)::int AS cnt FROM quotes GROUP BY job_id) qc
           ON qc.job_id = j.id
         ORDER BY j.title ASC`
      );
      expect(zeroQuotesRes.rows).toHaveLength(2);
      expect(zeroQuotesRes.rows.map((r) => r.quote_count)).toEqual([0, 0]);

      // Add quotes only on jobWithQuotes
      await inMemoryPg.query(
        `INSERT INTO quotes (job_id, pro_id, amount, description)
         VALUES ($1, $2, 260, 'Bid 1'), ($1, $3, 280, 'Bid 2')`,
        [jobWithQuotes.id, pro1.id, pro2.id]
      );

      // Derived table in FROM
      const fromDerived = await inMemoryPg.query(
        `SELECT sub.job_id, sub.cnt
         FROM (SELECT job_id, COUNT(*)::int AS cnt FROM quotes GROUP BY job_id) sub`
      );
      expect(fromDerived.rows).toEqual([{ job_id: jobWithQuotes.id, cnt: 2 }]);

      // Derived table in LEFT JOIN with hit & miss
      const leftDerived = await inMemoryPg.query(
        `SELECT j.id, j.title, u.name AS homeowner_name, s.name AS service_name,
                COALESCE(qc.cnt, 0)::int AS quote_count
         FROM jobs j
         JOIN users u ON j.homeowner_id = u.id
         JOIN services s ON j.service_id = s.id
         LEFT JOIN (SELECT job_id, COUNT(*)::int AS cnt FROM quotes GROUP BY job_id) qc
           ON qc.job_id = j.id
         ORDER BY j.title ASC`
      );
      expect(leftDerived.rows).toEqual([
        expect.objectContaining({ id: jobWithQuotes.id, quote_count: 2, homeowner_name: 'CTE Homeowner' }),
        expect.objectContaining({ id: jobNoQuotes.id, quote_count: 0, service_name: 'Pressure Washing' }),
      ]);

      // Chained non-recursive WITH CTEs (review_stats -> enriched_pros) including 0-review pro
      await inMemoryPg.query(
        `INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating, comment)
         VALUES ($1, $2, $3, 5, 'Excellent'), ($4, $2, $3, 4, 'Solid')`,
        [jobWithQuotes.id, ho.id, pro1.id, jobNoQuotes.id]
      );

      const cteRes = await inMemoryPg.query(
        `WITH review_stats AS (
           SELECT reviewee_id, COUNT(*)::int AS review_count, ROUND(AVG(rating)::numeric, 2) AS avg_rating
           FROM reviews
           GROUP BY reviewee_id
         ),
         pro_summary AS (
           SELECT p.user_id, p.business_name,
                  COALESCE(rs.review_count, 0)::int AS review_count,
                  COALESCE(rs.avg_rating, 0) AS avg_rating
           FROM pros p
           LEFT JOIN review_stats rs ON rs.reviewee_id = p.user_id
         )
         SELECT user_id, business_name, review_count, avg_rating
         FROM pro_summary
         ORDER BY review_count DESC, business_name ASC`
      );
      expect(cteRes.rows).toEqual([
        { user_id: pro1.id, business_name: 'CTE Wash Co', review_count: 2, avg_rating: 4.5 },
        { user_id: pro2.id, business_name: 'CTE Drywall Co', review_count: 0, avg_rating: 0 },
      ]);

      // WITH RECURSIVE must reject cleanly
      await expect(
        inMemoryPg.query(`WITH RECURSIVE r AS (SELECT 1) SELECT * FROM r`)
      ).rejects.toThrow(/RECURSIVE/i);
    });

    test('supports FILTER (WHERE ...), timestamp [with|without] time zone casts, INTERVAL arithmetic, and RIGHT JOIN', async () => {
      const ho = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Clause HO', 'clause-ho@denton.test', 'h', 'homeowner']
        )
      ).rows[0];
      const pro1 = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Clause Pro 1', 'clause-p1@dfw.test', 'h', 'pro']
        )
      ).rows[0];
      const pro2 = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Clause Pro 2', 'clause-p2@dfw.test', 'h', 'pro']
        )
      ).rows[0];
      await inMemoryPg.query(
        `INSERT INTO pros (user_id, business_name, verified) VALUES ($1, 'Pro One', true), ($2, 'Pro Two', true)`,
        [pro1.id, pro2.id]
      );

      const svc = (await inMemoryPg.query(`SELECT id FROM services LIMIT 1`)).rows[0];
      const recentJob = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title, budget, location)
           VALUES ($1, $2, 'Recent Job', 250, $3) RETURNING *`,
          [ho.id, svc.id, { city: 'Denton', zip: '76201' }]
        )
      ).rows[0];
      const oldTs = new Date(Date.now() - 30 * 86400 * 1000).toISOString();
      const oldJob = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title, budget, location, created_at)
           VALUES ($1, $2, 'Old Job', 120, $3, $4) RETURNING *`,
          [ho.id, svc.id, { city: 'Denton', zip: '76201' }, oldTs]
        )
      ).rows[0];

      await inMemoryPg.query(
        `INSERT INTO quotes (job_id, pro_id, amount, description, status)
         VALUES ($1, $2, 200, 'Accepted bid', 'accepted'),
                ($1, $3, 240, 'Declined bid', 'declined')`,
        [recentJob.id, pro1.id, pro2.id]
      );

      // FILTER (WHERE ...) on aggregates
      const filterRes = await inMemoryPg.query(
        `SELECT j.id,
                COUNT(q.id)::int AS total_quotes,
                COUNT(q.id) FILTER (WHERE q.status = 'accepted')::int AS accepted_cnt,
                COALESCE(SUM(q.amount) FILTER (WHERE q.status = 'accepted'), 0) AS accepted_sum
         FROM jobs j
         LEFT JOIN quotes q ON q.job_id = j.id
         GROUP BY j.id
         ORDER BY total_quotes DESC`
      );
      expect(filterRes.rows).toEqual([
        { id: recentJob.id, total_quotes: 2, accepted_cnt: 1, accepted_sum: 200 },
        { id: oldJob.id, total_quotes: 0, accepted_cnt: 0, accepted_sum: 0 },
      ]);

      // timestamp [with|without] time zone casts via :: and CAST(...)
      const castRes = await inMemoryPg.query(
        `SELECT created_at::timestamp with time zone AS ts_tz,
                CAST(created_at AS timestamp without time zone) AS ts_plain
         FROM jobs
         WHERE id = $1`,
        [recentJob.id]
      );
      expect(castRes.rows).toHaveLength(1);
      expect(typeof castRes.rows[0].ts_tz).toBe('string');
      expect(Number.isNaN(Date.parse(castRes.rows[0].ts_tz))).toBe(false);
      expect(typeof castRes.rows[0].ts_plain).toBe('string');
      expect(Number.isNaN(Date.parse(castRes.rows[0].ts_plain))).toBe(false);

      // INTERVAL '...' arithmetic (NOW() - INTERVAL '7 days', unary -INTERVAL, Date param comparison)
      const recentOnly = await inMemoryPg.query(
        `SELECT id, title FROM jobs WHERE created_at >= NOW() - INTERVAL '7 days'`
      );
      expect(recentOnly.rows.map((r) => r.id)).toEqual([recentJob.id]);

      const unaryInterval = await inMemoryPg.query(
        `SELECT id FROM jobs WHERE created_at >= NOW() + (-INTERVAL '7 days')`
      );
      expect(unaryInterval.rows.map((r) => r.id)).toEqual([recentJob.id]);

      const dateParam = await inMemoryPg.query(
        `SELECT id FROM jobs WHERE created_at < $1`,
        [new Date(Date.now() - 10 * 86400 * 1000)]
      );
      expect(dateParam.rows.map((r) => r.id)).toEqual([oldJob.id]);

      // RIGHT JOIN emits unmatched right rows with null-filled left columns
      const rightRes = await inMemoryPg.query(
        `SELECT q.id AS quote_id, j.id AS job_id, j.title
         FROM quotes q
         RIGHT JOIN jobs j ON q.job_id = j.id
         ORDER BY j.title ASC`
      );
      expect(rightRes.rows).toHaveLength(3);
      const unmatched = rightRes.rows.filter((r) => r.job_id === oldJob.id);
      expect(unmatched).toHaveLength(1);
      expect(unmatched[0].quote_id).toBeNull();
      expect(unmatched[0].title).toBe('Old Job');
    });

    test('supports ON CONFLICT DO UPDATE ... WHERE ... and UPDATE ... FROM (SELECT ...) RETURNING p.*', async () => {
      const ho = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Upsert HO', 'upsert-ho@denton.test', 'h', 'homeowner']
        )
      ).rows[0];
      const proMatched = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Matched Pro', 'matched-pro@dfw.test', 'h', 'pro']
        )
      ).rows[0];
      const proUntouched = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Untouched Pro', 'untouched-pro@dfw.test', 'h', 'pro']
        )
      ).rows[0];

      await inMemoryPg.query(
        `INSERT INTO pros (user_id, business_name, verified, rating)
         VALUES ($1, 'Original Matched', false, 0), ($2, 'Original Untouched', true, 4.9)`,
        [proMatched.id, proUntouched.id]
      );

      // ON CONFLICT DO UPDATE ... WHERE matching -> updates and returns row
      const upsertMatch = await inMemoryPg.query(
        `INSERT INTO pros (user_id, business_name)
         VALUES ($1, 'Updated Matched')
         ON CONFLICT (user_id) DO UPDATE
           SET business_name = EXCLUDED.business_name
           WHERE pros.verified = false
         RETURNING user_id, business_name`,
        [proMatched.id]
      );
      expect(upsertMatch.rows).toEqual([{ user_id: proMatched.id, business_name: 'Updated Matched' }]);

      // ON CONFLICT DO UPDATE ... WHERE non-matching -> skips update & omits from RETURNING
      const upsertSkip = await inMemoryPg.query(
        `INSERT INTO pros (user_id, business_name)
         VALUES ($1, 'Should Not Overwrite')
         ON CONFLICT (user_id) DO UPDATE
           SET business_name = EXCLUDED.business_name
           WHERE pros.verified = false
         RETURNING user_id, business_name`,
        [proUntouched.id]
      );
      expect(upsertSkip.rows).toEqual([]);
      expect(upsertSkip.rowCount).toBe(0);
      const untouchedCheck = await inMemoryPg.query(`SELECT business_name FROM pros WHERE user_id = $1`, [proUntouched.id]);
      expect(untouchedCheck.rows[0].business_name).toBe('Original Untouched');

      // UPDATE pros p SET ... FROM (SELECT ...) sub WHERE ... RETURNING p.*
      const svc = (await inMemoryPg.query(`SELECT id FROM services LIMIT 1`)).rows[0];
      const job1 = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title) VALUES ($1, $2, 'Job A') RETURNING *`,
          [ho.id, svc.id]
        )
      ).rows[0];
      const job2 = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title) VALUES ($1, $2, 'Job B') RETURNING *`,
          [ho.id, svc.id]
        )
      ).rows[0];
      await inMemoryPg.query(
        `INSERT INTO reviews (job_id, reviewer_id, reviewee_id, rating)
         VALUES ($1, $2, $3, 5), ($4, $2, $3, 4)`,
        [job1.id, ho.id, proMatched.id, job2.id]
      );

      const updateFromRes = await inMemoryPg.query(
        `UPDATE pros p
         SET rating = sub.avg_r
         FROM (
           SELECT reviewee_id, ROUND(AVG(rating)::numeric, 2) AS avg_r
           FROM reviews
           GROUP BY reviewee_id
         ) sub
         WHERE p.user_id = sub.reviewee_id
         RETURNING p.*`
      );
      expect(updateFromRes.rowCount).toBe(1);
      expect(updateFromRes.rows).toHaveLength(1);
      expect(updateFromRes.rows[0].user_id).toBe(proMatched.id);
      expect(updateFromRes.rows[0].rating).toBe(4.5);

      // Untouched pro must retain original rating 4.9
      const afterPros = await inMemoryPg.query(`SELECT rating FROM pros WHERE user_id = $1`, [proUntouched.id]);
      expect(afterPros.rows[0].rating).toBe(4.9);
    });

    test('supports ANY($1::text[]) & ANY($1::uuid[]), positional GROUP BY 1 / ORDER BY 2 DESC, and query({ text, values })', async () => {
      const ho = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['Array HO', 'arr-ho@denton.test', 'h', 'homeowner']
        )
      ).rows[0];
      const svcs = (await inMemoryPg.query(`SELECT id, name FROM services ORDER BY name ASC`)).rows;
      const jOpen = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title, status) VALUES ($1, $2, 'Open Job', 'open') RETURNING *`,
          [ho.id, svcs[0].id]
        )
      ).rows[0];
      const jProg = (
        await inMemoryPg.query(
          `INSERT INTO jobs (homeowner_id, service_id, title, status) VALUES ($1, $2, 'In Progress Job', 'in_progress') RETURNING *`,
          [ho.id, svcs[1].id]
        )
      ).rows[0];
      await inMemoryPg.query(
        `INSERT INTO jobs (homeowner_id, service_id, title, status) VALUES ($1, $2, 'Cancelled Job', 'cancelled')`,
        [ho.id, svcs[2].id]
      );

      // ANY($1::text[])
      const byStatus = await inMemoryPg.query(
        `SELECT id, status FROM jobs WHERE status = ANY($1::text[]) ORDER BY title ASC`,
        [['open', 'in_progress']]
      );
      expect(byStatus.rows.map((r) => r.status).sort()).toEqual(['in_progress', 'open']);

      // ANY($1::uuid[])
      const byIds = await inMemoryPg.query(
        `SELECT id FROM jobs WHERE id = ANY($1::uuid[])`,
        [[jOpen.id, jProg.id]]
      );
      expect(byIds.rows.map((r) => r.id).sort()).toEqual([jOpen.id, jProg.id].sort());

      // Positional GROUP BY 1 ORDER BY 2 DESC, 1 ASC across 7 launch services -> 5 categories, Exterior Cleaning = 3 first
      const catCounts = await inMemoryPg.query(
        `SELECT category, COUNT(*)::int AS cnt
         FROM services
         GROUP BY 1
         ORDER BY 2 DESC, 1 ASC`
      );
      expect(catCounts.rows).toHaveLength(5);
      expect(catCounts.rows[0]).toEqual({ category: 'Exterior Cleaning', cnt: 3 });
      expect(catCounts.rows.slice(1)).toEqual([
        { category: 'Handyman & Hardware', cnt: 1 },
        { category: 'Hauling & Cleanup', cnt: 1 },
        { category: 'Interior Repair', cnt: 1 },
        { category: 'Lawn & Yard', cnt: 1 },
      ]);

      // query({ text, values }) object config — top-level & transactional client
      const objTop = await inMemoryPg.query({
        text: 'SELECT id, name FROM users WHERE id = $1',
        values: [ho.id],
      });
      expect(objTop.rows).toEqual([{ id: ho.id, name: 'Array HO' }]);

      const client = await inMemoryPg.connect();
      try {
        await client.query({ text: 'BEGIN' });
        const objTx = await client.query({
          text: 'SELECT title FROM jobs WHERE id = $1',
          values: [jOpen.id],
        });
        expect(objTx.rows).toEqual([{ title: 'Open Job' }]);
        await client.query({ text: 'COMMIT' });
      } finally {
        client.release();
      }
    });

    test('strictly rejects malformed trailing SQL via parser.eof() BEFORE executing any mutation', async () => {
      const ho = (
        await inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role) VALUES ($1, $2, $3, $4) RETURNING *`,
          ['EOF Guard User', 'eof-guard@denton.test', 'h', 'homeowner']
        )
      ).rows[0];

      // 1. SELECT with trailing garbage
      await expect(
        inMemoryPg.query(`SELECT id FROM users WHERE id = $1 TRAILING_GARBAGE`, [ho.id])
      ).rejects.toThrow(/trailing SQL token/i);

      // 2. SELECT * with trailing garbage (star must never swallow alias)
      await expect(
        inMemoryPg.query(`SELECT * GARBAGE`)
      ).rejects.toThrow(/trailing SQL token/i);

      await expect(
        inMemoryPg.query(`SELECT * FROM users WHERE true GARBAGE`)
      ).rejects.toThrow(/trailing SQL token/i);

      // 3. UPDATE with unsupported trailing clause must throw BEFORE mutating any rows
      await expect(
        inMemoryPg.query(`UPDATE users SET name = 'CORRUPTED' UNSUPPORTED_CLAUSE`)
      ).rejects.toThrow(/trailing SQL token/i);

      const afterBadUpdate = await inMemoryPg.query(`SELECT name FROM users WHERE id = $1`, [ho.id]);
      expect(afterBadUpdate.rows[0].name).toBe('EOF Guard User');

      // 4. INSERT ... RETURNING * GARBAGE must throw BEFORE inserting any row
      const countBefore = (await inMemoryPg.query(`SELECT COUNT(*)::int AS cnt FROM users`)).rows[0].cnt;
      await expect(
        inMemoryPg.query(
          `INSERT INTO users (name, email, password_hash, role)
           VALUES ('Bad Insert', 'bad-insert@denton.test', 'h', 'homeowner')
           RETURNING * GARBAGE`
        )
      ).rejects.toThrow(/trailing SQL token/i);

      const countAfter = (await inMemoryPg.query(`SELECT COUNT(*)::int AS cnt FROM users`)).rows[0].cnt;
      expect(countAfter).toBe(countBefore);
    });
  });

  describe('2. Baseline Express server HTTP smoke checks (passing on 7be4c25)', () => {
    test('GET /health returns 200 OK with ISO timestamp', async () => {
      const res = await harness.api().get('/health');
      expect(res.status).toBe(200);
      expect(res.body.status).toBe('OK');
      expect(typeof res.body.timestamp).toBe('string');
    });

    test('GET /api/services and legacy GET /services both return all 7 launch services', async () => {
      const canonical = await harness.api().get('/api/services');
      expect(canonical.status).toBe(200);
      expect(canonical.body.success).toBe(true);
      expect(canonical.body.count).toBe(7);
      expect(canonical.body.data).toHaveLength(7);

      const legacy = await harness.api().get('/services');
      expect(legacy.status).toBe(200);
      expect(legacy.body.count).toBe(7);
      expect(legacy.body.data.map((s) => s.name).sort()).toEqual(
        canonical.body.data.map((s) => s.name).sort()
      );
    });

    test('POST /api/auth/register, POST /api/auth/login, GET /api/auth/profile, and legacy GET /auth/profile work end-to-end', async () => {
      const reg = await harness.registerUser({
        name: 'Denton Homeowner',
        email: 'selfcheck@denton.test',
        password: 'Password123!',
        role: 'homeowner',
      });
      expect(reg.status).toBe(201);
      expect(reg.body.token).toBeTruthy();
      expect(reg.body.user.email).toBe('selfcheck@denton.test');
      expect(reg.body.user.role).toBe('homeowner');

      const login = await harness.loginUser({
        email: 'selfcheck@denton.test',
        password: 'Password123!',
      });
      expect(login.status).toBe(200);
      expect(login.body.token).toBeTruthy();
      expect(login.body.user.id).toBe(reg.body.user.id);

      const profile = await harness
        .api()
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${login.body.token}`);
      expect(profile.status).toBe(200);
      expect(profile.body.user.email).toBe('selfcheck@denton.test');
      expect(profile.body.user.password_hash).toBeUndefined();

      const legacyProfile = await harness
        .api()
        .get('/auth/profile')
        .set('Authorization', `Bearer ${login.body.token}`);
      expect(legacyProfile.status).toBe(200);
      expect(legacyProfile.body.user.id).toBe(reg.body.user.id);
    });
  });

  describe('3. Static product invariants', () => {
    test('backend/db/init.js contains ZERO DROP TABLE statements and defines all 7 canonical LAUNCH_SERVICES', () => {
      const initPath = path.resolve(__dirname, '../../db/init.js');
      const source = fs.readFileSync(initPath, 'utf8');
      expect(source).not.toMatch(/DROP\s+TABLE/i);

      expect(Array.isArray(LAUNCH_SERVICES)).toBe(true);
      expect(LAUNCH_SERVICES).toHaveLength(7);
      const names = LAUNCH_SERVICES.map((s) => s.name);
      expect(names).toEqual([
        'Pressure Washing',
        'Window Cleaning',
        'Junk Removal',
        'Drywall Patch & Repair',
        'Knob & Lock Install/Replace',
        'Tree & Bush Trimming',
        'Gutter Cleaning',
      ]);
    });
  });
});
