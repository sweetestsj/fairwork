'use strict';

process.env.NODE_ENV = 'test';

jest.mock('../../config/database', () => require('./helpers/inMemoryPg'));
const inMemoryPg = require('./helpers/inMemoryPg');

const app = require('../../server');
const {
  createE2EHarness,
  mintAdminToken,
  NON_EXISTENT_UUID,
  SAMPLE_PDF_BUFFER,
  SAMPLE_PNG_BUFFER,
} = require('./helpers/e2eClient');

jest.setTimeout(15000);

describe('Tier 2 — Boundary, Security & Corner Cases E2E (Groups G1–G6)', () => {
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

  async function setupInProgressJob(quoteAmount, opts = {}) {
    const suffix = Math.random().toString(36).slice(2, 8);
    const ho =
      opts.ho ||
      (await harness.registerUser({
        name: `HO ${suffix}`,
        email: `ho-b-${suffix}@denton.test`,
        role: 'homeowner',
      }));
    const pro =
      opts.pro ||
      (await harness.createVerifiedPro({
        name: `Pro ${suffix}`,
        business_name: `Pro Co ${suffix}`,
      }));
    const svc = serviceByName(opts.serviceName || 'Knob & Lock Install/Replace');

    const jobRes = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: `Boundary job $${quoteAmount}`,
      description: 'Boundary test scope',
      budget: Math.max(quoteAmount, 50),
      location: { city: 'Denton', zip: '76201' },
    });
    expect(jobRes.status).toBe(201);

    const qRes = await harness.submitQuote(pro.token, jobRes.body.data.id, {
      amount: quoteAmount,
      description: `Bid for $${quoteAmount}`,
    });
    expect(qRes.status).toBe(201);

    const acc = await harness.acceptQuote(ho.body.token, qRes.body.data.id);
    expect(acc.status).toBe(200);

    return { ho, pro, jobId: jobRes.body.data.id, quoteId: qRes.body.data.id };
  }

  // ==========================================================================
  // G1: Auth & Services Boundaries (5 tests)
  // ==========================================================================
  describe('G1: Auth & Services Boundaries', () => {
    test('G1.B1 duplicate email registration returns 409 Conflict', async () => {
      const first = await harness.registerUser({
        name: 'First User',
        email: 'dup@denton.test',
        role: 'homeowner',
      });
      expect(first.status).toBe(201);

      const second = await harness.registerUser({
        name: 'Second User',
        email: 'dup@denton.test',
        role: 'pro',
      });
      expect(second.status).toBe(409);
    });

    test('G1.B2 rejects invalid role (e.g. admin self-registration), short password, and malformed email with 400', async () => {
      const badRole = await harness.registerUser({
        name: 'Sneaky Admin',
        email: 'sneaky@denton.test',
        password: 'Password123!',
        role: 'admin',
      });
      expect(badRole.status).toBe(400);

      const shortPw = await harness.registerUser({
        name: 'Short PW',
        email: 'short@denton.test',
        password: '123',
        role: 'homeowner',
      });
      expect(shortPw.status).toBe(400);

      const badEmail = await harness.registerUser({
        name: 'Bad Email',
        email: 'not-an-email',
        password: 'Password123!',
        role: 'homeowner',
      });
      expect(badEmail.status).toBe(400);
    });

    test('G1.B3 login with wrong password or unknown email returns 401', async () => {
      await harness.registerUser({
        name: 'Real User',
        email: 'real@denton.test',
        password: 'Password123!',
        role: 'homeowner',
      });

      const wrongPw = await harness.loginUser({ email: 'real@denton.test', password: 'WrongPassword!' });
      expect(wrongPw.status).toBe(401);

      const missingUser = await harness.loginUser({ email: 'nobody@denton.test', password: 'Password123!' });
      expect(missingUser.status).toBe(401);
    });

    test('G1.B4 GET/PUT /api/auth/profile rejects missing token with 401 and tampered token with 403', async () => {
      const noToken = await harness.api().get('/api/auth/profile');
      expect(noToken.status).toBe(401);

      const badToken = await harness
        .api()
        .get('/api/auth/profile')
        .set('Authorization', 'Bearer invalid.jwt.token');
      expect(badToken.status).toBe(403);

      const noTokenPut = await harness.api().put('/api/auth/profile').send({ name: 'Anon' });
      expect(noTokenPut.status).toBe(401);
    });

    test('G1.B5 PUT /api/auth/profile rejects empty body (400) and conflicting email (409)', async () => {
      const u1 = await harness.registerUser({ name: 'User One', email: 'u1@denton.test', role: 'homeowner' });
      const u2 = await harness.registerUser({ name: 'User Two', email: 'u2@denton.test', role: 'homeowner' });

      const empty = await harness
        .api()
        .put('/api/auth/profile')
        .set('Authorization', `Bearer ${u1.body.token}`)
        .send({});
      expect(empty.status).toBe(400);

      const dupEmail = await harness
        .api()
        .put('/api/auth/profile')
        .set('Authorization', `Bearer ${u2.body.token}`)
        .send({ email: 'u1@denton.test' });
      expect(dupEmail.status).toBe(409);
    });
  });

  // ==========================================================================
  // G2: Jobs CRUD Boundaries & Security (8 tests)
  // ==========================================================================
  describe('G2: Jobs CRUD Boundaries & Authorization', () => {
    test('G2.B1 unauthenticated POST /api/jobs is rejected with 401', async () => {
      const svc = serviceByName('Pressure Washing');
      const res = await harness.createJob(null, {
        service_id: svc.id,
        title: 'Unauth job',
        description: 'Should fail',
        budget: 150,
        location: { city: 'Denton', zip: '76201' },
      });
      expect(res.status).toBe(401);
    });

    test('G2.B2 POST /api/jobs ignores spoofed homeowner_id in body and binds strictly to JWT req.user.id', async () => {
      const victim = await harness.registerUser({ name: 'Victim', email: 'victim@denton.test', role: 'homeowner' });
      const caller = await harness.registerUser({ name: 'Caller', email: 'caller@denton.test', role: 'homeowner' });
      const svc = serviceByName('Window Cleaning');

      const res = await harness.createJob(caller.body.token, {
        service_id: svc.id,
        homeowner_id: victim.body.user.id, // spoof attempt
        title: 'Spoof attempt job',
        description: 'Must bind to caller',
        budget: 180,
        location: { city: 'Denton', zip: '76201' },
      });

      expect(res.status).toBe(201);
      expect(res.body.data.homeowner_id).toBe(caller.body.user.id);
      expect(res.body.data.homeowner_id).not.toBe(victim.body.user.id);
    });

    test('G2.B3 POST /api/jobs accepts both JSONB { city, zip } object AND plain string normalized to { address }', async () => {
      const ho = await harness.registerUser({ name: 'Loc HO', email: 'loc@denton.test', role: 'homeowner' });
      const svc = serviceByName('Pressure Washing');

      const objJob = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Object location job',
        description: 'Structured JSONB',
        budget: 200,
        location: { city: 'Denton', zip: '76201' },
      });
      expect(objJob.status).toBe(201);
      expect(objJob.body.data.location).toEqual({ city: 'Denton', zip: '76201' });

      const strJob = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'String location job',
        description: 'Plain string address',
        budget: 200,
        location: '123 Oak St, Denton, TX',
      });
      expect(strJob.status).toBe(201);
      expect(strJob.body.data.location).toEqual({ address: '123 Oak St, Denton, TX' });
    });

    test('G2.B4 non-owner homeowner is rejected with 403 on PUT /api/jobs/:id', async () => {
      const owner = await harness.registerUser({ name: 'Owner', email: 'owner-put@denton.test', role: 'homeowner' });
      const other = await harness.registerUser({ name: 'Other', email: 'other-put@denton.test', role: 'homeowner' });
      const svc = serviceByName('Gutter Cleaning');

      const created = await harness.createJob(owner.body.token, {
        service_id: svc.id,
        title: 'Owner gutter job',
        description: 'Original',
        budget: 160,
        location: { city: 'Denton', zip: '76201' },
      });
      expect(created.status).toBe(201);

      const res = await harness
        .api()
        .put(`/api/jobs/${created.body.data.id}`)
        .set('Authorization', `Bearer ${other.body.token}`)
        .send({ title: 'Hijacked title', budget: 1 });

      expect(res.status).toBe(403);
    });

    test('G2.B5 non-owner homeowner is rejected with 403 on DELETE /api/jobs/:id', async () => {
      const owner = await harness.registerUser({ name: 'Owner', email: 'owner-del@denton.test', role: 'homeowner' });
      const other = await harness.registerUser({ name: 'Other', email: 'other-del@denton.test', role: 'homeowner' });
      const svc = serviceByName('Junk Removal');

      const created = await harness.createJob(owner.body.token, {
        service_id: svc.id,
        title: 'Owner junk job',
        description: 'Original',
        budget: 190,
        location: { city: 'Lewisville', zip: '75067' },
      });
      expect(created.status).toBe(201);

      const res = await harness
        .api()
        .delete(`/api/jobs/${created.body.data.id}`)
        .set('Authorization', `Bearer ${other.body.token}`);

      expect(res.status).toBe(403);
    });

    test('G2.B6 PUT and DELETE on a cancelled or in_progress job are rejected (400/409)', async () => {
      const { ho, jobId } = await setupInProgressJob(180);

      const editInProgress = await harness
        .api()
        .put(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ho.body.token}`)
        .send({ title: 'Late edit', budget: 50 });
      expect([400, 409]).toContain(editInProgress.status);

      const deleteInProgress = await harness
        .api()
        .delete(`/api/jobs/${jobId}`)
        .set('Authorization', `Bearer ${ho.body.token}`);
      expect([400, 409]).toContain(deleteInProgress.status);

      // Cancel an open job and attempt to edit/re-cancel
      const svc = serviceByName('Pressure Washing');
      const openJob = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'To cancel',
        description: 'Will cancel',
        budget: 120,
        location: { city: 'Denton', zip: '76201' },
      });
      await harness
        .api()
        .delete(`/api/jobs/${openJob.body.data.id}`)
        .set('Authorization', `Bearer ${ho.body.token}`);

      const editCancelled = await harness
        .api()
        .put(`/api/jobs/${openJob.body.data.id}`)
        .set('Authorization', `Bearer ${ho.body.token}`)
        .send({ title: 'Edit cancelled' });
      expect([400, 409]).toContain(editCancelled.status);
    });

    test('G2.B7 GET/PUT/DELETE /api/jobs/:id for non-existent UUID returns 404', async () => {
      const ho = await harness.registerUser({ name: 'HO 404', email: 'ho404@denton.test', role: 'homeowner' });

      const g = await harness.api().get(`/api/jobs/${NON_EXISTENT_UUID}`);
      expect(g.status).toBe(404);

      const p = await harness
        .api()
        .put(`/api/jobs/${NON_EXISTENT_UUID}`)
        .set('Authorization', `Bearer ${ho.body.token}`)
        .send({ title: 'Missing' });
      expect(p.status).toBe(404);

      const d = await harness
        .api()
        .delete(`/api/jobs/${NON_EXISTENT_UUID}`)
        .set('Authorization', `Bearer ${ho.body.token}`);
      expect(d.status).toBe(404);
    });

    test('G2.B8 POST /api/jobs rejects missing required title or service_id with 400', async () => {
      const ho = await harness.registerUser({ name: 'HO Val', email: 'hoval@denton.test', role: 'homeowner' });
      const svc = serviceByName('Pressure Washing');

      const noTitle = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        description: 'No title provided',
        budget: 100,
        location: { city: 'Denton', zip: '76201' },
      });
      expect(noTitle.status).toBe(400);

      const noService = await harness.createJob(ho.body.token, {
        title: 'No service provided',
        description: 'Missing service_id',
        budget: 100,
        location: { city: 'Denton', zip: '76201' },
      });
      expect(noService.status).toBe(400);
    });
  });

  // ==========================================================================
  // G3: Pro Profile, Credentials & Mass-Assignment Boundaries (9 tests)
  // ==========================================================================
  describe('G3: Pro Profile, Credential Upload & Security Boundaries', () => {
    test('G3.B1 brand-new Pro GET /api/pros/me returns 404', async () => {
      const pro = await harness.registerUser({ name: 'Brand New Pro', email: 'newpro1@dfw.test', role: 'pro' });
      const res = await harness
        .api()
        .get('/api/pros/me')
        .set('Authorization', `Bearer ${pro.body.token}`);
      expect(res.status).toBe(404);
    });

    test('G3.B2 brand-new Pro GET /api/pros/me/verification returns 404', async () => {
      const pro = await harness.registerUser({ name: 'Brand New Pro 2', email: 'newpro2@dfw.test', role: 'pro' });
      const res = await harness
        .api()
        .get('/api/pros/me/verification')
        .set('Authorization', `Bearer ${pro.body.token}`);
      expect(res.status).toBe(404);
    });

    test('G3.B3 mass-assignment security on PUT /api/pros/me cannot escalate verified/rating/completed_jobs or wipe credentials', async () => {
      const pro = await harness.registerUser({ name: 'Sneaky Pro', email: 'mass@dfw.test', role: 'pro' });

      // Upload genuine credentials first
      const up = await harness.uploadProCredentials(pro.body.token, {
        coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'real-coi.pdf', contentType: 'application/pdf' },
        businessReg: { buffer: SAMPLE_PNG_BUFFER, filename: 'real-id.png', contentType: 'image/png' },
      });
      expect(up.status).toBe(200);
      expect(up.body.profile).toBeDefined();
      const originalCoi = up.body.profile.certificate_of_insurance;
      const originalReg = up.body.profile.business_registration;
      expect(originalCoi).toBeTruthy();
      expect(originalReg).toBeTruthy();

      // Attempt mass-assignment privilege escalation + credential wipe
      const attack = await harness.upsertProProfile(pro.body.token, {
        business_name: 'Legit Updated Name',
        verified: true,
        rating: 5.0,
        completed_jobs: 99,
        certificate_of_insurance: null,
        business_registration: null,
      });
      expect([200, 400]).toContain(attack.status);

      // Persisted state MUST NOT escalate privileges or wipe credentials
      const persisted = await harness
        .api()
        .get('/api/pros/me')
        .set('Authorization', `Bearer ${pro.body.token}`);
      expect(persisted.status).toBe(200);
      expect(persisted.body.profile.verified).toBe(false);
      expect(Number(persisted.body.profile.rating)).toBe(0);
      expect(Number(persisted.body.profile.completed_jobs)).toBe(0);
      expect(persisted.body.profile.certificate_of_insurance).toBe(originalCoi);
      expect(persisted.body.profile.business_registration).toBe(originalReg);
    });

    test('G3.B4 POST /api/pros/credentials rejects 0 files with 400', async () => {
      const pro = await harness.registerUser({ name: 'Empty Up', email: 'emptyup@dfw.test', role: 'pro' });
      const res = await harness
        .api()
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${pro.body.token}`);
      expect(res.status).toBe(400);
    });

    test('G3.B5 POST /api/pros/credentials rejects invalid MIME types (.exe / .txt) with 400', async () => {
      const pro = await harness.registerUser({ name: 'Bad Mime', email: 'badmime@dfw.test', role: 'pro' });

      const exeRes = await harness
        .api()
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${pro.body.token}`)
        .attach('certificate_of_insurance', Buffer.from('MZfake-exe'), {
          filename: 'malware.exe',
          contentType: 'application/x-msdownload',
        });
      expect(exeRes.status).toBe(400);

      const txtRes = await harness
        .api()
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${pro.body.token}`)
        .attach('business_registration', Buffer.from('plain text'), {
          filename: 'notes.txt',
          contentType: 'text/plain',
        });
      expect(txtRes.status).toBe(400);
    });

    test('G3.B6 POST /api/pros/credentials rejects files larger than 5 MB with 400', async () => {
      const pro = await harness.registerUser({ name: 'Huge File', email: 'hugefile@dfw.test', role: 'pro' });
      const oversizedBuffer = Buffer.alloc(5 * 1024 * 1024 + 1024, 0x25);

      const res = await harness
        .api()
        .post('/api/pros/credentials')
        .set('Authorization', `Bearer ${pro.body.token}`)
        .attach('certificate_of_insurance', oversizedBuffer, {
          filename: 'oversized-coi.pdf',
          contentType: 'application/pdf',
        });
      expect(res.status).toBe(400);
    });

    test('G3.B7 single-file upload preserves sibling document (COALESCE) and resets verified = false', async () => {
      const pro = await harness.registerUser({ name: 'Coalesce Pro', email: 'coal@dfw.test', role: 'pro' });

      // Upload COI alone (also auto-upserts pros row)
      const first = await harness.uploadProCredentials(pro.body.token, {
        coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'coi-first.pdf', contentType: 'application/pdf' },
      });
      expect(first.status).toBe(200);
      expect(first.body.profile).toBeDefined();
      const coiPath = first.body.profile.certificate_of_insurance;
      expect(coiPath).toBeTruthy();

      // Admin verifies the Pro
      const adminToken = mintAdminToken();
      const verifiedRes = await harness.verifyPro(adminToken, pro.body.user.id, true);
      expect(verifiedRes.status).toBe(200);
      expect(verifiedRes.body.profile.verified).toBe(true);

      // Upload business_registration alone -> must preserve COI AND reset verified to false
      const second = await harness.uploadProCredentials(pro.body.token, {
        businessReg: { buffer: SAMPLE_PNG_BUFFER, filename: 'photo-id.png', contentType: 'image/png' },
      });
      expect(second.status).toBe(200);
      expect(second.body.profile.certificate_of_insurance).toBe(coiPath);
      expect(second.body.profile.business_registration).toBeTruthy();
      expect(second.body.profile.verified).toBe(false);
    });

    test('G3.B8 unauthenticated PATCH /api/pros/:userId/verify is rejected with 401', async () => {
      const pro = await harness.registerUser({ name: 'Target Pro', email: 'target@dfw.test', role: 'pro' });
      await harness.upsertProProfile(pro.body.token, { business_name: 'Target Biz' });

      const res = await harness.verifyPro(null, pro.body.user.id, true);
      expect(res.status).toBe(401);
    });

    test('G3.B9 non-admin (homeowner or pro) PATCH /api/pros/:userId/verify is rejected with 403', async () => {
      const ho = await harness.registerUser({ name: 'Not Admin HO', email: 'naho@denton.test', role: 'homeowner' });
      const pro = await harness.registerUser({ name: 'Not Admin Pro', email: 'napro@dfw.test', role: 'pro' });
      await harness.upsertProProfile(pro.body.token, { business_name: 'Self Verify Attempt' });

      const proAttempt = await harness.verifyPro(pro.body.token, pro.body.user.id, true);
      expect(proAttempt.status).toBe(403);

      const hoAttempt = await harness.verifyPro(ho.body.token, pro.body.user.id, true);
      expect(hoAttempt.status).toBe(403);
    });
  });

  // ==========================================================================
  // G4: Bidding, Quotes & Hire Boundaries (8 tests)
  // ==========================================================================
  describe('G4: Free Bidding, Quotes & Hire Boundaries', () => {
    test('G4.B1 unverified Pro bidding on an open job is rejected with 403', async () => {
      const ho = await harness.registerUser({ name: 'HO', email: 'ho-unv@denton.test', role: 'homeowner' });
      const unvPro = await harness.registerUser({ name: 'Unv Pro', email: 'unv-bid@dfw.test', role: 'pro' });
      await harness.upsertProProfile(unvPro.body.token, { business_name: 'Unverified Crew' });
      const svc = serviceByName('Pressure Washing');

      const job = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Driveway',
        description: 'Wash it',
        budget: 200,
        location: { city: 'Denton', zip: '76201' },
      });
      expect(job.status).toBe(201);

      const res = await harness.submitQuote(unvPro.body.token, job.body.data.id, {
        amount: 180,
        description: 'Unverified bid',
      });
      expect(res.status).toBe(403);
    });

    test('G4.B2 homeowner attempting to submit a quote is rejected with 403', async () => {
      const ho = await harness.registerUser({ name: 'HO Bidder', email: 'hobid@denton.test', role: 'homeowner' });
      const svc = serviceByName('Window Cleaning');

      const job = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Windows',
        description: 'Clean',
        budget: 150,
        location: { city: 'Denton', zip: '76201' },
      });
      expect(job.status).toBe(201);

      const res = await harness.submitQuote(ho.body.token, job.body.data.id, {
        amount: 120,
        description: 'Homeowner cannot bid',
      });
      expect(res.status).toBe(403);
    });

    test('G4.B3 duplicate active quote by the same Pro on the same job is rejected with 409', async () => {
      const ho = await harness.registerUser({ name: 'HO Dup', email: 'hodup@denton.test', role: 'homeowner' });
      const pro = await harness.createVerifiedPro({ business_name: 'Dup Bid Pro' });
      const svc = serviceByName('Gutter Cleaning');

      const job = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Gutters',
        description: 'Clear leaves',
        budget: 160,
        location: { city: 'Denton', zip: '76201' },
      });

      const first = await harness.submitQuote(pro.token, job.body.data.id, { amount: 150, description: 'First bid' });
      expect(first.status).toBe(201);

      const dup = await harness.submitQuote(pro.token, job.body.data.id, { amount: 140, description: 'Second bid' });
      expect(dup.status).toBe(409);
    });

    test('G4.B4 zero and negative quote amounts are rejected with 400', async () => {
      const ho = await harness.registerUser({ name: 'HO Amt', email: 'hoamt@denton.test', role: 'homeowner' });
      const pro = await harness.createVerifiedPro({ business_name: 'Amt Check Pro' });
      const svc = serviceByName('Junk Removal');

      const job = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Junk haul',
        description: 'Garage clutter',
        budget: 200,
        location: { city: 'Denton', zip: '76201' },
      });

      const zero = await harness.submitQuote(pro.token, job.body.data.id, { amount: 0, description: 'Zero bid' });
      expect(zero.status).toBe(400);

      const neg = await harness.submitQuote(pro.token, job.body.data.id, { amount: -75, description: 'Negative bid' });
      expect(neg.status).toBe(400);
    });

    test('G4.B5 bidding on a cancelled or in_progress job is rejected (400/409)', async () => {
      const { ho, jobId: inProgressId } = await setupInProgressJob(200);
      const latePro = await harness.createVerifiedPro({ business_name: 'Late Pro LLC' });

      const bidInProgress = await harness.submitQuote(latePro.token, inProgressId, {
        amount: 190,
        description: 'Too late',
      });
      expect([400, 409]).toContain(bidInProgress.status);

      const svc = serviceByName('Pressure Washing');
      const cancelledJob = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Cancelled job',
        description: 'Canceled',
        budget: 150,
        location: { city: 'Denton', zip: '76201' },
      });
      await harness
        .api()
        .delete(`/api/jobs/${cancelledJob.body.data.id}`)
        .set('Authorization', `Bearer ${ho.body.token}`);

      const bidCancelled = await harness.submitQuote(latePro.token, cancelledJob.body.data.id, {
        amount: 130,
        description: 'On cancelled job',
      });
      expect([400, 409]).toContain(bidCancelled.status);
    });

    test('G4.B6 non-owner homeowner attempting POST /api/quotes/:quoteId/accept is rejected with 403', async () => {
      const owner = await harness.registerUser({ name: 'Real HO', email: 'realho@denton.test', role: 'homeowner' });
      const intruder = await harness.registerUser({ name: 'Other HO', email: 'otherho@denton.test', role: 'homeowner' });
      const pro = await harness.createVerifiedPro({ business_name: 'Safe Pro' });
      const svc = serviceByName('Drywall Patch & Repair');

      const job = await harness.createJob(owner.body.token, {
        service_id: svc.id,
        title: 'Patch wall',
        description: 'Bedroom wall',
        budget: 180,
        location: { city: 'Denton', zip: '76201' },
      });
      const q = await harness.submitQuote(pro.token, job.body.data.id, { amount: 160, description: 'Bid' });

      const res = await harness.acceptQuote(intruder.body.token, q.body.data.id);
      expect(res.status).toBe(403);
    });

    test('G4.B7 accepting an already-declined or already-accepted quote is rejected (400/409)', async () => {
      const ho = await harness.registerUser({ name: 'HO Reacc', email: 'horeacc@denton.test', role: 'homeowner' });
      const pro1 = await harness.createVerifiedPro({ business_name: 'Pro One' });
      const pro2 = await harness.createVerifiedPro({ business_name: 'Pro Two' });
      const svc = serviceByName('Pressure Washing');

      const job = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Re-accept check',
        description: 'Sidewalk',
        budget: 150,
        location: { city: 'Denton', zip: '76201' },
      });
      const q1 = await harness.submitQuote(pro1.token, job.body.data.id, { amount: 130, description: 'Bid 1' });
      const q2 = await harness.submitQuote(pro2.token, job.body.data.id, { amount: 140, description: 'Bid 2' });

      const firstAccept = await harness.acceptQuote(ho.body.token, q1.body.data.id);
      expect(firstAccept.status).toBe(200);

      const acceptDeclined = await harness.acceptQuote(ho.body.token, q2.body.data.id);
      expect([400, 409]).toContain(acceptDeclined.status);

      const acceptAgain = await harness.acceptQuote(ho.body.token, q1.body.data.id);
      expect([400, 409]).toContain(acceptAgain.status);
    });

    test('G4.B8 unauthenticated quote submission and acceptance are rejected with 401', async () => {
      const bid = await harness.submitQuote(null, NON_EXISTENT_UUID, { amount: 100, description: 'Anon' });
      expect(bid.status).toBe(401);

      const acc = await harness.acceptQuote(null, NON_EXISTENT_UUID);
      expect(acc.status).toBe(401);
    });
  });

  // ==========================================================================
  // G5: Fee Floor Boundaries, Tips & Verified Review Gates (10 tests)
  // ==========================================================================
  describe('G5: 6% ($3 Min) Fee Math, Tip Validation & Verified Review Gates', () => {
    test('G5.B1 exact $3.00 minimum fee floor boundaries: $0.01 (payout clamped 0c), $25.00, $50.00, $50.01', async () => {
      const cases = [
        { amount: 0.01, agreed: 1, fee: 300, payout: 0, charged: 1 },
        { amount: 25.0, agreed: 2500, fee: 300, payout: 2200, charged: 2500 },
        { amount: 50.0, agreed: 5000, fee: 300, payout: 4700, charged: 5000 },
        { amount: 50.01, agreed: 5001, fee: 300, payout: 4701, charged: 5001 }, // round(5001*0.06)=round(300.06)=300
      ];

      for (const c of cases) {
        const { ho, jobId } = await setupInProgressJob(c.amount);
        const res = await harness.completeJob(ho.body.token, jobId, {});
        expect(res.status).toBe(200);
        expect(res.body.settlement).toMatchObject({
          agreed_amount_cents: c.agreed,
          platform_fee_cents: c.fee,
          tip_cents: 0,
          pro_payout_cents: c.payout,
          total_charged_cents: c.charged,
        });
      }
    });

    test('G5.B2 exact 6% percentage fee boundaries above floor: $51.00, $83.33 (fractional), $200.00', async () => {
      const cases = [
        { amount: 51.0, agreed: 5100, fee: 306, payout: 4794, charged: 5100 },
        { amount: 83.33, agreed: 8333, fee: 500, payout: 7833, charged: 8333 }, // round(8333*0.06)=round(499.98)=500
        { amount: 200.0, agreed: 20000, fee: 1200, payout: 18800, charged: 20000 },
      ];

      for (const c of cases) {
        const { ho, jobId } = await setupInProgressJob(c.amount);
        const res = await harness.completeJob(ho.body.token, jobId, {});
        expect(res.status).toBe(200);
        expect(res.body.settlement).toMatchObject({
          agreed_amount_cents: c.agreed,
          platform_fee_cents: c.fee,
          tip_cents: 0,
          pro_payout_cents: c.payout,
          total_charged_cents: c.charged,
        });
      }
    });

    test('G5.B3 negative tips (-100c, -$5) and NaN/non-numeric tips are rejected with 400', async () => {
      const { ho, jobId } = await setupInProgressJob(100);

      const negCents = await harness.completeJob(ho.body.token, jobId, { tip_cents: -100 });
      expect(negCents.status).toBe(400);

      const negDollars = await harness.completeJob(ho.body.token, jobId, { tip_amount: -5 });
      expect(negDollars.status).toBe(400);

      const nanTip = await harness.completeJob(ho.body.token, jobId, { tip_amount: 'not-a-number' });
      expect(nanTip.status).toBe(400);
    });

    test('G5.B4 completing an open, cancelled, or already-completed job is rejected (400/409)', async () => {
      const { ho, jobId } = await setupInProgressJob(120);
      const svc = serviceByName('Pressure Washing');

      // Open job cannot be completed
      const openJob = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Still open',
        description: 'No hire yet',
        budget: 150,
        location: { city: 'Denton', zip: '76201' },
      });
      const compOpen = await harness.completeJob(ho.body.token, openJob.body.data.id, {});
      expect([400, 409]).toContain(compOpen.status);

      // Cancelled job cannot be completed
      await harness
        .api()
        .delete(`/api/jobs/${openJob.body.data.id}`)
        .set('Authorization', `Bearer ${ho.body.token}`);
      const compCancelled = await harness.completeJob(ho.body.token, openJob.body.data.id, {});
      expect([400, 409]).toContain(compCancelled.status);

      // Completing once succeeds, completing a second time fails
      const firstComp = await harness.completeJob(ho.body.token, jobId, {});
      expect(firstComp.status).toBe(200);
      const secondComp = await harness.completeJob(ho.body.token, jobId, {});
      expect([400, 409]).toContain(secondComp.status);
    });

    test('G5.B5 non-owner homeowner gets 403 and unauthenticated caller gets 401 on POST /api/jobs/:id/complete', async () => {
      const { jobId } = await setupInProgressJob(150);
      const otherHo = await harness.registerUser({ name: 'Other HO', email: 'othercomp@denton.test', role: 'homeowner' });

      const unauth = await harness.completeJob(null, jobId, {});
      expect(unauth.status).toBe(401);

      const forbidden = await harness.completeJob(otherHo.body.token, jobId, {});
      expect(forbidden.status).toBe(403);
    });

    test('G5.B6 reviewing an open, in_progress, or cancelled (unpaid) job is rejected with 400 or 409', async () => {
      const { ho, jobId: inProgressId } = await setupInProgressJob(100);
      const svc = serviceByName('Gutter Cleaning');

      const openJob = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: 'Open unreviewed',
        description: 'Not done',
        budget: 100,
        location: { city: 'Denton', zip: '76201' },
      });

      const revOpen = await harness.submitReview(ho.body.token, openJob.body.data.id, { rating: 5, comment: 'Too early' });
      expect([400, 409]).toContain(revOpen.status);

      const revInProgress = await harness.submitReview(ho.body.token, inProgressId, { rating: 5, comment: 'Not paid yet' });
      expect([400, 409]).toContain(revInProgress.status);

      await harness
        .api()
        .delete(`/api/jobs/${openJob.body.data.id}`)
        .set('Authorization', `Bearer ${ho.body.token}`);
      const revCancelled = await harness.submitReview(ho.body.token, openJob.body.data.id, { rating: 1, comment: 'Cancelled' });
      expect([400, 409]).toContain(revCancelled.status);
    });

    test('G5.B7 duplicate review on the same completed job is rejected with 409', async () => {
      const { ho, jobId } = await setupInProgressJob(150);
      await harness.completeJob(ho.body.token, jobId, {});

      const first = await harness.submitReview(ho.body.token, jobId, { rating: 5, comment: 'First review' });
      expect(first.status).toBe(201);

      const second = await harness.submitReview(ho.body.token, jobId, { rating: 4, comment: 'Duplicate review' });
      expect(second.status).toBe(409);
    });

    test('G5.B8 invalid review ratings (0, 6, 4.5, non-numeric, missing) are rejected with 400', async () => {
      const { ho, jobId } = await setupInProgressJob(150);
      await harness.completeJob(ho.body.token, jobId, {});

      for (const badPayload of [
        { rating: 0, comment: 'Too low' },
        { rating: 6, comment: 'Too high' },
        { rating: 4.5, comment: 'Not an integer' },
        { rating: 'five', comment: 'String' },
        { comment: 'Missing rating' },
      ]) {
        const res = await harness.submitReview(ho.body.token, jobId, badPayload);
        expect(res.status).toBe(400);
      }
    });

    test('G5.B9 non-owner homeowner and assigned Pro are rejected with 403 on POST /api/jobs/:jobId/reviews', async () => {
      const { ho, pro, jobId } = await setupInProgressJob(150);
      await harness.completeJob(ho.body.token, jobId, {});
      const bystander = await harness.registerUser({ name: 'Bystander', email: 'bystander@denton.test', role: 'homeowner' });

      const bystanderRev = await harness.submitReview(bystander.body.token, jobId, { rating: 5, comment: 'Fake review' });
      expect(bystanderRev.status).toBe(403);

      const selfRev = await harness.submitReview(pro.token, jobId, { rating: 5, comment: 'Self review' });
      expect(selfRev.status).toBe(403);
    });

    test('G5.B10 unauthenticated POST /api/jobs/:jobId/reviews is rejected with 401', async () => {
      const res = await harness.submitReview(null, NON_EXISTENT_UUID, { rating: 5, comment: 'No auth' });
      expect(res.status).toBe(401);
    });
  });

  // ==========================================================================
  // G6: Merit Ranking Tie-Breakers, Route Precedence & Privacy (6 tests)
  // ==========================================================================
  describe('G6: Merit Ranking All 4 Tie-Breakers, Route Precedence & Privacy', () => {
    async function completeJobWithRating(ho, pro, rating) {
      const { jobId } = await setupInProgressJob(100, { ho, pro, serviceName: 'Pressure Washing' });
      const comp = await harness.completeJob(ho.body.token, jobId, {});
      expect(comp.status).toBe(200);
      if (rating !== null) {
        const rev = await harness.submitReview(ho.body.token, jobId, { rating, comment: `Rating ${rating}` });
        expect(rev.status).toBe(201);
      }
    }

    test('G6.B1 Tie-Breaker #1 (verified DESC): verified 3-star Pro ranks above unverified 5-star Pro', async () => {
      const ho = await harness.registerUser({ name: 'HO T1', email: 'hot1@denton.test', role: 'homeowner' });
      const proUnvFive = await harness.createVerifiedPro({ business_name: 'Unverified Five Star' });
      const proVerThree = await harness.createVerifiedPro({ business_name: 'Verified Three Star' });

      await completeJobWithRating(ho, proUnvFive, 5);
      await completeJobWithRating(ho, proVerThree, 3);

      // Admin revokes verification on proUnvFive so it has verified=false, rating=5.0
      const adminToken = mintAdminToken();
      await harness.verifyPro(adminToken, proUnvFive.user.id, false);

      const res = await harness.api().get('/api/pros');
      expect(res.status).toBe(200);
      expect(res.body.data.map((p) => p.business_name)).toEqual([
        'Verified Three Star',
        'Unverified Five Star',
      ]);
    });

    test('G6.B2 Tie-Breaker #2 (rating DESC): higher-rated verified Pro ranks first', async () => {
      const ho = await harness.registerUser({ name: 'HO T2', email: 'hot2@denton.test', role: 'homeowner' });
      const proFour = await harness.createVerifiedPro({ business_name: 'Four Star Pro' });
      const proFive = await harness.createVerifiedPro({ business_name: 'Five Star Pro' });

      await completeJobWithRating(ho, proFour, 4);
      await completeJobWithRating(ho, proFive, 5);

      const res = await harness.api().get('/api/pros');
      expect(res.status).toBe(200);
      expect(res.body.data.map((p) => p.business_name)).toEqual(['Five Star Pro', 'Four Star Pro']);
    });

    test('G6.B3 Tie-Breaker #3 (completed_jobs DESC): when verified and rating tie, more completed jobs wins', async () => {
      const ho = await harness.registerUser({ name: 'HO T3', email: 'hot3@denton.test', role: 'homeowner' });
      const proOneJob = await harness.createVerifiedPro({ business_name: 'One Job Five Star' });
      const proTwoJobs = await harness.createVerifiedPro({ business_name: 'Two Jobs Five Star' });

      await completeJobWithRating(ho, proOneJob, 5);
      await completeJobWithRating(ho, proTwoJobs, 5);
      await completeJobWithRating(ho, proTwoJobs, 5);

      const res = await harness.api().get('/api/pros');
      expect(res.status).toBe(200);
      expect(res.body.data.map((p) => p.business_name)).toEqual([
        'Two Jobs Five Star',
        'One Job Five Star',
      ]);
    });

    test('G6.B4 Tie-Breaker #4 (created_at ASC): when verified, rating, and completed_jobs tie, earlier Pro wins deterministically', async () => {
      const proEarlier = await harness.createVerifiedPro({ business_name: 'Earlier Pro LLC' });
      const proLater = await harness.createVerifiedPro({ business_name: 'Later Pro LLC' });
      expect(proEarlier.user.id).not.toBe(proLater.user.id);

      const res = await harness.api().get('/api/pros');
      expect(res.status).toBe(200);
      expect(res.body.data.map((p) => p.business_name)).toEqual([
        'Earlier Pro LLC',
        'Later Pro LLC',
      ]);
    });

    test('G6.B5 route precedence: /api/pros/me resolves to authenticated profile (not /:id) and unknown /:id returns 404', async () => {
      const pro = await harness.createVerifiedPro({ business_name: 'Route Precedence Pro' });

      const meRes = await harness
        .api()
        .get('/api/pros/me')
        .set('Authorization', `Bearer ${pro.token}`);
      expect(meRes.status).toBe(200);
      expect(meRes.body.profile.business_name).toBe('Route Precedence Pro');

      const missingRes = await harness.api().get(`/api/pros/${NON_EXISTENT_UUID}`);
      expect(missingRes.status).toBe(404);
    });

    test('G6.B6 privacy: GET /api/pros and GET /api/pros/:id NEVER expose COI paths, business registration paths, or password_hash', async () => {
      const pro = await harness.createVerifiedPro({ business_name: 'Private Docs Pro' });
      await harness.uploadProCredentials(pro.token, {
        coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'secret-coi.pdf', contentType: 'application/pdf' },
        businessReg: { buffer: SAMPLE_PNG_BUFFER, filename: 'secret-id.png', contentType: 'image/png' },
      });

      const dirRes = await harness.api().get('/api/pros');
      expect(dirRes.status).toBe(200);
      for (const item of dirRes.body.data) {
        expect(item.certificate_of_insurance).toBeUndefined();
        expect(item.business_registration).toBeUndefined();
        expect(item.password_hash).toBeUndefined();
      }

      const pubRes = await harness.api().get(`/api/pros/${pro.user.id}`);
      expect(pubRes.status).toBe(200);
      expect(pubRes.body.data.certificate_of_insurance).toBeUndefined();
      expect(pubRes.body.data.business_registration).toBeUndefined();
      expect(pubRes.body.data.password_hash).toBeUndefined();
    });
  });
});
