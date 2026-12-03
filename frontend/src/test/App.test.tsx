import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import App from '../App';
import JobsList from '../components/JobsList';
import LoginForm from '../components/LoginForm';
import Navigation from '../components/Navigation';
import RegisterForm from '../components/RegisterForm';
import ServicesList from '../components/ServicesList';
import { AuthProvider } from '../context/AuthContext';
import {
  authService,
  jobService,
  proService,
  reviewService,
  serviceService,
  userService,
} from '../services/api';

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

const LAUNCH_SERVICES = [
  {
    id: 'svc-1',
    name: 'Pressure Washing',
    description: 'Driveway and patio wash',
    category: 'Exterior Cleaning',
    estimated_duration: 120,
  },
  {
    id: 'svc-2',
    name: 'Window Cleaning',
    description: 'Interior and exterior glass',
    category: 'Exterior Cleaning',
    estimated_duration: 90,
  },
  {
    id: 'svc-3',
    name: 'Junk Removal',
    description: 'Garage and yard hauling',
    category: 'Hauling & Cleanup',
    estimated_duration: 90,
  },
  {
    id: 'svc-4',
    name: 'Drywall Patch & Repair',
    description: 'Hole patching and texture match',
    category: 'Interior Repair',
    estimated_duration: 120,
  },
  {
    id: 'svc-5',
    name: 'Knob & Lock Install/Replace',
    description: 'Deadbolts and smart locks',
    category: 'Handyman & Hardware',
    estimated_duration: 60,
  },
  {
    id: 'svc-6',
    name: 'Tree & Bush Trimming',
    description: 'Branch pruning and hedge shaping',
    category: 'Lawn & Yard',
    estimated_duration: 120,
  },
  {
    id: 'svc-7',
    name: 'Gutter Cleaning',
    description: 'Leaf clearing and downspout flush',
    category: 'Exterior Cleaning',
    estimated_duration: 90,
  },
];

