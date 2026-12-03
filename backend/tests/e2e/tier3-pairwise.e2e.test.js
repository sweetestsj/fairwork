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
} = require('./helpers/e2eClient');

jest.setTimeout(15000);

describe('Tier 3 — Cross-Feature Pairwise Combinations E2E', () => {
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

  test('P1 Auth + Jobs CRUD: register -> post -> edit -> filter by homeownerId -> cancel -> GET /:id returns cancelled', async () => {
    const ho = await harness.registerUser({
      name: 'Pairwise Homeowner',
      email: 'p1@denton.test',
      role: 'homeowner',
    });
    const svc = serviceByName('Pressure Washing');

    const created = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: 'Initial driveway title',
      description: 'Front driveway',
      budget: 200,
      location: { city: 'Denton', zip: '76201' },
    });
    expect(created.status).toBe(201);
    const jobId = created.body.data.id;

    const edited = await harness
      .api()
      .put(`/api/jobs/${jobId}`)
      .set('Authorization', `Bearer ${ho.body.token}`)
      .send({ title: 'Updated driveway + walkway title', budget: 240 });
    expect(edited.status).toBe(200);
    expect(edited.body.data.title).toBe('Updated driveway + walkway title');

    const mineBeforeCancel = await harness.api().get('/api/jobs').query({ homeownerId: ho.body.user.id });
    expect(mineBeforeCancel.status).toBe(200);
    expect(mineBeforeCancel.body.count).toBe(1);
    expect(mineBeforeCancel.body.data[0].title).toBe('Updated driveway + walkway title');

    const cancelled = await harness
      .api()
      .delete(`/api/jobs/${jobId}`)
      .set('Authorization', `Bearer ${ho.body.token}`);
    expect(cancelled.status).toBe(200);

    // Excluded from default open board
    const openBoard = await harness.api().get('/api/jobs');
    expect(openBoard.status).toBe(200);
    expect(openBoard.body.count).toBe(0);

    // Still visible via GET /api/jobs/:id and ?homeownerId=...
    const byId = await harness.api().get(`/api/jobs/${jobId}`);
    expect(byId.status).toBe(200);
    expect(byId.body.data.status).toBe('cancelled');

    const mineAfterCancel = await harness.api().get('/api/jobs').query({ homeownerId: ho.body.user.id });
    expect(mineAfterCancel.status).toBe(200);
    expect(mineAfterCancel.body.count).toBe(1);
    expect(mineAfterCancel.body.data[0].status).toBe('cancelled');
  });

  test('P2 Auth Profile Update + Jobs Attribution: refreshed JWT after name update attributes new job cleanly', async () => {
    const ho = await harness.registerUser({
      name: 'Original Name',
      email: 'p2@denton.test',
      role: 'homeowner',
    });
    const upd = await harness
      .api()
      .put('/api/auth/profile')
      .set('Authorization', `Bearer ${ho.body.token}`)
      .send({ name: 'Updated Denton Owner' });
    expect(upd.status).toBe(200);

    const svc = serviceByName('Window Cleaning');
    const job = await harness.createJob(upd.body.token, {
      service_id: svc.id,
      title: 'Clean patio sliders',
      description: 'Back patio glass doors',
      budget: 130,
      location: { city: 'Corinth', zip: '76210' },
    });
    expect(job.status).toBe(201);

    const detail = await harness.api().get(`/api/jobs/${job.body.data.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.data.homeowner_name).toBe('Updated Denton Owner');
  });

  test('P3 Pro Profile + Credential Upload + Admin Verify: 404 -> COI upsert -> business name preserves COI -> Photo ID preserves COI -> verify -> re-upload resets -> re-verify', async () => {
    const pro = await harness.registerUser({ name: 'Sole Prop', email: 'p3@dfw.test', role: 'pro' });
    const adminToken = mintAdminToken();

    // Brand-new Pro gets 404 on /me and /me/verification
    const initMe = await harness.api().get('/api/pros/me').set('Authorization', `Bearer ${pro.body.token}`);
    expect(initMe.status).toBe(404);
    const initVer = await harness.api().get('/api/pros/me/verification').set('Authorization', `Bearer ${pro.body.token}`);
    expect(initVer.status).toBe(404);

    // Upload COI alone auto-upserts pros row
    const coiUp = await harness.uploadProCredentials(pro.body.token, {
      coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'p3-coi.pdf', contentType: 'application/pdf' },
    });
    expect(coiUp.status).toBe(200);
    expect(coiUp.body.profile).toBeDefined();
    const coiPath = coiUp.body.profile.certificate_of_insurance;
    expect(coiPath).toBeTruthy();

    // Update business_name preserves COI
    const profUp = await harness.upsertProProfile(pro.body.token, { business_name: 'Sole Prop Services' });
    expect(profUp.status).toBe(200);
    expect(profUp.body.profile.business_name).toBe('Sole Prop Services');
    expect(profUp.body.profile.certificate_of_insurance).toBe(coiPath);

    // Upload Photo ID alone preserves COI
    const idUp = await harness.uploadProCredentials(pro.body.token, {
      businessReg: { buffer: SAMPLE_PNG_BUFFER, filename: 'p3-id.png', contentType: 'image/png' },
    });
    expect(idUp.status).toBe(200);
    expect(idUp.body.profile.certificate_of_insurance).toBe(coiPath);
    expect(idUp.body.profile.business_registration).toBeTruthy();

    // Admin verifies
    const ver1 = await harness.verifyPro(adminToken, pro.body.user.id, true);
    expect(ver1.status).toBe(200);
    expect(ver1.body.profile.verified).toBe(true);

    // Re-uploading a renewed COI resets verified to false
    const coiRenew = await harness.uploadProCredentials(pro.body.token, {
      coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'p3-coi-renewed.pdf', contentType: 'application/pdf' },
    });
    expect(coiRenew.status).toBe(200);
    expect(coiRenew.body.profile.verified).toBe(false);
    expect(coiRenew.body.profile.business_registration).toBeTruthy();

    // Admin re-verifies
    const ver2 = await harness.verifyPro(adminToken, pro.body.user.id, true);
    expect(ver2.status).toBe(200);
    expect(ver2.body.profile.verified).toBe(true);
  });

  test('P4 Pro Verification + Bidding Gate: unverified blocked -> COI uploaded still blocked -> verified succeeds -> revoked blocked', async () => {
    const ho = await harness.registerUser({ name: 'Gate HO', email: 'p4ho@denton.test', role: 'homeowner' });
    const pro = await harness.registerUser({ name: 'Gate Pro', email: 'p4pro@dfw.test', role: 'pro' });
    const adminToken = mintAdminToken();
    const svc = serviceByName('Gutter Cleaning');

    const job1 = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: 'Gutter clean #1',
      description: 'Single story',
      budget: 140,
      location: { city: 'Denton', zip: '76201' },
    });
    expect(job1.status).toBe(201);

    // Unverified before profile
    const bid1 = await harness.submitQuote(pro.body.token, job1.body.data.id, { amount: 125, description: 'Too soon' });
    expect(bid1.status).toBe(403);

    // Uploaded COI but not yet admin-approved
    await harness.upsertProProfile(pro.body.token, { business_name: 'Gate Gutters' });
    await harness.uploadProCredentials(pro.body.token, {
      coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'gate-coi.pdf', contentType: 'application/pdf' },
    });
    const bid2 = await harness.submitQuote(pro.body.token, job1.body.data.id, { amount: 125, description: 'Pending review' });
    expect(bid2.status).toBe(403);

    // Approved -> bid succeeds
    await harness.verifyPro(adminToken, pro.body.user.id, true);
    const bid3 = await harness.submitQuote(pro.body.token, job1.body.data.id, { amount: 125, description: 'Verified bid' });
    expect(bid3.status).toBe(201);

    // Revoked -> blocked on job 2
    await harness.verifyPro(adminToken, pro.body.user.id, false);
    const job2 = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: 'Gutter clean #2',
      description: 'Two story',
      budget: 200,
      location: { city: 'Denton', zip: '76201' },
    });
    const bid4 = await harness.submitQuote(pro.body.token, job2.body.data.id, { amount: 185, description: 'After revoke' });
    expect(bid4.status).toBe(403);
  });

  test('P5 Verified Pro + Bidding + Quote Compare + Atomic Hire + /api/quotes/mine status propagation', async () => {
    const ho = await harness.registerUser({ name: 'Compare HO', email: 'p5ho@denton.test', role: 'homeowner' });
    const proA = await harness.createVerifiedPro({ name: 'Pro A', business_name: 'Alpha Wash LLC' });
    const proB = await harness.createVerifiedPro({ name: 'Pro B', business_name: 'Beta Wash LLC' });
    const svc = serviceByName('Pressure Washing');

    const job = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: 'Side-by-side quote job',
      description: 'Back patio',
      budget: 250,
      location: { city: 'Flower Mound', zip: '75028' },
    });
    const jobId = job.body.data.id;

    const qA = await harness.submitQuote(proA.token, jobId, { amount: 215, description: 'Alpha scope' });
    const qB = await harness.submitQuote(proB.token, jobId, { amount: 230, description: 'Beta scope' });
    expect(qA.status).toBe(201);
    expect(qB.status).toBe(201);

    // Job detail reflects quote_count === 2
    const detail = await harness.api().get(`/api/jobs/${jobId}`);
    expect(Number(detail.body.data.quote_count)).toBe(2);

    // Homeowner sees both quotes; Pro A sees only own quote
    const hoQuotes = await harness.api().get(`/api/jobs/${jobId}/quotes`).set('Authorization', `Bearer ${ho.body.token}`);
    expect(hoQuotes.body.count).toBe(2);

    const proAQuotes = await harness.api().get(`/api/jobs/${jobId}/quotes`).set('Authorization', `Bearer ${proA.token}`);
    expect(proAQuotes.body.data).toHaveLength(1);
    expect(proAQuotes.body.data[0].pro_id).toBe(proA.user.id);

    // Accept Pro A
    const acc = await harness.acceptQuote(ho.body.token, qA.body.data.id);
    expect(acc.status).toBe(200);
    expect(acc.body.data.status).toBe('in_progress');

    // Pro A /api/quotes/mine shows accepted, Pro B shows declined
    const mineA = await harness.api().get('/api/quotes/mine').set('Authorization', `Bearer ${proA.token}`);
    expect(mineA.status).toBe(200);
    expect(mineA.body.data[0].status).toBe('accepted');

    const mineB = await harness.api().get('/api/quotes/mine').set('Authorization', `Bearer ${proB.token}`);
    expect(mineB.status).toBe(200);
    expect(mineB.body.data[0].status).toBe('declined');
  });

  test('P6 Hire + Job Immutability Gate: accepting quote locks job against edits, cancellation, and late bids', async () => {
    const ho = await harness.registerUser({ name: 'Lock HO', email: 'p6ho@denton.test', role: 'homeowner' });
    const pro1 = await harness.createVerifiedPro({ business_name: 'Hired Pro' });
    const pro2 = await harness.createVerifiedPro({ business_name: 'Late Bidder' });
    const svc = serviceByName('Junk Removal');

    const job = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: 'Garage cleanout',
      description: 'Half truckload',
      budget: 220,
      location: { city: 'Lewisville', zip: '75067' },
    });
    const jobId = job.body.data.id;

    const q = await harness.submitQuote(pro1.token, jobId, { amount: 200, description: 'Same day' });
    await harness.acceptQuote(ho.body.token, q.body.data.id);

    const editRes = await harness
      .api()
      .put(`/api/jobs/${jobId}`)
      .set('Authorization', `Bearer ${ho.body.token}`)
      .send({ budget: 100 });
    expect([400, 409]).toContain(editRes.status);

    const cancelRes = await harness
      .api()
      .delete(`/api/jobs/${jobId}`)
      .set('Authorization', `Bearer ${ho.body.token}`);
    expect([400, 409]).toContain(cancelRes.status);

    const lateBid = await harness.submitQuote(pro2.token, jobId, { amount: 180, description: 'Late' });
    expect([400, 409]).toContain(lateBid.status);
  });

  test('P7 Hire + Complete + Fee/Tip + Verified Review + Rating Recalculation across 2 jobs', async () => {
    const ho = await harness.registerUser({ name: 'Repeat HO', email: 'p7ho@denton.test', role: 'homeowner' });
    const pro = await harness.createVerifiedPro({ business_name: 'Reliable Handyman DFW' });
    const svc = serviceByName('Drywall Patch & Repair');

    // Job 1 -> $100 quote + $10 tip -> 5-star review
    const j1 = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: 'Patch #1',
      description: 'Bedroom',
      budget: 120,
      location: { city: 'Denton', zip: '76201' },
    });
    const q1 = await harness.submitQuote(pro.token, j1.body.data.id, { amount: 100, description: 'Bid 1' });
    await harness.acceptQuote(ho.body.token, q1.body.data.id);
    const c1 = await harness.completeJob(ho.body.token, j1.body.data.id, { tip_cents: 1000 });
    expect(c1.status).toBe(200);
    expect(c1.body.settlement).toMatchObject({
      agreed_amount_cents: 10000,
      platform_fee_cents: 600,
      tip_cents: 1000,
      pro_payout_cents: 10400,
      total_charged_cents: 11000,
    });
    const r1 = await harness.submitReview(ho.body.token, j1.body.data.id, { rating: 5, comment: 'Flawless' });
    expect(r1.status).toBe(201);

    // Job 2 -> $40 quote ($3 min fee floor) + $0 tip -> 4-star review
    const j2 = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: 'Patch #2',
      description: 'Closet',
      budget: 60,
      location: { city: 'Denton', zip: '76201' },
    });
    const q2 = await harness.submitQuote(pro.token, j2.body.data.id, { amount: 40, description: 'Bid 2' });
    await harness.acceptQuote(ho.body.token, q2.body.data.id);
    const c2 = await harness.completeJob(ho.body.token, j2.body.data.id, {});
    expect(c2.status).toBe(200);
    expect(c2.body.settlement).toMatchObject({
      agreed_amount_cents: 4000,
      platform_fee_cents: 300,
      tip_cents: 0,
      pro_payout_cents: 3700,
      total_charged_cents: 4000,
    });
    const r2 = await harness.submitReview(ho.body.token, j2.body.data.id, { rating: 4, comment: 'Good work' });
    expect(r2.status).toBe(201);
    expect(Number(r2.body.pro_metrics.rating)).toBe(4.5);
    expect(Number(r2.body.pro_metrics.completed_jobs)).toBe(2);

    const revList = await harness.api().get(`/api/pros/${pro.user.id}/reviews`);
    expect(revList.status).toBe(200);
    expect(revList.body.count).toBe(2);
    expect(Number(revList.body.average_rating)).toBe(4.5);
  });

  test('P8 Review + Merit Directory Re-Ranking: Pro B overtakes Pro A in GET /api/pros after completion & 5-star review', async () => {
    const ho = await harness.registerUser({ name: 'Merit HO', email: 'p8ho@denton.test', role: 'homeowner' });
    const proA = await harness.createVerifiedPro({ business_name: 'Incumbent Pro A' });
    const proB = await harness.createVerifiedPro({ business_name: 'Challenger Pro B' });

    // Initially Pro A is #1 via created_at ASC tie-breaker
    const before = await harness.api().get('/api/pros');
    expect(before.status).toBe(200);
    expect(before.body.data.map((p) => p.business_name)).toEqual(['Incumbent Pro A', 'Challenger Pro B']);

    // Pro B completes a job and receives a 5-star verified review
    const svc = serviceByName('Window Cleaning');
    const job = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: 'Clean all windows',
      description: 'Interior & exterior',
      budget: 180,
      location: { city: 'Denton', zip: '76201' },
    });
    const q = await harness.submitQuote(proB.token, job.body.data.id, { amount: 170, description: 'Crystal clear' });
    await harness.acceptQuote(ho.body.token, q.body.data.id);
    await harness.completeJob(ho.body.token, job.body.data.id, { tip_cents: 500 });
    await harness.submitReview(ho.body.token, job.body.data.id, { rating: 5, comment: 'Earned #1!' });

    // Pro B overtakes Pro A to #1 strictly on merit
    const after = await harness.api().get('/api/pros');
    expect(after.status).toBe(200);
    expect(after.body.data.map((p) => p.business_name)).toEqual(['Challenger Pro B', 'Incumbent Pro A']);
  });

  test('P9 Jobs Status Filtering + Full Lifecycle Visibility (open -> in_progress -> completed)', async () => {
    const ho = await harness.registerUser({ name: 'Status HO', email: 'p9ho@denton.test', role: 'homeowner' });
    const pro = await harness.createVerifiedPro({ business_name: 'Lifecycle Pro' });
    const svc = serviceByName('Tree & Bush Trimming');

    const job = await harness.createJob(ho.body.token, {
      service_id: svc.id,
      title: 'Lifecycle tree job',
      description: 'Prune oak',
      budget: 300,
      location: { city: 'Highland Village', zip: '75077' },
    });
    const jobId = job.body.data.id;

    // Open
    expect((await harness.api().get('/api/jobs')).body.count).toBe(1);

    // Move to in_progress
    const q = await harness.submitQuote(pro.token, jobId, { amount: 280, description: 'Ready' });
    await harness.acceptQuote(ho.body.token, q.body.data.id);
    expect((await harness.api().get('/api/jobs')).body.count).toBe(0);
    expect((await harness.api().get('/api/jobs').query({ status: 'in_progress' })).body.count).toBe(1);

    // Move to completed
    await harness.completeJob(ho.body.token, jobId, {});
    expect((await harness.api().get('/api/jobs').query({ status: 'in_progress' })).body.count).toBe(0);
    expect((await harness.api().get('/api/jobs').query({ status: 'completed' })).body.count).toBe(1);
    expect((await harness.api().get(`/api/jobs/${jobId}`)).body.data.status).toBe('completed');
    expect((await harness.api().get('/api/jobs').query({ homeownerId: ho.body.user.id })).body.count).toBe(1);
  });

  test('P10 Multi-Homeowner Ownership Isolation across Edit, Cancel, Accept, Complete, and Review', async () => {
    const ho1 = await harness.registerUser({ name: 'HO One', email: 'p10a@denton.test', role: 'homeowner' });
    const ho2 = await harness.registerUser({ name: 'HO Two', email: 'p10b@denton.test', role: 'homeowner' });
    const pro = await harness.createVerifiedPro({ business_name: 'Shared Pro' });
    const svc = serviceByName('Knob & Lock Install/Replace');

    const job = await harness.createJob(ho1.body.token, {
      service_id: svc.id,
      title: 'HO1 smart lock',
      description: 'Front door',
      budget: 110,
      location: { city: 'Denton', zip: '76201' },
    });
    const jobId = job.body.data.id;
    const q = await harness.submitQuote(pro.token, jobId, { amount: 95, description: 'Install' });

    // HO2 blocked from edit, cancel, accept
    expect(
      (await harness.api().put(`/api/jobs/${jobId}`).set('Authorization', `Bearer ${ho2.body.token}`).send({ title: 'No' })).status
    ).toBe(403);
    expect(
      (await harness.api().delete(`/api/jobs/${jobId}`).set('Authorization', `Bearer ${ho2.body.token}`)).status
    ).toBe(403);
    expect((await harness.acceptQuote(ho2.body.token, q.body.data.id)).status).toBe(403);

    // HO1 accepts -> HO2 blocked from complete
    expect((await harness.acceptQuote(ho1.body.token, q.body.data.id)).status).toBe(200);
    expect((await harness.completeJob(ho2.body.token, jobId, {})).status).toBe(403);

    // HO1 completes -> HO2 blocked from review
    expect((await harness.completeJob(ho1.body.token, jobId, {})).status).toBe(200);
    expect((await harness.submitReview(ho2.body.token, jobId, { rating: 1, comment: 'Sabotage' })).status).toBe(403);
  });

  test('P11 Canonical /api/* + Legacy Aliases (/services, /auth/login, /auth/profile) end-to-end parity', async () => {
    const reg = await harness.registerUser({
      name: 'Legacy Parity User',
      email: 'p11@denton.test',
      password: 'Password123!',
      role: 'homeowner',
    });
    expect(reg.status).toBe(201);

    const legacyLogin = await harness
      .api()
      .post('/auth/login')
      .send({ email: 'p11@denton.test', password: 'Password123!' });
    expect(legacyLogin.status).toBe(200);
    const token = legacyLogin.body.token;

    const legacyProfile = await harness.api().get('/auth/profile').set('Authorization', `Bearer ${token}`);
    expect(legacyProfile.status).toBe(200);
    expect(legacyProfile.body.user.email).toBe('p11@denton.test');

    const legacyServices = await harness.api().get('/services');
    expect(legacyServices.status).toBe(200);
    expect(legacyServices.body.count).toBe(7);

    // Use service ID obtained from legacy /services to create a job on canonical /api/jobs
    const jobRes = await harness.createJob(token, {
      service_id: legacyServices.body.data[0].id,
      title: 'Job via legacy-fetched service',
      description: 'Parity verification',
      budget: 150,
      location: { city: 'Denton', zip: '76201' },
    });
    expect(jobRes.status).toBe(201);
  });

  test('P12 Public Pro Profile + Reviews + Directory stay 100% consistent after multi-job ratings', async () => {
    const ho = await harness.registerUser({ name: 'Consistency HO', email: 'p12ho@denton.test', role: 'homeowner' });
    const pro = await harness.createVerifiedPro({ name: 'Devon Brooks', business_name: 'Brooks All-In-One' });

    const pairs = [
      { service: 'Pressure Washing', amount: 150, rating: 5 },
      { service: 'Gutter Cleaning', amount: 120, rating: 3 },
    ];
    for (const item of pairs) {
      const svc = serviceByName(item.service);
      const j = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: `${item.service} work`,
        description: 'Done right',
        budget: item.amount,
        location: { city: 'Denton', zip: '76201' },
      });
      const q = await harness.submitQuote(pro.token, j.body.data.id, { amount: item.amount, description: 'Quote' });
      await harness.acceptQuote(ho.body.token, q.body.data.id);
      await harness.completeJob(ho.body.token, j.body.data.id, {});
      await harness.submitReview(ho.body.token, j.body.data.id, { rating: item.rating, comment: `Score ${item.rating}` });
    }

    const pubProfile = await harness.api().get(`/api/pros/${pro.user.id}`);
    const pubReviews = await harness.api().get(`/api/pros/${pro.user.id}/reviews`);
    const directory = await harness.api().get('/api/pros');

    expect(pubProfile.status).toBe(200);
    expect(Number(pubProfile.body.data.rating)).toBe(4);
    expect(Number(pubProfile.body.data.completed_jobs)).toBe(2);
    expect(Number(pubProfile.body.data.review_count)).toBe(2);

    expect(pubReviews.status).toBe(200);
    expect(pubReviews.body.count).toBe(2);
    expect(Number(pubReviews.body.average_rating)).toBe(4);

    expect(directory.status).toBe(200);
    const listed = directory.body.data.find((p) => p.user_id === pro.user.id);
    expect(listed).toBeTruthy();
    expect(Number(listed.rating)).toBe(4);
    expect(Number(listed.completed_jobs)).toBe(2);
  });
});
