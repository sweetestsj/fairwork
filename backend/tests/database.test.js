// Mock the database connection for testing purposes
jest.mock('../config/database', () => ({
  query: jest.fn(),
  connect: jest.fn()
}));

const { query } = require('../config/database');
const { initializeDatabase, LAUNCH_SERVICES } = require('../db/init');

describe('Database Connection & Schema Init', () => {
  beforeEach(() => {
    query.mockReset();
  });

  it('should be able to query the database', async () => {
    query.mockResolvedValueOnce({
      rows: [{ test: 1 }]
    });

    const result = await query('SELECT 1 as test');
    expect(result.rows[0].test).toBe(1);
    expect(query).toHaveBeenCalledWith('SELECT 1 as test');
  });

  it('should export connect() delegating to pool.connect() from config/database.js', async () => {
    const fakeClient = { query: jest.fn(), release: jest.fn() };
    const mockPoolConnect = jest.fn().mockResolvedValue(fakeClient);
    const mockPoolQuery = jest.fn().mockResolvedValue({ rows: [] });

    let actualDb;
    jest.isolateModules(() => {
      jest.doMock('pg', () => ({
        Pool: jest.fn(() => ({
          query: mockPoolQuery,
          connect: mockPoolConnect
        }))
      }));

      actualDb = jest.requireActual('../config/database');
    });

    expect(typeof actualDb.query).toBe('function');
    expect(typeof actualDb.connect).toBe('function');
    expect(actualDb.pool).toBeDefined();

    const client = await actualDb.connect();
    expect(mockPoolConnect).toHaveBeenCalledTimes(1);
    expect(client).toBe(fakeClient);
  });

  it('should initialize schema idempotently without DROP TABLE, ensure quotes.status exists, and seed 7 launch services', async () => {
    query.mockResolvedValue({ rows: [] });

    await initializeDatabase();

    const executedSql = query.mock.calls.map(([sql]) => sql);

    // Must never drop tables on startup
    expect(executedSql.some((sql) => /DROP TABLE/i.test(sql))).toBe(false);

    // Must create users with name and jobs with budget + homeowner_id -> users(id)
    expect(executedSql.some((sql) => /CREATE TABLE IF NOT EXISTS users/i.test(sql) && /\bname\b/i.test(sql))).toBe(true);
    expect(executedSql.some((sql) => /ALTER TABLE users ADD COLUMN IF NOT EXISTS name/i.test(sql))).toBe(true);
    expect(
      executedSql.some(
        (sql) =>
          /CREATE TABLE IF NOT EXISTS jobs/i.test(sql) &&
          /homeowner_id\s+UUID\s+REFERENCES\s+users\(id\)/i.test(sql) &&
          /\bbudget\b/i.test(sql)
      )
    ).toBe(true);
    expect(executedSql.some((sql) => /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS budget/i.test(sql))).toBe(true);

    // Must ensure quotes.status column exists idempotently
    expect(
      executedSql.some((sql) =>
        /ALTER TABLE quotes ADD COLUMN IF NOT EXISTS status VARCHAR\(20\) DEFAULT 'active'/i.test(sql)
      )
    ).toBe(true);

    // Must add the 9 M4.1 jobs assignment & settlement columns AFTER CREATE TABLE quotes
    const quotesTableIdx = executedSql.findIndex((sql) => /CREATE TABLE IF NOT EXISTS quotes/i.test(sql));
    expect(quotesTableIdx).toBeGreaterThan(-1);

    const expectedJobColumnPatterns = [
      /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS accepted_quote_id UUID REFERENCES quotes\(id\)/i,
      /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS assigned_pro_id UUID REFERENCES pros\(user_id\)/i,
      /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS completed_at TIMESTAMP/i,
      /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS paid_at TIMESTAMP/i,
      /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS agreed_amount_cents INTEGER/i,
      /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS platform_fee_cents INTEGER/i,
      /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS tip_cents INTEGER DEFAULT 0/i,
      /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS pro_payout_cents INTEGER/i,
      /ALTER TABLE jobs ADD COLUMN IF NOT EXISTS total_charged_cents INTEGER/i
    ];

    for (const pattern of expectedJobColumnPatterns) {
      const idx = executedSql.findIndex((sql) => pattern.test(sql));
      expect(idx).toBeGreaterThan(quotesTableIdx);
    }

    // Must add idempotent unique constraint on reviews(job_id) AFTER CREATE TABLE reviews
    const reviewsTableIdx = executedSql.findIndex((sql) => /CREATE TABLE IF NOT EXISTS reviews/i.test(sql));
    expect(reviewsTableIdx).toBeGreaterThan(-1);
    const reviewsUniqueIdx = executedSql.findIndex(
      (sql) =>
        /reviews_job_id_unique/i.test(sql) &&
        /ADD CONSTRAINT reviews_job_id_unique UNIQUE \(job_id\)/i.test(sql)
    );
    expect(reviewsUniqueIdx).toBeGreaterThan(reviewsTableIdx);

    // Must idempotently seed all 7 launch services
    const seedCalls = query.mock.calls.filter(([sql]) =>
      /INSERT INTO services/i.test(sql) && /ON CONFLICT \(name\) DO NOTHING/i.test(sql)
    );
    expect(LAUNCH_SERVICES).toHaveLength(7);
    expect(seedCalls).toHaveLength(7);
  });
});