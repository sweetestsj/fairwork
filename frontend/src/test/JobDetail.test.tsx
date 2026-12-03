import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { Link, MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JobDetail from '../components/JobDetail';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { jobService, proService, quoteService, reviewService, userService } from '../services/api';
import type {
  AcceptQuoteResponse,
  ApiItemResponse,
  ApiListResponse,
  Job,
  Quote,
  QuoteWithPro,
  User,
  VerificationResponse,
} from '../types/api';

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
    completeJob: vi.fn(),
  },
  proService: {
    getMyProfile: vi.fn(),
    updateMyProfile: vi.fn(),
    getVerificationStatus: vi.fn(),
    uploadCredentials: vi.fn(),
    getMyQuotes: vi.fn(),
    listPublicPros: vi.fn(),
    getPublicProById: vi.fn(),
  },
  quoteService: {
    getQuotesByJob: vi.fn(),
    submitQuote: vi.fn(),
    acceptQuote: vi.fn(),
    getMyQuotes: vi.fn(),
  },
  reviewService: {
    createReview: vi.fn(),
    getProReviews: vi.fn(),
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

  it('renders fail-closed error alert with Try Again on 500 from getVerificationStatus and recovers on retry', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });
    vi.mocked(proService.getVerificationStatus)
      .mockRejectedValueOnce({
        response: { status: 500, data: { message: 'Verification service temporarily down' } },
      })
      .mockResolvedValueOnce({
        message: 'OK',
        profile: {
          verified: true,
          certificate_of_insurance: 'uploads/coi.pdf',
          business_registration: 'uploads/reg.pdf',
        },
      });
    vi.mocked(quoteService.getQuotesByJob)
      .mockResolvedValueOnce({ success: true, count: 0, data: [] })
      .mockResolvedValueOnce({ success: true, count: 0, data: [] });

    renderJobDetail('/jobs/job-1');

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Verification service temporarily down')).toBeInTheDocument();
    expect(screen.queryByTestId('pro-verification-required')).not.toBeInTheDocument();
    expect(screen.queryByLabelText(/quoted price/i)).not.toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('renders fail-closed error alert with Try Again when Pro getQuotesByJob fails and recovers on retry', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });
    vi.mocked(proService.getVerificationStatus)
      .mockResolvedValueOnce({
        message: 'OK',
        profile: {
          verified: true,
          certificate_of_insurance: 'uploads/coi.pdf',
          business_registration: 'uploads/reg.pdf',
        },
      })
      .mockResolvedValueOnce({
        message: 'OK',
        profile: {
          verified: true,
          certificate_of_insurance: 'uploads/coi.pdf',
          business_registration: 'uploads/reg.pdf',
        },
      });
    vi.mocked(quoteService.getQuotesByJob)
      .mockRejectedValueOnce({
        response: { status: 500, data: { message: 'Quote lookup failed' } },
      })
      .mockResolvedValueOnce({
        success: true,
        count: 1,
        data: [SAMPLE_QUOTES[0]],
      });

    renderJobDetail('/jobs/job-1');

    const alert = await screen.findByRole('alert');
    expect(within(alert).getByText('Quote lookup failed')).toBeInTheDocument();
    expect(screen.queryByLabelText(/quoted price/i)).not.toBeInTheDocument();
    expect(screen.queryByText('No Longer Accepting Quotes')).not.toBeInTheDocument();

    fireEvent.click(within(alert).getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('Quote Submitted')).toBeInTheDocument();
  });

  it('fires zero unauthorized quote fetches when navigating from an owned job to a non-owned job', async () => {
    const OTHER_JOB: Job = {
      ...OPEN_JOB,
      id: 'job-2',
      homeowner_id: 'homeowner-99',
      homeowner_name: 'Taylor Neighbor',
      title: 'Trim front yard live oak branches',
    };

    localStorage.setItem('token', 'owner-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: OWNER_USER });
    vi.mocked(jobService.getJobById).mockImplementation(async (jobId: string) => ({
      success: true,
      data: jobId === 'job-2' ? OTHER_JOB : OPEN_JOB,
    }));
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValue({
      success: true,
      count: SAMPLE_QUOTES.length,
      data: SAMPLE_QUOTES,
    });

    render(
      <MemoryRouter initialEntries={['/jobs/job-1']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <nav>
            <Link to="/jobs/job-2">Go To Non-Owned Job</Link>
          </nav>
          <Routes>
            <Route path="/jobs/:id" element={<JobDetail />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('quote-comparison-section')).toBeInTheDocument();
    expect(quoteService.getQuotesByJob).toHaveBeenCalledTimes(1);
    expect(quoteService.getQuotesByJob).toHaveBeenCalledWith('job-1');

    fireEvent.click(screen.getByRole('link', { name: 'Go To Non-Owned Job' }));

    expect(await screen.findByRole('heading', { name: OTHER_JOB.title })).toBeInTheDocument();
    expect(await screen.findByTestId('job-readonly-notice')).toBeInTheDocument();
    expect(screen.queryByTestId('quote-comparison-section')).not.toBeInTheDocument();
    expect(quoteService.getQuotesByJob).not.toHaveBeenCalledWith('job-2');
    expect(quoteService.getQuotesByJob).toHaveBeenCalledTimes(1);
  });

  it('never flashes Verification Required for verified Pros or No Quotes Yet for owning Homeowners before fetch settles', async () => {
    // 1. Verified Pro: ensure pro-verification-required never mounts before verification settles
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });

    let resolveVer!: (value: VerificationResponse) => void;
    vi.mocked(proService.getVerificationStatus).mockReturnValueOnce(
      new Promise<VerificationResponse>((resolve) => {
        resolveVer = resolve;
      })
    );
    let resolveProQuotes!: (value: ApiListResponse<QuoteWithPro>) => void;
    vi.mocked(quoteService.getQuotesByJob).mockReturnValueOnce(
      new Promise<ApiListResponse<QuoteWithPro>>((resolve) => {
        resolveProQuotes = resolve;
      })
    );

    let sawVerificationRequiredFlash = false;
    const { container: proContainer, unmount: unmountPro } = renderJobDetail('/jobs/job-1');
    const proObserver = new MutationObserver(() => {
      if (proContainer.querySelector('[data-testid="pro-verification-required"]')) {
        sawVerificationRequiredFlash = true;
      }
    });
    proObserver.observe(proContainer, { childList: true, subtree: true });

    expect(await screen.findByRole('heading', { name: OPEN_JOB.title })).toBeInTheDocument();
    expect(screen.queryByTestId('pro-verification-required')).not.toBeInTheDocument();

    resolveVer({
      message: 'OK',
      profile: {
        verified: true,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
      },
    });
    resolveProQuotes({ success: true, count: 0, data: [] });

    expect(await screen.findByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();
    proObserver.disconnect();
    expect(sawVerificationRequiredFlash).toBe(false);
    unmountPro();

    // 2. Owning Homeowner: ensure "No Quotes Yet" never mounts before owner quotes settle
    vi.clearAllMocks();
    localStorage.setItem('token', 'owner-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: OWNER_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });

    let resolveOwnerQuotes!: (value: ApiListResponse<QuoteWithPro>) => void;
    vi.mocked(quoteService.getQuotesByJob).mockReturnValueOnce(
      new Promise<ApiListResponse<QuoteWithPro>>((resolve) => {
        resolveOwnerQuotes = resolve;
      })
    );

    let sawNoQuotesYetFlash = false;
    const { container: ownerContainer } = renderJobDetail('/jobs/job-1');
    const ownerObserver = new MutationObserver(() => {
      if (ownerContainer.textContent?.includes('No Quotes Yet')) {
        sawNoQuotesYetFlash = true;
      }
    });
    ownerObserver.observe(ownerContainer, { childList: true, subtree: true });

    expect(await screen.findByRole('heading', { name: OPEN_JOB.title })).toBeInTheDocument();
    expect(screen.queryByText('No Quotes Yet')).not.toBeInTheDocument();

    resolveOwnerQuotes({ success: true, count: SAMPLE_QUOTES.length, data: SAMPLE_QUOTES });

    expect(await screen.findByTestId('quote-comparison-section')).toBeInTheDocument();
    expect(screen.getByText('Denton Roof & Gutter Co')).toBeInTheDocument();
    ownerObserver.disconnect();
    expect(sawNoQuotesYetFlash).toBe(false);
  });

  it('rejects 308-digit currency overflow client-side and prevents same-tick double-submit in QuoteSubmitForm', async () => {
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

    let resolveSubmit!: (value: ApiItemResponse<Quote>) => void;
    vi.mocked(quoteService.submitQuote).mockReturnValueOnce(
      new Promise<ApiItemResponse<Quote>>((resolve) => {
        resolveSubmit = resolve;
      })
    );

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();
    const amountInput = screen.getByLabelText(/quoted price/i);
    const descInput = screen.getByLabelText(/scope, included work & timeline/i);
    const submitBtn = screen.getByRole('button', { name: /submit free quote/i });

    // Reject 308-digit number that would overflow parsedAmount * 100 to Infinity
    fireEvent.change(amountInput, { target: { value: '9'.repeat(308) } });
    fireEvent.change(descInput, { target: { value: 'Full gutter flush and haul-away.' } });
    fireEvent.click(submitBtn);

    expect(screen.getByText(/up to \$1,000,000/i)).toBeInTheDocument();
    expect(quoteService.submitQuote).not.toHaveBeenCalled();

    // Valid quote with rapid same-tick double-submit invokes submitQuote strictly once
    fireEvent.change(amountInput, { target: { value: '210.00' } });
    fireEvent.click(submitBtn);
    fireEvent.click(submitBtn);
    const form = submitBtn.closest('form');
    expect(form).not.toBeNull();
    if (form) {
      fireEvent.submit(form);
    }

    expect(quoteService.submitQuote).toHaveBeenCalledTimes(1);

    resolveSubmit({
      success: true,
      data: {
        id: 'quote-once-1',
        job_id: 'job-1',
        pro_id: 'pro-1',
        amount: 210,
        description: 'Full gutter flush and haul-away.',
        status: 'active',
        submitted_at: '2026-11-22T09:00:00.000Z',
      },
    });

    expect(await screen.findByText('Quote Submitted')).toBeInTheDocument();
  });

  it('displays Postgres BIGINT string quote_count and increments numerically on quote submit', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({
      success: true,
      data: { ...OPEN_JOB, quote_count: '3' },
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
    vi.mocked(quoteService.submitQuote).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'quote-bigint-1',
        job_id: 'job-1',
        pro_id: 'pro-1',
        amount: 199,
        description: 'Complete gutter service with debris haul-away.',
        status: 'active',
        submitted_at: '2026-11-22T09:00:00.000Z',
      },
    });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByText('3 quotes')).toBeInTheDocument();
    expect(await screen.findByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/quoted price/i), { target: { value: '199' } });
    fireEvent.change(screen.getByLabelText(/scope, included work & timeline/i), {
      target: { value: 'Complete gutter service with debris haul-away.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit free quote/i }));

    expect(await screen.findByText('Quote Submitted')).toBeInTheDocument();
    expect(screen.getByText('4 quotes')).toBeInTheDocument();
    expect(screen.queryByText('31 quotes')).not.toBeInTheDocument();
  });

  it('retries owner quotes with updated error and recovery feedback via QuoteComparison onRetry', async () => {
    localStorage.setItem('token', 'owner-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: OWNER_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });
    vi.mocked(quoteService.getQuotesByJob)
      .mockRejectedValueOnce({
        response: { status: 500, data: { message: 'Initial quotes fetch failed' } },
      })
      .mockRejectedValueOnce({
        response: { status: 503, data: { message: 'Still temporarily unavailable' } },
      })
      .mockResolvedValueOnce({
        success: true,
        count: SAMPLE_QUOTES.length,
        data: SAMPLE_QUOTES,
      });

    renderJobDetail('/jobs/job-1');

    expect(await screen.findByText('Initial quotes fetch failed')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByText('Still temporarily unavailable')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /try again/i }));
    expect(await screen.findByTestId('quote-comparison-section')).toBeInTheDocument();
    expect(screen.getByText('Denton Roof & Gutter Co')).toBeInTheDocument();
  });

  it('does not leak "Quote Sent Free ($0 Lead Fee)" across Pro A -> Pro B session switch or logout/login on the same job', async () => {
    const PRO_B_USER: User = {
      id: 'pro-2',
      name: 'Taylor Exterior',
      email: 'taylor@dfwpros.com',
      role: 'pro',
    };

    localStorage.setItem('token', 'pro-a-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });
    vi.mocked(proService.getVerificationStatus).mockResolvedValue({
      message: 'OK',
      profile: {
        verified: true,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
      },
    });
    vi.mocked(quoteService.getQuotesByJob)
      .mockResolvedValueOnce({ success: true, count: 0, data: [] })
      .mockResolvedValueOnce({ success: true, count: 1, data: [SAMPLE_QUOTES[1]] })
      .mockResolvedValueOnce({ success: true, count: 1, data: [SAMPLE_QUOTES[1]] });
    vi.mocked(quoteService.submitQuote).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'quote-pro-a-new',
        job_id: 'job-1',
        pro_id: 'pro-1',
        amount: 195,
        description: 'Pro A fresh bid on job 1.',
        status: 'active',
        submitted_at: '2026-11-22T09:00:00.000Z',
      },
    });

    const SessionSwitcher = () => {
      const { login, logout } = useAuth();
      return (
        <div>
          <button type="button" onClick={() => login('pro-b-jwt', PRO_B_USER)}>
            Switch To Pro B
          </button>
          <button type="button" onClick={() => logout()}>
            Log Out Session
          </button>
        </div>
      );
    };

    render(
      <MemoryRouter initialEntries={['/jobs/job-1']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <SessionSwitcher />
          <Routes>
            <Route path="/jobs/:id" element={<JobDetail />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/quoted price/i), { target: { value: '195' } });
    fireEvent.change(screen.getByLabelText(/scope, included work & timeline/i), {
      target: { value: 'Pro A fresh bid on job 1.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit free quote/i }));

    expect(await screen.findByText('Quote Sent Free ($0 Lead Fee)')).toBeInTheDocument();

    // Direct session switch Pro A -> Pro B on the same job
    fireEvent.click(screen.getByRole('button', { name: 'Switch To Pro B' }));

    expect(await screen.findByText(SAMPLE_QUOTES[1].description)).toBeInTheDocument();
    expect(screen.queryByText('Quote Sent Free ($0 Lead Fee)')).not.toBeInTheDocument();

    // Logout -> Pro B login on the same job
    fireEvent.click(screen.getByRole('button', { name: 'Log Out Session' }));
    expect(await screen.findByText(/\$0 Lead Fees for Verified DFW Pros/i)).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Switch To Pro B' }));
    expect(await screen.findByText(SAMPLE_QUOTES[1].description)).toBeInTheDocument();
    expect(screen.queryByText('Quote Sent Free ($0 Lead Fee)')).not.toBeInTheDocument();
  });

  it('ignores late-resolving submitQuote from job-1 after navigating to job-2 without corrupting job-2 state', async () => {
    const JOB_2: Job = {
      ...OPEN_JOB,
      id: 'job-2',
      title: 'Pressure wash rear patio and walkway',
      quote_count: 2,
    };

    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockImplementation(async (jobId: string) => ({
      success: true,
      data: jobId === 'job-2' ? JOB_2 : OPEN_JOB,
    }));
    vi.mocked(proService.getVerificationStatus).mockResolvedValue({
      message: 'OK',
      profile: {
        verified: true,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
      },
    });
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValue({
      success: true,
      count: 0,
      data: [],
    });

    let resolveLateSubmit!: (value: ApiItemResponse<Quote>) => void;
    vi.mocked(quoteService.submitQuote).mockReturnValueOnce(
      new Promise<ApiItemResponse<Quote>>((resolve) => {
        resolveLateSubmit = resolve;
      })
    );

    render(
      <MemoryRouter initialEntries={['/jobs/job-1']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <nav>
            <Link to="/jobs/job-2">Navigate To Job 2</Link>
          </nav>
          <Routes>
            <Route path="/jobs/:id" element={<JobDetail />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/quoted price/i), { target: { value: '185' } });
    fireEvent.change(screen.getByLabelText(/scope, included work & timeline/i), {
      target: { value: 'Job 1 in-flight bid' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit free quote/i }));
    expect(quoteService.submitQuote).toHaveBeenCalledTimes(1);

    // Navigate to job-2 while job-1 submitQuote is still pending
    fireEvent.click(screen.getByRole('link', { name: 'Navigate To Job 2' }));

    expect(await screen.findByRole('heading', { name: JOB_2.title })).toBeInTheDocument();
    expect(await screen.findByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();
    expect(screen.getByText('2 quotes')).toBeInTheDocument();

    // Late resolution of job-1 submitQuote must NOT corrupt job-2
    await act(async () => {
      resolveLateSubmit({
        success: true,
        data: {
          id: 'quote-job-1-late',
          job_id: 'job-1',
          pro_id: 'pro-1',
          amount: 185,
          description: 'Job 1 in-flight bid',
          status: 'active',
          submitted_at: '2026-11-22T09:00:00.000Z',
        },
      });
      await Promise.resolve();
    });

    expect(screen.getByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();
    expect(screen.getByText('2 quotes')).toBeInTheDocument();
    expect(screen.queryByText('3 quotes')).not.toBeInTheDocument();
    expect(screen.queryByText('Job 1 in-flight bid')).not.toBeInTheDocument();
    expect(screen.queryByText('Quote Sent Free ($0 Lead Fee)')).not.toBeInTheDocument();
  });

  it('ignores late-resolving acceptQuote from job-a after navigating to job-b without corrupting job-b', async () => {
    const JOB_A: Job = {
      ...OPEN_JOB,
      id: 'job-a',
      title: 'Job A Gutter Cleaning',
      status: 'open',
    };
    const JOB_B: Job = {
      ...OPEN_JOB,
      id: 'job-b',
      title: 'Job B Window Cleaning',
      status: 'open',
    };
    const QUOTES_A: QuoteWithPro[] = [
      { ...SAMPLE_QUOTES[0], id: 'quote-a1', job_id: 'job-a', business_name: 'Pro A Roof Co' },
    ];
    const QUOTES_B: QuoteWithPro[] = [
      { ...SAMPLE_QUOTES[0], id: 'quote-b1', job_id: 'job-b', business_name: 'Pro B Glass Co' },
      { ...SAMPLE_QUOTES[1], id: 'quote-b2', job_id: 'job-b', business_name: 'Pro B2 Shine Co' },
    ];

    localStorage.setItem('token', 'owner-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: OWNER_USER });
    vi.mocked(jobService.getJobById).mockImplementation(async (jobId: string) => ({
      success: true,
      data: jobId === 'job-b' ? JOB_B : JOB_A,
    }));
    vi.mocked(quoteService.getQuotesByJob).mockImplementation(async (jobId: string) => ({
      success: true,
      count: jobId === 'job-b' ? QUOTES_B.length : QUOTES_A.length,
      data: jobId === 'job-b' ? QUOTES_B : QUOTES_A,
    }));

    let resolveLateAccept!: (value: AcceptQuoteResponse) => void;
    vi.mocked(quoteService.acceptQuote).mockReturnValueOnce(
      new Promise<AcceptQuoteResponse>((resolve) => {
        resolveLateAccept = resolve;
      })
    );

    render(
      <MemoryRouter initialEntries={['/jobs/job-a']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <nav>
            <Link to="/jobs/job-b">Navigate To Job B</Link>
          </nav>
          <Routes>
            <Route path="/jobs/:id" element={<JobDetail />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    const cardA = await screen.findByTestId('quote-card-quote-a1');
    fireEvent.click(within(cardA).getByRole('button', { name: /accept & hire pro/i }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /confirm & hire pro/i })
    );
    expect(quoteService.acceptQuote).toHaveBeenCalledWith('quote-a1');

    // Navigate to job-b while acceptQuote('quote-a1') is still in-flight
    fireEvent.click(screen.getByRole('link', { name: 'Navigate To Job B' }));

    expect(await screen.findByRole('heading', { name: JOB_B.title })).toBeInTheDocument();
    const cardB1 = await screen.findByTestId('quote-card-quote-b1');
    expect(within(cardB1).getByRole('button', { name: /accept & hire pro/i })).toBeEnabled();

    // Late resolution of job-a acceptQuote must NOT mutate job-b to in_progress or decline job-b quotes
    await act(async () => {
      resolveLateAccept({
        success: true,
        message: 'Quote accepted',
        data: {
          job_id: 'job-a',
          quote_id: 'quote-a1',
          pro_id: 'pro-1',
          status: 'in_progress',
        },
      });
      await Promise.resolve();
    });

    expect(screen.queryByTestId('job-hired-pro-section')).not.toBeInTheDocument();
    expect(screen.queryByText(/pro hired successfully/i)).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('quote-card-quote-b1')).getByRole('button', {
        name: /accept & hire pro/i,
      })
    ).toBeEnabled();
    expect(
      within(screen.getByTestId('quote-card-quote-b2')).getByRole('button', {
        name: /accept & hire pro/i,
      })
    ).toBeEnabled();
  });

  it('ignores late-resolving submitQuote from Pro A after switching to Pro B on the same job without wiping Pro B quote', async () => {
    const PRO_B_USER: User = {
      id: 'pro-2',
      name: 'Taylor Exterior',
      email: 'taylor@dfwpros.com',
      role: 'pro',
    };

    localStorage.setItem('token', 'pro-a-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({ message: 'OK', user: PRO_USER });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });
    vi.mocked(proService.getVerificationStatus).mockResolvedValue({
      message: 'OK',
      profile: {
        verified: true,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
      },
    });
    vi.mocked(quoteService.getQuotesByJob)
      .mockResolvedValueOnce({ success: true, count: 0, data: [] })
      .mockResolvedValueOnce({ success: true, count: 1, data: [SAMPLE_QUOTES[1]] });

    let resolveLateProASubmit!: (value: ApiItemResponse<Quote>) => void;
    vi.mocked(quoteService.submitQuote).mockReturnValueOnce(
      new Promise<ApiItemResponse<Quote>>((resolve) => {
        resolveLateProASubmit = resolve;
      })
    );

    const SessionSwitcher = () => {
      const { login } = useAuth();
      return (
        <button type="button" onClick={() => login('pro-b-jwt', PRO_B_USER)}>
          Switch To Pro B
        </button>
      );
    };

    render(
      <MemoryRouter initialEntries={['/jobs/job-1']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <SessionSwitcher />
          <Routes>
            <Route path="/jobs/:id" element={<JobDetail />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByText('$0 Lead Fee — Bid Free')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/quoted price/i), { target: { value: '190' } });
    fireEvent.change(screen.getByLabelText(/scope, included work & timeline/i), {
      target: { value: 'Pro A in-flight bid' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit free quote/i }));
    expect(quoteService.submitQuote).toHaveBeenCalledTimes(1);

    // Switch session to Pro B on the same job while Pro A's submitQuote is still pending
    fireEvent.click(screen.getByRole('button', { name: 'Switch To Pro B' }));

    expect(await screen.findByText(SAMPLE_QUOTES[1].description)).toBeInTheDocument();
    expect(screen.getByText('Quote Submitted')).toBeInTheDocument();

    // Late resolution of Pro A's submitQuote must NOT wipe Pro B's existing quote
    await act(async () => {
      resolveLateProASubmit({
        success: true,
        data: {
          id: 'quote-pro-a-late',
          job_id: 'job-1',
          pro_id: 'pro-1',
          amount: 190,
          description: 'Pro A in-flight bid',
          status: 'active',
          submitted_at: '2026-11-22T09:00:00.000Z',
        },
      });
      await Promise.resolve();
    });

    expect(screen.getByText(SAMPLE_QUOTES[1].description)).toBeInTheDocument();
    expect(screen.getByText('Quote Submitted')).toBeInTheDocument();
    expect(screen.queryByText('$0 Lead Fee — Bid Free')).not.toBeInTheDocument();
    expect(screen.queryByText('Pro A in-flight bid')).not.toBeInTheDocument();
    expect(screen.queryByText('Quote Sent Free ($0 Lead Fee)')).not.toBeInTheDocument();
  });

  it('lets the owning homeowner approve completed work with tip and submit a verified review inside JobDetail', async () => {
    localStorage.setItem('token', 'owner-jwt');
    vi.mocked(userService.getProfile).mockResolvedValue({
      message: 'OK',
      user: OWNER_USER,
    });

    const inProgressJob: Job = {
      ...OPEN_JOB,
      status: 'in_progress',
      accepted_quote_id: 'quote-1',
      assigned_pro_id: 'pro-1',
    };
    const completedJob: Job = {
      ...inProgressJob,
      status: 'completed',
      agreed_amount_cents: 19550,
      platform_fee_cents: 1173,
      tip_cents: 1000,
      pro_payout_cents: 19377,
      total_charged_cents: 20550,
      completed_at: '2026-11-26T14:00:00.000Z',
      paid_at: '2026-11-26T14:00:00.000Z',
    };

    const acceptedQuotes: QuoteWithPro[] = [
      { ...SAMPLE_QUOTES[0], status: 'accepted' },
      { ...SAMPLE_QUOTES[1], status: 'declined' },
    ];

    vi.mocked(jobService.getJobById)
      .mockResolvedValueOnce({ success: true, data: inProgressJob })
      .mockResolvedValue({ success: true, data: completedJob });
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValue({
      success: true,
      count: acceptedQuotes.length,
      data: acceptedQuotes,
    });
    vi.mocked(jobService.completeJob).mockResolvedValueOnce({
      success: true,
      data: completedJob,
      settlement: {
        agreed_amount_cents: 19550,
        platform_fee_cents: 1173,
        tip_cents: 1000,
        pro_payout_cents: 19377,
        total_charged_cents: 20550,
        paid_at: '2026-11-26T14:00:00.000Z',
      },
    });
    vi.mocked(reviewService.createReview).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'rev-101',
        job_id: 'job-1',
        reviewer_id: OWNER_USER.id,
        reviewee_id: 'pro-1',
        rating: 5,
        comment: 'Cleaned every downspout thoroughly.',
        created_at: '2026-11-26T14:05:00.000Z',
      },
      pro_metrics: {
        pro_id: 'pro-1',
        rating: 4.95,
        completed_jobs: 13,
        review_count: 9,
      },
    });

    render(
      <MemoryRouter initialEntries={['/jobs/job-1']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <Routes>
            <Route path="/jobs/:id" element={<JobDetail />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    const completionPanel = await screen.findByTestId('job-completion-panel');
    fireEvent.click(within(completionPanel).getByRole('button', { name: '$10' }));
    fireEvent.click(within(completionPanel).getByRole('button', { name: /approve work & pay/i }));

    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /confirm & mark completed/i }));

    await waitFor(() => {
      expect(jobService.completeJob).toHaveBeenCalledWith('job-1', { tip_cents: 1000 });
    });

    expect(await screen.findByTestId('settlement-receipt')).toBeInTheDocument();
    const reviewCard = await screen.findByTestId('verified-review-form-card');
    fireEvent.click(within(reviewCard).getByRole('radio', { name: '5 stars' }));
    fireEvent.change(within(reviewCard).getByLabelText(/share your experience/i), {
      target: { value: 'Cleaned every downspout thoroughly.' },
    });
    fireEvent.click(within(reviewCard).getByRole('button', { name: /submit verified review/i }));

    await waitFor(() => {
      expect(reviewService.createReview).toHaveBeenCalledWith('job-1', {
        rating: 5,
        comment: 'Cleaned every downspout thoroughly.',
      });
    });
    expect(await screen.findByTestId('review-submitted-card')).toBeInTheDocument();
  });
});
