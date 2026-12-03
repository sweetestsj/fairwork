import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import AdminDashboard from '../components/AdminDashboard';
import LoginForm from '../components/LoginForm';
import { AuthProvider } from '../context/AuthContext';
import { adminService, authService, serviceService, userService } from '../services/api';
import type { AdminJobSummary, AdminMetrics, AdminProSummary, Service } from '../types/api';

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
  adminService: {
    getOverview: vi.fn(),
    getPros: vi.fn(),
    verifyPro: vi.fn(),
    getJobs: vi.fn(),
    cancelJob: vi.fn(),
    createService: vi.fn(),
    updateService: vi.fn(),
    deleteService: vi.fn(),
  },
}));

const ROUTER_FUTURE = { v7_startTransition: true, v7_relativeSplatPath: true };

const ADMIN_USER = {
  id: 'admin-1',
  name: 'FairWork Admin',
  email: 'admin@fairwork.local',
  role: 'admin' as const,
};

const SAMPLE_METRICS: AdminMetrics = {
  total_users: 4,
  homeowners_count: 1,
  pros_count: 2,
  admins_count: 1,
  verified_pros: 1,
  pending_verification_pros: 1,
  total_jobs: 2,
  open_jobs: 1,
  in_progress_jobs: 0,
  completed_jobs: 1,
  cancelled_jobs: 0,
  total_quotes: 3,
  total_reviews: 1,
  total_services: 7,
  total_gmv_cents: 25000,
  total_platform_fees_cents: 1500,
  total_tips_cents: 2000,
};

const SAMPLE_PROS: AdminProSummary[] = [
  {
    user_id: 'pro-2',
    name: 'Jordan Pending Pro',
    email: 'pro2@fairwork.local',
    business_name: 'Cross Timbers Handyman LLC',
    license_number: 'TX-COI-2002',
    verified: false,
    has_coi: true,
    has_business_registration: true,
    rating: 0,
    completed_jobs: 0,
    review_count: 0,
    created_at: '2026-12-03T09:00:00.000Z',
  },
  {
    user_id: 'pro-1',
    name: 'Sam Verified Pro',
    email: 'pro1@fairwork.local',
    business_name: 'Denton County Premier Wash',
    license_number: 'TX-COI-1001',
    verified: true,
    has_coi: true,
    has_business_registration: true,
    rating: 4.9,
    completed_jobs: 12,
    review_count: 8,
    created_at: '2026-11-01T09:00:00.000Z',
  },
];

const SAMPLE_JOBS: AdminJobSummary[] = [
  {
    id: 'job-1',
    title: 'Pressure wash 2-car driveway',
    status: 'open',
    budget: 220,
    homeowner_name: 'Alex Homeowner',
    service_name: 'Pressure Washing',
    quote_count: 1,
    created_at: '2026-12-03T10:00:00.000Z',
  },
];

const SAMPLE_SERVICES: Service[] = [
  {
    id: 'svc-1',
    name: 'Pressure Washing',
    description: 'Driveways and patios',
    category: 'Exterior Cleaning',
    estimated_duration: 120,
  },
];

