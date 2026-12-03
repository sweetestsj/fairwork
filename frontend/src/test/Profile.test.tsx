import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Profile from '../components/Profile';
import { AuthProvider } from '../context/AuthContext';
import { proService, userService } from '../services/api';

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
}));

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

const renderProfile = () =>
  render(
    <MemoryRouter future={ROUTER_FUTURE}>
      <AuthProvider>
        <Profile />
      </AuthProvider>
    </MemoryRouter>
  );

describe('Profile Component (M1.6 & Embedded ProVerification)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    localStorage.setItem('token', 'initial-jwt-token');
  });

  it('renders loading state initially and transitions cleanly to Homeowner profile without Pro sections', async () => {
    let resolveProfile!: (value: {
      message: string;
      user: { id: string; name: string; email: string; role: 'homeowner' };
    }) => void;
    const pendingProfile = new Promise<{
      message: string;
      user: { id: string; name: string; email: string; role: 'homeowner' };
    }>((resolve) => {
      resolveProfile = resolve;
    });

    vi.mocked(userService.getProfile).mockReturnValue(pendingProfile);

    renderProfile();

    expect(screen.getByText('Loading profile...')).toBeInTheDocument();

    resolveProfile({
      message: 'OK',
      user: {
        id: 'home-1',
        name: 'Taylor Homeowner',
        email: 'taylor@denton.tx',
        role: 'homeowner',
      },
    });

    expect(await screen.findByRole('heading', { name: 'Taylor Homeowner' })).toBeInTheDocument();
    expect(screen.getByText('Homeowner')).toBeInTheDocument();
    expect(screen.queryByText('Pro Business Profile')).not.toBeInTheDocument();
    expect(screen.queryByText(/Pro Verification & Credentials/i)).not.toBeInTheDocument();
    expect(proService.getMyProfile).not.toHaveBeenCalled();
  });

  it('updates homeowner name and email via PUT /api/auth/profile and stores refreshed JWT token', async () => {
    vi.mocked(userService.getProfile).mockResolvedValue({
      message: 'OK',
      user: {
        id: 'home-1',
        name: 'Taylor Homeowner',
        email: 'taylor@denton.tx',
        role: 'homeowner',
      },
    });
    vi.mocked(userService.updateProfile).mockResolvedValueOnce({
      message: 'Profile updated',
      token: 'refreshed-jwt-token-456',
      user: {
        id: 'home-1',
        name: 'Taylor Denton',
        email: 'taylor.new@denton.tx',
        role: 'homeowner',
      },
    });

    renderProfile();

    expect(await screen.findByDisplayValue('Taylor Homeowner')).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/full name/i), {
      target: { value: 'Taylor Denton' },
    });
    fireEvent.change(screen.getByLabelText(/email address/i), {
      target: { value: 'taylor.new@denton.tx' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save account details/i }));

    expect(await screen.findByText(/account details updated successfully/i)).toBeInTheDocument();
    expect(userService.updateProfile).toHaveBeenCalledWith({
      name: 'Taylor Denton',
      email: 'taylor.new@denton.tx',
    });
    expect(localStorage.getItem('token')).toBe('refreshed-jwt-token-456');
    expect(screen.getByRole('heading', { name: 'Taylor Denton' })).toBeInTheDocument();
  });

  it('loads Pro business profile via GET /api/pros/me, omits fake availability, embeds ProVerification, and saves via PUT /api/pros/me', async () => {
    vi.mocked(userService.getProfile).mockResolvedValue({
      message: 'OK',
      user: {
        id: 'pro-1',
        name: 'Alex Rivera',
        email: 'alex@lonestarwash.com',
        role: 'pro',
      },
    });
    vi.mocked(proService.getMyProfile).mockResolvedValueOnce({
      message: 'OK',
      profile: {
        user_id: 'pro-1',
        business_name: 'Lone Star Exterior Wash',
        license_number: 'TX-9981',
        verified: true,
        rating: 4.9,
        completed_jobs: 18,
      },
    });
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      message: 'OK',
      profile: {
        user_id: 'pro-1',
        verified: true,
        certificate_of_insurance: 'uploads/coi.pdf',
        business_registration: 'uploads/reg.pdf',
      },
    });
    vi.mocked(proService.updateMyProfile).mockResolvedValueOnce({
      message: 'Saved',
      profile: {
        user_id: 'pro-1',
        business_name: 'Lone Star Exterior Wash LLC',
        license_number: 'TX-9981-B',
        verified: true,
        rating: 4.9,
        completed_jobs: 18,
      },
    });

    renderProfile();

    expect(await screen.findByDisplayValue('Lone Star Exterior Wash')).toBeInTheDocument();
    expect(screen.getByDisplayValue('TX-9981')).toBeInTheDocument();
    expect(screen.getByText('18')).toBeInTheDocument();
    expect(screen.getByText('4.9')).toBeInTheDocument();

    // Fake availability field MUST NOT exist
    expect(screen.queryByLabelText(/availability/i)).not.toBeInTheDocument();

    // Embedded ProVerification section is genuinely rendered inside Profile
    expect(await screen.findByText(/pro verification & credentials/i)).toBeInTheDocument();
    expect(screen.getByText(/you are a verified fairwork pro/i)).toBeInTheDocument();

    fireEvent.change(screen.getByLabelText(/business name/i), {
      target: { value: 'Lone Star Exterior Wash LLC' },
    });
    fireEvent.change(screen.getByLabelText(/license number/i), {
      target: { value: 'TX-9981-B' },
    });
    fireEvent.click(screen.getByRole('button', { name: /save business profile/i }));

    expect(await screen.findByText(/business profile saved successfully/i)).toBeInTheDocument();
    expect(proService.updateMyProfile).toHaveBeenCalledWith({
      business_name: 'Lone Star Exterior Wash LLC',
      license_number: 'TX-9981-B',
    });
  });

  it('handles 404 from GET /api/pros/me and /me/verification gracefully for new Pros and allows saving without optional license_number', async () => {
    vi.mocked(userService.getProfile).mockResolvedValue({
      message: 'OK',
      user: {
        id: 'pro-new',
        name: 'Morgan SoleProp',
        email: 'morgan@dentonclean.com',
        role: 'pro',
      },
    });
    vi.mocked(proService.getMyProfile).mockRejectedValueOnce({
      response: { status: 404, data: { error: 'Pro profile not found' } },
    });
    vi.mocked(proService.getVerificationStatus).mockRejectedValueOnce({
      response: { status: 404, data: { error: 'Not found' } },
    });
    vi.mocked(proService.updateMyProfile).mockResolvedValueOnce({
      message: 'Created',
      profile: {
        user_id: 'pro-new',
        business_name: 'Denton Window Shine',
        license_number: null,
        verified: false,
        rating: 0,
        completed_jobs: 0,
      },
    });

    renderProfile();

    // Pro Business Profile and embedded ProVerification render with NO error alerts
    const businessInput = (await screen.findByLabelText(/business name/i)) as HTMLInputElement;
    expect(businessInput.value).toBe('');
    expect(await screen.findByText('Not Verified')).toBeInTheDocument();
    expect(screen.queryByText(/pro profile not found/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/unable to load/i)).not.toBeInTheDocument();

    // Validation requires business_name
    fireEvent.click(screen.getByRole('button', { name: /save business profile/i }));
    expect(await screen.findByText(/business name is required/i)).toBeInTheDocument();
    expect(proService.updateMyProfile).not.toHaveBeenCalled();

    // Saving with business_name and blank optional license_number succeeds
    fireEvent.change(businessInput, { target: { value: 'Denton Window Shine' } });
    fireEvent.click(screen.getByRole('button', { name: /save business profile/i }));

    await waitFor(() => {
      expect(proService.updateMyProfile).toHaveBeenCalledWith({
        business_name: 'Denton Window Shine',
      });
    });
    expect(await screen.findByText(/business profile saved successfully/i)).toBeInTheDocument();
  });
});