describe('FairWork Frontend (Bidro UI + Denton County Marketplace)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
    window.history.pushState({}, '', '/');
  });

  it('renders the Denton County Bidro landing page with 7 launch services, dual CTAs, and FairWork Guarantee', async () => {
    vi.mocked(serviceService.getServices).mockResolvedValueOnce({
      success: true,
      count: LAUNCH_SERVICES.length,
      data: LAUNCH_SERVICES,
    });

    render(<App />);

    await waitFor(() => {
      expect(serviceService.getServices).toHaveBeenCalledTimes(1);
    });

    expect(
      screen.getByRole('heading', {
        name: /hire verified denton county pros without the lead-fee markup/i,
      })
    ).toBeInTheDocument();

    // Dual hero/footer CTAs
    expect(screen.getAllByRole('link', { name: /post a job free/i })[0]).toHaveAttribute(
      'href',
      '/register'
    );
    expect(screen.getAllByRole('link', { name: /join as a verified pro/i })[0]).toHaveAttribute(
      'href',
      '/register?role=pro'
    );

    // Guest Navigation
    expect(screen.getAllByRole('link', { name: 'Services' })[0]).toHaveAttribute('href', '/services');
    expect(screen.getAllByRole('link', { name: 'Open Jobs' })[0]).toHaveAttribute('href', '/jobs');
    expect(screen.getByRole('link', { name: 'Log In' })).toHaveAttribute('href', '/login');
    expect(screen.getByRole('link', { name: 'Get Started' })).toHaveAttribute('href', '/register');

    // All 7 canonical Denton County launch services
    for (const svc of LAUNCH_SERVICES) {
      expect(screen.getByText(svc.name)).toBeInTheDocument();
    }

    // FairWork Guarantee pillars
    expect(screen.getByText('The FairWork Guarantee')).toBeInTheDocument();
    expect(screen.getByText('$0 Lead Fees')).toBeInTheDocument();
    expect(screen.getByText('Verified COI Pros')).toBeInTheDocument();
    expect(screen.getByText('Pay Only on Approved Completion')).toBeInTheDocument();
    expect(
      screen.getByText(/Transparent 6% Fee \(\$3 Min\) — 100% of Tips to the Pro/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('heading', { name: /merit-only ranking \(zero paid placement\)/i })
    ).toBeInTheDocument();
  });

  it('renders ServicesList with canonical fields and Post this Service CTA deep-linking to /jobs/new', async () => {
    vi.mocked(serviceService.getServices).mockResolvedValueOnce({
      success: true,
      count: 1,
      data: [LAUNCH_SERVICES[0]],
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <ServicesList />
      </MemoryRouter>
    );

    expect(await screen.findByText('Pressure Washing')).toBeInTheDocument();
    expect(screen.getByText('Driveway and patio wash')).toBeInTheDocument();
    expect(screen.getByText('Exterior Cleaning')).toBeInTheDocument();
    expect(screen.getByText('Est. 120 min')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: /post this service/i })).toHaveAttribute(
      'href',
      '/jobs/new?serviceId=svc-1'
    );
  });

  it('renders JobsList with Denton County location formatting, status badges, and /jobs/:id links', async () => {
    vi.mocked(jobService.getJobs).mockResolvedValue({
      success: true,
      count: 2,
      data: [
        {
          id: 'job-1',
          title: 'Clean front gutters',
          description: 'Two-story home',
          category: 'Exterior Cleaning',
          budget: 180,
          location: { city: 'Denton', zip: '76201' },
          status: 'open',
          created_at: '2026-11-20T12:00:00.000Z',
        },
        {
          id: 'job-2',
          title: 'Patch garage drywall',
          description: 'Small hole repair',
          category: 'Interior Repair',
          budget: 250,
          location: 'Lewisville, TX',
          status: 'completed',
          created_at: '2026-11-21T12:00:00.000Z',
        },
      ],
    });

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <JobsList />
      </MemoryRouter>
    );

    expect(await screen.findByText('Clean front gutters')).toBeInTheDocument();
    expect(screen.getByText('Patch garage drywall')).toBeInTheDocument();
    expect(screen.getByText('Denton, TX 76201')).toBeInTheDocument();
    expect(screen.getByText('Lewisville, TX')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Clean front gutters' })).toHaveAttribute(
      'href',
      '/jobs/job-1'
    );

    fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'open' } });
    await waitFor(() => {
      expect(jobService.getJobs).toHaveBeenLastCalledWith(
        expect.objectContaining({ status: 'open' })
      );
    });
    expect(screen.getByText('Clean front gutters')).toBeInTheDocument();
    expect(screen.queryByText('Patch garage drywall')).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: /clear filters/i }));
    await waitFor(() => {
      expect(screen.getByText('Patch garage drywall')).toBeInTheDocument();
    });
  });

  it('logs in user, stores auth token, and redirects to /dashboard', async () => {
    const onLogin = vi.fn();
    vi.mocked(authService.login).mockResolvedValueOnce({
      message: 'Login successful',
      token: 'login-jwt-token',
      user: {
        id: 'user-2',
        name: 'Denton Homeowner',
        email: 'homeowner@example.com',
        role: 'homeowner',
      },
    });

    render(
      <MemoryRouter initialEntries={['/login']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <Routes>
            <Route path="/login" element={<LoginForm onLogin={onLogin} />} />
            <Route path="/dashboard" element={<div>Dashboard Route</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'homeowner@example.com' },
    });
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'password123' },
    });
    fireEvent.click(screen.getByRole('button', { name: /log in/i }));

    expect(await screen.findByText('Dashboard Route')).toBeInTheDocument();
    expect(onLogin).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'user-2', name: 'Denton Homeowner' })
    );
    expect(localStorage.getItem('token')).toBe('login-jwt-token');
  });

  it('preselects pro role from ?role=pro during registration and redirects to /dashboard', async () => {
    const onRegister = vi.fn();
    vi.mocked(authService.register).mockResolvedValueOnce({
      message: 'User registered successfully',
      token: 'jwt-pro-token',
      user: {
        id: 'pro-1',
        name: 'Jane Pro',
        email: 'jane@example.com',
        role: 'pro',
      },
    });

    render(
      <MemoryRouter initialEntries={['/register?role=pro']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <Routes>
            <Route path="/register" element={<RegisterForm onRegister={onRegister} />} />
            <Route path="/dashboard" element={<div>Pro Dashboard Route</div>} />
          </Routes>
        </AuthProvider>
      </MemoryRouter>
    );

    const roleSelect = screen.getByLabelText(/account type/i) as HTMLSelectElement;
    expect(roleSelect.value).toBe('pro');

    fireEvent.change(screen.getByLabelText(/full name/i), { target: { value: 'Jane Pro' } });
    fireEvent.change(screen.getByLabelText(/email/i), { target: { value: 'jane@example.com' } });
    fireEvent.change(screen.getByLabelText(/^password/i), { target: { value: 'password123' } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), {
      target: { value: 'password123' },
    });

    fireEvent.click(screen.getByRole('button', { name: /register/i }));

    expect(await screen.findByText('Pro Dashboard Route')).toBeInTheDocument();
    expect(authService.register).toHaveBeenCalledWith({
      name: 'Jane Pro',
      email: 'jane@example.com',
      password: 'password123',
      role: 'pro',
    });
    expect(onRegister).toHaveBeenCalledWith(
      expect.objectContaining({ id: 'pro-1', role: 'pro' })
    );
    expect(localStorage.getItem('token')).toBe('jwt-pro-token');
  });

  it('handles ?role=PRO case-insensitively and safely rejects ?role=admin to homeowner', () => {
    const { unmount } = render(
      <MemoryRouter initialEntries={['/register?role=PRO']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <RegisterForm />
        </AuthProvider>
      </MemoryRouter>
    );

    const proSelect = screen.getByLabelText(/account type/i) as HTMLSelectElement;
    expect(proSelect.value).toBe('pro');
    unmount();

    render(
      <MemoryRouter initialEntries={['/register?role=admin']} future={ROUTER_FUTURE}>
        <AuthProvider>
          <RegisterForm />
        </AuthProvider>
      </MemoryRouter>
    );

    const adminFallbackSelect = screen.getByLabelText(/account type/i) as HTMLSelectElement;
    expect(adminFallbackSelect.value).toBe('homeowner');
  });

  it('hydrates AuthContext from localStorage token via GET /api/auth/profile and clears invalid tokens', async () => {
    localStorage.setItem('token', 'persisted-jwt');
    vi.mocked(userService.getProfile).mockResolvedValueOnce({
      message: 'OK',
      user: {
        id: 'home-1',
        name: 'Sarah Homeowner',
        email: 'sarah@denton.tx',
        role: 'homeowner',
      },
    });

    const { unmount } = render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <AuthProvider>
          <Navigation />
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole('link', { name: 'Dashboard' })).toHaveAttribute(
      'href',
      '/dashboard'
    );
    expect(screen.getByRole('link', { name: /post a job/i })).toHaveAttribute('href', '/jobs/new');
    expect(screen.getByRole('button', { name: /logout/i })).toBeInTheDocument();
    unmount();

    // Invalid/expired token should clear gracefully without crashing
    localStorage.setItem('token', 'expired-jwt');
    vi.mocked(userService.getProfile).mockRejectedValueOnce(new Error('Unauthorized'));
    vi.mocked(proService.getVerificationStatus).mockReset();

    render(
      <MemoryRouter future={ROUTER_FUTURE}>
        <AuthProvider>
          <Navigation />
        </AuthProvider>
      </MemoryRouter>
    );

    expect(await screen.findByRole('link', { name: 'Log In' })).toBeInTheDocument();
    expect(localStorage.getItem('token')).toBeNull();
  });

  it('routes /jobs/:id publicly to JobDetail without requiring authentication', async () => {
    window.history.pushState({}, '', '/jobs/job-99');
    vi.mocked(jobService.getJobById).mockResolvedValueOnce({
      success: true,
      data: {
        id: 'job-99',
        homeowner_id: 'home-1',
        homeowner_name: 'Alex Homeowner',
        service_name: 'Pressure Washing',
        category: 'Exterior Cleaning',
        title: 'Power wash back patio and walkway',
        description: 'Concrete patio and front stone path need full wash.',
        budget: 210,
        location: { city: 'Denton', zip: '76201' },
        status: 'open',
        quote_count: 1,
        created_at: '2026-11-22T12:00:00.000Z',
      },
    });

    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Power wash back patio and walkway' })
    ).toBeInTheDocument();
    expect(screen.getByText('Denton, TX 76201')).toBeInTheDocument();
    expect(screen.getByText('$210')).toBeInTheDocument();
    expect(screen.getByText(/\$0 Lead Fees for Verified DFW Pros/i)).toBeInTheDocument();
    expect(jobService.getJobById).toHaveBeenCalledWith('job-99');
  });

  it('routes /pros and /pros/:id publicly and exposes Find Pros in Navigation', async () => {
    window.history.pushState({}, '', '/pros');
    vi.mocked(serviceService.getServices).mockResolvedValueOnce({
      success: true,
      count: LAUNCH_SERVICES.length,
      data: LAUNCH_SERVICES,
    });
    vi.mocked(proService.listPublicPros).mockResolvedValueOnce({
      success: true,
      count: 1,
      data: [
        {
          user_id: 'pro-77',
          name: 'Alex Rivera',
          business_name: 'Denton Shine Exterior Co.',
          license_number: 'TX-1234',
          verified: true,
          rating: 4.9,
          completed_jobs: 14,
          review_count: 8,
          created_at: '2026-08-01T12:00:00.000Z',
        },
      ],
    });

    const { unmount } = render(<App />);

    expect(
      await screen.findByRole('heading', { name: /merit-ranked local pros/i })
    ).toBeInTheDocument();
    expect(screen.getAllByRole('link', { name: 'Find Pros' })[0]).toHaveAttribute('href', '/pros');
    expect(screen.getByRole('link', { name: 'Denton Shine Exterior Co.' })).toHaveAttribute(
      'href',
      '/pros/pro-77'
    );
    unmount();

    window.history.pushState({}, '', '/pros/pro-77');
    vi.mocked(proService.getPublicProById).mockResolvedValueOnce({
      success: true,
      data: {
        user_id: 'pro-77',
        name: 'Alex Rivera',
        business_name: 'Denton Shine Exterior Co.',
        license_number: 'TX-1234',
        verified: true,
        rating: 4.9,
        completed_jobs: 14,
        review_count: 1,
        created_at: '2026-08-01T12:00:00.000Z',
      },
    });
    vi.mocked(reviewService.getProReviews).mockResolvedValueOnce({
      success: true,
      count: 1,
      average_rating: 5,
      data: [
        {
          id: 'rev-77',
          job_id: 'job-77',
          job_title: 'Pressure wash patio',
          service_name: 'Pressure Washing',
          reviewer_name: 'Jordan H.',
          rating: 5,
          comment: 'Spotless work!',
          created_at: '2026-11-24T12:00:00.000Z',
        },
      ],
    });

    render(<App />);

    expect(
      await screen.findByRole('heading', { name: 'Denton Shine Exterior Co.' })
    ).toBeInTheDocument();
    expect(screen.getByText('Spotless work!')).toBeInTheDocument();
  });
});
