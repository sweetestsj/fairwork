import { screen, waitFor } from '@testing-library/react';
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
  findFormControl,
  findSubmitButtonForControl,
  waitForAuthHydrated,
} from './helpers/uiHelpers';

describe('Tier 2 — Frontend Boundary, Role-Gating, Privacy & Error Resilience Cases', () => {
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

  // ==========================================================================
  // PostJobForm Error Resilience & Route Guard
  // ==========================================================================
  it('preserves form mount and user inputs when POST /api/jobs fails on /jobs/new', async () => {
    const user = userEvent.setup();
    sim.seedUser({
      name: 'Taylor Denton',
      email: 'taylor@denton.test',
      role: 'homeowner',
    });
    sim.loginAs('taylor@denton.test');

    sim.failNextRequest('POST', /^\/jobs$/, 500, {
      error: 'Temporary server failure saving job',
    });

    const pw = sim.getServiceByName('Pressure Washing');
    renderAppAt(`/jobs/new?serviceId=${pw.id}`);

    const serviceSelect = (await findFormControl(/service/i, 'combobox')) as HTMLSelectElement;
    await waitFor(() => {
      expect(serviceSelect.value).toBe(pw.id);
    });

    const titleInput = (await findFormControl(/title/i)) as HTMLInputElement;
    const budgetInput = (await findFormControl(/budget/i)) as HTMLInputElement;
    const cityInput = await findFormControl(/city/i);
    const zipInput = (await findFormControl(/zip/i)) as HTMLInputElement;
    const descInput = (await findFormControl(/description|details|scope/i)) as HTMLTextAreaElement;

    await fillControl(user, titleInput, 'Wash north walkway');
    await fillControl(user, budgetInput, '215');
    await fillControl(user, cityInput, 'Denton');
    await fillControl(user, zipInput, '76201');
    await fillControl(user, descInput, 'Remove rust and leaf stains from concrete.');

    await user.click(screen.getByRole('button', { name: /post.*job|submit|create/i }));

    // Error alert must appear AND form inputs MUST remain mounted with preserved values
    expect(
      await screen.findByText(/temporary server failure|failed|error/i)
    ).toBeInTheDocument();
    expect(screen.getByDisplayValue('Wash north walkway')).toBeInTheDocument();
    expect(screen.getByDisplayValue('215')).toBeInTheDocument();
    expect(screen.getByDisplayValue('Denton')).toBeInTheDocument();
    expect(screen.getByDisplayValue('76201')).toBeInTheDocument();
    expect(
      screen.getByDisplayValue('Remove rust and leaf stains from concrete.')
    ).toBeInTheDocument();
  });

  it('shows a clean load error on /jobs/new when GET /api/services fails', async () => {
    sim.seedUser({
      name: 'Taylor Denton',
      email: 'taylor@denton.test',
      role: 'homeowner',
    });
    sim.loginAs('taylor@denton.test');
    sim.failNextRequest('GET', /^\/services$/, 500, { error: 'Services unavailable' });

    renderAppAt('/jobs/new');

    expect(await screen.findByText(/failed|error|unavailable/i)).toBeInTheDocument();
  });

  it('redirects unauthenticated guest navigating to /jobs/new to /login', async () => {
    renderAppAt('/jobs/new');

    await waitFor(() => {
      expect(window.location.pathname).toBe('/login');
    });
    expect(await screen.findByLabelText(/email/i)).toBeInTheDocument();
  });

  // ==========================================================================
  // Brand-New Pro (404 on /api/pros/me & /me/verification) & Credential Boundaries
  // ==========================================================================
  it('renders /profile cleanly as uninitialized/unverified for a brand-new Pro receiving 404 from /api/pros/me and /me/verification', async () => {
    sim.seedUser({
      name: 'Newbie Pro',
      email: 'newbie@dfwpro.test',
      role: 'pro',
    });
    // Intentionally do NOT call sim.seedPro() so both /api/pros/me and /api/pros/me/verification return 404
    sim.loginAs('newbie@dfwpro.test');

    renderAppAt('/profile');

    expect((await screen.findAllByText(/Newbie Pro/)).length).toBeGreaterThan(0);
    expect((await screen.findAllByText(/certificate of insurance/i)).length).toBeGreaterThan(0);
    // Must NOT lock out the page with a fatal error banner
    expect(screen.queryByText(/failed to load verification information/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/failed to fetch profile/i)).not.toBeInTheDocument();
  });

  it('allows a brand-new Pro (initial 404) to save their first business_name via PUT /api/pros/me', async () => {
    const user = userEvent.setup();
    const { user: pro } = sim.seedUser({
      name: 'Fresh Pro',
      email: 'fresh@dfwpro.test',
      role: 'pro',
    });
    sim.loginAs('fresh@dfwpro.test');

    renderAppAt('/profile');
    expect((await screen.findAllByText(/Fresh Pro/)).length).toBeGreaterThan(0);

    const editBtn = screen.queryByRole('button', { name: /edit/i });
    if (editBtn) {
      await user.click(editBtn);
    }

    const businessInput = await findFormControl(/business name/i);
    await fillControl(user, businessInput, 'Fresh Denton Handyman');
    await user.click(findSubmitButtonForControl(businessInput, /save|update/i));

    await waitFor(() => {
      expect(sim.getProState(pro.id)?.business_name).toBe('Fresh Denton Handyman');
    });
  });

  it('preserves existing Business Registration when uploading only a new COI file on /profile', async () => {
    const user = userEvent.setup();
    const { user: pro } = sim.seedUser({
      name: 'Riley Pro',
      email: 'riley@dfwpro.test',
      role: 'pro',
    });
    sim.seedPro({
      user_id: pro.id,
      business_name: 'Riley Tree & Trim',
      verified: false,
      certificate_of_insurance: null,
      business_registration: 'uploads/reg-existing-id.png',
    });
    sim.loginAs('riley@dfwpro.test');

    renderAppAt('/profile');
    const coiInput = await screen.findByLabelText(/certificate of insurance|coi/i);
    await user.upload(coiInput, new File(['%PDF-1.4 new-coi'], 'updated-coi.pdf', { type: 'application/pdf' }));

    const uploadBtn = screen.queryByRole('button', { name: /upload|submit.*credential/i });
    if (uploadBtn) {
      await user.click(uploadBtn);
    }

    await waitFor(() => {
      const updated = sim.getProState(pro.id);
      expect(updated?.certificate_of_insurance).toContain('updated-coi.pdf');
      expect(updated?.business_registration).toBe('uploads/reg-existing-id.png');
    });
  });

  it('rejects an invalid MIME file type in ProVerification with clear error feedback', async () => {
    const user = userEvent.setup({ applyAccept: false });
    const { user: pro } = sim.seedUser({
      name: 'Riley Pro',
      email: 'riley@dfwpro.test',
      role: 'pro',
    });
    sim.seedPro({ user_id: pro.id, business_name: 'Riley Tree & Trim', verified: false });
    sim.loginAs('riley@dfwpro.test');

    renderAppAt('/profile');
    const coiInput = await screen.findByLabelText(/certificate of insurance|coi/i);
    const badFile = new File(['not-a-pdf'], 'malware.txt', { type: 'text/plain' });
    await user.upload(coiInput, badFile);

    const uploadBtn = screen.queryByRole('button', { name: /upload|submit.*credential/i });
    if (uploadBtn) {
      await user.click(uploadBtn);
    }

    await waitFor(() => {
      const errorRegex =
        /only pdf.*allowed|not allowed|invalid.*(?:file|type|format)|unsupported.*(?:file|type|format)/i;
      const alerts = screen
        .queryAllByRole('alert')
        .filter((a) => (a.textContent ?? '').trim().length > 0);
      const hasAlertError = alerts.length > 0;
      const hasTextError = screen.queryAllByText(errorRegex).length > 0;
      expect(hasAlertError || hasTextError).toBe(true);
    });
    expect(sim.getProState(pro.id)?.certificate_of_insurance).toBeNull();
  });

  it('rejects a credential file larger than 5 MB with size error feedback', async () => {
    const user = userEvent.setup();
    const { user: pro } = sim.seedUser({
      name: 'Riley Pro',
      email: 'riley@dfwpro.test',
      role: 'pro',
    });
    sim.seedPro({ user_id: pro.id, business_name: 'Riley Tree & Trim', verified: false });
    sim.loginAs('riley@dfwpro.test');

    renderAppAt('/profile');
    const coiInput = await screen.findByLabelText(/certificate of insurance|coi/i);
    const oversized = new File([new Uint8Array(5 * 1024 * 1024 + 1024)], 'huge-coi.pdf', {
      type: 'application/pdf',
    });
    await user.upload(coiInput, oversized);

    const uploadBtn = screen.queryByRole('button', { name: /upload|submit.*credential/i });
    if (uploadBtn) {
      await user.click(uploadBtn);
    }

    await waitFor(() => {
      const errorRegex =
        /must be less than 5\s*mb|must not exceed 5\s*mb|exceeds?.*5\s*mb|too large|file size.*(?:exceed|limit|large|under|less|max)/i;
      const alerts = screen
        .queryAllByRole('alert')
        .filter((a) => (a.textContent ?? '').trim().length > 0);
      const hasAlertError = alerts.length > 0;
      const hasTextError = screen.queryAllByText(errorRegex).length > 0;
      expect(hasAlertError || hasTextError).toBe(true);
    });
    expect(sim.getProState(pro.id)?.certificate_of_insurance).toBeNull();
  });

  it('does NOT display Pro credential upload controls on /profile for a Homeowner account', async () => {
    sim.seedUser({
      name: 'Homeowner Only',
      email: 'hwonly@denton.test',
      role: 'homeowner',
    });
    sim.loginAs('hwonly@denton.test');

    renderAppAt('/profile');
    await waitForAuthHydrated();
    expect((await screen.findAllByText(/Homeowner Only/)).length).toBeGreaterThan(0);
    expect(screen.queryByLabelText(/certificate of insurance/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/certificate of insurance/i)).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/business name/i)).not.toBeInTheDocument();
  });

  // ==========================================================================
  // Unverified Pro & Non-Open Job Bidding Gates
  // ==========================================================================
  it('shows a verification banner linking to /profile instead of a bid form for an Unverified Pro on open /jobs/:id', async () => {
    const { user: hw } = sim.seedUser({
      name: 'Owner One',
      email: 'owner1@denton.test',
      role: 'homeowner',
    });
    const { user: unverifiedPro } = sim.seedUser({
      name: 'Pending Pro',
      email: 'pending@dfwpro.test',
      role: 'pro',
    });
    sim.seedPro({
      user_id: unverifiedPro.id,
      business_name: 'Pending Washers',
      verified: false,
    });
    const job = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Pressure Washing',
      title: 'Wash patio concrete',
      description: 'Back patio.',
      budget: 220,
    });
    sim.loginAs('pending@dfwpro.test');

    renderAppAt(`/jobs/${job.id}`);

    expect(await screen.findByText('Wash patio concrete')).toBeInTheDocument();
    expect((await screen.findAllByText(/verif|coi|credential/i)).length).toBeGreaterThan(0);

    const profileLink = screen
      .getAllByRole('link')
      .find((l) => (l.getAttribute('href') ?? '').includes('/profile'));
    expect(profileLink).toBeDefined();

    expect(
      screen.queryByRole('button', { name: /submit.*quote|submit.*bid|send.*quote|place.*bid/i })
    ).not.toBeInTheDocument();
  });

  it('prevents duplicate bid submission UI when Verified Pro already has an active quote on /jobs/:id', async () => {
    const { user: hw } = sim.seedUser({
      name: 'Owner One',
      email: 'owner1@denton.test',
      role: 'homeowner',
    });
    const { user: pro } = sim.seedUser({
      name: 'Verified Pro',
      email: 'verpro@dfwpro.test',
      role: 'pro',
    });
    sim.seedPro({ user_id: pro.id, business_name: 'Verified Pro Co', verified: true });
    const job = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Window Cleaning',
      title: 'Clean front windows',
      description: '10 panes.',
      budget: 160,
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: pro.id,
      amount: 145,
      description: 'Already submitted quote.',
    });
    sim.loginAs('verpro@dfwpro.test');

    renderAppAt(`/jobs/${job.id}`);

    expect(await screen.findByText(/Already submitted quote/i)).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /submit.*quote|submit.*bid|send.*quote|place.*bid/i })
    ).not.toBeInTheDocument();
  });

  it('hides the quote submission form for a Verified Pro on an in_progress job', async () => {
    const { user: hw } = sim.seedUser({
      name: 'Owner One',
      email: 'owner1@denton.test',
      role: 'homeowner',
    });
    const proWinner = sim.seedUser({ name: 'Winner', email: 'winner@dfw.test', role: 'pro' }).user;
    const proLate = sim.seedUser({ name: 'Late', email: 'late@dfw.test', role: 'pro' }).user;
    sim.seedPro({ user_id: proWinner.id, business_name: 'Winner Co', verified: true });
    sim.seedPro({ user_id: proLate.id, business_name: 'Late Co', verified: true });

    const job = sim.seedJob({
      homeowner_id: hw.id,
      service_name: 'Junk Removal',
      title: 'Garage haul away',
      description: 'Old appliances.',
      budget: 200,
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: proWinner.id,
      amount: 190,
      description: 'On the way.',
      status: 'accepted',
    });
    sim.loginAs('late@dfw.test');

    renderAppAt(`/jobs/${job.id}`);

    await waitForAuthHydrated();
    expect(await screen.findByText('Garage haul away')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /submit.*quote|submit.*bid|send.*quote|place.*bid/i })
    ).not.toBeInTheDocument();
  });

  // ==========================================================================
  // Non-Owner Homeowner Role/Ownership Gating
  // ==========================================================================
  it('hides Edit and Cancel controls on /jobs when viewing another homeowner’s open job', async () => {
    const owner = sim.seedUser({ name: 'Owner A', email: 'ownera@denton.test', role: 'homeowner' }).user;
    sim.seedUser({ name: 'Other Homeowner', email: 'other@denton.test', role: 'homeowner' });
    sim.seedJob({
      homeowner_id: owner.id,
      service_name: 'Gutter Cleaning',
      title: 'Owner A Gutter Job',
      description: 'Clear roof gutters.',
      budget: 175,
    });
    sim.loginAs('other@denton.test');

    renderAppAt('/jobs');

    await waitForAuthHydrated();
    expect(await screen.findByText('Owner A Gutter Job')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /edit.*job|^edit$/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /cancel.*job|^cancel$/i })).not.toBeInTheDocument();
  });

  it('hides Accept/Hire controls on open /jobs/:id for a non-owner homeowner', async () => {
    const owner = sim.seedUser({ name: 'Owner A', email: 'ownera@denton.test', role: 'homeowner' }).user;
    sim.seedUser({ name: 'Other Homeowner', email: 'other@denton.test', role: 'homeowner' });
    const pro = sim.seedUser({ name: 'Pro A', email: 'proa@dfw.test', role: 'pro' }).user;
    sim.seedPro({ user_id: pro.id, business_name: 'Pro A Services', verified: true });

    const job = sim.seedJob({
      homeowner_id: owner.id,
      service_name: 'Drywall Patch & Repair',
      title: 'Fix bedroom drywall',
      description: 'Small patch.',
      budget: 150,
    });
    sim.seedQuote({ job_id: job.id, pro_id: pro.id, amount: 140, description: 'Ready tomorrow.' });
    sim.loginAs('other@denton.test');

    renderAppAt(`/jobs/${job.id}`);

    await waitForAuthHydrated();
    expect(await screen.findByText('Fix bedroom drywall')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /accept|hire/i })).not.toBeInTheDocument();
  });

  it('hides Complete & Pay controls on in_progress /jobs/:id for a non-owner homeowner', async () => {
    const owner = sim.seedUser({ name: 'Owner A', email: 'ownera@denton.test', role: 'homeowner' }).user;
    sim.seedUser({ name: 'Other Homeowner', email: 'other@denton.test', role: 'homeowner' });
    const pro = sim.seedUser({ name: 'Pro A', email: 'proa@dfw.test', role: 'pro' }).user;
    sim.seedPro({ user_id: pro.id, business_name: 'Pro A Services', verified: true });

    const job = sim.seedJob({
      homeowner_id: owner.id,
      service_name: 'Drywall Patch & Repair',
      title: 'Fix bedroom drywall',
      description: 'Small patch.',
      budget: 150,
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: pro.id,
      amount: 140,
      description: 'In progress.',
      status: 'accepted',
    });
    sim.loginAs('other@denton.test');

    renderAppAt(`/jobs/${job.id}`);

    await waitForAuthHydrated();
    expect(await screen.findByText('Fix bedroom drywall')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /approve.*complete|mark.*complete|complete.*pay/i })
    ).not.toBeInTheDocument();
  });

  it('hides Verified Review submission form on completed /jobs/:id for a non-owner homeowner', async () => {
    const owner = sim.seedUser({ name: 'Owner A', email: 'ownera@denton.test', role: 'homeowner' }).user;
    sim.seedUser({ name: 'Other Homeowner', email: 'other@denton.test', role: 'homeowner' });
    const pro = sim.seedUser({ name: 'Pro A', email: 'proa@dfw.test', role: 'pro' }).user;
    sim.seedPro({ user_id: pro.id, business_name: 'Pro A Services', verified: true });

    const job = sim.seedJob({
      homeowner_id: owner.id,
      service_name: 'Drywall Patch & Repair',
      title: 'Completed Drywall Job',
      description: 'Small patch.',
      budget: 150,
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: pro.id,
      amount: 140,
      description: 'Finished.',
      status: 'accepted',
    });
    sim.completeJob(job.id, 0);
    sim.loginAs('other@denton.test');

    renderAppAt(`/jobs/${job.id}`);

    await waitForAuthHydrated();
    expect(await screen.findByText('Completed Drywall Job')).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /submit.*review|post.*review|leave.*review/i })
    ).not.toBeInTheDocument();
  });

  // ==========================================================================
  // Settlement $3.00 Minimum Floor, Negative Tip Rejection & Review Gating
  // ==========================================================================
  it('enforces the $3.00 minimum platform fee floor on a small $35 job in JobCompletionReview', async () => {
    const owner = sim.seedUser({ name: 'Owner Small', email: 'small@denton.test', role: 'homeowner' }).user;
    const pro = sim.seedUser({ name: 'Lock Pro', email: 'lockpro@dfw.test', role: 'pro' }).user;
    sim.seedPro({ user_id: pro.id, business_name: 'Denton Quick Locks', verified: true });

    const job = sim.seedJob({
      homeowner_id: owner.id,
      service_name: 'Knob & Lock Install/Replace',
      title: 'Swap closet door knob',
      description: 'Quick hardware install.',
      budget: 40,
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: pro.id,
      amount: 35,
      description: 'Flat $35 install.',
      status: 'accepted',
    });
    sim.loginAs('small@denton.test');

    renderAppAt(`/jobs/${job.id}`);

    expect(await screen.findByText('Swap closet door knob')).toBeInTheDocument();
    await waitFor(() => {
      const body = document.body.textContent ?? '';
      expect(body).toMatch(/\$35(\.00)?/);
      expect(body).toMatch(/\$3\.00|\$3\b/);
      expect(body).toMatch(/\$32(\.00)?/); // $35 - $3 min fee = $32 pro payout
      expect(body).not.toMatch(/\$2\.10/); // Must NOT use raw 6% below $3 min floor
    });
  });

  it('rejects negative custom tip input and never completes a job with negative tip', async () => {
    const user = userEvent.setup();
    const owner = sim.seedUser({ name: 'Owner Tip', email: 'tip@denton.test', role: 'homeowner' }).user;
    const pro = sim.seedUser({ name: 'Lock Pro', email: 'lockpro@dfw.test', role: 'pro' }).user;
    sim.seedPro({ user_id: pro.id, business_name: 'Denton Quick Locks', verified: true });

    const job = sim.seedJob({
      homeowner_id: owner.id,
      service_name: 'Knob & Lock Install/Replace',
      title: 'Replace back door deadbolt',
      description: 'Install deadbolt.',
      budget: 100,
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: pro.id,
      amount: 100,
      description: 'Standard install.',
      status: 'accepted',
    });
    sim.loginAs('tip@denton.test');

    renderAppAt(`/jobs/${job.id}`);
    expect(await screen.findByText('Replace back door deadbolt')).toBeInTheDocument();

    const customTipInput = await enterCustomTip(user, '-15');

    const completeBtn = screen.getByRole('button', {
      name: /approve.*(work|complete)|mark.*complete|complete.*pay/i,
    });
    if (!completeBtn.hasAttribute('disabled')) {
      await user.click(completeBtn);
    }

    // Must produce genuine rejection (visible error/alert OR native constraint invalidity OR backend 400)
    await waitFor(() => {
      const errorRegex =
        /negative|invalid|greater than or equal|non-negative|>=?\s*0|at least\s*\$?0|0 or more|cannot be negative|must be.*0/i;
      const alerts = screen
        .queryAllByRole('alert')
        .filter((a) => (a.textContent ?? '').trim().length > 0);
      const hasErrorAlert = alerts.length > 0 || screen.queryAllByText(errorRegex).length > 0;
      const failedNativeValidity =
        customTipInput instanceof HTMLInputElement && !customTipInput.checkValidity();
      const recorded400 = sim
        .getRequests()
        .some(
          (r) => r.method === 'POST' && r.path === `/jobs/${job.id}/complete` && r.status === 400
        );
      expect(hasErrorAlert || failedNativeValidity || recorded400).toBe(true);
    });

    // Unconditionally verify job stayed in_progress, unpaid, with zero 200 completion calls
    const finalState = sim.getJobState(job.id);
    expect(finalState?.status).toBe('in_progress');
    expect(finalState?.paid_at).toBeNull();
    const completed200s = sim
      .getRequests()
      .filter(
        (r) => r.method === 'POST' && r.path === `/jobs/${job.id}/complete` && r.status === 200
      );
    expect(completed200s).toHaveLength(0);
  });

  it('does NOT unlock the verified review submission form while a job is still open or in_progress (unpaid)', async () => {
    const owner = sim.seedUser({ name: 'Owner Unpaid', email: 'unpaid@denton.test', role: 'homeowner' }).user;
    const pro = sim.seedUser({ name: 'Pro Unpaid', email: 'prounpaid@dfw.test', role: 'pro' }).user;
    sim.seedPro({ user_id: pro.id, business_name: 'Unpaid Test Pro', verified: true });

    const job = sim.seedJob({
      homeowner_id: owner.id,
      service_name: 'Window Cleaning',
      title: 'Unpaid In-Progress Windows',
      description: 'Still being cleaned.',
      budget: 180,
    });
    sim.seedQuote({
      job_id: job.id,
      pro_id: pro.id,
      amount: 170,
      description: 'Scheduled.',
      status: 'accepted',
    });
    sim.loginAs('unpaid@denton.test');

    renderAppAt(`/jobs/${job.id}`);

    await waitForAuthHydrated();
    expect(await screen.findByText('Unpaid In-Progress Windows')).toBeInTheDocument();
    // Confirm owning homeowner's completion panel is mounted before asserting review form is locked
    expect(
      await screen.findByRole('button', {
        name: /approve.*(work|complete)|mark.*complete|complete.*pay/i,
      })
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /submit.*review|post.*review|leave.*review/i })
    ).not.toBeInTheDocument();
  });

  // ==========================================================================
  // Public Pro Profile Privacy, Not-Found State & Directory Filter Boundaries
  // ==========================================================================
  it('NEVER renders raw upload file paths or internal credential paths on /pros/:id', async () => {
    const pro = sim.seedUser({ name: 'Private Pro', email: 'priv@dfw.test', role: 'pro' }).user;
    sim.seedPro({
      user_id: pro.id,
      business_name: 'Private Docs Wash LLC',
      verified: true,
      rating: 4.9,
      completed_jobs: 11,
      certificate_of_insurance: 'uploads/coi-sensitive-99123.pdf',
      business_registration: 'uploads/reg-drivers-license-88234.png',
    });

    renderAppAt(`/pros/${pro.id}`);

    expect(await screen.findByText('Private Docs Wash LLC')).toBeInTheDocument();
    const html = document.body.innerHTML;
    expect(html).not.toContain('coi-sensitive-99123');
    expect(html).not.toContain('drivers-license-88234');
    expect(html).not.toContain('uploads/coi-');
    expect(html).not.toContain('uploads/reg-');
  });

  it('renders a clean not-found state for a nonexistent /pros/:id', async () => {
    renderAppAt('/pros/99999999-9999-4999-8999-000000000404');

    expect(await screen.findByText(/not found|could not find|no pro|error/i)).toBeInTheDocument();
  });

  it('shows a clean empty state for unmatched /pros search and preserves merit order under verified-only filter', async () => {
    const user = userEvent.setup();
    const p1 = sim.seedUser({ name: 'V1', email: 'v1@dfw.test', role: 'pro' }).user;
    const p2 = sim.seedUser({ name: 'V2', email: 'v2@dfw.test', role: 'pro' }).user;
    const p3 = sim.seedUser({ name: 'U1', email: 'u1@dfw.test', role: 'pro' }).user;

    sim.seedPro({ user_id: p3.id, business_name: 'Unverified Five Star', verified: false, rating: 5.0, completed_jobs: 25 });
    sim.seedPro({ user_id: p2.id, business_name: 'Verified Silver Pro', verified: true, rating: 4.5, completed_jobs: 8 });
    sim.seedPro({ user_id: p1.id, business_name: 'Verified Gold Pro', verified: true, rating: 4.95, completed_jobs: 20 });

    renderAppAt('/pros');
    expect(await screen.findByText('Verified Gold Pro')).toBeInTheDocument();

    // Verified-only filter MUST be present and active unconditionally
    const verifiedFilter = await waitFor(() => {
      const el =
        screen.queryAllByRole('checkbox', { name: /verified/i })[0] ??
        screen.queryAllByRole('switch', { name: /verified/i })[0] ??
        screen.queryAllByRole('button', { name: /verified/i })[0] ??
        screen.queryAllByLabelText(/verified/i)[0] ??
        null;
      if (!el) {
        throw new Error('Verified-only filter control not found on /pros');
      }
      return el;
    });
    expect(verifiedFilter).toBeInTheDocument();

    if (verifiedFilter.tagName.toUpperCase() === 'SELECT') {
      const select = verifiedFilter as HTMLSelectElement;
      const opt = Array.from(select.options).find(
        (o) => o.value.toLowerCase() === 'true' || /verified/i.test(o.text)
      );
      await fillControl(user, verifiedFilter, opt ? opt.value : 'true');
    } else {
      await user.click(verifiedFilter);
    }

    await waitFor(() => {
      expect(screen.queryByText('Unverified Five Star')).not.toBeInTheDocument();
    });
    expectDomOrder(['Verified Gold Pro', 'Verified Silver Pro']);

    // Search for a nonexistent business name -> empty state
    const searchInput = await findFormControl(/search|find/i);
    await fillControl(user, searchInput, 'NonexistentZebraServices999');
    const searchBtn = screen.queryByRole('button', { name: /^search$/i });
    if (searchBtn) {
      await user.click(searchBtn);
    }

    await waitFor(() => {
      expect(screen.queryByText('Verified Gold Pro')).not.toBeInTheDocument();
      expect(screen.getAllByText(/no pros|no matching|not found|empty/i).length).toBeGreaterThan(0);
    });
  });
});
