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
  expectDomOrder,
  fillControl,
  findButtonForCard,
  findEditContainer,
  findFormControl,
  findSubmitButtonForControl,
  selectStarRating,
  selectTipPreset,
} from './helpers/uiHelpers';

describe('Tier 3 — Frontend Cross-Feature Pairwise User Journeys', () => {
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

  it('Journey 1: Landing 7 Services click -> /jobs/new?serviceId=... preselected -> submit Denton job -> appears on /dashboard & /jobs', async () => {
    const user = userEvent.setup();
    sim.seedUser({
      name: 'Clara Homeowner',
      email: 'clara@denton.test',
      role: 'homeowner',
    });
    sim.loginAs('clara@denton.test');

    const gutterService = sim.getServiceByName('Gutter Cleaning');
    renderAppAt('/');

    await screen.findByText('Gutter Cleaning');
    const gutterLink = screen
      .getAllByRole('link')
      .find((l) => (l.getAttribute('href') ?? '').includes(`serviceId=${gutterService.id}`));
    expect(gutterLink).toBeDefined();

    await user.click(gutterLink!);

    const serviceSelect = (await findFormControl(/service/i, 'combobox')) as HTMLSelectElement;
    await waitFor(() => {
      expect(window.location.pathname).toBe('/jobs/new');
      expect(serviceSelect.value).toBe(gutterService.id);
    });

    await fillControl(user, await findFormControl(/title/i), 'Autumn Gutter Flush on Scripture St');
    await fillControl(user, await findFormControl(/budget/i), '195');
    await fillControl(user, await findFormControl(/city/i), 'Denton');
    await fillControl(user, await findFormControl(/zip/i), '76201');
    await fillControl(
      user,
      await findFormControl(/description|details|scope/i),
      'Two-story colonial home with pecan leaves in gutters.'
    );

    await user.click(screen.getByRole('button', { name: /post.*job|submit|create/i }));

    await waitFor(() => {
      expect(sim.getJobsState()).toHaveLength(1);
    });

    // Navigate to Homeowner Dashboard
    const nav = screen.getByRole('navigation');
    await user.click(within(nav).getByRole('link', { name: /dashboard/i }));
    expect(await screen.findByText('Autumn Gutter Flush on Scripture St')).toBeInTheDocument();

    // Navigate to Jobs Board
    await user.click(
      within(screen.getByRole('navigation')).getByRole('link', { name: /^(browse |find )?jobs$/i })
    );
    expect(await screen.findByText('Autumn Gutter Flush on Scripture St')).toBeInTheDocument();
  });

  it('Journey 2: Pro Register -> /dashboard -> /profile save business + upload COI -> admin verify -> /jobs/:id free bid -> quote appears on Pro /dashboard', async () => {
    const user = userEvent.setup();
    const hw = sim.seedUser({
      name: 'Owner Denton',
      email: 'owner@denton.test',
      role: 'homeowner',
    }).user;
    const job = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Window Cleaning',
      title: 'Wash 14 south-facing windows',
      description: 'First and second floor.',
      budget: 210,
      location: { city: 'Denton', zip: '76209' },
    });

    const { unmount } = renderAppAt('/register');

    await fillControl(user, await findFormControl(/full name|name/i), 'Devon Pro');
    await fillControl(user, await findFormControl(/email/i), 'devon-new@dfwpro.test');
    await user.selectOptions(await findFormControl(/account type|role/i, 'combobox'), 'pro');

    const pwInputs = screen.getAllByLabelText(/password/i);
    await fillControl(user, pwInputs[0], 'SecurePass123!');
    if (pwInputs.length > 1) {
      await fillControl(user, pwInputs[1], 'SecurePass123!');
    }

    await user.click(screen.getByRole('button', { name: /register|create account|sign up/i }));

    await waitFor(() => {
      expect(window.location.pathname).toBe('/dashboard');
    });

    // Navigate to /profile to fill business name and upload COI
    await user.click(within(screen.getByRole('navigation')).getByRole('link', { name: /profile/i }));
    await waitFor(() => {
      expect(window.location.pathname).toBe('/profile');
    });

    const editBtn = screen.queryByRole('button', { name: /edit/i });
    if (editBtn) {
      await user.click(editBtn);
    }
    const businessInput = await findFormControl(/business name/i);
    await fillControl(user, businessInput, 'Devon Clear Glass DFW');
    await user.click(findSubmitButtonForControl(businessInput, /save|update/i));

    const coiInput = await screen.findByLabelText(/certificate of insurance|coi/i);
    await user.upload(coiInput, new File(['%PDF-1.4 coi'], 'devon-coi.pdf', { type: 'application/pdf' }));
    const uploadBtn = screen.queryByRole('button', { name: /upload|submit.*credential/i });
    if (uploadBtn) {
      await user.click(uploadBtn);
    }

    await waitFor(() => {
      const uploaded = sim.getRequests().some((r) => r.method === 'POST' && r.path === '/pros/credentials' && r.status === 200);
      expect(uploaded).toBe(true);
    });

    // Admin verifies Devon's credentials
    const registeredProReq = sim
      .getRequests()
      .find((r) => r.method === 'POST' && r.path === '/auth/register');
    expect(registeredProReq).toBeDefined();

    // Verify Devon through the public /api/pros directory entry or simulator helper
    const allProsRes = sim.handleRequest('GET', 'http://localhost:3000/api/pros', {}, undefined);
    const prosList = (allProsRes.data as { data: Array<{ user_id: string; business_name: string }> }).data;
    const devonEntry = prosList.find((p) => p.business_name === 'Devon Clear Glass DFW');
    expect(devonEntry).toBeDefined();
    sim.verifyPro(devonEntry!.user_id, true);

    unmount();

    // Open /jobs/:id as verified Devon and submit a $0 lead fee bid
    renderAppAt(`/jobs/${job.id}`);
    expect(await screen.findByText('Wash 14 south-facing windows')).toBeInTheDocument();

    await fillControl(
      user,
      await findFormControl(/amount|price|quote amount|bid amount/i, 'spinbutton'),
      '185'
    );
    await fillControl(
      user,
      await findFormControl(/description|note|scope|message|proposal/i),
      'Pure-water pole wash and interior squeegee.'
    );
    await user.click(
      screen.getByRole('button', { name: /submit.*quote|submit.*bid|send.*quote|place.*bid/i })
    );

    await waitFor(() => {
      expect(sim.getQuotesState()).toHaveLength(1);
    });

    // Navigate to /dashboard and verify Devon's submitted quote is listed
    await user.click(within(screen.getByRole('navigation')).getByRole('link', { name: /dashboard/i }));
    expect((await screen.findAllByText('Wash 14 south-facing windows')).length).toBeGreaterThan(0);
    expect(screen.getByText(/\$185/)).toBeInTheDocument();
  });

  it('Journey 3: Homeowner /jobs/:id side-by-side Quote Comparison (2 verified Pros) -> Hire Pro A -> job in_progress & Pro B declined', async () => {
    const user = userEvent.setup();
    const hw = sim.seedUser({ name: 'Morgan Denton', email: 'morgan@denton.test', role: 'homeowner' }).user;
    const proA = sim.seedUser({ name: 'Pro Alpha', email: 'alpha@dfw.test', role: 'pro' }).user;
    const proB = sim.seedUser({ name: 'Pro Beta', email: 'beta@dfw.test', role: 'pro' }).user;

    sim.seedPro({ user_id: proA.id, business_name: 'Alpha Denton Junk Crew', verified: true, rating: 4.9, completed_jobs: 21 });
    sim.seedPro({ user_id: proB.id, business_name: 'Beta Haulers DFW', verified: true, rating: 4.4, completed_jobs: 6 });

    const job = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Junk Removal',
      title: 'Haul backyard lumber & shed debris',
      description: 'Half trailer load of weathered wood.',
      budget: 260,
      location: { city: 'Denton', zip: '76207' },
    });
    const quoteA = sim.seedQuote({
      job_id: job.id,
      pro_id: proA.id,
      amount: 240,
      description: 'Includes dump fee and magnetic nail sweep.',
    });
    const quoteB = sim.seedQuote({
      job_id: job.id,
      pro_id: proB.id,
      amount: 220,
      description: 'Weekend pickup.',
    });
    sim.loginAs('morgan@denton.test');

    renderAppAt(`/jobs/${job.id}`);

    expect(await screen.findByText('Alpha Denton Junk Crew')).toBeInTheDocument();
    expect(screen.getByText('Beta Haulers DFW')).toBeInTheDocument();

    // Locate Pro A's accept button semantically within its quote card container
    const acceptButtons = screen.getAllByRole('button', { name: /accept|hire/i });
    expect(acceptButtons.length).toBe(2);
    const alphaAcceptBtn = findButtonForCard('Alpha Denton Junk Crew', /accept|hire/i);

    await user.click(alphaAcceptBtn);
    const confirmBtn = screen.queryByRole('button', { name: /confirm/i });
    if (confirmBtn) {
      await user.click(confirmBtn);
    }

    await waitFor(() => {
      expect(sim.getJobState(job.id)?.status).toBe('in_progress');
    });

    const quotes = sim.getQuotesState();
    const stateA = quotes.find((q) => q.id === quoteA.id);
    const stateB = quotes.find((q) => q.id === quoteB.id);
    expect(stateA?.status).toBe('accepted');
    expect(stateB?.status).toBe('declined');
    expect((await screen.findAllByText(/in progress/i)).length).toBeGreaterThan(0);
  });

  it('Journey 4: Homeowner in_progress /jobs/:id -> Approve Completion with $10 tip -> Receipt rendered -> Submit 5-star Verified Review', async () => {
    const user = userEvent.setup();
    const hw = sim.seedUser({ name: 'Elena Denton', email: 'elena@denton.test', role: 'homeowner' }).user;
    const pro = sim.seedUser({ name: 'Sam Pro', email: 'sam@dfw.test', role: 'pro' }).user;
    sim.seedPro({ user_id: pro.id, business_name: 'Sam Drywall & Paint', verified: true, rating: 4.8, completed_jobs: 9 });

    const job = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Drywall Patch & Repair',
      title: 'Repair ceiling water patch',
      description: 'Patch 2x2 ft ceiling cutout and match knockdown texture.',
      budget: 200,
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: pro.id,
      amount: 200,
      description: 'Materials, primer, and texture match included.',
      status: 'accepted',
    });
    sim.loginAs('elena@denton.test');

    renderAppAt(`/jobs/${job.id}`);
    expect(await screen.findByText('Repair ceiling water patch')).toBeInTheDocument();

    // Select $10 tip (100% to Pro)
    await selectTipPreset(user, 10);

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
      expect(done?.platform_fee_cents).toBe(1200); // 6% of $200
      expect(done?.tip_cents).toBe(1000);
      expect(done?.pro_payout_cents).toBe(19800); // $188 + $10
      expect(done?.total_charged_cents).toBe(21000);
    });

    // Receipt rendered & Verified Review form unlocked
    expect((await screen.findAllByText(/\$12(\.00)?/)).length).toBeGreaterThan(0);
    await selectStarRating(user, 5);
    await fillControl(
      user,
      await findFormControl(/comment|review|experience|feedback/i),
      'Invisible drywall patch — seamless texture match!'
    );
    await user.click(
      screen.getByRole('button', { name: /submit.*review|post.*review|leave.*review/i })
    );

    await waitFor(() => {
      expect(sim.getReviewsState()).toHaveLength(1);
    });
    expect(sim.getReviewsState()[0].rating).toBe(5);
  });

  it('Journey 5: Verified Review submission -> navigate to /pros/:id & /pros verifying updated star rating, review text, and merit re-ranking', async () => {
    const user = userEvent.setup();
    const hw = sim.seedUser({ name: 'Kendra Denton', email: 'kendra@denton.test', role: 'homeowner' }).user;
    const proLeader = sim.seedUser({ name: 'Leader', email: 'leader@dfw.test', role: 'pro' }).user;
    const proChallenger = sim.seedUser({ name: 'Challenger', email: 'challenger@dfw.test', role: 'pro' }).user;

    // Leader starts at 4.7; Challenger starts at 4.5 (so Leader is #1 before review)
    sim.seedPro({
      user_id: proLeader.id,
      business_name: 'Steady Denton Washers',
      verified: true,
      rating: 4.7,
      completed_jobs: 5,
    });
    sim.seedPro({
      user_id: proChallenger.id,
      business_name: 'Rising Star Exterior Co',
      verified: true,
      rating: 4.5,
      completed_jobs: 5,
    });

    const job = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Pressure Washing',
      title: 'Full driveway brightener wash',
      description: 'Front driveway and curb.',
      budget: 220,
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: proChallenger.id,
      amount: 215,
      description: 'Surface cleaner + post-treatment.',
      status: 'accepted',
    });
    sim.completeJob(job.id, 1000);
    sim.loginAs('kendra@denton.test');

    const { unmount } = renderAppAt(`/jobs/${job.id}`);
    await screen.findByText('Full driveway brightener wash');

    await selectStarRating(user, 5);
    await fillControl(
      user,
      await findFormControl(/comment|review|experience|feedback/i),
      'Driveway looks brand new — best pressure wash in Denton!'
    );
    await user.click(
      screen.getByRole('button', { name: /submit.*review|post.*review|leave.*review/i })
    );

    await waitFor(() => {
      // Challenger's verified reviews now average 5.0 (surpassing Leader's 4.7!)
      expect(sim.getProState(proChallenger.id)?.rating).toBe(5);
    });
    unmount();

    // Verify Public Pro Profile (/pros/:id) displays updated 5.0 rating and review text
    const profileRender = renderAppAt(`/pros/${proChallenger.id}`);
    expect(await screen.findByText('Rising Star Exterior Co')).toBeInTheDocument();
    expect(
      await screen.findByText(/Driveway looks brand new — best pressure wash in Denton!/i)
    ).toBeInTheDocument();
    expect(
      screen.getAllByText(/\b5\.00\b|\b5\.0\b|5\s*\/\s*5|5\s*stars?/i).length
    ).toBeGreaterThan(0);

    // Navigate to /pros directory and verify Rising Star Exterior Co now outranks Steady Denton Washers
    await user.click(
      within(screen.getByRole('navigation')).getByRole('link', { name: /pros|directory|find pros/i })
    );
    expect(await screen.findByText('Rising Star Exterior Co')).toBeInTheDocument();
    expect(screen.getByText('Steady Denton Washers')).toBeInTheDocument();
    expectDomOrder(['Rising Star Exterior Co', 'Steady Denton Washers']);
    profileRender.unmount();
  });

  it('Journey 6: Homeowner edits open job inline -> verifies persistence on /jobs/:id -> cancels second open job', async () => {
    const user = userEvent.setup();
    const hw = sim.seedUser({ name: 'Liam Owner', email: 'liam@denton.test', role: 'homeowner' }).user;
    const job1 = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Tree & Bush Trimming',
      title: 'Shape front yard holly bushes',
      description: 'Trim 8 bushes.',
      budget: 145,
      location: { city: 'Denton', zip: '76201' },
    });
    const job2 = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Junk Removal',
      title: 'Remove old patio chairs',
      description: '4 rusted chairs.',
      budget: 95,
      location: { city: 'Denton', zip: '76201' },
    });
    sim.loginAs('liam@denton.test');

    renderAppAt('/jobs');
    expect(await screen.findByText('Shape front yard holly bushes')).toBeInTheDocument();
    expect(screen.getByText('Remove old patio chairs')).toBeInTheDocument();

    // Inline-edit Job 1
    const editBtn = findButtonForCard('Shape front yard holly bushes', /edit/i);
    await user.click(editBtn);

    const saveBtn = await screen.findByRole('button', { name: /save|update/i });
    const editContainer = findEditContainer(saveBtn);
    await fillControl(
      user,
      await findFormControl(/title/i, undefined, editContainer),
      'Shape 10 holly & boxwood bushes'
    );
    await fillControl(user, await findFormControl(/budget/i, undefined, editContainer), '180');
    await user.click(saveBtn);

    await waitFor(() => {
      expect(sim.getJobState(job1.id)?.title).toBe('Shape 10 holly & boxwood bushes');
      expect(sim.getJobState(job1.id)?.budget).toBe(180);
    });

    // Click through to /jobs/:id and verify edited values persist
    const detailLink = screen
      .getAllByRole('link')
      .find((l) => (l.getAttribute('href') ?? '').includes(`/jobs/${job1.id}`));
    expect(detailLink).toBeDefined();
    await user.click(detailLink!);

    expect(await screen.findByText('Shape 10 holly & boxwood bushes')).toBeInTheDocument();
    expect(screen.getByText(/\$180/)).toBeInTheDocument();

    // Return to /jobs and cancel Job 2
    await user.click(
      within(screen.getByRole('navigation')).getByRole('link', { name: /^(browse |find )?jobs$/i })
    );
    expect(await screen.findByText('Remove old patio chairs')).toBeInTheDocument();

    const cancelBtn = findButtonForCard('Remove old patio chairs', /cancel/i);
    await user.click(cancelBtn);

    const confirmBtn = screen.queryByRole('button', { name: /confirm|yes.*cancel/i });
    if (confirmBtn) {
      await user.click(confirmBtn);
    }

    await waitFor(() => {
      expect(sim.getJobState(job2.id)?.status).toBe('cancelled');
    });
  });
});
