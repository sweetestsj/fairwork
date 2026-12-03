import axios from 'axios';
import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { api } from '../../services/api';
import {
  CANONICAL_LAUNCH_SERVICES,
  calculateSettlementCents,
  createFairWorkSimulator,
  installApiSimulator,
  renderAppAt,
  type FairWorkApiSimulator,
  type InstalledApiSimulator,
} from './helpers/apiSimulator';

describe('Frontend E2E Harness Self-Check (Transport Boundary & Baseline App)', () => {
  let sim: FairWorkApiSimulator;
  let installed: InstalledApiSimulator;

  beforeEach(() => {
    localStorage.clear();
    window.history.pushState({}, '', '/');
    sim = createFairWorkSimulator();
    installed = installApiSimulator(sim);
  });

  afterEach(() => {
    installed.teardown();
    localStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('intercepts real api.get/post/put/delete calls and propagates Authorization Bearer token via api interceptor', async () => {
    const { user, token } = sim.seedUser({
      name: 'Alice Homeowner',
      email: 'alice@denton.test',
      role: 'homeowner',
    });
    localStorage.setItem('token', token);

    const servicesRes = await api.get('/services');
    expect(servicesRes.status).toBe(200);
    expect(servicesRes.data.data).toHaveLength(7);

    const pressureWash = CANONICAL_LAUNCH_SERVICES[0];
    const createRes = await api.post('/jobs', {
      service_id: pressureWash.id,
      title: 'Driveway wash on Oak St',
      description: '2-car driveway and front walkway.',
      budget: 200,
      location: { city: 'Denton', zip: '76201' },
    });
    expect(createRes.status).toBe(201);
    const createdId: string = createRes.data.data.id;
    expect(createRes.data.data.homeowner_id).toBe(user.id);

    const updateRes = await api.put(`/jobs/${createdId}`, {
      title: 'Driveway & Patio Wash on Oak St',
      budget: 240,
    });
    expect(updateRes.status).toBe(200);
    expect(updateRes.data.data.title).toBe('Driveway & Patio Wash on Oak St');
    expect(updateRes.data.data.budget).toBe(240);

    const deleteRes = await api.delete(`/jobs/${createdId}`);
    expect(deleteRes.status).toBe(200);
    expect(deleteRes.data.data.status).toBe('cancelled');

    const postReq = sim.getRequests().find((r) => r.method === 'POST' && r.path === '/jobs');
    expect(postReq?.headers.authorization).toBe(`Bearer ${token}`);
  });

  it('rejects non-2xx responses with genuine AxiosError and supports globalThis.fetch delegation', async () => {
    let caught: unknown;
    try {
      await api.post('/auth/login', { email: 'nobody@denton.test', password: 'wrong' });
    } catch (err) {
      caught = err;
    }

    expect(axios.isAxiosError(caught)).toBe(true);
    if (axios.isAxiosError(caught)) {
      expect(caught.response?.status).toBe(401);
      expect(caught.response?.data?.message).toMatch(/invalid/i);
    }

    const fetchRes = await fetch('http://localhost:3000/api/services');
    expect(fetchRes.status).toBe(200);
    const fetchJson = (await fetchRes.json()) as { data: unknown[] };
    expect(fetchJson.data).toHaveLength(7);
  });

  it('validates FormData credential uploads, preserves sibling docs, and blocks PUT /api/pros/me mass assignment', async () => {
    const { user, token } = sim.seedUser({
      name: 'Sam SoleProp',
      email: 'sam@dfwpro.test',
      role: 'pro',
    });
    localStorage.setItem('token', token);

    // First upload COI only
    const coiForm = new FormData();
    coiForm.append('certificate_of_insurance', new File(['pdf-bytes'], 'coi.pdf', { type: 'application/pdf' }));
    const coiRes = await api.post('/pros/credentials', coiForm);
    expect(coiRes.status).toBe(200);
    expect(coiRes.data.profile.certificate_of_insurance).toContain('coi.pdf');
    expect(coiRes.data.profile.business_registration).toBeNull();
    expect(coiRes.data.profile.verified).toBe(false);

    // Second upload Business Registration only -> COI MUST be preserved
    const regForm = new FormData();
    regForm.append('business_registration', new File(['img-bytes'], 'tx-id.png', { type: 'image/png' }));
    const regRes = await api.post('/pros/credentials', regForm);
    expect(regRes.status).toBe(200);
    expect(regRes.data.profile.certificate_of_insurance).toContain('coi.pdf');
    expect(regRes.data.profile.business_registration).toContain('tx-id.png');

    // Invalid MIME type rejected with 400
    const badMimeForm = new FormData();
    badMimeForm.append('certificate_of_insurance', new File(['script'], 'bad.exe', { type: 'application/octet-stream' }));
    await expect(api.post('/pros/credentials', badMimeForm)).rejects.toMatchObject({
      response: { status: 400 },
    });

    // Oversized > 5MB rejected with 400
    const bigBytes = new Uint8Array(5 * 1024 * 1024 + 10);
    const bigForm = new FormData();
    bigForm.append('certificate_of_insurance', new File([bigBytes], 'huge.pdf', { type: 'application/pdf' }));
    await expect(api.post('/pros/credentials', bigForm)).rejects.toMatchObject({
      response: { status: 400 },
    });

    // Mass-assignment attempt on PUT /api/pros/me cannot self-verify or overwrite credentials
    const updateRes = await api.put('/pros/me', {
      business_name: 'Sam Denton Handyman',
      verified: true,
      rating: 5,
      completed_jobs: 99,
      certificate_of_insurance: null,
    });
    expect(updateRes.status).toBe(200);
    expect(updateRes.data.profile.user_id).toBe(user.id);
    expect(updateRes.data.profile.business_name).toBe('Sam Denton Handyman');
    expect(updateRes.data.profile.verified).toBe(false);
    expect(updateRes.data.profile.rating).toBe(0);
    expect(updateRes.data.profile.completed_jobs).toBe(0);
    expect(updateRes.data.profile.certificate_of_insurance).toContain('coi.pdf');
  });

  it('enforces exact integer-cents 6% ($3.00 min) fee and 100% Pro tip math across $35, $50, $51, and $250 jobs', async () => {
    // Pure math boundary checks
    expect(calculateSettlementCents(35, 1000)).toEqual({
      agreed_amount_cents: 3500,
      platform_fee_cents: 300, // $3.00 min floor (> $2.10)
      tip_cents: 1000,
      pro_payout_cents: 4200, // $32.00 + $10.00 (100% tip)
      total_charged_cents: 4500,
    });
    expect(calculateSettlementCents(50, 0)).toEqual({
      agreed_amount_cents: 5000,
      platform_fee_cents: 300, // 6% of $50 = $3.00 exact threshold
      tip_cents: 0,
      pro_payout_cents: 4700,
      total_charged_cents: 5000,
    });
    expect(calculateSettlementCents(51, 500)).toEqual({
      agreed_amount_cents: 5100,
      platform_fee_cents: 306, // 6% of $51 = $3.06
      tip_cents: 500,
      pro_payout_cents: 5294,
      total_charged_cents: 5600,
    });
    expect(calculateSettlementCents(250, 2000)).toEqual({
      agreed_amount_cents: 25000,
      platform_fee_cents: 1500, // 6% of $250 = $15.00
      tip_cents: 2000,
      pro_payout_cents: 25500,
      total_charged_cents: 27000,
    });

    // End-to-end API completion check
    const { user: homeowner, token: hwToken } = sim.seedUser({
      name: 'Taylor Homeowner',
      email: 'taylor@denton.test',
      role: 'homeowner',
    });
    const { user: proUser } = sim.seedUser({
      name: 'Pat Pro',
      email: 'pat@dfwpro.test',
      role: 'pro',
    });
    sim.seedPro({ user_id: proUser.id, business_name: 'Pat Locksmith', verified: true });
    const job = sim.seedJob({
      homeowner_id: homeowner.id,
      service_name: 'Knob & Lock Install/Replace',
      title: 'Replace front deadbolt',
      description: 'Install new brass deadbolt.',
      budget: 45,
      status: 'open',
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: proUser.id,
      amount: 35,
      description: 'Quick deadbolt swap.',
      status: 'accepted',
    });

    localStorage.setItem('token', hwToken);
    const completeRes = await api.post(`/jobs/${job.id}/complete`, { tip_cents: 1000 });
    expect(completeRes.status).toBe(200);
    expect(completeRes.data.settlement.platform_fee_cents).toBe(300);
    expect(completeRes.data.settlement.tip_cents).toBe(1000);
    expect(completeRes.data.settlement.pro_payout_cents).toBe(4200);
    expect(completeRes.data.settlement.total_charged_cents).toBe(4500);
  });

  it('enforces strict 4-level merit ranking tie-breakers and zero upload-path leaks on /api/pros', async () => {
    const p1 = sim.seedUser({ name: 'Early Tied', email: 'early@dfw.test', role: 'pro' }).user;
    const p2 = sim.seedUser({ name: 'Late Tied', email: 'late@dfw.test', role: 'pro' }).user;
    const p3 = sim.seedUser({ name: 'High Jobs', email: 'jobs@dfw.test', role: 'pro' }).user;
    const p4 = sim.seedUser({ name: 'Top Rated', email: 'top@dfw.test', role: 'pro' }).user;
    const p5 = sim.seedUser({ name: 'Unverified Star', email: 'unver@dfw.test', role: 'pro' }).user;

    sim.seedPro({
      user_id: p5.id,
      business_name: 'Unverified Five Star',
      verified: false,
      rating: 5.0,
      completed_jobs: 50,
      certificate_of_insurance: 'uploads/secret-coi-5.pdf',
      created_at: '2026-01-01T00:00:00.000Z',
    });
    sim.seedPro({
      user_id: p2.id,
      business_name: 'Later Tied Pro',
      verified: true,
      rating: 4.8,
      completed_jobs: 5,
      certificate_of_insurance: 'uploads/secret-coi-2.pdf',
      created_at: '2026-03-01T00:00:00.000Z',
    });
    sim.seedPro({
      user_id: p1.id,
      business_name: 'Earlier Tied Pro',
      verified: true,
      rating: 4.8,
      completed_jobs: 5,
      certificate_of_insurance: 'uploads/secret-coi-1.pdf',
      created_at: '2026-02-01T00:00:00.000Z',
    });
    sim.seedPro({
      user_id: p3.id,
      business_name: 'More Completed Pro',
      verified: true,
      rating: 4.8,
      completed_jobs: 12,
      created_at: '2026-04-01T00:00:00.000Z',
    });
    sim.seedPro({
      user_id: p4.id,
      business_name: 'Highest Rated Verified Pro',
      verified: true,
      rating: 4.95,
      completed_jobs: 3,
      created_at: '2026-05-01T00:00:00.000Z',
    });

    const listRes = await api.get('/pros');
    expect(listRes.status).toBe(200);
    const names = listRes.data.data.map((p: { business_name: string }) => p.business_name);
    expect(names).toEqual([
      'Highest Rated Verified Pro',
      'More Completed Pro',
      'Earlier Tied Pro',
      'Later Tied Pro',
      'Unverified Five Star',
    ]);

    const serialized = JSON.stringify(listRes.data);
    expect(serialized).not.toContain('secret-coi');
    expect(serialized).not.toContain('certificate_of_insurance');
    expect(serialized).not.toContain('business_registration');

    const profileRes = await api.get(`/pros/${p1.id}`);
    expect(profileRes.status).toBe(200);
    expect(profileRes.data.data.business_name).toBe('Earlier Tied Pro');
    expect(JSON.stringify(profileRes.data)).not.toContain('secret-coi');
  });

  it('renders baseline <App /> routes (/, /services, /jobs, /login, /register) cleanly with zero act warnings', async () => {
    const user = userEvent.setup();
    const { user: hw } = sim.seedUser({
      name: 'Jordan Denton',
      email: 'jordan@denton.test',
      role: 'homeowner',
    });
    sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Gutter Cleaning',
      title: 'Two-story gutter cleanout',
      description: 'Clear oak leaves from front and back gutters.',
      budget: 185,
      location: { city: 'Denton', zip: '76201' },
    });

    const { unmount } = renderAppAt('/');
    expect(await screen.findByRole('heading', { level: 1 })).toBeInTheDocument();

    // Navigate via real navigation links to /services
    await user.click(within(screen.getByRole('navigation')).getByRole('link', { name: /services/i }));
    expect(await screen.findByText('Pressure Washing')).toBeInTheDocument();
    expect(screen.getByText('Gutter Cleaning')).toBeInTheDocument();

    // Navigate to /jobs
    await user.click(
      within(screen.getByRole('navigation')).getByRole('link', { name: /^(open |browse |find )?jobs$/i })
    );
    expect(await screen.findByText('Two-story gutter cleanout')).toBeInTheDocument();

    // Navigate to /login
    await user.click(
      within(screen.getByRole('navigation')).getByRole('link', { name: /log\s*in|sign in/i })
    );
    expect(await screen.findByLabelText(/email/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/password/i)).toBeInTheDocument();

    // Navigate to /register
    await user.click(
      within(screen.getByRole('navigation')).getByRole('link', { name: /register|sign up|get started/i })
    );
    expect(await screen.findByLabelText(/full name|name/i)).toBeInTheDocument();

    await waitFor(() => {
      expect(window.location.pathname).toBe('/register');
    });
    unmount();
  });

  it('enforces sortBy, UTC datePosted, duck-typed FormData/File, boolean rejection, services ?category=, SimReview reviewer_id/reviewee_id, and PUT /jobs serviceId fallback', async () => {
    // 1. GET /api/services?category= filtering
    const extServices = await api.get('/services', { params: { category: 'Exterior Cleaning' } });
    expect(extServices.status).toBe(200);
    expect(extServices.data.count).toBe(3);
    expect(
      extServices.data.data.every((s: { category: string }) => s.category === 'Exterior Cleaning')
    ).toBe(true);

    // 2. Seed homeowner, pro, and jobs across dates & budgets
    const { user: hw, token: hwToken } = sim.seedUser({
      name: 'Casey Denton',
      email: 'casey@denton.test',
      role: 'homeowner',
    });
    const { user: pro, token: proToken } = sim.seedUser({
      name: 'Drew Pro',
      email: 'drew@dfwpro.test',
      role: 'pro',
    });
    sim.seedPro({ user_id: pro.id, business_name: 'Drew Denton Services', verified: true });

    // Early-morning UTC timestamp (would shift to previous calendar day in America/Chicago if using toDateString)
    const jobCheapEarly = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Pressure Washing',
      title: 'Cheap Early Job',
      description: 'Early UTC timestamp.',
      budget: 100,
      created_at: '2026-06-01T01:30:00.000Z',
    });
    const jobMid = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Window Cleaning',
      title: 'Mid Same-Day Job',
      description: 'Midday UTC timestamp.',
      budget: 250,
      created_at: '2026-06-01T14:00:00.000Z',
    });
    sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Gutter Cleaning',
      title: 'Expensive Next-Day Job',
      description: 'Next day UTC timestamp.',
      budget: 400,
      created_at: '2026-06-02T12:00:00.000Z',
    });

    // 3. UTC YYYY-MM-DD datePosted filtering
    const june1Jobs = await api.get('/jobs', { params: { datePosted: '2026-06-01' } });
    expect(june1Jobs.status).toBe(200);
    expect(june1Jobs.data.count).toBe(2);
    expect(
      june1Jobs.data.data.map((j: { title: string }) => j.title).sort()
    ).toEqual(['Cheap Early Job', 'Mid Same-Day Job']);

    // 4. GET /api/jobs?sortBy= ordering
    const priceAsc = await api.get('/jobs', { params: { sortBy: 'price_asc' } });
    expect(priceAsc.data.data.map((j: { title: string }) => j.title)).toEqual([
      'Cheap Early Job',
      'Mid Same-Day Job',
      'Expensive Next-Day Job',
    ]);
    const priceDesc = await api.get('/jobs', { params: { sortBy: 'budget_desc' } });
    expect(priceDesc.data.data.map((j: { title: string }) => j.title)).toEqual([
      'Expensive Next-Day Job',
      'Mid Same-Day Job',
      'Cheap Early Job',
    ]);
    const dateAsc = await api.get('/jobs', { params: { sortBy: 'date_asc' } });
    expect(dateAsc.data.data.map((j: { title: string }) => j.title)).toEqual([
      'Cheap Early Job',
      'Mid Same-Day Job',
      'Expensive Next-Day Job',
    ]);

    // 5. PUT /api/jobs/:id legacy serviceId fallback
    localStorage.setItem('token', hwToken);
    const gutter = sim.getServiceByName('Gutter Cleaning');
    const putLegacy = await api.put(`/jobs/${jobCheapEarly.id}`, { serviceId: gutter.id });
    expect(putLegacy.status).toBe(200);
    expect(putLegacy.data.data.service_id).toBe(gutter.id);
    expect(putLegacy.data.data.service_name).toBe('Gutter Cleaning');

    // 6. Duck-typed FormData & File (cross-realm safe) on POST /api/pros/credentials
    const crossRealmFile = { name: 'cross-realm-coi.pdf', type: 'application/pdf', size: 1024 };
    const crossRealmForm = {
      get: (field: string) => (field === 'certificate_of_insurance' ? crossRealmFile : null),
      getAll: (field: string) => (field === 'certificate_of_insurance' ? [crossRealmFile] : []),
    };
    const duckUploadRes = sim.handleRequest(
      'POST',
      'http://localhost:3000/api/pros/credentials',
      { authorization: `Bearer ${proToken}` },
      crossRealmForm
    );
    expect(duckUploadRes.status).toBe(200);
    expect(
      (duckUploadRes.data as { profile: { certificate_of_insurance: string } }).profile
        .certificate_of_insurance
    ).toContain('cross-realm-coi.pdf');

    // 7. Boolean rejection on tip_cents, tip_amount, and rating + reviewer_id/reviewee_id on SimReview
    sim.seedQuote({
      job_id: jobMid.id,
      pro_id: pro.id,
      amount: 200,
      description: 'Accepted quote.',
      status: 'accepted',
    });

    await expect(api.post(`/jobs/${jobMid.id}/complete`, { tip_cents: true })).rejects.toMatchObject(
      { response: { status: 400 } }
    );
    await expect(
      api.post(`/jobs/${jobMid.id}/complete`, { tip_amount: true })
    ).rejects.toMatchObject({ response: { status: 400 } });

    const validComplete = await api.post(`/jobs/${jobMid.id}/complete`, { tip_cents: 500 });
    expect(validComplete.status).toBe(200);

    await expect(
      api.post(`/jobs/${jobMid.id}/reviews`, { rating: true, comment: 'Boolean rating' })
    ).rejects.toMatchObject({ response: { status: 400 } });

    const reviewRes = await api.post(`/jobs/${jobMid.id}/reviews`, {
      rating: 5,
      comment: 'Verified DTO parity check.',
    });
    expect(reviewRes.status).toBe(201);
    expect(reviewRes.data.data.reviewer_id).toBe(hw.id);
    expect(reviewRes.data.data.reviewee_id).toBe(pro.id);
    expect(reviewRes.data.data.homeowner_id).toBe(hw.id);
    expect(reviewRes.data.data.pro_id).toBe(pro.id);
  });
});
