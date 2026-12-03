import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import {
  CANONICAL_LAUNCH_SERVICES,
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
  findTextOrDisplayValue,
  selectStarRating,
  selectTipPreset,
} from './helpers/uiHelpers';

describe('Tier 1 — Frontend Feature Coverage (Opaque-Box UI E2E)', () => {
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
  // Group 1: Denton County Landing Page (/) — 5 tests
  // ==========================================================================
  describe('Group 1: Denton County Landing Page (/)', () => {
    it('renders Denton County hero heading and local-first marketplace positioning', async () => {
      renderAppAt('/');

      const h1 = await screen.findByRole('heading', { level: 1 });
      expect(h1).toBeInTheDocument();
      expect((await screen.findAllByText(/denton county/i)).length).toBeGreaterThan(0);
    });

    it('renders all 7 canonical Denton County launch services on the landing page', async () => {
      renderAppAt('/');

      await waitFor(() => {
        for (const service of CANONICAL_LAUNCH_SERVICES) {
          expect(screen.getAllByText(service.name).length).toBeGreaterThan(0);
        }
      });
    });

    it('displays core FairWork value props: zero lead fees, 6% ($3 min) fee, 100% Pro tips, and zero paid placement', async () => {
      renderAppAt('/');

      await screen.findByRole('heading', { level: 1 });
      const bodyText = document.body.textContent ?? '';
      expect(bodyText).toMatch(/zero lead fee|\$0 lead fee|no lead fee/i);
      expect(bodyText).toMatch(/6%/i);
      expect(bodyText).toMatch(/\$3(\.00)?/i);
      expect(bodyText).toMatch(/100%.*tip|tips.*100%/i);
      expect(bodyText).toMatch(/zero paid|no paid placement|merit/i);
    });

    it('deep-links launch services on / directly to /jobs/new?serviceId=...', async () => {
      renderAppAt('/');

      await screen.findByText('Pressure Washing');
      const allLinks = screen.getAllByRole('link');
      const deepLinks = allLinks.filter((link) => {
        const href = link.getAttribute('href') ?? '';
        return href.includes('/jobs/new') && href.includes('serviceId=');
      });

      expect(deepLinks.length).toBeGreaterThanOrEqual(7);
      const pwService = sim.getServiceByName('Pressure Washing');
      expect(
        deepLinks.some((l) => (l.getAttribute('href') ?? '').includes(`serviceId=${pwService.id}`))
      ).toBe(true);
    });

    it('renders dual Homeowner and Pro calls to action on /', async () => {
      renderAppAt('/');

      await screen.findByRole('heading', { level: 1 });
      const links = screen.getAllByRole('link').filter((l) => !l.closest('nav'));
      const hasHomeownerCta = links.some((l) =>
        /post a job|get quotes|find a pro|homeowner/i.test(l.textContent ?? '')
      );
      const hasProCta = links.some((l) =>
        /join as a pro|become a pro|for pros|bid free|pro sign ?up|i'?m a pro|start bidding|join.*pro/i.test(
          l.textContent ?? ''
        )
      );
      expect(hasHomeownerCta).toBe(true);
      expect(hasProCta).toBe(true);
    });
  });

  // ==========================================================================
  // Group 2: Role-Aware Auth Hydration, Navigation & /dashboard — 5 tests
  // ==========================================================================
  describe('Group 2: Role-Aware Auth Hydration, Navigation & /dashboard', () => {
    it('renders guest navigation with public links (Services, Jobs, Pros, Login, Register) and hides Logout', async () => {
      renderAppAt('/');

      const nav = await screen.findByRole('navigation');
      expect(within(nav).getByRole('link', { name: /services/i })).toBeInTheDocument();
      expect(within(nav).getByRole('link', { name: /jobs/i })).toBeInTheDocument();
      expect(within(nav).getByRole('link', { name: /pros|directory|find pros/i })).toBeInTheDocument();
      expect(within(nav).getByRole('link', { name: /log\s*in|sign in/i })).toBeInTheDocument();
      expect(within(nav).getByRole('link', { name: /register|sign up|get started/i })).toBeInTheDocument();
      expect(within(nav).queryByRole('button', { name: /logout|sign out/i })).not.toBeInTheDocument();
    });

    it('redirects Homeowner login to /dashboard and displays Homeowner-aware navigation', async () => {
      const user = userEvent.setup();
      sim.seedUser({
        name: 'Elena Denton',
        email: 'elena@denton.test',
        password: 'Password123!',
        role: 'homeowner',
      });

      renderAppAt('/login');

      await fillControl(user, await findFormControl(/email/i), 'elena@denton.test');
      await fillControl(user, await findFormControl(/password/i), 'Password123!');
      await user.click(screen.getByRole('button', { name: /log\s*in|sign in/i }));

      await waitFor(() => {
        expect(window.location.pathname).toBe('/dashboard');
      });

      const nav = screen.getByRole('navigation');
      expect(within(nav).getByRole('link', { name: /dashboard/i })).toBeInTheDocument();
      expect(within(nav).getByRole('link', { name: /post a job|post job/i })).toBeInTheDocument();
      expect(within(nav).getByRole('button', { name: /logout|sign out/i })).toBeInTheDocument();
    });

    it('redirects Pro registration to /dashboard and hydrates Pro-aware navigation', async () => {
      const user = userEvent.setup();
      renderAppAt('/register');

      await fillControl(user, await findFormControl(/full name|name/i), 'Marcus DFW');
      await fillControl(user, await findFormControl(/email/i), 'marcus@dfwpro.test');
      const roleSelect = await findFormControl(/account type|role/i, 'combobox');
      await user.selectOptions(roleSelect, 'pro');

      const passwordInputs = screen.getAllByLabelText(/password/i);
      await fillControl(user, passwordInputs[0], 'ProPass123!');
      if (passwordInputs.length > 1) {
        await fillControl(user, passwordInputs[1], 'ProPass123!');
      }

      await user.click(screen.getByRole('button', { name: /register|create account|sign up/i }));

      await waitFor(() => {
        expect(window.location.pathname).toBe('/dashboard');
      });

      const nav = screen.getByRole('navigation');
      expect(within(nav).getByRole('link', { name: /dashboard/i })).toBeInTheDocument();
      expect(within(nav).getByRole('link', { name: /profile/i })).toBeInTheDocument();
      expect(within(nav).getByRole('button', { name: /logout|sign out/i })).toBeInTheDocument();
    });

    it('renders Homeowner /dashboard with hydrated posted jobs and links to /jobs/:id', async () => {
      const { user: hw } = sim.seedUser({
        name: 'Hannah Homeowner',
        email: 'hannah@denton.test',
        role: 'homeowner',
      });
      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Window Cleaning',
        title: 'Clean 18 colonial windows on Oak St',
        description: 'Two-story home in Denton near UNT.',
        budget: 210,
        location: { city: 'Denton', zip: '76201' },
      });
      sim.loginAs('hannah@denton.test');

      renderAppAt('/dashboard');

      expect(await screen.findByText('Clean 18 colonial windows on Oak St')).toBeInTheDocument();
      const jobLink = screen
        .getAllByRole('link')
        .find((l) => (l.getAttribute('href') ?? '').includes(`/jobs/${job.id}`));
      expect(jobLink).toBeDefined();
    });

    it('renders Pro /dashboard with submitted quotes from /api/quotes/mine and verification status', async () => {
      const { user: hw } = sim.seedUser({
        name: 'Owner One',
        email: 'owner1@denton.test',
        role: 'homeowner',
      });
      const { user: pro } = sim.seedUser({
        name: 'Carlos Pro',
        email: 'carlos@dfwpro.test',
        role: 'pro',
      });
      sim.seedPro({
        user_id: pro.id,
        business_name: 'North Texas Pressure Co',
        verified: true,
      });
      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Pressure Washing',
        title: 'Wash 3-car driveway in Corinth',
        description: 'Oil stain treatment + full concrete wash.',
        budget: 275,
        location: { city: 'Corinth', zip: '76210' },
      });
      sim.seedQuote({
        job_id: job.id,
        pro_id: pro.id,
        amount: 245,
        description: 'Commercial surface cleaner included.',
      });
      sim.loginAs('carlos@dfwpro.test');

      renderAppAt('/dashboard');

      expect((await screen.findAllByText('Wash 3-car driveway in Corinth')).length).toBeGreaterThan(0);
      expect(screen.getByText(/\$245/)).toBeInTheDocument();
      expect(screen.getAllByText(/verified/i).length).toBeGreaterThan(0);
    });
  });

  // ==========================================================================
  // Group 3: Job Posting & CRUD (/jobs/new, /jobs) — 5 tests
  // ==========================================================================
  describe('Group 3: Job Posting & CRUD (/jobs/new, /jobs)', () => {
    it('prefills the selected service on /jobs/new when navigated with ?serviceId=...', async () => {
      sim.seedUser({
        name: 'Dana Homeowner',
        email: 'dana@denton.test',
        role: 'homeowner',
      });
      sim.loginAs('dana@denton.test');

      const gutterService = sim.getServiceByName('Gutter Cleaning');
      renderAppAt(`/jobs/new?serviceId=${gutterService.id}`);

      const serviceSelect = (await findFormControl(/service/i, 'combobox')) as HTMLSelectElement;
      await waitFor(() => {
        expect(serviceSelect.value).toBe(gutterService.id);
      });
    });

    it('submits a new Denton County job with editable title and city + ZIP JSONB location', async () => {
      const user = userEvent.setup();
      sim.seedUser({
        name: 'Dana Homeowner',
        email: 'dana@denton.test',
        role: 'homeowner',
      });
      sim.loginAs('dana@denton.test');

      const trimService = sim.getServiceByName('Tree & Bush Trimming');
      renderAppAt(`/jobs/new?serviceId=${trimService.id}`);

      const serviceSelect = (await findFormControl(/service/i, 'combobox')) as HTMLSelectElement;
      await waitFor(() => {
        expect(serviceSelect.value).toBe(trimService.id);
      });

      await fillControl(user, await findFormControl(/title/i), 'Trim 6 live oak branches');
      await fillControl(user, await findFormControl(/budget/i), '320');
      await fillControl(user, await findFormControl(/city/i), 'Flower Mound');
      await fillControl(user, await findFormControl(/zip/i), '75028');
      await fillControl(
        user,
        await findFormControl(/description|details|scope/i),
        'Prune overhanging limbs away from garage roof and haul brush.'
      );

      await user.click(screen.getByRole('button', { name: /post.*job|submit|create/i }));

      await waitFor(() => {
        expect(sim.getJobsState()).toHaveLength(1);
      });

      const created = sim.getJobsState()[0];
      expect(created.title).toBe('Trim 6 live oak branches');
      expect(created.budget).toBe(320);
      expect(created.service_id).toBe(trimService.id);
      expect(created.location.city).toMatch(/flower mound/i);
      expect(created.location.zip).toBe('75028');
    });

    it('lists open Denton County jobs on /jobs with status badge, budget, and link to /jobs/:id', async () => {
      const { user: hw } = sim.seedUser({
        name: 'Owen Owner',
        email: 'owen@denton.test',
        role: 'homeowner',
      });
      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Junk Removal',
        title: 'Clear 2-car garage in Lewisville',
        description: 'Old sofa, broken treadmill, and boxes.',
        budget: 190,
        location: { city: 'Lewisville', zip: '75067' },
      });

      renderAppAt('/jobs');

      expect(await screen.findByText('Clear 2-car garage in Lewisville')).toBeInTheDocument();
      expect(screen.getByText(/\$190/)).toBeInTheDocument();
      expect(screen.getAllByText(/open/i).length).toBeGreaterThan(0);
      const detailLink = screen
        .getAllByRole('link')
        .find((l) => (l.getAttribute('href') ?? '').includes(`/jobs/${job.id}`));
      expect(detailLink).toBeDefined();
    });

    it('allows owning Homeowner to inline-edit an open job on /jobs via PUT /api/jobs/:id', async () => {
      const user = userEvent.setup();
      const { user: hw } = sim.seedUser({
        name: 'Owen Owner',
        email: 'owen@denton.test',
        role: 'homeowner',
      });
      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Drywall Patch & Repair',
        title: 'Patch hallway drywall hole',
        description: '10x10 inch cutout from plumber.',
        budget: 140,
        location: { city: 'Denton', zip: '76201' },
      });
      sim.loginAs('owen@denton.test');

      renderAppAt('/jobs');
      expect(await screen.findByText('Patch hallway drywall hole')).toBeInTheDocument();

      await user.click(findButtonForCard('Patch hallway drywall hole', /edit/i));

      const saveBtn = await screen.findByRole('button', { name: /save|update/i });
      const editContainer = findEditContainer(saveBtn);
      const titleInput = await findFormControl(/title/i, undefined, editContainer);
      await fillControl(user, titleInput, 'Patch & texture hallway drywall');
      const budgetInput = await findFormControl(/budget/i, undefined, editContainer);
      await fillControl(user, budgetInput, '175');

      await user.click(saveBtn);

      await waitFor(() => {
        expect(sim.getJobState(job.id)?.title).toBe('Patch & texture hallway drywall');
        expect(sim.getJobState(job.id)?.budget).toBe(175);
      });
      expect(await screen.findByText('Patch & texture hallway drywall')).toBeInTheDocument();
    });

    it('allows owning Homeowner to cancel an open job on /jobs via DELETE /api/jobs/:id', async () => {
      const user = userEvent.setup();
      const { user: hw } = sim.seedUser({
        name: 'Owen Owner',
        email: 'owen@denton.test',
        role: 'homeowner',
      });
      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Window Cleaning',
        title: 'Back sunroom glass wash',
        description: 'Clean 10 sunroom panels.',
        budget: 130,
        location: { city: 'Denton', zip: '76205' },
      });
      sim.loginAs('owen@denton.test');

      renderAppAt('/jobs');
      expect(await screen.findByText('Back sunroom glass wash')).toBeInTheDocument();

      await user.click(findButtonForCard('Back sunroom glass wash', /cancel/i));

      // Handle optional confirmation button if rendered in a dialog
      const confirmBtn = screen.queryByRole('button', { name: /confirm|yes.*cancel/i });
      if (confirmBtn) {
        await user.click(confirmBtn);
      }

      await waitFor(() => {
        expect(sim.getJobState(job.id)?.status).toBe('cancelled');
      });
    });
  });

  // ==========================================================================
  // Group 4: Pro Profile & Credential Verification (/profile) — 5 tests
  // ==========================================================================
  describe('Group 4: Pro Profile & Credential Verification (/profile)', () => {
    it('loads Pro account and /api/pros/me business details on /profile', async () => {
      const { user: pro } = sim.seedUser({
        name: 'Devon Pro',
        email: 'devon@dfwpro.test',
        role: 'pro',
      });
      sim.seedPro({
        user_id: pro.id,
        business_name: 'Denton Shine Exterior LLC',
        license_number: 'TX-CLN-9021',
        verified: false,
      });
      sim.loginAs('devon@dfwpro.test');

      renderAppAt('/profile');

      expect(await findTextOrDisplayValue(/Denton Shine Exterior LLC/)).toBeInTheDocument();
      expect(await findTextOrDisplayValue(/TX-CLN-9021/)).toBeInTheDocument();
    });

    it('saves Pro business_name via PUT /api/pros/me with optional license_number left blank', async () => {
      const user = userEvent.setup();
      const { user: pro } = sim.seedUser({
        name: 'Sole Prop Sam',
        email: 'sole@dfwpro.test',
        role: 'pro',
      });
      sim.seedPro({
        user_id: pro.id,
        business_name: 'Old Business Name',
        license_number: null,
        verified: false,
      });
      sim.loginAs('sole@dfwpro.test');

      renderAppAt('/profile');
      expect(await findTextOrDisplayValue(/Old Business Name/)).toBeInTheDocument();

      const editBtn = screen.queryByRole('button', { name: /edit/i });
      if (editBtn) {
        await user.click(editBtn);
      }

      const businessInput = await findFormControl(/business name/i);
      await fillControl(user, businessInput, 'Sam Denton Lawn & Trim');
      await user.click(findSubmitButtonForControl(businessInput, /save|update/i));

      await waitFor(() => {
        expect(sim.getProState(pro.id)?.business_name).toBe('Sam Denton Lawn & Trim');
      });
      expect(await findTextOrDisplayValue(/Sam Denton Lawn & Trim/)).toBeInTheDocument();
    });

    it('embeds ProVerification inside /profile showing COI and Business Registration / Photo ID controls', async () => {
      const { user: pro } = sim.seedUser({
        name: 'Maya Pro',
        email: 'maya@dfwpro.test',
        role: 'pro',
      });
      sim.seedPro({
        user_id: pro.id,
        business_name: 'Maya Drywall Crafts',
        verified: false,
      });
      sim.loginAs('maya@dfwpro.test');

      renderAppAt('/profile');

      expect((await screen.findAllByText(/certificate of insurance/i)).length).toBeGreaterThan(0);
      expect(
        screen.getAllByText(/business registration|photo id|sole proprietor/i).length
      ).toBeGreaterThan(0);
    });

    it('uploads a COI PDF from /profile via POST /api/pros/credentials and updates verification status', async () => {
      const user = userEvent.setup();
      const { user: pro } = sim.seedUser({
        name: 'Maya Pro',
        email: 'maya@dfwpro.test',
        role: 'pro',
      });
      sim.seedPro({
        user_id: pro.id,
        business_name: 'Maya Drywall Crafts',
        verified: false,
      });
      sim.loginAs('maya@dfwpro.test');

      renderAppAt('/profile');
      const coiInput = await screen.findByLabelText(/certificate of insurance|coi/i);
      const coiFile = new File(['%PDF-1.4 coi'], 'denton-coi.pdf', { type: 'application/pdf' });
      await user.upload(coiInput, coiFile);

      // Click upload button if form requires explicit submit rather than immediate onChange upload
      const uploadBtn = screen.queryByRole('button', { name: /upload|submit.*credential/i });
      if (uploadBtn) {
        await user.click(uploadBtn);
      }

      await waitFor(() => {
        expect(sim.getProState(pro.id)?.certificate_of_insurance).toContain('denton-coi.pdf');
      });
    });

    it('displays a Verified badge on /profile when the Pro has been admin-verified', async () => {
      const { user: pro } = sim.seedUser({
        name: 'Victor Verified',
        email: 'victor@dfwpro.test',
        role: 'pro',
      });
      sim.seedPro({
        user_id: pro.id,
        business_name: 'Victor Trusted Gutters',
        verified: true,
        certificate_of_insurance: 'uploads/coi-victor.pdf',
        business_registration: 'uploads/reg-victor.pdf',
      });
      sim.loginAs('victor@dfwpro.test');

      renderAppAt('/profile');

      expect(await findTextOrDisplayValue(/Victor Trusted Gutters/)).toBeInTheDocument();
      expect((await screen.findAllByText(/verified/i)).length).toBeGreaterThan(0);
    });
  });

  // ==========================================================================
  // Group 5: Job Detail, Free Pro Bidding & Quote Comparison (/jobs/:id) — 5 tests
  // ==========================================================================
  describe('Group 5: Job Detail, Free Bidding & Quote Comparison (/jobs/:id)', () => {
    it('renders full job scope, service category, budget, Denton County location, and status on /jobs/:id', async () => {
      const { user: hw } = sim.seedUser({
        name: 'Grace Homeowner',
        email: 'grace@denton.test',
        role: 'homeowner',
      });
      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Pressure Washing',
        title: 'Restore stone patio & pool deck',
        description: 'Remove moss and algae from 600 sq ft flagstone patio.',
        budget: 310,
        location: { city: 'Highland Village', zip: '75077' },
      });

      renderAppAt(`/jobs/${job.id}`);

      expect(await screen.findByText('Restore stone patio & pool deck')).toBeInTheDocument();
      expect(
        screen.getByText(/Remove moss and algae from 600 sq ft flagstone patio/i)
      ).toBeInTheDocument();
      expect(screen.getByText(/Highland Village/i)).toBeInTheDocument();
      expect(screen.getByText(/75077/)).toBeInTheDocument();
      expect(screen.getByText(/\$310/)).toBeInTheDocument();
    });

    it('shows "$0 Lead Fee" free bid form to a Verified Pro on an open /jobs/:id and submits a quote', async () => {
      const user = userEvent.setup();
      const { user: hw } = sim.seedUser({
        name: 'Grace Homeowner',
        email: 'grace@denton.test',
        role: 'homeowner',
      });
      const { user: pro } = sim.seedUser({
        name: 'Ben Verified',
        email: 'ben@dfwpro.test',
        role: 'pro',
      });
      sim.seedPro({
        user_id: pro.id,
        business_name: 'Cross Timbers Power Wash',
        verified: true,
        rating: 4.9,
        completed_jobs: 14,
      });
      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Pressure Washing',
        title: 'Driveway & sidewalk wash',
        description: 'Standard concrete driveway.',
        budget: 260,
        location: { city: 'Denton', zip: '76201' },
      });
      sim.loginAs('ben@dfwpro.test');

      renderAppAt(`/jobs/${job.id}`);

      expect(await screen.findByText('Driveway & sidewalk wash')).toBeInTheDocument();
      await waitFor(() => {
        expect(document.body.textContent ?? '').toMatch(
          /\$0 lead fee|zero lead fee|no lead fee|bid free|free to bid|free quote/i
        );
      });

      await fillControl(
        user,
        await findFormControl(/amount|price|quote amount|bid amount/i, 'spinbutton'),
        '235'
      );
      await fillControl(
        user,
        await findFormControl(/description|note|scope|message|proposal/i),
        'Commercial 4000 PSI surface cleaner, available tomorrow morning.'
      );
      await user.click(screen.getByRole('button', { name: /submit.*quote|submit.*bid|send.*quote|place.*bid/i }));

      await waitFor(() => {
        expect(sim.getQuotesState()).toHaveLength(1);
      });
      expect(sim.getQuotesState()[0].amount).toBe(235);
      expect(sim.getQuotesState()[0].pro_id).toBe(pro.id);
    });

    it('displays the Verified Pro their submitted quote state on /jobs/:id', async () => {
      const { user: hw } = sim.seedUser({
        name: 'Grace Homeowner',
        email: 'grace@denton.test',
        role: 'homeowner',
      });
      const { user: pro } = sim.seedUser({
        name: 'Ben Verified',
        email: 'ben@dfwpro.test',
        role: 'pro',
      });
      sim.seedPro({ user_id: pro.id, business_name: 'Cross Timbers Power Wash', verified: true });
      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Pressure Washing',
        title: 'Driveway & sidewalk wash',
        description: 'Standard concrete driveway.',
        budget: 260,
      });
      sim.seedQuote({
        job_id: job.id,
        pro_id: pro.id,
        amount: 235,
        description: 'Commercial surface cleaner included.',
      });
      sim.loginAs('ben@dfwpro.test');

      renderAppAt(`/jobs/${job.id}`);

      expect(await screen.findByText(/\$235/)).toBeInTheDocument();
      expect(screen.getByText(/Commercial surface cleaner included/i)).toBeInTheDocument();
    });

    it('displays side-by-side Quote Comparison for owning Homeowner with Pro profile links, Verified badges, ratings, and completed jobs', async () => {
      const { user: hw } = sim.seedUser({
        name: 'Grace Homeowner',
        email: 'grace@denton.test',
        role: 'homeowner',
      });
      const proA = sim.seedUser({ name: 'Pro A', email: 'proa@dfw.test', role: 'pro' }).user;
      const proB = sim.seedUser({ name: 'Pro B', email: 'prob@dfw.test', role: 'pro' }).user;

      sim.seedPro({
        user_id: proA.id,
        business_name: 'Denton Ace Washers',
        verified: true,
        rating: 4.9,
        completed_jobs: 18,
      });
      sim.seedPro({
        user_id: proB.id,
        business_name: 'Lake Lewisville Exterior',
        verified: true,
        rating: 4.6,
        completed_jobs: 9,
      });

      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Pressure Washing',
        title: 'Wash front brick walkway',
        description: '200 sq ft brick path.',
        budget: 240,
      });
      sim.seedQuote({
        job_id: job.id,
        pro_id: proA.id,
        amount: 225,
        description: 'Includes mildew pre-treatment.',
      });
      sim.seedQuote({
        job_id: job.id,
        pro_id: proB.id,
        amount: 205,
        description: 'Same-week availability.',
      });
      sim.loginAs('grace@denton.test');

      renderAppAt(`/jobs/${job.id}`);

      expect(await screen.findByText('Denton Ace Washers')).toBeInTheDocument();
      expect(screen.getByText('Lake Lewisville Exterior')).toBeInTheDocument();
      expect(screen.getByText(/\$225/)).toBeInTheDocument();
      expect(screen.getByText(/\$205/)).toBeInTheDocument();
      expect(screen.getByText(/4\.9/)).toBeInTheDocument();
      expect(screen.getAllByText(/\b18\b/).length).toBeGreaterThan(0);

      const proLinks = screen.getAllByRole('link');
      expect(proLinks.some((l) => (l.getAttribute('href') ?? '').includes(`/pros/${proA.id}`))).toBe(true);
      expect(proLinks.some((l) => (l.getAttribute('href') ?? '').includes(`/pros/${proB.id}`))).toBe(true);
    });

    it('accepts a quote when owning Homeowner clicks Accept & Hire, transitioning job to in_progress and declining competing quotes', async () => {
      const user = userEvent.setup();
      const { user: hw } = sim.seedUser({
        name: 'Grace Homeowner',
        email: 'grace@denton.test',
        role: 'homeowner',
      });
      const proA = sim.seedUser({ name: 'Pro A', email: 'proa@dfw.test', role: 'pro' }).user;
      const proB = sim.seedUser({ name: 'Pro B', email: 'prob@dfw.test', role: 'pro' }).user;
      sim.seedPro({ user_id: proA.id, business_name: 'Denton Ace Washers', verified: true, rating: 4.9, completed_jobs: 18 });
      sim.seedPro({ user_id: proB.id, business_name: 'Lake Lewisville Exterior', verified: true, rating: 4.5, completed_jobs: 7 });

      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Pressure Washing',
        title: 'Wash front brick walkway',
        description: '200 sq ft brick path.',
        budget: 240,
      });
      const quoteA = sim.seedQuote({
        job_id: job.id,
        pro_id: proA.id,
        amount: 225,
        description: 'Includes mildew pre-treatment.',
      });
      const quoteB = sim.seedQuote({
        job_id: job.id,
        pro_id: proB.id,
        amount: 205,
        description: 'Same-week availability.',
      });
      sim.loginAs('grace@denton.test');

      renderAppAt(`/jobs/${job.id}`);
      expect(await screen.findByText('Denton Ace Washers')).toBeInTheDocument();

      const acceptButtons = screen.getAllByRole('button', { name: /accept|hire/i });
      expect(acceptButtons.length).toBeGreaterThanOrEqual(2);
      await user.click(acceptButtons[0]);

      const confirmBtn = screen.queryByRole('button', { name: /confirm/i });
      if (confirmBtn) {
        await user.click(confirmBtn);
      }

      await waitFor(() => {
        expect(sim.getJobState(job.id)?.status).toBe('in_progress');
      });
      const quotes = sim.getQuotesState();
      const accepted = quotes.find((q) => q.status === 'accepted');
      const declined = quotes.find((q) => q.status === 'declined');
      expect(accepted).toBeDefined();
      expect(declined).toBeDefined();
      expect([quoteA.id, quoteB.id]).toContain(accepted?.id);
    });
  });

  // ==========================================================================
  // Group 6: Completion, 6% ($3 Min) Fee, 100% Tips & Verified Reviews (/jobs/:id) — 5 tests
  // ==========================================================================
  describe('Group 6: Completion, Fee/Tip Breakdown & Verified Reviews (/jobs/:id)', () => {
    function seedInProgressJob(amount: number) {
      const { user: hw } = sim.seedUser({
        name: 'Nora Homeowner',
        email: 'nora@denton.test',
        role: 'homeowner',
      });
      const { user: pro } = sim.seedUser({
        name: 'Liam Pro',
        email: 'liam@dfwpro.test',
        role: 'pro',
      });
      sim.seedPro({
        user_id: pro.id,
        business_name: 'Liam Denton Maintenance',
        verified: true,
        rating: 4.8,
        completed_jobs: 10,
      });
      const job = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Gutter Cleaning',
        title: 'Clean roofline gutters on Hickory St',
        description: 'Clear gutters and flush 4 downspouts.',
        budget: amount,
      });
      sim.seedQuote({
        job_id: job.id,
        pro_id: pro.id,
        amount,
        description: 'Full roof-safe flush included.',
        status: 'accepted',
      });
      sim.loginAs('nora@denton.test');
      return { hw, pro, job };
    }

    it('shows accepted quote amount and transparent 6% platform fee on an in_progress /jobs/:id', async () => {
      const { job } = seedInProgressJob(250);
      renderAppAt(`/jobs/${job.id}`);

      expect(await screen.findByText('Clean roofline gutters on Hickory St')).toBeInTheDocument();
      await waitFor(() => {
        const body = document.body.textContent ?? '';
        expect(body).toMatch(/\$250(\.00)?/);
        expect(body).toMatch(/\$15(\.00)?/); // 6% of $250
        expect(body).toMatch(/6%/i);
      });
    });

    it('lets owning Homeowner select a 100% Pro tip preset and updates Pro payout without taking a fee on the tip', async () => {
      const user = userEvent.setup();
      const { job } = seedInProgressJob(250);
      renderAppAt(`/jobs/${job.id}`);

      await screen.findByText('Clean roofline gutters on Hickory St');
      await selectTipPreset(user, 10);

      await waitFor(() => {
        const body = document.body.textContent ?? '';
        // Agreed $250 - $15 fee = $235 + $10 tip = $245 Pro payout; Total charged $260
        expect(body).toMatch(/\$245(\.00)?/);
        expect(body).toMatch(/\$260(\.00)?/);
      });
    });

    it('completes job via POST /api/jobs/:id/complete and renders the paid settlement receipt', async () => {
      const user = userEvent.setup();
      const { job } = seedInProgressJob(250);
      renderAppAt(`/jobs/${job.id}`);

      await screen.findByText('Clean roofline gutters on Hickory St');
      await selectTipPreset(user, 20);

      await user.click(
        screen.getByRole('button', { name: /approve.*(work|complete)|mark.*complete|complete.*pay/i })
      );
      const confirmCompleteBtn = screen.queryByRole('button', { name: /confirm.*(mark|complete)/i });
      if (confirmCompleteBtn) {
        await user.click(confirmCompleteBtn);
      }

      await waitFor(() => {
        expect(sim.getJobState(job.id)?.status).toBe('completed');
        expect(sim.getJobState(job.id)?.paid_at).not.toBeNull();
      });

      await waitFor(() => {
        const body = document.body.textContent ?? '';
        expect(body).toMatch(/completed|paid|receipt/i);
        expect(body).toMatch(/\$15(\.00)?/);
      });
    });

    it('unlocks the 1-5 star Verified Review form after job completion and payment', async () => {
      const { job } = seedInProgressJob(200);
      sim.completeJob(job.id, 1000);

      renderAppAt(`/jobs/${job.id}`);

      expect(await screen.findByText('Clean roofline gutters on Hickory St')).toBeInTheDocument();
      expect(
        await screen.findByRole('button', { name: /submit.*review|post.*review|leave.*review/i })
      ).toBeInTheDocument();
    });

    it('submits a 5-star verified review via POST /api/jobs/:jobId/reviews and updates Pro rating', async () => {
      const user = userEvent.setup();
      const { job, pro } = seedInProgressJob(200);
      sim.completeJob(job.id, 1000);

      renderAppAt(`/jobs/${job.id}`);
      await screen.findByText('Clean roofline gutters on Hickory St');

      await selectStarRating(user, 5);
      const commentBox = await findFormControl(/comment|review|experience|feedback/i);
      await fillControl(user, commentBox, 'Spotless gutters and super punctual in Denton!');

      await user.click(
        screen.getByRole('button', { name: /submit.*review|post.*review|leave.*review/i })
      );

      await waitFor(() => {
        expect(sim.getReviewsState()).toHaveLength(1);
      });
      expect(sim.getReviewsState()[0].rating).toBe(5);
      expect(sim.getReviewsState()[0].comment).toContain('Spotless gutters');
      expect(sim.getProState(pro.id)?.rating).toBe(5);
    });
  });

  // ==========================================================================
  // Group 7: Merit-Ranked Pro Directory (/pros) & Public Pro Profile (/pros/:id) — 5 tests
  // ==========================================================================
  describe('Group 7: Merit-Ranked Pro Directory (/pros) & Public Pro Profile (/pros/:id)', () => {
    it('renders merit-ranking transparency banner and displays Pros in strict merit order on /pros', async () => {
      const p1 = sim.seedUser({ name: 'Top Pro', email: 'top@dfw.test', role: 'pro' }).user;
      const p2 = sim.seedUser({ name: 'Mid Pro', email: 'mid@dfw.test', role: 'pro' }).user;
      const p3 = sim.seedUser({ name: 'Unver Pro', email: 'unver@dfw.test', role: 'pro' }).user;

      sim.seedPro({
        user_id: p3.id,
        business_name: 'Unverified High Stars',
        verified: false,
        rating: 5.0,
        completed_jobs: 30,
      });
      sim.seedPro({
        user_id: p2.id,
        business_name: 'Argyle Solid Trim',
        verified: true,
        rating: 4.7,
        completed_jobs: 12,
      });
      sim.seedPro({
        user_id: p1.id,
        business_name: 'Denton Gold Pressure Wash',
        verified: true,
        rating: 4.95,
        completed_jobs: 22,
      });

      renderAppAt('/pros');

      expect(await screen.findByText('Denton Gold Pressure Wash')).toBeInTheDocument();
      expect(screen.getByText('Argyle Solid Trim')).toBeInTheDocument();
      expect(screen.getByText('Unverified High Stars')).toBeInTheDocument();

      expect(document.body.textContent ?? '').toMatch(/merit|zero paid|no paid placement/i);
      expectDomOrder([
        'Denton Gold Pressure Wash',
        'Argyle Solid Trim',
        'Unverified High Stars',
      ]);
    });

    it('displays Verified COI badges, star ratings, completed jobs, and links to /pros/:id on /pros', async () => {
      const p1 = sim.seedUser({ name: 'Elena Pro', email: 'elena-pro@dfw.test', role: 'pro' }).user;
      sim.seedPro({
        user_id: p1.id,
        business_name: 'Oak Street Window Pros',
        verified: true,
        rating: 4.88,
        completed_jobs: 19,
      });

      renderAppAt('/pros');

      expect(await screen.findByText('Oak Street Window Pros')).toBeInTheDocument();
      expect(screen.getAllByText(/verified/i).length).toBeGreaterThan(0);
      expect(screen.getByText(/4\.88|4\.9/)).toBeInTheDocument();
      expect(screen.getAllByText(/\b19\b/).length).toBeGreaterThan(0);

      const profileLink = screen
        .getAllByRole('link')
        .find((l) => (l.getAttribute('href') ?? '').includes(`/pros/${p1.id}`));
      expect(profileLink).toBeDefined();
    });

    it('filters Pros on /pros using search input', async () => {
      const user = userEvent.setup();
      const p1 = sim.seedUser({ name: 'Alpha', email: 'alpha@dfw.test', role: 'pro' }).user;
      const p2 = sim.seedUser({ name: 'Beta', email: 'beta@dfw.test', role: 'pro' }).user;
      sim.seedPro({ user_id: p1.id, business_name: 'Krum Drywall Wizards', verified: true, rating: 4.9, completed_jobs: 8 });
      sim.seedPro({ user_id: p2.id, business_name: 'Sanger Tree Care', verified: true, rating: 4.8, completed_jobs: 11 });

      renderAppAt('/pros');
      expect(await screen.findByText('Krum Drywall Wizards')).toBeInTheDocument();
      expect(screen.getByText('Sanger Tree Care')).toBeInTheDocument();

      const searchInput = await findFormControl(/search|find/i);
      await fillControl(user, searchInput, 'Krum');
      const searchBtn = screen.queryByRole('button', { name: /^search$/i });
      if (searchBtn) {
        await user.click(searchBtn);
      }

      await waitFor(() => {
        expect(screen.getByText('Krum Drywall Wizards')).toBeInTheDocument();
        expect(screen.queryByText('Sanger Tree Care')).not.toBeInTheDocument();
      });
    });

    it('renders public Pro profile on /pros/:id with business name, Verified COI badge, rating, completed jobs, and license info', async () => {
      const p1 = sim.seedUser({ name: 'Hector Pro', email: 'hector@dfw.test', role: 'pro' }).user;
      sim.seedPro({
        user_id: p1.id,
        business_name: 'Hector Lock & Hardware DFW',
        license_number: 'TX-LOCK-7741',
        verified: true,
        rating: 4.92,
        completed_jobs: 16,
      });

      renderAppAt(`/pros/${p1.id}`);

      expect(await screen.findByText('Hector Lock & Hardware DFW')).toBeInTheDocument();
      expect(screen.getAllByText(/verified/i).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/4\.92|4\.9/).length).toBeGreaterThan(0);
      expect(screen.getAllByText(/\b16\b/).length).toBeGreaterThan(0);
      expect(screen.getByText(/TX-LOCK-7741/)).toBeInTheDocument();
    });

    it('displays chronological verified homeowner reviews on /pros/:id', async () => {
      const hw = sim.seedUser({ name: 'Clara Denton', email: 'clara@denton.test', role: 'homeowner' }).user;
      const p1 = sim.seedUser({ name: 'Hector Pro', email: 'hector@dfw.test', role: 'pro' }).user;
      sim.seedPro({
        user_id: p1.id,
        business_name: 'Hector Lock & Hardware DFW',
        verified: true,
      });

      const job1 = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Knob & Lock Install/Replace',
        title: 'Install smart deadbolt',
        description: 'Front entry door.',
        budget: 120,
      });
      sim.seedQuote({ job_id: job1.id, pro_id: p1.id, amount: 110, description: 'Same day.', status: 'accepted' });
      sim.completeJob(job1.id, 1000);
      sim.seedReview({
        job_id: job1.id,
        rating: 5,
        comment: 'Clean installation and zero scratches on our oak door.',
        created_at: '2026-06-05T10:00:00.000Z',
      });

      const job2 = sim.seedJob({
        homeowner_id: hw.id,
        service_name: 'Knob & Lock Install/Replace',
        title: 'Back patio lever replace',
        description: 'Swap sticky lever.',
        budget: 90,
      });
      sim.seedQuote({ job_id: job2.id, pro_id: p1.id, amount: 85, description: 'Next morning.', status: 'accepted' });
      sim.completeJob(job2.id, 500);
      sim.seedReview({
        job_id: job2.id,
        rating: 4,
        comment: 'Fast turnaround and fair price.',
        created_at: '2026-06-10T10:00:00.000Z',
      });

      renderAppAt(`/pros/${p1.id}`);

      expect(await screen.findByText(/Fast turnaround and fair price/i)).toBeInTheDocument();
      expect(
        screen.getByText(/Clean installation and zero scratches on our oak door/i)
      ).toBeInTheDocument();
      expectDomOrder([
        /Fast turnaround and fair price/i,
        /Clean installation and zero scratches on our oak door/i,
      ]);
    });
  });
});