describe('M6.1 Quick-Fill Login & M6.3 Single-Page AdminDashboard (/admin)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  it('quick-fills admin/admin on LoginForm and redirects admin login straight to /admin', async () => {
    vi.mocked(authService.login).mockResolvedValueOnce({
      message: 'Login successful',
      token: 'admin-jwt',
      user: ADMIN_USER,
    });

    render(
      <MemoryRouter initialEntries={['/login']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginForm />} />
            <Route path="/admin" element={<div>Admin Console Route</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    const quickBox = screen.getByTestId('dev-quick-login');
    fireEvent.click(within(quickBox).getByRole('button', { name: /admin/i }));

    expect((screen.getByLabelText(/email or username/i) as HTMLInputElement).value).toBe('admin');
    expect((screen.getByLabelText(/password/i) as HTMLInputElement).value).toBe('admin');

    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    expect(await screen.findByText('Admin Console Route')).toBeInTheDocument();
    expect(authService.login).toHaveBeenCalledWith({ email: 'admin', password: 'admin' });
  });

  it('blocks non-admin users on /admin with an Admin Access Required screen', async () => {
    localStorage.setItem('token', 'hw-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({
      message: 'OK',
      user: {
        id: 'hw-1',
        name: 'Alex Homeowner',
        email: 'homeowner1@fairwork.local',
        role: 'homeowner',
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <Routes>
            <Route path="/admin" element={<AdminDashboard />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByTestId('admin-access-denied')).toBeInTheDocument();
    expect(adminService.getOverview).not.toHaveBeenCalled();
  });

  it('renders KPIs, approves pending Pro COI, cancels an open job, and adds a service on /admin', async () => {
    localStorage.setItem('token', 'admin-jwt');
    vi.mocked(userService.getProfile).mockResolvedValue({
      message: 'OK',
      user: ADMIN_USER,
    });
    vi.mocked(adminService.getOverview).mockResolvedValue({
      success: true,
      metrics: SAMPLE_METRICS,
      recent_activity: [
        {
          id: 'job-job-1',
          type: 'job',
          title: 'Pressure wash 2-car driveway',
          subtitle: 'Job open',
          actor_name: 'Alex Homeowner',
          status: 'open',
          amount_cents: 22000,
          created_at: '2026-12-03T10:00:00.000Z',
          link_path: '/jobs/job-1',
        },
      ],
    });
    vi.mocked(adminService.getPros).mockResolvedValue({
      success: true,
      count: SAMPLE_PROS.length,
      data: SAMPLE_PROS,
    });
    vi.mocked(adminService.getJobs).mockResolvedValue({
      success: true,
      count: SAMPLE_JOBS.length,
      data: SAMPLE_JOBS,
    });
    vi.mocked(serviceService.getServices).mockResolvedValue({
      success: true,
      count: SAMPLE_SERVICES.length,
      data: SAMPLE_SERVICES,
    });
    vi.mocked(adminService.verifyPro).mockResolvedValueOnce({
      message: 'Pro credentials verified successfully',
      profile: {
        user_id: 'pro-2',
        business_name: 'Cross Timbers Handyman LLC',
        verified: true,
        rating: 0,
        completed_jobs: 0,
      },
    });
    vi.mocked(adminService.cancelJob).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'job-1',
        title: 'Pressure wash 2-car driveway',
        description: '',
        status: 'cancelled',
        created_at: '2026-12-03T10:00:00.000Z',
      },
    });
    vi.mocked(adminService.createService).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'svc-2',
        name: 'Fence Staining',
        description: 'Cedar fence wash and oil stain',
        category: 'Exterior Cleaning',
        estimated_duration: 180,
      },
    });

    render(
      <MemoryRouter initialEntries={['/admin']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <Routes>
            <Route path="/admin" element={<AdminDashboard />} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole('heading', { name: /fairwork admin overview/i })).toBeInTheDocument();
    expect(screen.getByTestId('kpi-total-users')).toHaveTextContent('4');
    expect(screen.getByTestId('kpi-total-jobs')).toHaveTextContent('2');
    expect(screen.getByTestId('kpi-total-gmv')).toHaveTextContent('$250.00');

    // Approve pending Pro COI
    const pendingRow = screen.getByTestId('admin-pro-row-pro-2');
    fireEvent.click(within(pendingRow).getByRole('button', { name: /approve coi/i }));
    await waitFor(() => {
      expect(adminService.verifyPro).toHaveBeenCalledWith('pro-2', true);
    });

    // Cancel an open job
    const jobsCard = screen.getByTestId('admin-jobs-table');
    fireEvent.click(within(jobsCard).getByRole('button', { name: /cancel/i }));
    await waitFor(() => {
      expect(adminService.cancelJob).toHaveBeenCalledWith('job-1');
    });

    // Add a new service
    const servicesCard = screen.getByTestId('admin-services-panel');
    fireEvent.change(within(servicesCard).getByLabelText(/service name/i), {
      target: { value: 'Fence Staining' },
    });
    fireEvent.change(within(servicesCard).getByLabelText(/description/i), {
      target: { value: 'Cedar fence wash and oil stain' },
    });
    fireEvent.change(within(servicesCard).getByLabelText(/est\. minutes/i), {
      target: { value: '180' },
    });
    fireEvent.click(within(servicesCard).getByRole('button', { name: /add service/i }));

    await waitFor(() => {
      expect(adminService.createService).toHaveBeenCalledWith({
        name: 'Fence Staining',
        category: 'Exterior Cleaning',
        description: 'Cedar fence wash and oil stain',
        estimated_duration: 180,
      });
    });
  });
});
