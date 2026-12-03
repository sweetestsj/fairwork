import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JobCompletionPanel from '../components/JobCompletionPanel';
import ReviewForm from '../components/ReviewForm';
import { jobService, reviewService } from '../services/api';
import type { CompleteJobResponse, CreateReviewResponse, Job, QuoteWithPro } from '../types/api';
import {
  calculateSettlementPreview,
  formatCents,
  parseTipDollarsToCents,
} from '../utils/settlement';

vi.mock('../services/api', () => ({
  api: {
    defaults: { baseURL: 'http://localhost:3000/api' },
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
  reviewService: {
    createReview: vi.fn(),
    getProReviews: vi.fn(),
  },
}));

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

const IN_PROGRESS_JOB: Job = {
  id: 'job-401',
  homeowner_id: 'home-1',
  homeowner_name: 'Jordan Homeowner',
  service_name: 'Pressure Washing',
  category: 'Exterior Cleaning',
  title: 'Wash driveway and front porch',
  description: 'Full concrete driveway wash and porch steps.',
  budget: 200,
  location: { city: 'Denton', zip: '76201' },
  status: 'in_progress',
  accepted_quote_id: 'quote-1',
  assigned_pro_id: 'pro-1',
  created_at: '2026-11-20T12:00:00.000Z',
};

const ACCEPTED_QUOTE: QuoteWithPro = {
  id: 'quote-1',
  job_id: 'job-401',
  pro_id: 'pro-1',
  amount: 200,
  description: 'Commercial surface cleaner + edge detailing.',
  status: 'accepted',
  business_name: 'Denton Shine Exterior Co.',
  pro_name: 'Alex Rivera',
  verified: true,
  rating: 4.9,
  completed_jobs: 18,
};

describe('Settlement math helpers (6% pre-tax fee, $3 min, 100% tips to Pro)', () => {
  it('computes exact integer-cents breakdown for standard jobs and tips', () => {
    const noTip = calculateSettlementPreview(200, 0);
    expect(noTip).toEqual({
      agreed_amount_cents: 20000,
      platform_fee_cents: 1200,
      tip_cents: 0,
      pro_payout_cents: 18800,
      total_charged_cents: 20000,
    });

    const withTip = calculateSettlementPreview(200, 2500);
    expect(withTip).toEqual({
      agreed_amount_cents: 20000,
      platform_fee_cents: 1200,
      tip_cents: 2500,
      pro_payout_cents: 21300,
      total_charged_cents: 22500,
    });
  });

  it('enforces the $3.00 (300 cents) minimum platform fee on small jobs', () => {
    const smallJob = calculateSettlementPreview(30, 500);
    expect(smallJob).toEqual({
      agreed_amount_cents: 3000,
      platform_fee_cents: 300,
      tip_cents: 500,
      pro_payout_cents: 3200,
      total_charged_cents: 3500,
    });
    expect(formatCents(smallJob?.platform_fee_cents)).toBe('$3.00');
  });

  it('parses valid tip inputs and rejects invalid or negative values', () => {
    expect(parseTipDollarsToCents('')).toEqual({ ok: true, tipCents: 0 });
    expect(parseTipDollarsToCents('15')).toEqual({ ok: true, tipCents: 1500 });
    expect(parseTipDollarsToCents('12.50')).toEqual({ ok: true, tipCents: 1250 });
    expect(parseTipDollarsToCents('-5').ok).toBe(false);
    expect(parseTipDollarsToCents('12.345').ok).toBe(false);
    expect(parseTipDollarsToCents('abc').ok).toBe(false);
  });
});

describe('M4.3 JobCompletionPanel & Verified ReviewForm', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('previews 6% fee / $3 min & 100% Pro tip live and completes job with chosen tip', async () => {
    const completionResponse: CompleteJobResponse = {
      success: true,
      data: {
        ...IN_PROGRESS_JOB,
        status: 'completed',
        agreed_amount_cents: 20000,
        platform_fee_cents: 1200,
        tip_cents: 2000,
        pro_payout_cents: 20800,
        total_charged_cents: 22000,
        completed_at: '2026-11-25T16:00:00.000Z',
        paid_at: '2026-11-25T16:00:00.000Z',
      },
      settlement: {
        agreed_amount_cents: 20000,
        platform_fee_cents: 1200,
        tip_cents: 2000,
        pro_payout_cents: 20800,
        total_charged_cents: 22000,
        paid_at: '2026-11-25T16:00:00.000Z',
      },
    };
    vi.mocked(jobService.completeJob).mockResolvedValueOnce(completionResponse);
    const onJobCompleted = vi.fn();

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <JobCompletionPanel
          job={IN_PROGRESS_JOB}
          acceptedQuote={ACCEPTED_QUOTE}
          onJobCompleted={onJobCompleted}
        />
      </MemoryRouter>
    );

    // Initial $0 tip preview
    expect(screen.getByTestId('preview-platform-fee')).toHaveTextContent('$12.00');
    expect(screen.getByTestId('preview-total-charged')).toHaveTextContent('$200.00');
    expect(screen.getByTestId('preview-pro-payout')).toHaveTextContent('$188.00');

    // Select $20 tip preset — 100% goes to Pro, fee stays $12.00
    fireEvent.click(screen.getByRole('button', { name: '$20' }));
    expect(screen.getByTestId('preview-platform-fee')).toHaveTextContent('$12.00');
    expect(screen.getByTestId('preview-total-charged')).toHaveTextContent('$220.00');
    expect(screen.getByTestId('preview-pro-payout')).toHaveTextContent('$208.00');

    // Open confirmation modal and confirm
    fireEvent.click(screen.getByRole('button', { name: /approve work & pay/i }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('$220.00')).toBeInTheDocument();
    expect(within(dialog).getByText('$208.00')).toBeInTheDocument();

    fireEvent.click(within(dialog).getByRole('button', { name: /confirm & mark completed/i }));

    await waitFor(() => {
      expect(jobService.completeJob).toHaveBeenCalledWith('job-401', { tip_cents: 2000 });
    });
    expect(onJobCompleted).toHaveBeenCalledWith(completionResponse);
  });

  it('supports custom tip validation and shows $3.00 minimum fee note on small jobs', () => {
    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <JobCompletionPanel
          job={{ ...IN_PROGRESS_JOB, budget: 35 }}
          acceptedQuote={{ ...ACCEPTED_QUOTE, amount: 35 }}
        />
      </MemoryRouter>
    );

    expect(screen.getByText(/\$3\.00 minimum applied/i)).toBeInTheDocument();
    expect(screen.getByTestId('preview-platform-fee')).toHaveTextContent('$3.00');
    expect(screen.getByTestId('preview-pro-payout')).toHaveTextContent('$32.00');

    fireEvent.click(screen.getByRole('button', { name: /custom tip/i }));
    const tipInput = screen.getByLabelText(/custom tip amount/i);

    fireEvent.change(tipInput, { target: { value: '-10' } });
    expect(screen.getByRole('alert')).toHaveTextContent(/valid non-negative tip/i);
    expect(screen.getByRole('button', { name: /approve work & pay/i })).toBeDisabled();

    fireEvent.change(tipInput, { target: { value: '7.50' } });
    expect(screen.getByTestId('preview-total-charged')).toHaveTextContent('$42.50');
    expect(screen.getByTestId('preview-pro-payout')).toHaveTextContent('$39.50');
    expect(screen.getByRole('button', { name: /approve work & pay/i })).toBeEnabled();
  });

  it('surfaces backend completion errors inside the confirmation modal', async () => {
    vi.mocked(jobService.completeJob).mockRejectedValueOnce({
      response: {
        status: 409,
        data: { message: 'This job has already been completed' },
      },
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <JobCompletionPanel job={IN_PROGRESS_JOB} acceptedQuote={ACCEPTED_QUOTE} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /approve work & pay/i }));
    const dialog = await screen.findByRole('dialog');
    fireEvent.click(within(dialog).getByRole('button', { name: /confirm & mark completed/i }));

    expect(
      await within(dialog).findByText('This job has already been completed')
    ).toBeInTheDocument();
  });

  it('renders settlement receipt and ReviewForm for a completed and paid job, and submits verified review', async () => {
    const reviewResponse: CreateReviewResponse = {
      success: true,
      data: {
        id: 'rev-1',
        job_id: 'job-401',
        reviewer_id: 'home-1',
        reviewee_id: 'pro-1',
        rating: 5,
        comment: 'Driveway looks brand new and Alex arrived right on time.',
        created_at: '2026-11-25T16:10:00.000Z',
      },
      pro_metrics: {
        pro_id: 'pro-1',
        rating: 4.95,
        completed_jobs: 19,
        review_count: 12,
      },
    };
    vi.mocked(reviewService.createReview).mockResolvedValueOnce(reviewResponse);
    const onReviewSubmitted = vi.fn();

    const completedPaidJob: Job = {
      ...IN_PROGRESS_JOB,
      status: 'completed',
      agreed_amount_cents: 20000,
      platform_fee_cents: 1200,
      tip_cents: 1500,
      pro_payout_cents: 20300,
      total_charged_cents: 21500,
      completed_at: '2026-11-25T16:00:00.000Z',
      paid_at: '2026-11-25T16:00:00.000Z',
    };

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <JobCompletionPanel
          job={completedPaidJob}
          acceptedQuote={ACCEPTED_QUOTE}
          onReviewSubmitted={onReviewSubmitted}
        />
      </MemoryRouter>
    );

    const receipt = screen.getByTestId('settlement-receipt');
    expect(within(receipt).getByText('$200.00')).toBeInTheDocument();
    expect(within(receipt).getByText('$12.00')).toBeInTheDocument();
    expect(within(receipt).getByText('$15.00')).toBeInTheDocument();
    expect(within(receipt).getByText('$215.00')).toBeInTheDocument();
    expect(within(receipt).getByText('$203.00')).toBeInTheDocument();

    // Submitting without selecting stars triggers validation error
    fireEvent.click(screen.getByRole('button', { name: /submit verified review/i }));
    expect(screen.getByRole('alert')).toHaveTextContent(/select a rating between 1 and 5 stars/i);
    expect(reviewService.createReview).not.toHaveBeenCalled();

    // Select 5 stars and write comment
    fireEvent.click(screen.getByRole('radio', { name: '5 stars' }));
    fireEvent.change(screen.getByLabelText(/share your experience/i), {
      target: { value: 'Driveway looks brand new and Alex arrived right on time.' },
    });
    fireEvent.click(screen.getByRole('button', { name: /submit verified review/i }));

    await waitFor(() => {
      expect(reviewService.createReview).toHaveBeenCalledWith('job-401', {
        rating: 5,
        comment: 'Driveway looks brand new and Alex arrived right on time.',
      });
    });

    expect(await screen.findByTestId('review-submitted-card')).toBeInTheDocument();
    expect(screen.getByText(/4\.95 \/ 5/i)).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /view pro profile/i })).toHaveAttribute(
      'href',
      '/pros/pro-1'
    );
    expect(onReviewSubmitted).toHaveBeenCalledWith(reviewResponse);
  });

  it('handles 409 duplicate review gracefully and gates unpaid completed jobs', async () => {
    vi.mocked(reviewService.createReview).mockRejectedValueOnce({
      response: {
        status: 409,
        data: { message: 'A review has already been submitted for this job' },
      },
    });

    const { unmount } = render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <ReviewForm jobId="job-401" proName="Denton Shine Exterior Co." proId="pro-1" />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('radio', { name: '4 stars' }));
    fireEvent.click(screen.getByRole('button', { name: /submit verified review/i }));

    expect(await screen.findByTestId('review-already-submitted')).toBeInTheDocument();
    expect(screen.getByText(/verified review already submitted/i)).toBeInTheDocument();
    unmount();

    // Completed but unpaid job should NOT expose ReviewForm
    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <JobCompletionPanel
          job={{ ...IN_PROGRESS_JOB, status: 'completed', paid_at: null }}
          acceptedQuote={ACCEPTED_QUOTE}
        />
      </MemoryRouter>
    );

    expect(screen.queryByTestId('verified-review-form-card')).not.toBeInTheDocument();
    expect(screen.getByText(/verified review pending payment/i)).toBeInTheDocument();
  });
});
