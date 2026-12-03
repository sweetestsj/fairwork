import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JobCompletionPanel from '../components/JobCompletionPanel';
import JobDetail from '../components/JobDetail';
import Profile from '../components/Profile';
import QuoteComparison from '../components/QuoteComparison';
import { AuthProvider } from '../context/AuthContext';
import { jobService, proService, quoteService, reviewService, userService } from '../services/api';
import type { Job, QuoteWithPro } from '../types/api';

vi.mock('../services/api', () => ({
  api: { defaults: { baseURL: 'http://localhost:3000/api' } },
  authService: { login: vi.fn(), register: vi.fn(), logout: vi.fn() },
  userService: {
    getProfile: vi.fn(),
    updateProfile: vi.fn(),
    changePassword: vi.fn(),
    getVerificationStatus: vi.fn(),
    uploadCredentials: vi.fn(),
  },
  serviceService: { getServices: vi.fn(), getServiceById: vi.fn() },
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
    declineQuote: vi.fn(),
    updateQuote: vi.fn(),
    withdrawQuote: vi.fn(),
    getMyQuotes: vi.fn(),
  },
  reviewService: {
    createReview: vi.fn(),
    getReviewByJobId: vi.fn(),
    getProReviews: vi.fn(),
  },
}));

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

const OPEN_JOB: Job = {
  id: 'job-701',
  homeowner_id: 'hw-1',
  homeowner_name: 'Alex Homeowner',
  service_name: 'Pressure Washing',
  category: 'Exterior Cleaning',
  title: 'Wash front porch',
  description: 'Concrete steps and landing.',
  budget: 180,
  location: { city: 'Denton', zip: '76201' },
  status: 'open',
  quote_count: 1,
  created_at: '2026-12-01T12:00:00.000Z',
};

const ACTIVE_QUOTE: QuoteWithPro = {
  id: 'quote-701',
  job_id: 'job-701',
  pro_id: 'pro-1',
  amount: 165,
  description: 'Full porch wash this Friday.',
  status: 'active',
  business_name: 'Denton Premier Wash',
  pro_name: 'Sam Pro',
  verified: true,
  rating: 4.9,
  completed_jobs: 10,
};

describe('Sprint 3 M7.2 Complete Pro & Homeowner CRUD UI', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('lets a verified Pro edit and withdraw an active quote on /jobs/:id', async () => {
    localStorage.setItem('token', 'pro-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({
      message: 'OK',
      user: { id: 'pro-1', name: 'Sam Pro', email: 'sam@dfw.tx', role: 'pro' },
    });
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({ success: true, data: OPEN_JOB });
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      profile: {
        verified: true,
        certificate_of_insurance: 'coi.pdf',
        business_registration: 'reg.pdf',
      },
    });
    vi.mocked(quoteService.getQuotesByJob).mockResolvedValueOnce({
      success: true,
      count: 1,
      data: [ACTIVE_QUOTE],
    });
    vi.mocked(quoteService.updateQuote).mockResolvedValueOnce({
      success: true,
      data: { ...ACTIVE_QUOTE, amount: 155, description: 'Updated discount rate.' },
    });
    vi.mocked(quoteService.withdrawQuote).mockResolvedValueOnce({
      success: true,
      data: ACTIVE_QUOTE,
    });

    render(
      <MemoryRouter initialEntries={['/jobs/job-701']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <Routes>
            <Route path="/jobs/:id" element={<JobDetail />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    fireEvent.click(await screen.findByRole('button', { name: /edit quote/i }));
    const editForm = screen.getByTestId('edit-pro-quote-form');
    fireEvent.change(within(editForm).getByLabelText(/updated quoted price/i), {
      target: { value: '155' },
    });
    fireEvent.change(within(editForm).getByLabelText(/updated scope/i), {
      target: { value: 'Updated discount rate.' },
    });
    fireEvent.click(within(editForm).getByRole('button', { name: /save quote changes/i }));

    await waitFor(() => {
      expect(quoteService.updateQuote).toHaveBeenCalledWith('quote-701', {
        amount: 155,
        description: 'Updated discount rate.',
      });
    });
    expect(await screen.findByText('$155')).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /withdraw quote/i }));
    await waitFor(() => {
      expect(quoteService.withdrawQuote).toHaveBeenCalledWith('quote-701');
    });
    // QuoteSubmitForm reappears after withdrawal
    expect(await screen.findByText(/\$0 Lead Fee — Bid Free/i)).toBeInTheDocument();
  });

  it('lets the owning Homeowner decline a quote explicitly on QuoteComparison', async () => {
    vi.mocked(quoteService.declineQuote).mockResolvedValueOnce({
      success: true,
      data: { ...ACTIVE_QUOTE, status: 'declined' },
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <QuoteComparison job={OPEN_JOB} quotes={[ACTIVE_QUOTE]} />
      </MemoryRouter>
    );

    fireEvent.click(screen.getByRole('button', { name: /decline quote/i }));
    await waitFor(() => {
      expect(quoteService.declineQuote).toHaveBeenCalledWith('quote-701');
    });
  });

  it('hydrates an already-submitted verified review on JobCompletionPanel reload', async () => {
    vi.mocked(reviewService.getReviewByJobId).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'rev-701',
        job_id: 'job-701',
        rating: 5,
        comment: 'Saved from previous session!',
        created_at: '2026-12-02T12:00:00.000Z',
      },
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <JobCompletionPanel
          job={{ ...OPEN_JOB, status: 'completed', paid_at: '2026-12-02T11:00:00.000Z' }}
          acceptedQuote={{ ...ACTIVE_QUOTE, status: 'accepted' }}
        />
      </MemoryRouter>
    );

    expect(await screen.findByTestId('existing-verified-review-card')).toBeInTheDocument();
    expect(screen.getByText(/saved from previous session/i)).toBeInTheDocument();
    expect(screen.queryByTestId('verified-review-form-card')).not.toBeInTheDocument();
  });

  it('lets users change their password in Profile', async () => {
    localStorage.setItem('token', 'hw-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({
      message: 'OK',
      user: { id: 'hw-1', name: 'Alex Homeowner', email: 'alex@denton.tx', role: 'homeowner' },
    });
    vi.mocked(userService.changePassword).mockResolvedValueOnce({
      success: true,
      message: 'Password updated successfully',
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <AuthProvider>
          <Profile />
        </AuthProvider>
      </MemoryRouter>
    );

    const pwCard = await screen.findByTestId('change-password-card');
    fireEvent.change(within(pwCard).getByLabelText(/^current password/i), {
      target: { value: 'oldpass123' },
    });
    fireEvent.change(within(pwCard).getByLabelText(/^new password/i), {
      target: { value: 'newpass456' },
    });
    fireEvent.change(within(pwCard).getByLabelText(/confirm new password/i), {
      target: { value: 'newpass456' },
    });
    fireEvent.click(within(pwCard).getByRole('button', { name: /update password/i }));

    await waitFor(() => {
      expect(userService.changePassword).toHaveBeenCalledWith({
        current_password: 'oldpass123',
        new_password: 'newpass456',
      });
    });
    expect(await screen.findByText(/password updated successfully/i)).toBeInTheDocument();
  });
});
