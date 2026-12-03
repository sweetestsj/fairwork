import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import QuoteComparison from '../components/QuoteComparison';
import { quoteService } from '../services/api';
import type { AcceptQuoteResponse, Job, QuoteWithPro } from '../types/api';
import { toFiniteNumber } from '../utils/apiError';
import { formatBudget } from '../utils/formatLocation';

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
  id: 'job-42',
  homeowner_id: 'homeowner-1',
  homeowner_name: 'Casey Homeowner',
  service_name: 'Pressure Washing',
  category: 'Exterior Cleaning',
  title: 'Pressure wash driveway and front sidewalk',
  description: 'Three-car concrete driveway plus walkway.',
  budget: 200,
  location: { city: 'Lewisville', zip: '75057' },
  status: 'open',
  created_at: '2026-11-20T12:00:00.000Z',
};

const QUOTES_FIXTURE: QuoteWithPro[] = [
  {
    id: 'q-high-rating',
    job_id: 'job-42',
    pro_id: 'pro-10',
    amount: 215,
    description: 'Commercial surface cleaner + edge detailing. Available tomorrow morning.',
    status: 'active',
    submitted_at: '2026-11-21T08:00:00.000Z',
    business_name: 'Brazos Exterior Wash',
    pro_name: 'Sam Rivera',
    verified: true,
    rating: '4.95',
    completed_jobs: '24',
  },
  {
    id: 'q-lowest-price',
    job_id: 'job-42',
    pro_id: 'pro-20',
    amount: '150.5',
    description: 'Driveway + sidewalk wash with eco-safe degreaser. Ready Thursday.',
    status: 'active',
    submitted_at: '2026-11-21T09:15:00.000Z',
    business_name: 'Denton Clean Crew',
    pro_name: 'Jamie Lee',
    verified: true,
    rating: 4.5,
    completed_jobs: 1,
  },
  {
    id: 'q-unverified',
    job_id: 'job-42',
    pro_id: 'pro-30',
    amount: 180,
    description: 'Standard pressure wash for driveway.',
    status: 'active',
    submitted_at: '2026-11-21T10:30:00.000Z',
    business_name: null,
    pro_name: 'Pat Local',
    verified: false,
    rating: 0,
    completed_jobs: 0,
  },
];

