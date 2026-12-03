import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JobDetail from '../components/JobDetail';
import { AuthProvider } from '../context/AuthContext';
import { jobService, proService, quoteService, userService } from '../services/api';
import type { ApiItemResponse, Job, QuoteWithPro, User } from '../types/api';

vi.mock('../services/api', () => ({
  api: {
    defaults: { baseURL: 'http://localhost:3000/api' },
  },
  authService: {
    login: vi.fn(),
    register: vi.fn(),
    logout: vi.fn(),
  },
  userService: {
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    getVerificationStatus: vi.fn(),
    uploadCredentials: vi.fn(),
  },
  serviceService: {
    getServices: vi.fn(),
    getServiceById: vi.fn(),
  },
  jobService: {
    getJobs: vi.fn(),
    getJobById: vi.fn(),
    getJobsByCategory: vi.fn(),
    createJob: vi.fn(),
    updateJob: vi.fn(),
    cancelJob: vi.fn(),
  },
  proService: {
    getMyProfile: vi.fn(),
    updateMyProfile: vi.fn(),
    getVerificationStatus: vi.fn(),
    uploadCredentials: vi.fn(),
    getMyQuotes: vi.fn(),
  },
  quoteService: {
    getQuotesByJob: vi.fn(),
    submitQuote: vi.fn(),
    acceptQuote: vi.fn(),
    getMyQuotes: vi.fn(),
  },
}));

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

const OPEN_JOB: Job = {
  id: 'job-1',
  homeowner_id: 'homeowner-1',
  homeowner_name: 'Jordan Homeowner',
  service_id: 'svc-1',
  service_name: 'Gutter Cleaning',
  category: 'Exterior Cleaning',
  title: 'Clean two-story gutters and flush downspouts',
  description: 'Front and back gutters have oak leaves. Please bag debris and flush downspouts.',
  budget: 225,
  location: { city: 'Denton', zip: '76201' },
  status: 'open',
  quote_count: 1,
  created_at: '2026-11-20T15:00:00.000Z',
};

const PRO_USER: User = {
  id: 'pro-1',
  name: 'Alex Pro',
  email: 'alex@dfwpros.com',
  role: 'pro',
};

const OWNER_USER: User = {
  id: 'homeowner-1',
  name: 'Jordan Homeowner',
  email: 'jordan@denton.tx',
  role: 'homeowner',
};

const OTHER_HOMEOWNER_USER: User = {
  id: 'homeowner-2',
  name: 'Morgan Neighbor',
  email: 'morgan@denton.tx',
  role: 'homeowner',
};

const SAMPLE_QUOTES: QuoteWithPro[] = [
  {
    id: 'quote-1',
    job_id: 'job-1',
    pro_id: 'pro-1',
    amount: '195.50',
    description: 'Full gutter clearing, downspout flush, and bagged haul-away this Friday.',
    status: 'active',
    submitted_at: '2026-11-21T10:00:00.000Z',
    business_name: 'Denton Roof & Gutter Co',
    pro_name: 'Alex Pro',
    verified: true,
    rating: '4.90',
    completed_jobs: '18',
  },
  {
    id: 'quote-2',
    job_id: 'job-1',
    pro_id: 'pro-2',
    amount: 220,
    description: 'Same-week service with ladder stabilizers and photo inspection.',
    status: 'active',
    submitted_at: '2026-11-21T11:30:00.000Z',
    business_name: 'North Texas Exterior Care',
    pro_name: 'Taylor Exterior',
    verified: true,
    rating: 4.7,
    completed_jobs: 9,
  },
];

