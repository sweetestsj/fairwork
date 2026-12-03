import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProProfile from '../components/ProProfile';
import { AuthProvider } from '../context/AuthContext';
import { proService, reviewService } from '../services/api';
import type { PublicPro, Review } from '../types/api';

vi.mock('../services/api', () => ({
  api: {
    defaults: { baseURL: 'http://localhost:3000/api' },
  },
  userService: {
    getProfile: vi.fn(),
  },
  proService: {
    getPublicProById: vi.fn(),
    listPublicPros: vi.fn(),
    getMyProfile: vi.fn(),
    updateMyProfile: vi.fn(),
    getVerificationStatus: vi.fn(),
    uploadCredentials: vi.fn(),
    getMyQuotes: vi.fn(),
  },
  reviewService: {
    createReview: vi.fn(),
    getProReviews: vi.fn(),
  },
}));

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

const SAMPLE_PRO: PublicPro = {
  user_id: '11111111-1111-4111-8111-111111111111',
  name: 'Alex Rivera',
  business_name: 'Denton Shine Exterior Co.',
  license_number: 'TX-COI-9821',
  verified: true,
  rating: 4.9,
  completed_jobs: 24,
  review_count: 2,
  created_at: '2026-06-15T12:00:00.000Z',
};

const SAMPLE_REVIEWS: Review[] = [
  {
    id: 'rev-1',
    job_id: 'job-1',
    job_title: 'Two-story gutter cleaning',
    service_name: 'Gutter Cleaning',
    reviewer_name: 'Sarah M.',
    rating: 5,
    comment: 'Super thorough, cleaned every downspout and hauled away all oak leaves.',
    created_at: '2026-11-24T12:00:00.000Z',
  },
  {
    id: 'rev-2',
    job_id: 'job-2',
    job_title: 'Driveway pressure wash',
    service_name: 'Pressure Washing',
    reviewer_name: 'Marcus T.',
    rating: 4,
    comment: 'Prompt communication and fair transparent pricing.',
    created_at: '2026-11-18T12:00:00.000Z',
  },
];

const renderProProfileAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]} future={ROUTER_FUTURE}>
      <AuthProvider>
        <Routes>
          <Route path="/pros/:id" element={<ProProfile />} />
          <Route path="/pros" element={<div>Pros Directory Route</div>} />
        </Routes>
      </AuthProvider>
    </MemoryRouter>
  );

describe('M4.4 Public ProProfile (/pros/:id)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('renders public Pro profile with Verified COI badge, merit stats, and verified reviews', async () => {
    vi.mocked(proService.getPublicProById).mockResolvedValueOnce({
      success: true,
      data: SAMPLE_PRO,
    });
    vi.mocked(reviewService.getProReviews).mockResolvedValueOnce({
      success: true,
      count: 2,
      average_rating: 4.5,
      data: SAMPLE_REVIEWS,
    });

    renderProProfileAt(`/pros/${SAMPLE_PRO.user_id}`);

    expect(
      await screen.findByRole('heading', { name: 'Denton Shine Exterior Co.' })
    ).toBeInTheDocument();
    expect(screen.getByText(/owned \/ operated by alex rivera/i)).toBeInTheDocument();
    expect(screen.getByText('Verified COI')).toBeInTheDocument();
    expect(screen.getByText('License #TX-COI-9821')).toBeInTheDocument();
    expect(screen.getByText('24 completed jobs')).toBeInTheDocument();
    expect(screen.getByText('4.50 / 5')).toBeInTheDocument();

    // Verified reviews rendered with job titles, services, reviewer names, and comments
    expect(screen.getByText('Two-story gutter cleaning')).toBeInTheDocument();
    expect(screen.getByText('Gutter Cleaning')).toBeInTheDocument();
    expect(screen.getByText('Sarah M.')).toBeInTheDocument();
    expect(
      screen.getByText(/super thorough, cleaned every downspout and hauled away all oak leaves/i)
    ).toBeInTheDocument();
    expect(screen.getByText('Driveway pressure wash')).toBeInTheDocument();
    expect(screen.getByText('Marcus T.')).toBeInTheDocument();

    expect(proService.getPublicProById).toHaveBeenCalledWith(SAMPLE_PRO.user_id);
    expect(reviewService.getProReviews).toHaveBeenCalledWith(SAMPLE_PRO.user_id);
  });

  it('renders empty state gracefully when Pro has zero verified reviews', async () => {
    vi.mocked(proService.getPublicProById).mockResolvedValueOnce({
      success: true,
      data: { ...SAMPLE_PRO, rating: 0, completed_jobs: 0, review_count: 0 },
    });
    vi.mocked(reviewService.getProReviews).mockResolvedValueOnce({
      success: true,
      count: 0,
      average_rating: 0,
      data: [],
    });

    renderProProfileAt(`/pros/${SAMPLE_PRO.user_id}`);

    expect(
      await screen.findByRole('heading', { name: 'Denton Shine Exterior Co.' })
    ).toBeInTheDocument();
    expect(screen.getByText('New Pro')).toBeInTheDocument();
    expect(screen.getByText('No Verified Reviews Yet')).toBeInTheDocument();
  });

  it('renders Pro Not Found card on 404 or 400 invalid UUID with back link to /pros', async () => {
    vi.mocked(proService.getPublicProById).mockRejectedValueOnce({
      response: { status: 404, data: { message: 'Pro profile could not be found' } },
    });
    vi.mocked(reviewService.getProReviews).mockRejectedValueOnce({
      response: { status: 404, data: { message: 'Pro profile could not be found' } },
    });

    renderProProfileAt('/pros/00000000-0000-4000-8000-000000000000');

    expect(await screen.findByRole('heading', { name: 'Pro Not Found' })).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /back to pro directory/i })).toHaveAttribute(
      'href',
      '/pros'
    );
  });

  it('renders error alert and retries loading profile when Try Again is clicked', async () => {
    vi.mocked(proService.getPublicProById)
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        success: true,
        data: SAMPLE_PRO,
      });
    vi.mocked(reviewService.getProReviews)
      .mockRejectedValueOnce(new Error('Network down'))
      .mockResolvedValueOnce({
        success: true,
        count: 0,
        average_rating: 0,
        data: [],
      });

    renderProProfileAt(`/pros/${SAMPLE_PRO.user_id}`);

    expect(await screen.findByText('Network down')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    await waitFor(() => {
      expect(
        screen.getByRole('heading', { name: 'Denton Shine Exterior Co.' })
      ).toBeInTheDocument();
    });
  });
});
