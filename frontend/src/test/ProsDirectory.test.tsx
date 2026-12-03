import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProsDirectory from '../components/ProsDirectory';
import { proService, serviceService } from '../services/api';
import type { PublicPro, Service } from '../types/api';

vi.mock('../services/api', () => ({
  api: {
    defaults: { baseURL: 'http://localhost:3000/api' },
  },
  serviceService: {
    getServices: vi.fn(),
    getServiceById: vi.fn(),
  },
  proService: {
    listPublicPros: vi.fn(),
    getPublicProById: vi.fn(),
    getMyProfile: vi.fn(),
    updateMyProfile: vi.fn(),
    getVerificationStatus: vi.fn(),
    uploadCredentials: vi.fn(),
    getMyQuotes: vi.fn(),
  },
}));

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

const SERVICES: Service[] = [
  {
    id: 'svc-1',
    name: 'Pressure Washing',
    description: 'Driveway and patio wash',
    category: 'Exterior Cleaning',
    estimated_duration: 120,
  },
  {
    id: 'svc-2',
    name: 'Drywall Patch & Repair',
    description: 'Hole repair and texture match',
    category: 'Interior Repair',
    estimated_duration: 120,
  },
];

const MERIT_PROS: PublicPro[] = [
  {
    user_id: 'pro-1',
    name: 'Alex Rivera',
    business_name: 'Denton Shine Exterior Co.',
    license_number: 'TX-COI-1001',
    verified: true,
    rating: 4.95,
    completed_jobs: 32,
    review_count: 20,
    created_at: '2026-05-01T12:00:00.000Z',
  },
  {
    user_id: 'pro-2',
    name: 'Jamie Brooks',
    business_name: 'Lewisville Patch & Paint',
    license_number: 'TX-COI-2002',
    verified: true,
    rating: 4.7,
    completed_jobs: 14,
    review_count: 9,
    created_at: '2026-07-10T12:00:00.000Z',
  },
  {
    user_id: 'pro-3',
    name: 'Taylor Nguyen',
    business_name: 'North Texas Yard Care',
    license_number: null,
    verified: false,
    rating: 4.8,
    completed_jobs: 5,
    review_count: 3,
    created_at: '2026-10-01T12:00:00.000Z',
  },
];

describe('M5.2 Public Merit-Ranked ProsDirectory (/pros)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(serviceService.getServices).mockResolvedValue({
      success: true,
      count: SERVICES.length,
      data: SERVICES,
    });
  });

  it('renders merit-only ranking banner and Pro cards in backend merit order linking to /pros/:id', async () => {
    vi.mocked(proService.listPublicPros).mockResolvedValueOnce({
      success: true,
      count: MERIT_PROS.length,
      data: MERIT_PROS,
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <ProsDirectory />
      </MemoryRouter>
    );

    expect(
      await screen.findByRole('heading', { name: /merit-ranked local pros/i })
    ).toBeInTheDocument();
    expect(screen.getByTestId('merit-ranking-banner')).toHaveTextContent(
      /merit-only ranking — zero paid placement/i
    );

    const grid = await screen.findByTestId('pros-directory-grid');
    const cards = Array.from(grid.children);
    expect(cards).toHaveLength(3);
    expect(cards[0]).toHaveAttribute('data-testid', 'pro-card-pro-1');
    expect(cards[1]).toHaveAttribute('data-testid', 'pro-card-pro-2');
    expect(cards[2]).toHaveAttribute('data-testid', 'pro-card-pro-3');

    expect(screen.getByText('#1 Merit')).toBeInTheDocument();
    expect(screen.getByText('#2 Merit')).toBeInTheDocument();
    expect(screen.getByText('#3 Merit')).toBeInTheDocument();

    expect(
      screen.getByRole('link', { name: 'Denton Shine Exterior Co.' })
    ).toHaveAttribute('href', '/pros/pro-1');
    expect(screen.getByText('32 completed jobs')).toBeInTheDocument();
    expect(screen.getByText('Lic #TX-COI-1001')).toBeInTheDocument();
  });

  it('applies search, category, service, and verified-only filters and resets with Clear Filters', async () => {
    vi.mocked(proService.listPublicPros).mockResolvedValue({
      success: true,
      count: MERIT_PROS.length,
      data: MERIT_PROS,
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <ProsDirectory />
      </MemoryRouter>
    );

    await screen.findByTestId('pros-directory-grid');
    expect(proService.listPublicPros).toHaveBeenLastCalledWith({});

    // Category filter
    fireEvent.change(screen.getByLabelText('Category'), {
      target: { value: 'Exterior Cleaning' },
    });
    await waitFor(() => {
      expect(proService.listPublicPros).toHaveBeenLastCalledWith({
        category: 'Exterior Cleaning',
      });
    });

    // Service filter
    fireEvent.change(screen.getByLabelText('Service'), {
      target: { value: 'Pressure Washing' },
    });
    await waitFor(() => {
      expect(proService.listPublicPros).toHaveBeenLastCalledWith({
        category: 'Exterior Cleaning',
        service: 'Pressure Washing',
      });
    });

    // Verified-only checkbox
    fireEvent.click(screen.getByLabelText(/verified coi pros only/i));
    await waitFor(() => {
      expect(proService.listPublicPros).toHaveBeenLastCalledWith({
        category: 'Exterior Cleaning',
        service: 'Pressure Washing',
        verified: 'true',
      });
    });

    // Search query submit
    fireEvent.change(screen.getByLabelText('Search Pros'), {
      target: { value: 'Denton Shine' },
    });
    fireEvent.click(screen.getByRole('button', { name: /^search$/i }));
    await waitFor(() => {
      expect(proService.listPublicPros).toHaveBeenLastCalledWith({
        q: 'Denton Shine',
        category: 'Exterior Cleaning',
        service: 'Pressure Washing',
        verified: 'true',
      });
    });

    // Clear filters
    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    await waitFor(() => {
      expect(proService.listPublicPros).toHaveBeenLastCalledWith({});
    });
  });

  it('renders empty state and supports retry on API failure', async () => {
    vi.mocked(proService.listPublicPros)
      .mockRejectedValueOnce(new Error('Directory unavailable'))
      .mockResolvedValueOnce({
        success: true,
        count: 0,
        data: [],
      });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <ProsDirectory />
      </MemoryRouter>
    );

    expect(await screen.findByText('Directory unavailable')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: /try again/i }));

    expect(await screen.findByText('No Matching Pros Found')).toBeInTheDocument();
  });
});