const renderJobDetail = (initialPath = '/jobs/job-1') =>
  render(
    <MemoryRouter initialEntries={[initialPath]} future={ROUTER_FUTURE}>
      <AuthProvider>
        <Routes>
          <Route path="/jobs/:id" element={<JobDetail />} />
          <Route path="/jobs" element={<div>Open Jobs Board</div>} />
          <Route path="/profile" element={<div>Profile Page</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );

describe('JobDetail (/jobs/:id — M3.3 & M3.4 host)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('shows loading skeleton while fetching and renders guest job overview without private fetches', async () => {
    let resolveJob!: (value: ApiItemResponse<Job>) => void;
    const pendingJob = new Promise<ApiItemResponse<Job>>((resolve) => {
      resolveJob = resolve;
    });
    vi.mocked(jobService.getJobById).mockReturnValueOnce(pendingJob);

    renderJobDetail('/jobs/job-1');

    expect(screen.getByLabelText('Loading job details')).toBeInTheDocument();

    resolveJob({ success: true, data: OPEN_JOB });

    expect(
      await screen.findByRole('heading', { name: OPEN_JOB.title })
    ).toBeInTheDocument();
    expect(screen.getByText(OPEN_JOB.description)).toBeInTheDocument();
    expect(screen.getByText('Denton, TX 76201')).toBeInTheDocument();
    expect(screen.getByText('$225')).toBeInTheDocument();
    expect(screen.getByText('Exterior Cleaning')).toBeInTheDocument();
    expect(screen.getByText('Gutter Cleaning')).toBeInTheDocument();
    expect(screen.getByText(/Posted by Jordan Homeowner/i)).toBeInTheDocument();

    // Guest CTA
    expect(screen.getByText(/\$0 Lead Fees for Verified DFW Pros/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Log In' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: /join as a verified pro/i })).toHaveAttribute(
      'href',
      '/register?role=pro'
    );

    // Must never fire authenticated quote or verification requests for guests
    expect(quoteService.getQuotesByJob).not.toHaveBeenCalled();
    expect(proService.getVerificationStatus).not.toHaveBeenCalled();
  });

  it('renders dedicated 404 Job Not Found state with link back to /jobs', async () => {
    vi.mocked(jobService.getJobById).mockRejectedValueOnce({
      response: { status: 404, data: { error: 'Job not found' } },
    });

    renderJobDetail('/jobs/missing-id');

    expect(await screen.findByRole('heading', { name: 'Job Not Found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to open jobs/i })).toHaveAttribute(
      'href',
      '/jobs'
    );
  });

  it('renders error alert and supports retry when job fetch fails', async () => {
    vi.mocked(jobService.getJobById)
      .mockRejectedValueOnce({
        response: { status: 500, data: { message: 'Database unavailable' } },
      })
      .mockResolvedValueOnce({ success: true, data: OPEN_JOB });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByText('Database unavailable')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByRole('heading', { name: OPEN_JOB.title })).toBeInTheDocument();
  });

  it('shows Verification Required banner linking to /profile when Pro gets 404 from verification status', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });
    vi.mocked(proService.getVerificationStatus).mockRejectedValueOnce({
      response: { status: 404, data: { error: 'Pro profile not found' } },
    });
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: 0,
      data: [],
    });

    renderJobDetail('/jobs/job-1');

    const banner = await screen.findByTestId('pro-verification-required');
    expect(banner).toBeInTheDocument();
    expect(within(banner).getByText('Verification Required')).toBeInTheDocument();
    expect(
      within(banner).getByRole('link', { name: /complete verification in profile/i })
    ).toHaveAttribute('href', '/profile');

    // Must not render bid form or error alert on 404
    expect(screen.queryByLabelText(/quoted price/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('shows Verification Required banner when Pro verification status is explicitly false', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      message: 'OK',
      profile: {
        verified: false,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: null,
      },
    });
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: 0,
      data: [],
    });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByTestId('pro-verification-required')).toBeInTheDocument();
    expect(screen.getByText(/currently under review/i)).toBeInTheDocument();
    expect(screen.queryByLabelText(/quoted price/i)).not.toBeInTheDocument();
  });

  it('validates QuoteSubmitForm inputs, handles 409/403 errors preserving input, and submits a free bid for verified Pros', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      message: 'OK',
      profile: {
        verified: true,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
      },
    });
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: 0,
      data: [],
    });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();

    const amountInput = screen.getByLabelText(/quoted price/i) as HTMLInputElement;
    const descInput = screen.getByLabelText(/scope, included work & timeline/i) as HTMLTextAreaElement;
    const submitBtn = screen.getByRole('button', { name: /submit free quote/i });

    // Reject empty fields
    fireEvent.click(submitBtn);
    expect(screen.getByText(/please enter your quote amount/i)).toBeInTheDocument();
    expect(screen.getByText(/please describe your scope of work/i)).toBeInTheDocument();
    expect(quoteService.submitQuote).not.toHaveBeenCalled();

    // Reject <= 0 and invalid numeric strings
    fireEvent.change(amountInput, { target: { value: '0' } });
    fireEvent.change(descInput, { target: { value: 'Full gutter wash and haul-away.' } });
    fireEvent.click(submitBtn);
    expect(screen.getByText(/quote amount must be greater than \$0/i)).toBeInTheDocument();

    fireEvent.change(amountInput, { target: { value: '-45' } });
    fireEvent.click(submitBtn);
    expect(screen.getByText(/quote amount must be greater than \$0/i)).toBeInTheDocument();

    fireEvent.change(amountInput, { target: { value: 'abc' } });
    fireEvent.click(submitBtn);
    expect(screen.getByText(/valid numeric dollar amount/i)).toBeInTheDocument();

    fireEvent.change(amountInput, { target: { value: '195.555' } });
    fireEvent.click(submitBtn);
    expect(screen.getByText(/up to 2 decimal places/i)).toBeInTheDocument();

    // 409 Conflict preserves user inputs
    fireEvent.change(amountInput, { target: { value: '195.50' } });
    vi.mocked(quoteService.submitQuote).mockRejectedValueOnce({
      response: {
        status: 409,
        data: { error: 'You already submitted a quote for this job' },
      },
    });
    fireEvent.click(submitBtn);

    expect(
      await screen.findByText(/you already submitted a quote for this job/i)
    ).toBeInTheDocument();
    expect(amountInput.value).toBe('195.50');
    expect(descInput.value).toBe('Full gutter wash and haul-away.');

    // 403 Forbidden preserves user inputs
    vi.mocked(quoteService.submitQuote).mockRejectedValueOnce({
      response: {
        status: 403,
        data: { message: 'Pro verification is required before bidding' },
      },
    });
    fireEvent.click(submitBtn);

    expect(
      await screen.findByText(/pro verification is required before bidding/i)
    ).toBeInTheDocument();
    expect(amountInput.value).toBe('195.50');

    // Happy-path submission transitions to "Quote Submitted" summary card
    vi.mocked(quoteService.submitQuote).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'quote-new-1',
        job_id: 'job-1',
        pro_id: 'pro-1',
        amount: 195.5,
        description: 'Full gutter wash and haul-away.',
        status: 'active',
        submitted_at: '2026-11-22T09:00:00.000Z',
      },
    });

    fireEvent.click(submitBtn);

    expect(await screen.findByText('Quote Submitted')).toBeInTheDocument();
    expect(screen.getByText('$195.50')).toBeInTheDocument();
    expect(screen.getByText('Full gutter wash and haul-away.')).toBeInTheDocument();
    expect(quoteService.submitQuote).toHaveBeenLastCalledWith('job-1', {
      amount: 195.5,
      description: 'Full gutter wash and haul-away.',
    });
  });

  it('highlights "You were hired for this job!" when Pro quote is accepted', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({
      success: true,
      data: { ...OPEN_JOB, status: 'in_progress' },
    });
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      message: 'OK',
      profile: {
        verified: true,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
      },
    });
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: 1,
      data: [{ ...SAMPLE_QUOTES[0], status: 'accepted' }],
    });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByText('You were hired for this job!')).toBeInTheDocument();
    expect(screen.getByText('Quote Submitted')).toBeInTheDocument();
    expect(screen.getByText('Accepted')).toBeInTheDocument();
  });

  it('displays Quote Submitted card with Declined badge and job status banner when Pro quote was declined', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({
      success: true,
      data: { ...OPEN_JOB, status: 'in_progress' },
    });
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      message: 'OK',
      profile: {
        verified: true,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
      },
    });
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: 1,
      data: [{ ...SAMPLE_QUOTES[0], status: 'declined' }],
    });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByText('Quote Submitted')).toBeInTheDocument();
    expect(screen.getByText('Declined')).toBeInTheDocument();
    expect(screen.getByText(/Job Status: In Progress/i)).toBeInTheDocument();
    expect(screen.queryByText('You were hired for this job!')).not.toBeInTheDocument();
  });

  it('shows closed status banner instead of bid form when Pro views a non-open job with no prior quote', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({
      success: true,
      data: { ...OPEN_JOB, status: 'completed' },
    });
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      message: 'OK',
      profile: {
        verified: true,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
      },
    });
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: 0,
      data: [],
    });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByText('No Longer Accepting Quotes')).toBeInTheDocument();
    expect(screen.queryByLabelText(/quoted price/i)).not.toBeInTheDocument();
  });

  it('renders QuoteComparison for owning Homeowner and displays Hired Pro Summary after accepting a quote', async () => {
    localStorage.setItem('token', 'owner-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: OWNER_USER });
    vi.mocked(jobService.getJobById)
      .mockResolvedValueOnce({ success: true, data: OPEN_JOB })
      .mockResolvedValueOnce({
        success: true,
        data: {
          ...OPEN_JOB,
          status: 'in_progress',
          accepted_quote_id: 'quote-1',
          assigned_pro_id: 'pro-1',
        },
      });
    vi.mocked(quoteService.getQuotesByJob)
      .mockResolvedValueOnce({
        success: true,
        count: 2,
        data: SAMPLE_QUOTES,
      })
      .mockResolvedValueOnce({
        success: true,
        count: 2,
        data: [
          { ...SAMPLE_QUOTES[0], status: 'accepted' },
          { ...SAMPLE_QUOTES[1], status: 'declined' },
        ],
      });
    vi.mocked(quoteService.acceptQuote).mockResolvedValueOnce({
      success: true,
      message: 'Quote accepted',
      data: {
        job_id: 'job-1',
        quote_id: 'quote-1',
        pro_id: 'pro-1',
        status: 'in_progress',
      },
    });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByTestId('quote-comparison-section')).toBeInTheDocument();
    expect(screen.getByText('Denton Roof & Gutter Co')).toBeInTheDocument();
    expect(screen.getByText('North Texas Exterior Care')).toBeInTheDocument();

    const firstCard = screen.getByTestId('quote-card-quote-1');
    fireEvent.click(within(firstCard).getByRole('button', { name: /accept & hire pro/i }));

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /confirm & hire pro/i }));

    const hiredSection = await screen.findByTestId('job-hired-pro-section');
    expect(within(hiredSection).getByText('Hired Pro Summary')).toBeInTheDocument();
    expect(within(hiredSection).getByText('Denton Roof & Gutter Co')).toBeInTheDocument();
    expect(within(hiredSection).getByText('$195.50')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /accept & hire pro/i })).not.toBeInTheDocument();
  });

  it('shows read-only overview ONLY for a non-owning homeowner without fetching quotes', async () => {
    localStorage.setItem('token', 'other-homeowner-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({
      message: 'OK',
      user: OTHER_HOMEOWNER_USER,
    });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByRole('heading', { name: OPEN_JOB.title })).toBeInTheDocument();
    expect(await screen.findByTestId('job-readonly-notice')).toBeInTheDocument();

    await waitFor(() => {
      expect(quoteService.getQuotesByJob).not.toHaveBeenCalled();
    });
    expect(screen.queryByTestId('quote-comparison-section')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/quoted price/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /accept & hire pro/i })).not.toBeInTheDocument();
  });
});
