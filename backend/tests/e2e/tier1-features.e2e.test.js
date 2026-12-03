'use strict';

process.env.NODE_ENV = 'test';

jest.mock('../../config/database', () => require('./helpers/inMemoryPg'));
const inMemoryPg = require('./helpers/inMemoryPg');

const app = require('../../server');
const {
  createE2EHarness,
  mintAdminToken,
  SAMPLE_PDF_BUFFER,
  SAMPLE_PNG_BUFFER,
  SAMPLE_JPEG_BUFFER,
} = require('./helpers/e2eClient');

jest.setTimeout(15000);

describe('Tier 1 — Feature Coverage E2E (Groups G1–G6)', () => {
  let harness;
  let services;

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
    const svcRes = await harness.getServices();
    services = svcRes.body.data || [];
  });

  afterEach(() => {
    harness.cleanupUploads();
  });

  function serviceByName(name) {
    return services.find((s) => s.name === name) || services[0];
  }

  // ==========================================================================
  // G1: Auth & Launch Services (6 tests)
  // ==========================================================================
  describe('G1: Auth & Denton County Launch Services', () => {
    test('G1.1 registers a homeowner and returns 201 with JWT and sanitized user object', async () => {
      const res = await harness.registerUser({
        name: 'Sarah Jenkins',
        email: 'sarah.jenkins@denton.test',
        password: 'Password123!',
        role: 'homeowner',
      });

      expect(res.status).toBe(201);
      expect(typeof res.body.token).toBe('string');
      expect(res.body.user).toMatchObject({
        name: 'Sarah Jenkins',
        email: 'sarah.jenkins@denton.test',
        role: 'homeowner',
      });
      expect(res.body.user.id).toBeTruthy();
      expect(res.body.user.password_hash).toBeUndefined();
    });

    test('G1.2 registers a DFW Pro and returns 201 with role "pro"', async () => {
      const res = await harness.registerUser({
        name: 'Carlos Ramirez',
        email: 'carlos@dfwpro.test',
        password: 'Password123!',
        role: 'pro',
      });

      expect(res.status).toBe(201);
      expect(res.body.user.role).toBe('pro');
      expect(res.body.token).toBeTruthy();
    });

    test('G1.3 logs in an existing user via POST /api/auth/login and issues a valid JWT', async () => {
      await harness.registerUser({
        name: 'Marcus Cole',
        email: 'marcus@denton.test',
        password: 'Password123!',
        role: 'homeowner',
      });

      const login = await harness.loginUser({
        email: 'marcus@denton.test',
        password: 'Password123!',
      });

      expect(login.status).toBe(200);
      expect(login.body.token).toBeTruthy();
      expect(login.body.user).toMatchObject({
        name: 'Marcus Cole',
        email: 'marcus@denton.test',
        role: 'homeowner',
      });
    });

    test('G1.4 GET /api/auth/profile returns fresh authenticated user profile without password_hash', async () => {
      const reg = await harness.registerUser({
        name: 'Hannah Park',
        email: 'hannah@denton.test',
        password: 'Password123!',
        role: 'homeowner',
      });

      const res = await harness
        .api()
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${reg.body.token}`);

      expect(res.status).toBe(200);
      expect(res.body.user).toMatchObject({
        id: reg.body.user.id,
        name: 'Hannah Park',
        email: 'hannah@denton.test',
        role: 'homeowner',
      });
      expect(res.body.user.password_hash).toBeUndefined();
    });

    test('G1.5 PUT /api/auth/profile updates name & email and returns a refreshed working JWT', async () => {
      const reg = await harness.registerUser({
        name: 'Old Name',
        email: 'old@denton.test',
        password: 'Password123!',
        role: 'homeowner',
      });

      const upd = await harness
        .api()
        .put('/api/auth/profile')
        .set('Authorization', `Bearer ${reg.body.token}`)
        .send({ name: 'New Name', email: 'new@denton.test' });

      expect(upd.status).toBe(200);
      expect(upd.body.user).toMatchObject({
        id: reg.body.user.id,
        name: 'New Name',
        email: 'new@denton.test',
      });
      expect(upd.body.token).toBeTruthy();

      // Refreshed token retrieves updated profile
      const prof = await harness
        .api()
        .get('/api/auth/profile')
        .set('Authorization', `Bearer ${upd.body.token}`);
      expect(prof.status).toBe(200);
      expect(prof.body.user.email).toBe('new@denton.test');
      expect(prof.body.user.name).toBe('New Name');
    });

    test('G1.6 GET /api/services returns all 7 launch services, supports ?category= filter, and matches legacy /services', async () => {
      const all = await harness.api().get('/api/services');
      expect(all.status).toBe(200);
      expect(all.body.success).toBe(true);
      expect(all.body.count).toBe(7);
      expect(all.body.data.map((s) => s.name).sort()).toEqual([
        'Drywall Patch & Repair',
        'Gutter Cleaning',
        'Junk Removal',
        'Knob & Lock Install/Replace',
        'Pressure Washing',
        'Tree & Bush Trimming',
        'Window Cleaning',
      ]);

      const ext = await harness.api().get('/api/services').query({ category: 'Exterior Cleaning' });
      expect(ext.status).toBe(200);
      expect(ext.body.count).toBe(3);
      expect(ext.body.data.map((s) => s.name).sort()).toEqual([
        'Gutter Cleaning',
        'Pressure Washing',
        'Window Cleaning',
      ]);

      const legacy = await harness.api().get('/services');
      expect(legacy.status).toBe(200);
      expect(legacy.body.count).toBe(7);
    });
  });

  // ==========================================================================
  // G2: Jobs CRUD & Denton County JSONB Location (6 tests)
  // ==========================================================================
  describe('G2: Jobs CRUD & Denton County Location', () => {
    test('G2.1 POST /api/jobs creates an open job with Denton County JSONB location and JWT homeowner_id', async () => {
      const ho = await harness.registerUser({
        name: 'Emily Carter',
        email: 'emily@denton.test',
        role: 'homeowner',
      });
      const svc = serviceByName('Pressure Washing');

      const res = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Pressure wash 2-car driveway & front walkway',
        description: 'Oil stains near garage door and mossy sidewalk.',
        budget: 250,
        location: { city: 'Denton', zip: '76201' },
      });

      expect(res.status).toBe(201);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        title: 'Pressure wash 2-car driveway & front walkway',
        homeowner_id: ho.body.user.id,
        service_id: svc.id,
        status: 'open',
        location: { city: 'Denton', zip: '76201' },
      });
      expect(Number(res.body.data.budget)).toBe(250);
    });

    test('G2.2 GET /api/jobs defaults to open jobs and supports category, minPrice, and maxPrice filters', async () => {
      const ho = await harness.registerUser({
        name: 'David Morales',
        email: 'david@denton.test',
        role: 'homeowner',
      });
      const pw = serviceByName('Pressure Washing');
      const jr = serviceByName('Junk Removal');

      const j1 = await harness.createJob(ho.body.token, {
        service_id: pw.id,
        title: 'Driveway wash',
        description: 'Concrete cleaning',
        budget: 180,
        location: { city: 'Denton', zip: '76201' },
      });
      expect(j1.status).toBe(201);

      const j2 = await harness.createJob(ho.body.token, {
        service_id: jr.id,
        title: 'Garage junk haul',
        description: 'Old couch and boxes',
        budget: 400,
        location: { city: 'Lewisville', zip: '75067' },
      });
      expect(j2.status).toBe(201);

      const listAllOpen = await harness.api().get('/api/jobs');
      expect(listAllOpen.status).toBe(200);
      expect(listAllOpen.body.success).toBe(true);
      expect(listAllOpen.body.count).toBe(2);

      const byCat = await harness.api().get('/api/jobs').query({ category: 'Exterior Cleaning' });
      expect(byCat.status).toBe(200);
      expect(byCat.body.count).toBe(1);
      expect(byCat.body.data[0].title).toBe('Driveway wash');

      const byPrice = await harness.api().get('/api/jobs').query({ minPrice: 300, maxPrice: 500 });
      expect(byPrice.status).toBe(200);
      expect(byPrice.body.count).toBe(1);
      expect(byPrice.body.data[0].title).toBe('Garage junk haul');
    });

    test('G2.3 GET /api/jobs?homeownerId=... defaults to all statuses while status=all exposes all jobs', async () => {
      const ho = await harness.registerUser({
        name: 'Rachel Lin',
        email: 'rachel@denton.test',
        role: 'homeowner',
      });
      const svc = serviceByName('Gutter Cleaning');

      const jOpen = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Open gutter clean',
        description: 'Two story house',
        budget: 175,
        location: { city: 'Flower Mound', zip: '75028' },
      });
      const jCancel = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Cancelled gutter clean',
        description: 'Decided to postpone',
        budget: 150,
        location: { city: 'Flower Mound', zip: '75028' },
      });
      expect(jOpen.status).toBe(201);
      expect(jCancel.status).toBe(201);
      const del = await harness
        .api()
        .delete(`/api/jobs/${jCancel.body.data.id}`)
        .set('Authorization', `Bearer ${ho.body.token}`);
      expect(del.status).toBe(200);

      // Default public listing returns only open
      const publicOpen = await harness.api().get('/api/jobs');
      expect(publicOpen.status).toBe(200);
      expect(publicOpen.body.count).toBe(1);
      expect(publicOpen.body.data[0].id).toBe(jOpen.body.data.id);

      // homeownerId query returns all statuses by default
      const mine = await harness.api().get('/api/jobs').query({ homeownerId: ho.body.user.id });
      expect(mine.status).toBe(200);
      expect(mine.body.count).toBe(2);
      expect(mine.body.data.map((j) => j.status).sort()).toEqual(['cancelled', 'open']);

      // status=all returns both
      const allStatuses = await harness.api().get('/api/jobs').query({ status: 'all' });
      expect(allStatuses.status).toBe(200);
      expect(allStatuses.body.count).toBe(2);
    });

    test('G2.4 GET /api/jobs/:id returns full job metadata across statuses including cancelled', async () => {
      const ho = await harness.registerUser({
        name: 'Owen Brooks',
        email: 'owen@denton.test',
        role: 'homeowner',
      });
      const svc = serviceByName('Window Cleaning');

      const created = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: '18 exterior windows',
        description: 'Include screens',
        budget: 220,
        location: { city: 'Corinth', zip: '76210' },
      });
      expect(created.status).toBe(201);
      const jobId = created.body.data.id;

      const getOpen = await harness.api().get(`/api/jobs/${jobId}`);
      expect(getOpen.status).toBe(200);
      expect(getOpen.body.success).toBe(true);
      expect(getOpen.body.data).toMatchObject({
        id: jobId,
        homeowner_id: ho.body.user.id,
        service_id: svc.id,
        service_name: 'Window Cleaning',
        category: 'Exterior Cleaning',
        location: { city: 'Corinth', zip: '76210' },
        status: 'open',
      });
      expect(Number(getOpen.body.data.quote_count)).toBe(0);

      await harness
        .api()
        .delete(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ho.body.token}`);

      const getCancelled = await harness.api().get(`/api/jobs/${jobId}`);
      expect(getCancelled.status).toBe(200);
      expect(getCancelled.body.data.status).toBe('cancelled');
    });

    test('G2.5 PUT /api/jobs/:id updates title, description, budget, and location for the owning homeowner', async () => {
      const ho = await harness.registerUser({
        name: 'Laura Kim',
        email: 'laura@denton.test',
        role: 'homeowner',
      });
      const svc = serviceByName('Drywall Patch & Repair');

      const created = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Hallway drywall hole',
        description: 'Small doorknob hole',
        budget: 140,
        location: { city: 'Denton', zip: '76201' },
      });
      expect(created.status).toBe(201);

      const updated = await harness
        .api()
        .put(`/api/jobs/${created.body.data.id}`)
        .set('Authorization', `Bearer ${ho.body.token}`)
        .send({
          title: 'Hallway & living room drywall patch',
          description: 'Two holes plus texture match',
          budget: 210,
          location: { city: 'Denton', zip: '76205' },
        });

      expect(updated.status).toBe(200);
      expect(updated.body.success).toBe(true);
      expect(updated.body.data.title).toBe('Hallway & living room drywall patch');
      expect(Number(updated.body.data.budget)).toBe(210);
      expect(updated.body.data.location).toEqual({ city: 'Denton', zip: '76205' });
    });

    test('G2.6 DELETE /api/jobs/:id soft-cancels an open job and returns cancelled status', async () => {
      const ho = await harness.registerUser({
        name: 'Nathan Reed',
        email: 'nathan@denton.test',
        role: 'homeowner',
      });
      const svc = serviceByName('Tree & Bush Trimming');

      const created = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Trim front yard live oak',
        description: 'Clear branches above roof',
        budget: 350,
        location: { city: 'Highland Village', zip: '75077' },
      });
      expect(created.status).toBe(201);

      const del = await harness
        .api()
        .delete(`/api/jobs/${created.body.data.id}`)
        .set('Authorization', `Bearer ${ho.body.token}`);

      expect(del.status).toBe(200);
      expect(del.body.success).toBe(true);
      expect(del.body.data).toBeDefined();
      expect(del.body.data.status).toBe('cancelled');

      const verify = await harness.api().get(`/api/jobs/${created.body.data.id}`);
      expect(verify.status).toBe(200);
      expect(verify.body.data.status).toBe('cancelled');
    });
  });

  // ==========================================================================
  // G3: Pro Profile & Verification (6 tests)
  // ==========================================================================
  describe('G3: Pro Profile & Credential Verification', () => {
    test('G3.1 PUT /api/pros/me creates a Pro profile with business_name and optional license_number omitted', async () => {
      const pro = await harness.registerUser({
        name: 'Jake Miller',
        email: 'jake@dfwpro.test',
        role: 'pro',
      });

      const res = await harness.upsertProProfile(pro.body.token, {
        business_name: 'Miller Lawn & Exterior',
      });

      expect(res.status).toBe(200);
      expect(res.body.profile).toMatchObject({
        user_id: pro.body.user.id,
        business_name: 'Miller Lawn & Exterior',
        verified: false,
      });
    });

    test('G3.2 PUT /api/pros/me updates license_number and GET /api/pros/me returns persisted profile', async () => {
      const pro = await harness.registerUser({
        name: 'Diane Foster',
        email: 'diane@dfwpro.test',
        role: 'pro',
      });

      await harness.upsertProProfile(pro.body.token, {
        business_name: 'Foster Hardware & Locks',
        license_number: 'TX-LOCK-8821',
      });

      const getRes = await harness
        .api()
        .get('/api/pros/me')
        .set('Authorization', `Bearer ${pro.body.token}`);

      expect(getRes.status).toBe(200);
      expect(getRes.body.profile).toMatchObject({
        user_id: pro.body.user.id,
        business_name: 'Foster Hardware & Locks',
        license_number: 'TX-LOCK-8821',
      });
    });

    test('G3.3 POST /api/pros/credentials uploads COI (PDF) and Business Registration (PNG) via multipart', async () => {
      const pro = await harness.registerUser({
        name: 'Victor Cruz',
        email: 'victor@dfwpro.test',
        role: 'pro',
      });
      await harness.upsertProProfile(pro.body.token, { business_name: 'Cruz Pressure Wash' });

      const upload = await harness.uploadProCredentials(pro.body.token, {
        coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'general-liability.pdf', contentType: 'application/pdf' },
        businessReg: { buffer: SAMPLE_PNG_BUFFER, filename: 'tx-dba.png', contentType: 'image/png' },
      });

      expect(upload.status).toBe(200);
      expect(upload.body.profile.certificate_of_insurance).toBeTruthy();
      expect(upload.body.profile.business_registration).toBeTruthy();
      expect(upload.body.profile.verified).toBe(false);
    });

    test('G3.4 GET /api/pros/me/verification returns verification status and uploaded document info', async () => {
      const pro = await harness.registerUser({
        name: 'Alicia Gomez',
        email: 'alicia@dfwpro.test',
        role: 'pro',
      });
      await harness.upsertProProfile(pro.body.token, { business_name: 'Gomez Window Shine' });
      await harness.uploadProCredentials(pro.body.token, {
        coi: { buffer: SAMPLE_JPEG_BUFFER, filename: 'coi.jpg', contentType: 'image/jpeg' },
      });

      const statusRes = await harness
        .api()
        .get('/api/pros/me/verification')
        .set('Authorization', `Bearer ${pro.body.token}`);

      expect(statusRes.status).toBe(200);
      expect(statusRes.body.profile).toMatchObject({
        user_id: pro.body.user.id,
        verified: false,
      });
      expect(statusRes.body.profile.certificate_of_insurance).toBeTruthy();
    });

    test('G3.5 PATCH /api/pros/:userId/verify allows admin to verify a Pro (verified: true)', async () => {
      const pro = await harness.registerUser({
        name: 'Sam Patel',
        email: 'sam@dfwpro.test',
        role: 'pro',
      });
      await harness.upsertProProfile(pro.body.token, { business_name: 'Patel Home Repair' });
      await harness.uploadProCredentials(pro.body.token, {
        coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'coi.pdf', contentType: 'application/pdf' },
      });

      const adminToken = mintAdminToken();
      const verifyRes = await harness.verifyPro(adminToken, pro.body.user.id, true);

      expect(verifyRes.status).toBe(200);
      expect(verifyRes.body.profile.verified).toBe(true);
    });

    test('G3.6 PATCH /api/pros/:userId/verify allows admin to revoke verification (verified: false)', async () => {
      const pro = await harness.createVerifiedPro({
        name: 'Trevor Grant',
        email: 'trevor@dfwpro.test',
        business_name: 'Grant Gutters',
      });

      const adminToken = mintAdminToken();
      const revokeRes = await harness.verifyPro(adminToken, pro.user.id, false);

      expect(revokeRes.status).toBe(200);
      expect(revokeRes.body.profile.verified).toBe(false);
    });
  });

  // ==========================================================================
  // G4: Free Pro Bidding, Quotes & Hire (5 tests)
  // ==========================================================================
  describe('G4: Free Pro Bidding, Quote Comparison & Atomic Hire', () => {
    test('G4.1 POST /api/jobs/:jobId/quotes lets a verified Pro submit a free ($0 lead fee) quote', async () => {
      const ho = await harness.registerUser({ name: 'HO 1', email: 'ho1-g4@denton.test', role: 'homeowner' });
      const pro = await harness.createVerifiedPro({ business_name: 'Denton Clean Crew' });
      const svc = serviceByName('Pressure Washing');

      const jobRes = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Clean patio pavers',
        description: 'Backyard patio',
        budget: 200,
        location: { city: 'Denton', zip: '76201' },
      });

      const quoteRes = await harness.submitQuote(pro.token, jobRes.body.data.id, {
        amount: 175,
        description: 'Includes eco-friendly degreaser and rinse. Available Friday.',
      });

      expect(quoteRes.status).toBe(201);
      expect(quoteRes.body.success).toBe(true);
      expect(quoteRes.body.data).toMatchObject({
        job_id: jobRes.body.data.id,
        pro_id: pro.user.id,
        status: 'active',
      });
      expect(Number(quoteRes.body.data.amount)).toBe(175);
    });

    test('G4.2 GET /api/jobs/:jobId/quotes returns all competing quotes with Pro merit metadata to the owning homeowner', async () => {
      const ho = await harness.registerUser({ name: 'HO 2', email: 'ho2-g4@denton.test', role: 'homeowner' });
      const pro1 = await harness.createVerifiedPro({ name: 'Pro One', business_name: 'North Texas Wash' });
      const pro2 = await harness.createVerifiedPro({ name: 'Pro Two', business_name: 'Lone Star Clean' });
      const svc = serviceByName('Pressure Washing');

      const jobRes = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Full driveway wash',
        description: 'Standard 2-car',
        budget: 240,
        location: { city: 'Denton', zip: '76201' },
      });
      const jobId = jobRes.body.data.id;

      await harness.submitQuote(pro1.token, jobId, { amount: 210, description: 'Pro 1 bid' });
      await harness.submitQuote(pro2.token, jobId, { amount: 195, description: 'Pro 2 bid' });

      const listRes = await harness
        .api()
        .get(`/api/jobs/${jobId}/quotes`)
        .set('Authorization', `Bearer ${ho.body.token}`);

      expect(listRes.status).toBe(200);
      expect(listRes.body.success).toBe(true);
      expect(listRes.body.count).toBe(2);
      expect(listRes.body.data).toHaveLength(2);
      const bizNames = listRes.body.data.map((q) => q.business_name).sort();
      expect(bizNames).toEqual(['Lone Star Clean', 'North Texas Wash']);
      for (const q of listRes.body.data) {
        expect(q.verified).toBe(true);
        expect(q.rating).toBeDefined();
        expect(q.completed_jobs).toBeDefined();
      }
    });

    test('G4.3 GET /api/jobs/:jobId/quotes lets a Pro see only their own submitted quote on the job', async () => {
      const ho = await harness.registerUser({ name: 'HO 3', email: 'ho3-g4@denton.test', role: 'homeowner' });
      const pro1 = await harness.createVerifiedPro({ business_name: 'Pro Alpha Co' });
      const pro2 = await harness.createVerifiedPro({ business_name: 'Pro Beta Co' });
      const svc = serviceByName('Junk Removal');

      const jobRes = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Haul old appliances',
        description: 'Washer and dryer',
        budget: 180,
        location: { city: 'Lewisville', zip: '75067' },
      });
      const jobId = jobRes.body.data.id;

      await harness.submitQuote(pro1.token, jobId, { amount: 160, description: 'Alpha haul' });
      await harness.submitQuote(pro2.token, jobId, { amount: 150, description: 'Beta haul' });

      const pro1View = await harness
        .api()
        .get(`/api/jobs/${jobId}/quotes`)
        .set('Authorization', `Bearer ${pro1.token}`);

      expect(pro1View.status).toBe(200);
      expect(pro1View.body.data).toHaveLength(1);
      expect(pro1View.body.data[0].pro_id).toBe(pro1.user.id);
    });

    test('G4.4 GET /api/quotes/mine returns the authenticated Pro submitted quotes with job summary', async () => {
      const ho = await harness.registerUser({ name: 'HO 4', email: 'ho4-g4@denton.test', role: 'homeowner' });
      const pro = await harness.createVerifiedPro({ business_name: 'DFW Drywall Techs' });
      const svc = serviceByName('Drywall Patch & Repair');

      const jobRes = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Fix ceiling patch',
        description: 'After plumbing access',
        budget: 260,
        location: { city: 'Denton', zip: '76209' },
      });

      await harness.submitQuote(pro.token, jobRes.body.data.id, {
        amount: 230,
        description: 'Tape, mud, texture, prime',
      });

      const mineRes = await harness
        .api()
        .get('/api/quotes/mine')
        .set('Authorization', `Bearer ${pro.token}`);

      expect(mineRes.status).toBe(200);
      expect(mineRes.body.success).toBe(true);
      expect(mineRes.body.count).toBe(1);
      expect(mineRes.body.data[0].job_id).toBe(jobRes.body.data.id);
      expect(Number(mineRes.body.data[0].amount)).toBe(230);
    });

    test('G4.5 POST /api/quotes/:quoteId/accept atomically hires chosen Pro, declines siblings, and moves job to in_progress', async () => {
      const ho = await harness.registerUser({ name: 'HO 5', email: 'ho5-g4@denton.test', role: 'homeowner' });
      const pro1 = await harness.createVerifiedPro({ business_name: 'Winner Tree Care' });
      const pro2 = await harness.createVerifiedPro({ business_name: 'Runner Up Tree Care' });
      const svc = serviceByName('Tree & Bush Trimming');

      const jobRes = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Trim backyard hedges',
        description: '12 photinia bushes',
        budget: 280,
        location: { city: 'Flower Mound', zip: '75028' },
      });
      const jobId = jobRes.body.data.id;

      const q1 = await harness.submitQuote(pro1.token, jobId, { amount: 250, description: 'Full haul-away included' });
      const q2 = await harness.submitQuote(pro2.token, jobId, { amount: 270, description: 'Next week availability' });

      const acceptRes = await harness.acceptQuote(ho.body.token, q1.body.data.id);
      expect(acceptRes.status).toBe(200);
      expect(acceptRes.body.success).toBe(true);
      expect(acceptRes.body.data).toMatchObject({
        job_id: jobId,
        quote_id: q1.body.data.id,
        pro_id: pro1.user.id,
        status: 'in_progress',
      });

      const jobCheck = await harness.api().get(`/api/jobs/${jobId}`);
      expect(jobCheck.status).toBe(200);
      expect(jobCheck.body.data.status).toBe('in_progress');

      const quotesCheck = await harness
        .api()
        .get(`/api/jobs/${jobId}/quotes`)
        .set('Authorization', `Bearer ${ho.body.token}`);
      const byId = Object.fromEntries(quotesCheck.body.data.map((q) => [q.id, q.status]));
      expect(byId[q1.body.data.id]).toBe('accepted');
      expect(byId[q2.body.data.id]).toBe('declined');
    });
  });

  // ==========================================================================
  // G5: Completion, 6% ($3 Min) Fee, 100% Tips & Verified Reviews (6 tests)
  // ==========================================================================
  describe('G5: Completion, 6% ($3 Min) Fee, 100% Pro Tips & Verified Reviews', () => {
    async function setupInProgressJob(quoteAmount) {
      const ho = await harness.registerUser({
        name: 'Settlement HO',
        email: `ho-g5-${Math.random().toString(36).slice(2, 8)}@denton.test`,
        role: 'homeowner',
      });
      const pro = await harness.createVerifiedPro({ business_name: 'FairWork Pro Co' });
      const svc = serviceByName('Pressure Washing');

      const jobRes = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Settlement test job',
        description: 'Complete work',
        budget: Math.max(quoteAmount, 50),
        location: { city: 'Denton', zip: '76201' },
      });
      const qRes = await harness.submitQuote(pro.token, jobRes.body.data.id, {
        amount: quoteAmount,
        description: 'Ready to complete',
      });
      const acc = await harness.acceptQuote(ho.body.token, qRes.body.data.id);
      expect(acc.status).toBe(200);

      return { ho, pro, jobId: jobRes.body.data.id, quoteId: qRes.body.data.id };
    }

    test('G5.1 POST /api/jobs/:id/complete applies exact 6% fee on $200 job, stamps paid_at, and increments completed_jobs', async () => {
      const { ho, pro, jobId } = await setupInProgressJob(200);

      const res = await harness.completeJob(ho.body.token, jobId, {});
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.settlement).toMatchObject({
        agreed_amount_cents: 20000,
        platform_fee_cents: 1200,
        tip_cents: 0,
        pro_payout_cents: 18800,
        total_charged_cents: 20000,
      });
      expect(res.body.settlement.paid_at).toBeTruthy();
      expect(res.body.data.status).toBe('completed');
      expect(res.body.data.completed_at).toBeTruthy();

      const proProfile = await harness
        .api()
        .get('/api/pros/me')
        .set('Authorization', `Bearer ${pro.token}`);
      expect(Number(proProfile.body.profile.completed_jobs)).toBe(1);
    });

    test('G5.2 POST /api/jobs/:id/complete enforces $3.00 (300c) minimum platform fee on a $40 job', async () => {
      const { ho, jobId } = await setupInProgressJob(40);

      const res = await harness.completeJob(ho.body.token, jobId, {});
      expect(res.status).toBe(200);
      expect(res.body.settlement).toMatchObject({
        agreed_amount_cents: 4000,
        platform_fee_cents: 300,
        tip_cents: 0,
        pro_payout_cents: 3700,
        total_charged_cents: 4000,
      });
    });

    test('G5.3 POST /api/jobs/:id/complete passes 100% of tip_cents directly to Pro with 0% fee on tip', async () => {
      const { ho, jobId } = await setupInProgressJob(150);

      const res = await harness.completeJob(ho.body.token, jobId, { tip_cents: 2000 });
      expect(res.status).toBe(200);
      expect(res.body.settlement).toMatchObject({
        agreed_amount_cents: 15000,
        platform_fee_cents: 900, // 6% of 15000 ONLY, 0% on 2000 tip
        tip_cents: 2000,
        pro_payout_cents: 16100, // (15000 - 900) + 2000
        total_charged_cents: 17000, // 15000 + 2000
      });
    });

    test('G5.4 POST /api/jobs/:id/complete accepts dollar tip_amount and yields exact integer cents', async () => {
      const { ho, jobId } = await setupInProgressJob(100);

      const res = await harness.completeJob(ho.body.token, jobId, { tip_amount: 12.5 });
      expect(res.status).toBe(200);
      expect(res.body.settlement).toMatchObject({
        agreed_amount_cents: 10000,
        platform_fee_cents: 600,
        tip_cents: 1250,
        pro_payout_cents: 10650,
        total_charged_cents: 11250,
      });
    });

    test('G5.5 POST /api/jobs/:jobId/reviews creates a verified 1-5 star review and updates pros.rating', async () => {
      const { ho, pro, jobId } = await setupInProgressJob(120);
      const comp = await harness.completeJob(ho.body.token, jobId, { tip_cents: 1000 });
      expect(comp.status).toBe(200);

      const rev = await harness.submitReview(ho.body.token, jobId, {
        rating: 5,
        comment: 'Punctual, thorough, and fair price!',
      });

      expect(rev.status).toBe(201);
      expect(rev.body.success).toBe(true);
      expect(rev.body.data).toMatchObject({
        job_id: jobId,
        rating: 5,
        comment: 'Punctual, thorough, and fair price!',
      });
      expect(Number(rev.body.pro_metrics.rating)).toBe(5);
      expect(Number(rev.body.pro_metrics.completed_jobs)).toBe(1);
      expect(Number(rev.body.pro_metrics.review_count)).toBe(1);

      const proCheck = await harness.api().get(`/api/pros/${pro.user.id}`);
      expect(proCheck.status).toBe(200);
      expect(Number(proCheck.body.data.rating)).toBe(5);
    });

    test('G5.6 GET /api/pros/:proId/reviews publicly returns verified reviews with job/service/reviewer context & average_rating', async () => {
      const { ho, pro, jobId } = await setupInProgressJob(120);
      await harness.completeJob(ho.body.token, jobId, {});
      await harness.submitReview(ho.body.token, jobId, { rating: 4, comment: 'Solid job' });

      const pubReviews = await harness.api().get(`/api/pros/${pro.user.id}/reviews`);
      expect(pubReviews.status).toBe(200);
      expect(pubReviews.body.success).toBe(true);
      expect(pubReviews.body.count).toBe(1);
      expect(Number(pubReviews.body.average_rating)).toBe(4);
      expect(pubReviews.body.data[0]).toMatchObject({
        job_id: jobId,
        job_title: 'Settlement test job',
        service_name: 'Pressure Washing',
        reviewer_name: 'Settlement HO',
        rating: 4,
        comment: 'Solid job',
      });
    });
  });

  // ==========================================================================
  // G6: Merit-Ranked Pro Directory & Public Profile (5 tests)
  // ==========================================================================
  describe('G6: Merit-Ranked Pro Directory & Public Pro Profile', () => {
    async function completeAndReviewJob(ho, pro, serviceName, amount, rating) {
      const svc = serviceByName(serviceName);
      const job = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: `${serviceName} job`,
        description: 'Merit test job',
        budget: amount,
        location: { city: 'Denton', zip: '76201' },
      });
      const q = await harness.submitQuote(pro.token, job.body.data.id, {
        amount,
        description: 'Merit bid',
      });
      await harness.acceptQuote(ho.body.token, q.body.data.id);
      await harness.completeJob(ho.body.token, job.body.data.id, {});
      if (rating !== null) {
        await harness.submitReview(ho.body.token, job.body.data.id, {
          rating,
          comment: `Rated ${rating}`,
        });
      }
    }

    test('G6.1 GET /api/pros returns public Pros strictly ordered by verified DESC, rating DESC, completed_jobs DESC, created_at ASC', async () => {
      const ho = await harness.registerUser({ name: 'HO Dir', email: 'hodir@denton.test', role: 'homeowner' });
      const proLow = await harness.createVerifiedPro({ business_name: 'Low Rated Verified' });
      const proTop = await harness.createVerifiedPro({ business_name: 'Top Rated Verified' });
      const unverified = await harness.registerUser({ name: 'Unv Pro', email: 'unv@dfw.test', role: 'pro' });
      await harness.upsertProProfile(unverified.body.token, { business_name: 'Unverified Newcomer' });

      await completeAndReviewJob(ho, proLow, 'Pressure Washing', 100, 3);
      await completeAndReviewJob(ho, proTop, 'Pressure Washing', 100, 5);

      const res = await harness.api().get('/api/pros');
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.count).toBe(3);
      expect(res.body.data.map((p) => p.business_name)).toEqual([
        'Top Rated Verified',
        'Low Rated Verified',
        'Unverified Newcomer',
      ]);
    });

    test('G6.2 GET /api/pros?verified=true returns only COI-verified Pros', async () => {
      await harness.createVerifiedPro({ business_name: 'Verified Pro LLC' });
      const unv = await harness.registerUser({ name: 'Pending Pro', email: 'pending@dfw.test', role: 'pro' });
      await harness.upsertProProfile(unv.body.token, { business_name: 'Pending Pro LLC' });

      const res = await harness.api().get('/api/pros').query({ verified: 'true' });
      expect(res.status).toBe(200);
      expect(res.body.count).toBe(1);
      expect(res.body.data[0].business_name).toBe('Verified Pro LLC');
      expect(res.body.data[0].verified).toBe(true);
    });

    test('G6.3 GET /api/pros?q=... filters directory by business name or Pro name', async () => {
      await harness.createVerifiedPro({ name: 'Ray Delgado', business_name: 'Lone Star Gutters' });
      await harness.createVerifiedPro({ name: 'Chloe Vance', business_name: 'Denton Tree Pros' });

      const res = await harness.api().get('/api/pros').query({ q: 'gutter' });
      expect(res.status).toBe(200);
      expect(res.body.count).toBe(1);
      expect(res.body.data[0].business_name).toBe('Lone Star Gutters');
    });

    test('G6.4 GET /api/pros?category=... filters Pros with history in that service category', async () => {
      const ho = await harness.registerUser({ name: 'HO Cat', email: 'hocat@denton.test', role: 'homeowner' });
      const proWash = await harness.createVerifiedPro({ business_name: 'Exterior Wash Co' });
      const proLock = await harness.createVerifiedPro({ business_name: 'Hardware Lock Co' });

      await completeAndReviewJob(ho, proWash, 'Pressure Washing', 150, 5);
      await completeAndReviewJob(ho, proLock, 'Knob & Lock Install/Replace', 80, 5);

      const res = await harness.api().get('/api/pros').query({ category: 'Handyman & Hardware' });
      expect(res.status).toBe(200);
      expect(res.body.data.map((p) => p.business_name)).toContain('Hardware Lock Co');
      expect(res.body.data.map((p) => p.business_name)).not.toContain('Exterior Wash Co');
    });

    test('G6.5 GET /api/pros/:id returns public trust summary with review_count and omits private fields', async () => {
      const ho = await harness.registerUser({ name: 'HO Pub', email: 'hopub@denton.test', role: 'homeowner' });
      const pro = await harness.createVerifiedPro({
        name: 'Elena Soto',
        business_name: 'Soto Window Care',
        license_number: 'TX-WIN-441',
      });

      await completeAndReviewJob(ho, pro, 'Window Cleaning', 140, 5);

      const res = await harness.api().get(`/api/pros/${pro.user.id}`);
      expect(res.status).toBe(200);
      expect(res.body.success).toBe(true);
      expect(res.body.data).toMatchObject({
        user_id: pro.user.id,
        name: 'Elena Soto',
        business_name: 'Soto Window Care',
        license_number: 'TX-WIN-441',
        verified: true,
      });
      expect(Number(res.body.data.rating)).toBe(5);
      expect(Number(res.body.data.completed_jobs)).toBe(1);
      expect(Number(res.body.data.review_count)).toBe(1);
      expect(res.body.data.certificate_of_insurance).toBeUndefined();
      expect(res.body.data.business_registration).toBeUndefined();
      expect(res.body.data.password_hash).toBeUndefined();
    });
  });
});
