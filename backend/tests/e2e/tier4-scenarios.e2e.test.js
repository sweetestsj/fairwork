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

describe('Tier 4 — Real-World Denton County Marketplace Scenarios E2E', () => {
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

  test('Scenario 1: Full Pressure Washing job in Denton (76201) — 3 Pros bid free, side-by-side compare, hire, $15 tip, 5-star review, #1 merit rank', async () => {
    const homeowner = await harness.registerUser({
      name: 'Megan Alvarez',
      email: 'megan.alvarez@denton.test',
      role: 'homeowner',
    });
    expect(homeowner.status).toBe(201);

    const pro1 = await harness.createVerifiedPro({
      name: 'Kyle Mercer',
      business_name: 'Mercer Pressure Wash',
    });
    const pro2 = await harness.createVerifiedPro({
      name: 'Tanya Brooks',
      business_name: 'North Texas Exterior Shine',
    });
    const pro3 = await harness.createVerifiedPro({
      name: 'Luis Herrera',
      business_name: 'Denton Clean Concrete',
    });

    const pwService = serviceByName('Pressure Washing');
    const jobRes = await harness.createJob(homeowner.body.token, {
      service_id: pwService.id,
      title: 'Pressure wash 3-car driveway & front porch',
      description: 'Remove winter algae and tire marks before family visit.',
      budget: 275,
      location: { city: 'Denton', zip: '76201' },
    });
    expect(jobRes.status).toBe(201);
    const jobId = jobRes.body.data.id;

    // All 3 verified Pros submit free ($0 lead fee) competing bids
    const q1 = await harness.submitQuote(pro1.token, jobId, {
      amount: 260,
      description: 'Surface cleaner + spot degreaser, Saturday 9 AM.',
    });
    const q2 = await harness.submitQuote(pro2.token, jobId, {
      amount: 240,
      description: 'Commercial rotary surface washer + post-treat rinse. Insured.',
    });
    const q3 = await harness.submitQuote(pro3.token, jobId, {
      amount: 270,
      description: 'Same-day evening service.',
    });
    expect(q1.status).toBe(201);
    expect(q2.status).toBe(201);
    expect(q3.status).toBe(201);

    // Homeowner compares all 3 quotes side-by-side
    const compareRes = await harness
      .api()
      .get(`/api/jobs/${jobId}/quotes`)
      .set('Authorization', `Bearer ${homeowner.body.token}`);
    expect(compareRes.status).toBe(200);
    expect(compareRes.body.count).toBe(3);

    // Homeowner hires Pro 2 ($240 quote)
    const hireRes = await harness.acceptQuote(homeowner.body.token, q2.body.data.id);
    expect(hireRes.status).toBe(200);
    expect(hireRes.body.data.status).toBe('in_progress');

    // Sibling quotes are declined; Pro 2 quote is accepted
    const postHireQuotes = await harness
      .api()
      .get(`/api/jobs/${jobId}/quotes`)
      .set('Authorization', `Bearer ${homeowner.body.token}`);
    const statuses = Object.fromEntries(postHireQuotes.body.data.map((q) => [q.id, q.status]));
    expect(statuses[q2.body.data.id]).toBe('accepted');
    expect(statuses[q1.body.data.id]).toBe('declined');
    expect(statuses[q3.body.data.id]).toBe('declined');

    // Homeowner approves completion with $15.00 tip (100% to Pro, 0% platform fee on tip)
    const completeRes = await harness.completeJob(homeowner.body.token, jobId, {
      tip_cents: 1500,
    });
    expect(completeRes.status).toBe(200);
    expect(completeRes.body.settlement).toMatchObject({
      agreed_amount_cents: 24000,
      platform_fee_cents: 1440, // 6% of $240.00
      tip_cents: 1500,
      pro_payout_cents: 24060, // (24000 - 1440) + 1500
      total_charged_cents: 25500, // 24000 + 1500
    });
    expect(completeRes.body.settlement.paid_at).toBeTruthy();

    // Homeowner leaves verified 5-star review
    const reviewRes = await harness.submitReview(homeowner.body.token, jobId, {
      rating: 5,
      comment: 'Driveway looks brand new. Zero hidden fees!',
    });
    expect(reviewRes.status).toBe(201);
    expect(Number(reviewRes.body.pro_metrics.rating)).toBe(5);
    expect(Number(reviewRes.body.pro_metrics.completed_jobs)).toBe(1);

    // Pro 2 rises strictly to #1 in the merit-ranked public directory
    const dirRes = await harness.api().get('/api/pros');
    expect(dirRes.status).toBe(200);
    expect(dirRes.body.data[0].user_id).toBe(pro2.user.id);
    expect(dirRes.body.data[0].business_name).toBe('North Texas Exterior Shine');
  });

  test('Scenario 2: DFW Sole Proprietor onboarding — 404 -> business name (no license) -> COI -> separate Photo ID preserving COI -> verify -> wins Gutter Cleaning in Lewisville (75067)', async () => {
    const proReg = await harness.registerUser({
      name: 'Jordan Tate',
      email: 'jordan.tate@dfwpro.test',
      role: 'pro',
    });
    expect(proReg.status).toBe(201);
    const proToken = proReg.body.token;
    const proId = proReg.body.user.id;

    // 1. Fresh Pro gets 404 on /me and /me/verification
    expect((await harness.api().get('/api/pros/me').set('Authorization', `Bearer ${proToken}`)).status).toBe(404);
    expect((await harness.api().get('/api/pros/me/verification').set('Authorization', `Bearer ${proToken}`)).status).toBe(404);

    // 2. Save business name without optional license number
    const saveBiz = await harness.upsertProProfile(proToken, {
      business_name: 'Tate Gutter & Downspout',
    });
    expect(saveBiz.status).toBe(200);
    expect(saveBiz.body.profile.business_name).toBe('Tate Gutter & Downspout');

    // 3. Upload COI alone
    const coiRes = await harness.uploadProCredentials(proToken, {
      coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'tate-coi.pdf', contentType: 'application/pdf' },
    });
    expect(coiRes.status).toBe(200);
    const savedCoi = coiRes.body.profile.certificate_of_insurance;
    expect(savedCoi).toBeTruthy();

    // 4. Upload Photo ID separately — must preserve COI
    const idRes = await harness.uploadProCredentials(proToken, {
      businessReg: { buffer: SAMPLE_PNG_BUFFER, filename: 'texas-dl-id.png', contentType: 'image/png' },
    });
    expect(idRes.status).toBe(200);
    expect(idRes.body.profile.certificate_of_insurance).toBe(savedCoi);
    expect(idRes.body.profile.business_registration).toBeTruthy();
    expect(idRes.body.profile.verified).toBe(false);

    // 5. Admin approves verification
    const adminToken = mintAdminToken();
    const approveRes = await harness.verifyPro(adminToken, proId, true);
    expect(approveRes.status).toBe(200);
    expect(approveRes.body.profile.verified).toBe(true);

    // 6. Pro bids & wins Gutter Cleaning job in Lewisville (75067)
    const ho = await harness.registerUser({
      name: 'Brenda Shaw',
      email: 'brenda.shaw@lewisville.test',
      role: 'homeowner',
    });
    const gutterSvc = serviceByName('Gutter Cleaning');
    const job = await harness.createJob(ho.body.token, {
      service_id: gutterSvc.id,
      title: 'Two-story gutter flush in Lewisville',
      description: 'Clear oak leaves and test downspouts.',
      budget: 190,
      location: { city: 'Lewisville', zip: '75067' },
    });
    expect(job.status).toBe(201);

    const bid = await harness.submitQuote(proToken, job.body.data.id, {
      amount: 165,
      description: 'Hand-scoop all gutters and flush downspouts.',
    });
    expect(bid.status).toBe(201);

    const accept = await harness.acceptQuote(ho.body.token, bid.body.data.id);
    expect(accept.status).toBe(200);
    expect(accept.body.data.status).toBe('in_progress');

    const comp = await harness.completeJob(ho.body.token, job.body.data.id, { tip_amount: 10 });
    expect(comp.status).toBe(200);
    expect(comp.body.settlement).toMatchObject({
      agreed_amount_cents: 16500,
      platform_fee_cents: 990,
      tip_cents: 1000,
      pro_payout_cents: 16510,
      total_charged_cents: 17500,
    });
  });

  test('Scenario 3: Multi-job Homeowner in Flower Mound (75028) — posts 2 jobs, edits Job 1, cancels Job 2, completes Job 1', async () => {
    const ho = await harness.registerUser({
      name: 'Priya Nair',
      email: 'priya.nair@flowermound.test',
      role: 'homeowner',
    });
    const pro = await harness.createVerifiedPro({
      name: 'Evan Morales',
      business_name: 'Flower Mound Window Pros',
    });

    const winSvc = serviceByName('Window Cleaning');
    const treeSvc = serviceByName('Tree & Bush Trimming');

    // Post 2 jobs
    const job1 = await harness.createJob(ho.body.token, {
      service_id: winSvc.id,
      title: 'First-floor window wash',
      description: '12 windows',
      budget: 140,
      location: { city: 'Flower Mound', zip: '75028' },
    });
    const job2 = await harness.createJob(ho.body.token, {
      service_id: treeSvc.id,
      title: 'Trim crape myrtles',
      description: 'Backyard trees',
      budget: 220,
      location: { city: 'Flower Mound', zip: '75028' },
    });
    expect(job1.status).toBe(201);
    expect(job2.status).toBe(201);

    // Edit budget & title on Job 1
    const edit1 = await harness
      .api()
      .put(`/api/jobs/${job1.body.data.id}`)
      .set('Authorization', `Bearer ${ho.body.token}`)
      .send({
        title: 'Full 2-story exterior window wash',
        budget: 215,
      });
    expect(edit1.status).toBe(200);
    expect(edit1.body.data.title).toBe('Full 2-story exterior window wash');
    expect(Number(edit1.body.data.budget)).toBe(215);

    // Cancel Job 2
    const cancel2 = await harness
      .api()
      .delete(`/api/jobs/${job2.body.data.id}`)
      .set('Authorization', `Bearer ${ho.body.token}`);
    expect(cancel2.status).toBe(200);

    // Hire & complete Job 1
    const q1 = await harness.submitQuote(pro.token, job1.body.data.id, {
      amount: 200,
      description: 'All 24 panes + screens',
    });
    await harness.acceptQuote(ho.body.token, q1.body.data.id);
    await harness.completeJob(ho.body.token, job1.body.data.id, {});

    // Verify GET /api/jobs?homeownerId=... shows both jobs with accurate statuses
    const myJobs = await harness.api().get('/api/jobs').query({ homeownerId: ho.body.user.id });
    expect(myJobs.status).toBe(200);
    expect(myJobs.body.count).toBe(2);
    const byId = Object.fromEntries(myJobs.body.data.map((j) => [j.id, j]));
    expect(byId[job1.body.data.id].status).toBe('completed');
    expect(byId[job1.body.data.id].title).toBe('Full 2-story exterior window wash');
    expect(byId[job2.body.data.id].status).toBe('cancelled');

    // Public open board has 0 open jobs remaining
    const publicOpen = await harness.api().get('/api/jobs');
    expect(publicOpen.body.count).toBe(0);
  });

  test('Scenario 4: Unverified Pro blocked (403) -> uploads COI -> Admin verifies -> bids & wins Drywall Patch -> completes & appears verified on public /api/pros/:id', async () => {
    const ho = await harness.registerUser({
      name: 'Carlos Vega',
      email: 'carlos.vega@denton.test',
      role: 'homeowner',
    });
    const proReg = await harness.registerUser({
      name: 'Hannah Brooks',
      email: 'hannah.brooks@dfwpro.test',
      role: 'pro',
    });
    await harness.upsertProProfile(proReg.body.token, { business_name: 'Brooks Drywall & Texture' });

    const drywallSvc = serviceByName('Drywall Patch & Repair');
    const job = await harness.createJob(ho.body.token, {
      service_id: drywallSvc.id,
      title: 'Repair plumbing access hole in master bath',
      description: '18x18 drywall cutout needs patch and knockdown texture.',
      budget: 225,
      location: { city: 'Denton', zip: '76209' },
    });
    expect(job.status).toBe(201);
    const jobId = job.body.data.id;

    // 1. Blocked while unverified
    const blocked1 = await harness.submitQuote(proReg.body.token, jobId, {
      amount: 195,
      description: 'Clean patch & texture match',
    });
    expect(blocked1.status).toBe(403);

    // 2. Uploads COI — still unverified until Admin reviews
    await harness.uploadProCredentials(proReg.body.token, {
      coi: { buffer: SAMPLE_PDF_BUFFER, filename: 'brooks-coi.pdf', contentType: 'application/pdf' },
    });
    const blocked2 = await harness.submitQuote(proReg.body.token, jobId, {
      amount: 195,
      description: 'COI uploaded, pending review',
    });
    expect(blocked2.status).toBe(403);

    // 3. Admin verifies
    const adminToken = mintAdminToken();
    const ver = await harness.verifyPro(adminToken, proReg.body.user.id, true);
    expect(ver.status).toBe(200);

    // 4. Bid succeeds -> accepted -> completed -> reviewed
    const bid = await harness.submitQuote(proReg.body.token, jobId, {
      amount: 195,
      description: 'Now COI verified — ready tomorrow!',
    });
    expect(bid.status).toBe(201);
    await harness.acceptQuote(ho.body.token, bid.body.data.id);
    await harness.completeJob(ho.body.token, jobId, { tip_cents: 500 });
    await harness.submitReview(ho.body.token, jobId, { rating: 5, comment: 'Invisible texture match!' });

    // 5. Public Pro profile displays verified badge, rating, count, and ZERO private doc paths
    const pubPro = await harness.api().get(`/api/pros/${proReg.body.user.id}`);
    expect(pubPro.status).toBe(200);
    expect(pubPro.body.data).toMatchObject({
      user_id: proReg.body.user.id,
      business_name: 'Brooks Drywall & Texture',
      verified: true,
    });
    expect(Number(pubPro.body.data.rating)).toBe(5);
    expect(Number(pubPro.body.data.completed_jobs)).toBe(1);
    expect(Number(pubPro.body.data.review_count)).toBe(1);
    expect(pubPro.body.data.certificate_of_insurance).toBeUndefined();
    expect(pubPro.body.data.business_registration).toBeUndefined();
  });

  test('Scenario 5: Small $35.00 Knob & Lock job verifying $3.00 minimum fee floor + $10.00 tip (100% to Pro) + 5-star review', async () => {
    const ho = await harness.registerUser({
      name: 'Derek Holt',
      email: 'derek.holt@denton.test',
      role: 'homeowner',
    });
    const pro = await harness.createVerifiedPro({
      name: 'Nina Ortiz',
      business_name: 'Denton Quick Hardware',
    });

    const lockSvc = serviceByName('Knob & Lock Install/Replace');
    const job = await harness.createJob(ho.body.token, {
      service_id: lockSvc.id,
      title: 'Replace back patio door handle',
      description: 'New Kwikset handle already purchased on site.',
      budget: 50,
      location: { city: 'Denton', zip: '76205' },
    });
    const jobId = job.body.data.id;

    const quote = await harness.submitQuote(pro.token, jobId, {
      amount: 35,
      description: 'Quick 20-minute swap, $35 flat.',
    });
    expect(quote.status).toBe(201);

    await harness.acceptQuote(ho.body.token, quote.body.data.id);

    const comp = await harness.completeJob(ho.body.token, jobId, { tip_cents: 1000 });
    expect(comp.status).toBe(200);
    expect(comp.body.settlement).toMatchObject({
      agreed_amount_cents: 3500,
      platform_fee_cents: 300, // $3.00 minimum floor (exceeds 6% = $2.10)
      tip_cents: 1000, // 0% fee on tip
      pro_payout_cents: 4200, // (3500 - 300) + 1000
      total_charged_cents: 4500, // 3500 + 1000
    });

    const rev = await harness.submitReview(ho.body.token, jobId, {
      rating: 5,
      comment: 'Fast, friendly, fair flat price!',
    });
    expect(rev.status).toBe(201);

    const pubRevs = await harness.api().get(`/api/pros/${pro.user.id}/reviews`);
    expect(pubRevs.status).toBe(200);
    expect(pubRevs.body.count).toBe(1);
    expect(Number(pubRevs.body.average_rating)).toBe(5);
  });

  test('Scenario 6: Multi-job merit evolution across 3+ DFW Pros — exact 2-decimal ROUND(AVG(rating), 2), zero paid boosts, deterministic tie-breaking', async () => {
    const ho = await harness.registerUser({
      name: 'Community Homeowner',
      email: 'community@denton.test',
      role: 'homeowner',
    });

    const pro1 = await harness.createVerifiedPro({ business_name: 'Pro One Mixed (4.33)' });
    const pro2 = await harness.createVerifiedPro({ business_name: 'Pro Two Earlier (4.50)' });
    const pro3 = await harness.createVerifiedPro({ business_name: 'Pro Three Later (4.50)' });
    const pro4 = await harness.createVerifiedPro({ business_name: 'Pro Four Steady (4.00)' });

    async function runJob(pro, svcName, amount, rating) {
      const svc = serviceByName(svcName);
      const j = await harness.createJob(ho.body.token, {
        service_id: svc.id,
        title: `${svcName} for ${pro.profile.business_name}`,
        description: 'Merit evolution job',
        budget: amount,
        location: { city: 'Denton', zip: '76201' },
      });
      const q = await harness.submitQuote(pro.token, j.body.data.id, { amount, description: 'Fair bid' });
      await harness.acceptQuote(ho.body.token, q.body.data.id);
      await harness.completeJob(ho.body.token, j.body.data.id, {});
      const r = await harness.submitReview(ho.body.token, j.body.data.id, {
        rating,
        comment: `Rated ${rating} stars`,
      });
      expect(r.status).toBe(201);
      return r;
    }

    // Pro 1: 3 jobs rated 5, 4, 4 -> avg = 13/3 = 4.33, completed_jobs = 3
    await runJob(pro1, 'Pressure Washing', 150, 5);
    await runJob(pro1, 'Window Cleaning', 120, 4);
    const pro1Final = await runJob(pro1, 'Gutter Cleaning', 140, 4);
    expect(Number(pro1Final.body.pro_metrics.rating)).toBeCloseTo(4.33, 2);
    expect(Number(pro1Final.body.pro_metrics.completed_jobs)).toBe(3);

    // Pro 2 (created earlier): 2 jobs rated 5, 4 -> avg = 4.50, completed_jobs = 2
    await runJob(pro2, 'Pressure Washing', 160, 5);
    await runJob(pro2, 'Junk Removal', 180, 4);

    // Pro 3 (created later): 2 jobs rated 5, 4 -> avg = 4.50, completed_jobs = 2 (ties Pro 2 on verified, rating, completed_jobs -> loses on created_at ASC)
    await runJob(pro3, 'Drywall Patch & Repair', 170, 5);
    await runJob(pro3, 'Knob & Lock Install/Replace', 75, 4);

    // Pro 4: 2 jobs rated 5, 3 -> avg = 4.00, completed_jobs = 2
    await runJob(pro4, 'Tree & Bush Trimming', 250, 5);
    await runJob(pro4, 'Gutter Cleaning', 130, 3);

    const dir = await harness.api().get('/api/pros');
    expect(dir.status).toBe(200);
    expect(dir.body.count).toBe(4);
    expect(dir.body.data.map((p) => p.business_name)).toEqual([
      'Pro Two Earlier (4.50)', // #1: verified, 4.50, 2 jobs, earlier created_at
      'Pro Three Later (4.50)', // #2: verified, 4.50, 2 jobs, later created_at
      'Pro One Mixed (4.33)', // #3: verified, 4.33, 3 jobs
      'Pro Four Steady (4.00)', // #4: verified, 4.00, 2 jobs
    ]);
    expect(Number(dir.body.data[2].rating)).toBeCloseTo(4.33, 2);
  });
});