describe('QuoteComparison (M3.4 Side-by-Side Comparison & Hire)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders side-by-side cards with Verified COI badge, StarRating, completed jobs, formatted prices, pro links, and Lowest Price / Highest Rated badges', async () => {
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: QUOTES_FIXTURE.length,
      data: QUOTES_FIXTURE,
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} />
      </MemoryRouter>
    );

    expect(await screen.findByText('Brazos Exterior Wash')).toBeInTheDocument();
    expect(screen.getByText('Denton Clean Crew')).toBeInTheDocument();
    expect(screen.getByText('Pat Local')).toBeInTheDocument();

    // Links to /pros/:proId
    expect(screen.getByRole('link', { name: 'Brazos Exterior Wash' })).toHaveAttribute(
      'href',
      '/pros/pro-10'
    );
    expect(screen.getByRole('link', { name: 'Denton Clean Crew' })).toHaveAttribute(
      'href',
      '/pros/pro-20'
    );
    expect(screen.getByRole('link', { name: 'Pat Local' })).toHaveAttribute('href', '/pros/pro-30');

    // Lowest Price badge on q-lowest-price + decimal currency formatting ($150.50)
    const lowestCard = screen.getByTestId('quote-card-q-lowest-price');
    expect(within(lowestCard).getByText('$150.50')).toBeInTheDocument();
    expect(within(lowestCard).getByText('Lowest Price')).toBeInTheDocument();
    expect(within(lowestCard).getByText('Verified COI')).toBeInTheDocument();
    expect(within(lowestCard).getByText('1 job completed')).toBeInTheDocument();
    expect(within(lowestCard).getByText('4.5')).toBeInTheDocument();

    // Highest Rated badge on q-high-rating
    const topRatedCard = screen.getByTestId('quote-card-q-high-rating');
    expect(within(topRatedCard).getByText('$215')).toBeInTheDocument();
    expect(within(topRatedCard).getByText('Highest Rated')).toBeInTheDocument();
    expect(within(topRatedCard).getByText('24 jobs completed')).toBeInTheDocument();
    expect(within(topRatedCard).getByText('5.0')).toBeInTheDocument();

    // Unverified pro card has no Verified COI badge and shows New / 0 jobs completed
    const unverifiedCard = screen.getByTestId('quote-card-q-unverified');
    expect(within(unverifiedCard).queryByText('Verified COI')).not.toBeInTheDocument();
    expect(within(unverifiedCard).getByText('0 jobs completed')).toBeInTheDocument();
    expect(within(unverifiedCard).getByText('New')).toBeInTheDocument();
  });

  it('omits Highest Rated badge when all active quotes have 0 rating', () => {
    const zeroRatedQuotes: QuoteWithPro[] = [
      { ...QUOTES_FIXTURE[0], id: 'q-z1', rating: 0, amount: 150 },
      { ...QUOTES_FIXTURE[1], id: 'q-z2', rating: null, amount: 200 },
    ];

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} quotes={zeroRatedQuotes} />
      </MemoryRouter>
    );

    const firstCard = screen.getByTestId('quote-card-q-z1');
    const secondCard = screen.getByTestId('quote-card-q-z2');
    expect(within(firstCard).getByText('Lowest Price')).toBeInTheDocument();
    expect(within(firstCard).queryByText('Highest Rated')).not.toBeInTheDocument();
    expect(within(secondCard).queryByText('Highest Rated')).not.toBeInTheDocument();
  });

  it('sorts quotes cleanly across Recommended, Lowest Price, and Highest Rated toggles', () => {
    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} quotes={QUOTES_FIXTURE} />
      </MemoryRouter>
    );

    const getCardOrder = () =>
      screen.getAllByTestId(/^quote-card-/).map((el) => el.getAttribute('data-testid'));

    // Default Recommended (merit): verified -> rating -> completed_jobs -> price
    expect(getCardOrder()).toEqual([
      'quote-card-q-high-rating',
      'quote-card-q-lowest-price',
      'quote-card-q-unverified',
    ]);

    // Switch to Lowest Price
    const sortGroup = screen.getByRole('group', { name: /sort quotes/i });
    fireEvent.click(within(sortGroup).getByRole('button', { name: 'Lowest Price' }));
    expect(getCardOrder()).toEqual([
      'quote-card-q-lowest-price',
      'quote-card-q-unverified',
      'quote-card-q-high-rating',
    ]);

    // Switch to Highest Rated
    fireEvent.click(within(sortGroup).getByRole('button', { name: 'Highest Rated' }));
    expect(getCardOrder()).toEqual([
      'quote-card-q-high-rating',
      'quote-card-q-lowest-price',
      'quote-card-q-unverified',
    ]);
  });

  it('renders Bidro empty state when there are 0 quotes', async () => {
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: 0,
      data: [],
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} />
      </MemoryRouter>
    );

    expect(
      await screen.findByText('No quotes yet — verified DFW Pros can bid free ($0 lead fees).')
    ).toBeInTheDocument();
  });

  it('opens confirmation modal with FairWork terms, disables actions during submit, and transitions quotes on accept', async () => {
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: QUOTES_FIXTURE.length,
      data: QUOTES_FIXTURE,
    });

    let resolveAccept!: (value: AcceptQuoteResponse) => void;
    const pendingAccept = new Promise<AcceptQuoteResponse>((resolve) => {
      resolveAccept = resolve;
    });
    vi.mocked(quoteService.acceptQuote).mockReturnValueOnce(pendingAccept);

    const onQuoteAccepted = vi.fn();

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} onQuoteAccepted={onQuoteAccepted} />
      </MemoryRouter>
    );

    const lowestCard = await screen.findByTestId('quote-card-q-lowest-price');
    fireEvent.click(within(lowestCard).getByRole('button', { name: /accept & hire pro/i }));

    const dialog = screen.getByRole('dialog');
    expect(within(dialog).getByText('Denton Clean Crew')).toBeInTheDocument();
    expect(within(dialog).getByText('$150.50')).toBeInTheDocument();
    expect(
      within(dialog).getByText(/pay only when work is completed and approved/i)
    ).toBeInTheDocument();
    expect(within(dialog).getByText(/100% of any tip directly to your pro/i)).toBeInTheDocument();
    expect(
      within(dialog).getByText(/automatically declines all other active quotes/i)
    ).toBeInTheDocument();

    const confirmBtn = within(dialog).getByRole('button', { name: /confirm & hire pro/i });
    const cancelBtn = within(dialog).getByRole('button', { name: 'Cancel' });
    fireEvent.click(confirmBtn);

    // Buttons are disabled while accepting
    expect(within(dialog).getByRole('button', { name: /hiring pro/i })).toBeDisabled();
    expect(cancelBtn).toBeDisabled();

    resolveAccept({
      success: true,
      message: 'Quote accepted',
      data: {
        job_id: 'job-42',
        quote_id: 'q-lowest-price',
        pro_id: 'pro-20',
        status: 'in_progress',
      },
    });

    expect(await screen.findByText(/you hired denton clean crew for \$150\.50/i)).toBeInTheDocument();
    expect(quoteService.acceptQuote).toHaveBeenCalledWith('q-lowest-price');
    expect(onQuoteAccepted).toHaveBeenCalledWith({
      job_id: 'job-42',
      quote_id: 'q-lowest-price',
      pro_id: 'pro-20',
      status: 'in_progress',
    });

    // Modal closed, chosen quote is Accepted, siblings are Declined, Accept buttons hidden
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('quote-card-q-lowest-price')).getByText('Accepted')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('quote-card-q-high-rating')).getByText('Declined')
    ).toBeInTheDocument();
    expect(
      within(screen.getByTestId('quote-card-q-unverified')).getByText('Declined')
    ).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /accept & hire pro/i })).not.toBeInTheDocument();
  });

  it('displays error alert cleanly without crashing when acceptQuote fails', async () => {
    vi.mocked(quoteService.acceptQuote).mockRejectedValueOnce({
      response: {
        status: 400,
        data: { error: 'This job is no longer open for quote acceptance' },
      },
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} quotes={QUOTES_FIXTURE} />
      </MemoryRouter>
    );

    const topCard = screen.getByTestId('quote-card-q-high-rating');
    fireEvent.click(within(topCard).getByRole('button', { name: /accept & hire pro/i }));

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /confirm & hire pro/i }));

    expect(
      await within(dialog).findByText('This job is no longer open for quote acceptance')
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: /confirm & hire pro/i })).toBeEnabled();
  });

  it('prevents same-tick double-click acceptQuote races and blocks Escape dismissal while pending', async () => {
    let resolveAccept!: (value: AcceptQuoteResponse) => void;
    vi.mocked(quoteService.acceptQuote).mockReturnValueOnce(
      new Promise<AcceptQuoteResponse>((resolve) => {
        resolveAccept = resolve;
      })
    );

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} quotes={QUOTES_FIXTURE} />
      </MemoryRouter>
    );

    const card = screen.getByTestId('quote-card-q-high-rating');
    fireEvent.click(within(card).getByRole('button', { name: /accept & hire pro/i }));

    const dialog = screen.getByRole('dialog');
    const confirmBtn = within(dialog).getByRole('button', { name: /confirm & hire pro/i });

    // Dispatch two clicks synchronously in the same tick before React commits disabled state
    act(() => {
      confirmBtn.click();
      confirmBtn.click();
    });

    expect(quoteService.acceptQuote).toHaveBeenCalledTimes(1);

    // Escape key while acceptQuote is pending must keep confirmation modal open
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.getByRole('dialog')).toBeInTheDocument();

    resolveAccept({
      success: true,
      message: 'Quote accepted',
      data: {
        job_id: 'job-42',
        quote_id: 'q-high-rating',
        pro_id: 'pro-10',
        status: 'in_progress',
      },
    });

    expect(await screen.findByText(/you hired brazos exterior wash for \$215/i)).toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('formats whitespace amounts as TBD without stealing Lowest Price and normalizes -0 to $0', () => {
    expect(formatBudget('   ')).toBe('TBD');
    expect(formatBudget(-0)).toBe('$0');
    expect(toFiniteNumber('   ', 99)).toBe(99);

    const quotesWithWhitespace: QuoteWithPro[] = [
      { ...QUOTES_FIXTURE[0], id: 'q-ws', amount: '   ', status: 'active' },
      { ...QUOTES_FIXTURE[1], id: 'q-low', amount: '150.00', status: 'active' },
      { ...QUOTES_FIXTURE[2], id: 'q-high', amount: '200.00', status: 'active' },
    ];

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} quotes={quotesWithWhitespace} />
      </MemoryRouter>
    );

    const wsCard = screen.getByTestId('quote-card-q-ws');
    expect(within(wsCard).getByText('TBD')).toBeInTheDocument();
    expect(within(wsCard).queryByText('Lowest Price')).not.toBeInTheDocument();

    const lowCard = screen.getByTestId('quote-card-q-low');
    expect(within(lowCard).getByText('$150')).toBeInTheDocument();
    expect(within(lowCard).getByText('Lowest Price')).toBeInTheDocument();
  });

  it('does not show contradictory error alert when onQuoteAccepted rejects after acceptQuote succeeds', async () => {
    vi.mocked(quoteService.acceptQuote).mockResolvedValueOnce({
      success: true,
      message: 'Quote accepted',
      data: {
        job_id: 'job-42',
        quote_id: 'q-lowest-price',
        pro_id: 'pro-20',
        status: 'in_progress',
      },
    });

    const failingRefresh = vi.fn().mockRejectedValueOnce(new Error('Parent refresh timed out'));

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison
          job={OPEN_JOB}
          quotes={QUOTES_FIXTURE}
          onQuoteAccepted={failingRefresh}
        />
      </MemoryRouter>
    );

    const card = screen.getByTestId('quote-card-q-lowest-price');
    fireEvent.click(within(card).getByRole('button', { name: /accept & hire pro/i }));

    const dialog = screen.getByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /confirm & hire pro/i }));

    expect(await screen.findByText(/pro hired successfully/i)).toBeInTheDocument();
    expect(failingRefresh).toHaveBeenCalledTimes(1);
    expect(screen.queryByText(/unable to accept quote/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/parent refresh timed out/i)).not.toBeInTheDocument();
  });

  it('resets hire success banner and confirmation modal when job.id changes', async () => {
    vi.mocked(quoteService.acceptQuote).mockResolvedValueOnce({
      success: true,
      message: 'Quote accepted',
      data: {
        job_id: 'job-42',
        quote_id: 'q-lowest-price',
        pro_id: 'pro-20',
        status: 'in_progress',
      },
    });

    const { rerender } = render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} quotes={QUOTES_FIXTURE} />
      </MemoryRouter>
    );

    const card = screen.getByTestId('quote-card-q-lowest-price');
    fireEvent.click(within(card).getByRole('button', { name: /accept & hire pro/i }));
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /confirm & hire pro/i })
    );

    expect(await screen.findByText(/pro hired successfully/i)).toBeInTheDocument();

    rerender(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={{ ...OPEN_JOB, id: 'job-99' }} quotes={QUOTES_FIXTURE} />
      </MemoryRouter>
    );

    expect(screen.queryByText(/pro hired successfully/i)).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('ignores late-resolving acceptQuote after job.id prop change without leaking success banner or calling onQuoteAccepted', async () => {
    const JOB_A: Job = { ...OPEN_JOB, id: 'job-a' };
    const JOB_B: Job = { ...OPEN_JOB, id: 'job-b' };
    const QUOTES_A: QuoteWithPro[] = [
      { ...QUOTES_FIXTURE[0], id: 'quote-a1', job_id: 'job-a', business_name: 'Pro A Wash' },
    ];
    const QUOTES_B: QuoteWithPro[] = [
      { ...QUOTES_FIXTURE[1], id: 'quote-b1', job_id: 'job-b', business_name: 'Pro B Clean' },
    ];

    let resolveAcceptA!: (value: AcceptQuoteResponse) => void;
    vi.mocked(quoteService.acceptQuote).mockReturnValueOnce(
      new Promise<AcceptQuoteResponse>((resolve) => {
        resolveAcceptA = resolve;
      })
    );

    const onQuoteAccepted = vi.fn();

    const { rerender } = render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={JOB_A} quotes={QUOTES_A} onQuoteAccepted={onQuoteAccepted} />
      </MemoryRouter>
    );

    fireEvent.click(
      within(screen.getByTestId('quote-card-quote-a1')).getByRole('button', {
        name: /accept & hire pro/i,
      })
    );
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /confirm & hire pro/i })
    );
    expect(quoteService.acceptQuote).toHaveBeenCalledWith('quote-a1');

    // Switch to Job B while Job A's acceptQuote is still in-flight
    rerender(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={JOB_B} quotes={QUOTES_B} onQuoteAccepted={onQuoteAccepted} />
      </MemoryRouter>
    );

    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('quote-card-quote-b1')).getByRole('button', {
        name: /accept & hire pro/i,
      })
    ).toBeEnabled();

    await act(async () => {
      resolveAcceptA({
        success: true,
        message: 'Quote accepted',
        data: {
          job_id: 'job-a',
          quote_id: 'quote-a1',
          pro_id: 'pro-10',
          status: 'in_progress',
        },
      });
      await Promise.resolve();
    });

    expect(onQuoteAccepted).not.toHaveBeenCalled();
    expect(screen.queryByText(/pro hired successfully/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/you hired pro a wash/i)).not.toBeInTheDocument();
    expect(
      within(screen.getByTestId('quote-card-quote-b1')).getByRole('button', {
        name: /accept & hire pro/i,
      })
    ).toBeEnabled();
  });

  it('unlocks Job B hire button immediately and ignores late-rejecting acceptQuote from Job A after job.id prop change', async () => {
    const JOB_A: Job = { ...OPEN_JOB, id: 'job-a' };
    const JOB_B: Job = { ...OPEN_JOB, id: 'job-b' };
    const QUOTES_A: QuoteWithPro[] = [
      { ...QUOTES_FIXTURE[0], id: 'quote-a1', job_id: 'job-a', business_name: 'Pro A Wash' },
    ];
    const QUOTES_B: QuoteWithPro[] = [
      { ...QUOTES_FIXTURE[1], id: 'quote-b1', job_id: 'job-b', business_name: 'Pro B Clean' },
    ];

    let rejectAcceptA!: (reason?: unknown) => void;
    vi.mocked(quoteService.acceptQuote).mockReturnValueOnce(
      new Promise<AcceptQuoteResponse>((_resolve, reject) => {
        rejectAcceptA = reject;
      })
    );

    const { rerender } = render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={JOB_A} quotes={QUOTES_A} />
      </MemoryRouter>
    );

    fireEvent.click(
      within(screen.getByTestId('quote-card-quote-a1')).getByRole('button', {
        name: /accept & hire pro/i,
      })
    );
    fireEvent.click(
      within(screen.getByRole('dialog')).getByRole('button', { name: /confirm & hire pro/i })
    );

    // Switch to Job B while Job A's acceptQuote is still in-flight
    rerender(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={JOB_B} quotes={QUOTES_B} />
      </MemoryRouter>
    );

    // Job B's Accept & Hire Pro button must NOT be stuck disabled
    const jobBHireBtn = within(screen.getByTestId('quote-card-quote-b1')).getByRole('button', {
      name: /accept & hire pro/i,
    });
    expect(jobBHireBtn).toBeEnabled();

    await act(async () => {
      rejectAcceptA({
        response: { status: 409, data: { error: 'Job A quote expired' } },
      });
      await Promise.resolve();
    });

    expect(screen.queryByText(/unable to accept quote/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/job a quote expired/i)).not.toBeInTheDocument();
    expect(jobBHireBtn).toBeEnabled();
  });
});
