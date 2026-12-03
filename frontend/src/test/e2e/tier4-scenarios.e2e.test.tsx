import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  createFairWorkSimulator,
  installApiSimulator,
  renderAppAt,
  type FairWorkApiSimulator,
  type InstalledApiSimulator,
} from './helpers/apiSimulator';
import {
  enterCustomTip,
  expectDomOrder,
  fillControl,
  findButtonForCard,
  findFormControl,
  findSubmitButtonForControl,
  selectStarRating,
  selectTipPreset,
  waitForAuthHydrated,
} from './helpers/uiHelpers';

describe('Tier 4 — Real-World Denton County Browser Workloads', () => {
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

  it('Scenario 1: Denton County Pressure Washing complete lifecycle (Landing -> Login -> Post Job -> 3-Quote Compare -> Hire -> $15 Tip Completion -> 5-Star Review -> #1 Merit Rank on /pros & /pros/:id)', async () => {
    const user = userEvent.setup();

    // Seed Denton Homeowner + 3 competing DFW Verified Pros
    sim.seedUser({
      name: 'Sarah Denton',
      email: 'sarah@denton.test',
      password: 'Password123!',
      role: 'homeowner',
    });
    const proTop = sim.seedUser({ name: 'Alex Top', email: 'alex@dfw.test', role: 'pro' }).user;
    const proBudget = sim.seedUser({ name: 'Bob Budget', email: 'bob@dfw.test', role: 'pro' }).user;
    const proMid = sim.seedUser({ name: 'Chris Mid', email: 'chris@dfw.test', role: 'pro' }).user;

    sim.seedPro({
      user_id: proTop.id,
      business_name: 'Red River Denton Pressure Wash',
      verified: true,
      rating: 4.9,
      completed_jobs: 15,
    });
    sim.seedPro({
      user_id: proBudget.id,
      business_name: 'Quick Spray DFW',
      verified: true,
      rating: 4.3,
      completed_jobs: 4,
    });
    sim.seedPro({
      user_id: proMid.id,
      business_name: 'Cross Timbers Exterior',
      verified: true,
      rating: 4.6,
      completed_jobs: 9,
    });

    const pwService = sim.getServiceByName('Pressure Washing');

    // Step 1: Guest visits / and clicks Pressure Washing card
    const { unmount } = renderAppAt('/');
    expect((await screen.findAllByText(/denton county/i)).length).toBeGreaterThan(0);
    const pwLink = screen
      .getAllByRole('link')
      .find((l) => (l.getAttribute('href') ?? '').includes(`serviceId=${pwService.id}`));
    expect(pwLink).toBeDefined();
    await user.click(pwLink!);

    // Guest is redirected to /login
    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
    });

    // Step 2: Homeowner logs in -> lands on /dashboard
    await fillControl(user, await findFormControl(/email/i), 'sarah@denton.test');
    await fillControl(user, await findFormControl(/password/i), 'Password123!');
    await user.click(screen.getByRole('button', { name: /log\s*in|sign in/i }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/dashboard');
    });
    unmount();

    // Step 3: Homeowner posts Pressure Washing job in Denton 76201
    const postRender = renderAppAt(`/jobs/new?serviceId=${pwService.id}`);
    const serviceSelect = (await findFormControl(/service/i, 'combobox')) as HTMLSelectElement;
    await waitFor(() => {
      expect(serviceSelect.value).toBe(pwService.id);
    });

    await fillControl(user, await findFormControl(/title/i), 'Pressure wash 3-car Denton driveway');
    await fillControl(user, await findFormControl(/budget/i), '260');
    await fillControl(user, await findFormControl(/city/i), 'Denton');
    await fillControl(user, await findFormControl(/zip/i), '76201');
    await fillControl(
      user,
      await findFormControl(/description|details|scope/i),
      'Full 3-car driveway, front walkway, and porch concrete cleaning.'
    );
    await user.click(screen.getByRole('button', { name: /post.*job|submit|create/i }));

    await waitFor(() => {
      expect(sim.getJobsState()).toHaveLength(1);
    });
    const postedJob = sim.getJobsState()[0];
    postRender.unmount();

    // 3 competing verified DFW Pros submit $0-lead-fee quotes
    sim.seedQuote({
      job_id: postedJob.id,
      pro_id: proBudget.id,
      amount: 220,
      description: 'Basic pressure wash, next Friday.',
    });
    const winningQuote = sim.seedQuote({
      job_id: postedJob.id,
      pro_id: proTop.id,
      amount: 250,
      description: 'Commercial surface cleaner + oil degreasing + post-treatment.',
    });
    sim.seedQuote({
      job_id: postedJob.id,
      pro_id: proMid.id,
      amount: 275,
      description: 'Includes curb wash and sealer option.',
    });

    // Step 4: Homeowner inspects /jobs/:id side-by-side Quote Comparison and hires Red River Denton Pressure Wash
    const detailRender = renderAppAt(`/jobs/${postedJob.id}`);
    expect(await screen.findByText('Red River Denton Pressure Wash')).toBeInTheDocument();
    expect(screen.getByText('Quick Spray DFW')).toBeInTheDocument();
    expect(screen.getByText('Cross Timbers Exterior')).toBeInTheDocument();

    const hireTopBtn = findButtonForCard('Red River Denton Pressure Wash', /accept|hire/i);
    await user.click(hireTopBtn);

    const confirmBtn = screen.queryByRole('button', { name: /confirm/i });
    if (confirmBtn) {
      await user.click(confirmBtn);
    }

    await waitFor(() => {
      expect(sim.getJobState(postedJob.id)?.status).toBe('in_progress');
      expect(sim.getJobState(postedJob.id)?.accepted_quote_id).toBe(winningQuote.id);
    });

    // Step 5: Homeowner approves completion with $15 tip (6% fee = $15.00, 100% tip = $15.00, Pro payout = $250.00, Total = $265.00)
    await enterCustomTip(user, '15');

    await user.click(
      screen.getByRole('button', { name: /approve.*(work|complete)|mark.*complete|complete.*pay/i })
    );
    const confirmCompleteBtn = screen.queryByRole('button', { name: /confirm.*(mark|complete)/i });
    if (confirmCompleteBtn) {
      await user.click(confirmCompleteBtn);
    }

    await waitFor(() => {
      const done = sim.getJobState(postedJob.id);
      expect(done?.status).toBe('completed');
      expect(done?.agreed_amount_cents).toBe(25000);
      expect(done?.platform_fee_cents).toBe(1500);
      expect(done?.tip_cents).toBe(1500);
      expect(done?.pro_payout_cents).toBe(25000);
      expect(done?.total_charged_cents).toBe(26500);
    });

    // Step 6: Submit 5-star verified review
    await selectStarRating(user, 5);
    await fillControl(
      user,
      await findFormControl(/comment|review|experience|feedback/i),
      'Our Denton driveway has never looked cleaner — worth every penny!'
    );
    await user.click(
      screen.getByRole('button', { name: /submit.*review|post.*review|leave.*review/i })
    );

    await waitFor(() => {
      expect(sim.getReviewsState()).toHaveLength(1);
    });
    detailRender.unmount();

    // Step 7: Visit /pros and verify Red River Denton Pressure Wash is ranked #1, then open /pros/:id
    const dirRender = renderAppAt('/pros');
    expect(await screen.findByText('Red River Denton Pressure Wash')).toBeInTheDocument();
    expectDomOrder([
      'Red River Denton Pressure Wash',
      'Cross Timbers Exterior',
      'Quick Spray DFW',
    ]);

    const proProfileLink = screen
      .getAllByRole('link')
      .find((l) => (l.getAttribute('href') ?? '').includes(`/pros/${proTop.id}`));
    expect(proProfileLink).toBeDefined();
    await user.click(proProfileLink!);

    expect(
      await screen.findByText(/Our Denton driveway has never looked cleaner/i)
    ).toBeInTheDocument();
    dirRender.unmount();
  });

  it('Scenario 2: DFW Sole Proprietor onboarding (Register -> /dashboard -> /profile 404 handled -> business name without license -> COI & Photo ID upload -> Admin verify -> $0 Lead Fee winning bid)', async () => {
    const user = userEvent.setup();
    const hw = sim.seedUser({
      name: 'David Homeowner',
      email: 'david@denton.test',
      role: 'homeowner',
    }).user;
    const job = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Tree & Bush Trimming',
      title: 'Trim backyard crape myrtles in Corinth',
      description: 'Prune 4 mature crape myrtles and bag clippings.',
      budget: 230,
      location: { city: 'Corinth', zip: '76210' },
    });

    // Step 1: Sole Proprietor registers as Pro
    const regRender = renderAppAt('/register');
    await fillControl(user, await findFormControl(/full name|name/i), 'Jordan SoleProp');
    await fillControl(user, await findFormControl(/email/i), 'jordan-sole@dfwpro.test');
    await user.selectOptions(await findFormControl(/account type|role/i, 'combobox'), 'pro');

    const pwInputs = screen.getAllByLabelText(/password/i);
    await fillControl(user, pwInputs[0], 'SoleProp123!');
    if (pwInputs.length > 1) {
      await fillControl(user, pwInputs[1], 'SoleProp123!');
    }
    await user.click(screen.getByRole('button', { name: /register|create account|sign up/i }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/dashboard');
    });

    // Step 2: Visit /profile — brand-new 404 handled cleanly without fatal error
    await user.click(within(screen.getByRole('navigation')).getByRole('link', { name: /profile/i }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/profile');
    });
    expect((await screen.findAllByText(/Jordan SoleProp/)).length).toBeGreaterThan(0);

    // Save business name with NO license number (sole proprietor)
    const editBtn = screen.queryByRole('button', { name: /edit/i });
    if (editBtn) {
      await user.click(editBtn);
    }
    const businessInput = await findFormControl(/business name/i);
    await fillControl(user, businessInput, 'Jordan Denton Yard Care');
    await user.click(findSubmitButtonForControl(businessInput, /save|update/i));

    // Upload COI PDF + Sole Proprietor Photo ID PNG
    const coiInput = await screen.findByLabelText(/certificate of insurance|coi/i);
    await user.upload(
      coiInput,
      new File(['%PDF-1.4 sole-coi'], 'jordan-coi.pdf', { type: 'application/pdf' })
    );
    const idInput = await screen.findByLabelText(/business registration|photo id|sole proprietor/i);
    await waitFor(() => {
      expect(idInput).not.toBeDisabled();
    });
    await user.upload(
      idInput,
      new File(['png-bytes'], 'tx-dl-photo-id.png', { type: 'image/png' })
    );

    const uploadBtn = screen.queryByRole('button', { name: /upload|submit.*credential/i });
    if (uploadBtn) {
      await user.click(uploadBtn);
    }

    await waitFor(() => {
      const allProsRes = sim.handleRequest('GET', 'http://localhost:3000/api/pros', {}, undefined);
      const list = (allProsRes.data as { data: Array<{ user_id: string; business_name: string }> }).data;
      const entry = list.find((p) => p.business_name === 'Jordan Denton Yard Care');
      expect(entry).toBeDefined();
      const internal = sim.getProState(entry!.user_id);
      expect(internal?.certificate_of_insurance).toContain('jordan-coi.pdf');
      expect(internal?.business_registration).toContain('tx-dl-photo-id.png');
    });
    regRender.unmount();

    // Step 3: Before admin approval, opening /jobs/:id shows verification banner (no bid button)
    const unverifiedView = renderAppAt(`/jobs/${job.id}`);
    await waitForAuthHydrated();
    expect(await screen.findByText('Trim backyard crape myrtles in Corinth')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /submit.*quote|submit.*bid|send.*quote|place.*bid/i })
    ).not.toBeInTheDocument();
    unverifiedView.unmount();

    // Step 4: Admin verifies Jordan -> opens /jobs/:id and submits $0 lead fee quote
    const prosRes = sim.handleRequest('GET', 'http://localhost:3000/api/pros', {}, undefined);
    const jordan = (prosRes.data as { data: Array<{ user_id: string; business_name: string }> }).data.find(
      (p) => p.business_name === 'Jordan Denton Yard Care'
    );
    expect(jordan).toBeDefined();
    sim.verifyPro(jordan!.user_id, true);

    const verifiedView = renderAppAt(`/jobs/${job.id}`);
    expect(await screen.findByText('Trim backyard crape myrtles in Corinth')).toBeInTheDocument();
    await waitFor(() => {
      expect(document.body.textContent ?? '').toMatch(
        /\$0 lead fee|zero lead fee|no lead fee|bid free|free to bid|free quote/i
      );
    });

    await fillControl(
      user,
      await findFormControl(/amount|price|quote amount|bid amount/i, 'spinbutton'),
      '215'
    );
    await fillControl(
      user,
      await findFormControl(/description|note|scope|message|proposal/i),
      'Hand-pruned crape myrtles with full yard sweep included.'
    );
    await user.click(
      screen.getByRole('button', { name: /submit.*quote|submit.*bid|send.*quote|place.*bid/i })
    );

    await waitFor(() => {
      expect(sim.getQuotesState()).toHaveLength(1);
      expect(sim.getQuotesState()[0].amount).toBe(215);
    });
    expect(await screen.findByText(/\$215/)).toBeInTheDocument();
    verifiedView.unmount();
  });

  it('Scenario 3: Small $35 Knob & Lock job completion ($3.00 min fee floor, $10.00 100% Pro tip, $42.00 Pro payout, $45.00 total charged, verified review unlock)', async () => {
    const user = userEvent.setup();
    const hw = sim.seedUser({
      name: 'Priya Denton',
      email: 'priya@denton.test',
      role: 'homeowner',
    }).user;
    const pro = sim.seedUser({
      name: 'Manny Hardware',
      email: 'manny@dfw.test',
      role: 'pro',
    }).user;
    sim.seedPro({
      user_id: pro.id,
      business_name: 'Manny Denton Lock & Hardware',
      verified: true,
      rating: 4.8,
      completed_jobs: 12,
    });

    const job = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Knob & Lock Install/Replace',
      title: 'Replace pantry door passage knob',
      description: 'Swap satin nickel passage knob on pantry door.',
      budget: 40,
      location: { city: 'Denton', zip: '76205' },
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: pro.id,
      amount: 35,
      description: 'Quick 20-minute knob swap.',
      status: 'accepted',
    });
    sim.loginAs('priya@denton.test');

    renderAppAt(`/jobs/${job.id}`);
    expect(await screen.findByText('Replace pantry door passage knob')).toBeInTheDocument();

    // Select $10.00 tip (100% to Pro)
    await selectTipPreset(user, 10);

    // Pre-completion live breakdown MUST reflect $3.00 min fee, $42.00 Pro payout, $45.00 total
    await waitFor(() => {
      const body = document.body.textContent ?? '';
      expect(body).toMatch(/\$3\.00/);
      expect(body).toMatch(/\$42(\.00)?/);
      expect(body).toMatch(/\$45(\.00)?/);
    });

    await user.click(
      screen.getByRole('button', { name: /approve.*(work|complete)|mark.*complete|complete.*pay/i })
    );
    const confirmCompleteBtn = screen.queryByRole('button', { name: /confirm.*(mark|complete)/i });
    if (confirmCompleteBtn) {
      await user.click(confirmCompleteBtn);
    }

    await waitFor(() => {
      const done = sim.getJobState(job.id);
      expect(done?.status).toBe('completed');
      expect(done?.agreed_amount_cents).toBe(3500);
      expect(done?.platform_fee_cents).toBe(300);
      expect(done?.tip_cents).toBe(1000);
      expect(done?.pro_payout_cents).toBe(4200);
      expect(done?.total_charged_cents).toBe(4500);
      expect(done?.paid_at).not.toBeNull();
    });

    // Receipt rendered + verified review form unlocked
    await waitFor(() => {
      const bodyAfter = document.body.textContent ?? '';
      expect(bodyAfter).toMatch(/\$3\.00/);
      expect(bodyAfter).toMatch(/\$42\.00|\$42\b/);
      expect(bodyAfter).toMatch(/\$45\.00|\$45\b/);
    });

    await selectStarRating(user, 5);
    await fillControl(
      user,
      await findFormControl(/comment|review|experience|feedback/i),
      'Super quick hardware swap and zero mess!'
    );
    await user.click(
      screen.getByRole('button', { name: /submit.*review|post.*review|leave.*review/i })
    );

    await waitFor(() => {
      expect(sim.getReviewsState()).toHaveLength(1);
      expect(sim.getReviewsState()[0].rating).toBe(5);
    });
  });
});
