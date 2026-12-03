import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import Dashboard from '../components/Dashboard';
import Navigation from '../components/Navigation';
import { AuthProvider } from '../context/AuthContext';
import { jobService, proService, userService } from '../services/api';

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

describe('Role-Aware Navigation & Dashboards', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('Navigation', () => {
    it('renders Guest navigation links when unauthenticated', () => {
      render(
        <MemoryRouter future={ROUTER_FUTURE}>
          <AuthProvider>
            <Navigation />
          </AuthProvider>
        </MemoryRouter>
      );

      expect(screen.getByRole('link', { name: 'Services' })).toHaveAttribute('href', '/services');
      expect(screen.getByRole('link', { name: 'Open Jobs' })).toHaveAttribute('href', '/jobs');
      expect(screen.getByRole('link', { name: 'Log In' })).toHaveAttribute('href', '/login');
      expect(screen.getByRole('link', { name: 'Get Started' })).toHaveAttribute('href', '/register');
      expect(screen.queryByRole('link', { name: 'Dashboard' })).not.toBeInTheDocument();
    });

    it('renders Homeowner navigation links when authenticated as homeowner', async () => {
      localStorage.setItem('token', 'homeowner-jwt');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: {
          id: 'home-1',
          name: 'Jamie Denton',
          email: 'jamie@denton.tx',
          role: 'homeowner',
        },
      });

      render(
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
      expect(screen.getByRole('link', { name: 'Jobs' })).toHaveAttribute('href', '/jobs');
      expect(screen.getByRole('link', { name: 'Services' })).toHaveAttribute('href', '/services');
      expect(screen.getByRole('link', { name: 'Profile' })).toHaveAttribute('href', '/profile');
      expect(screen.getByRole('button', { name: /logout/i })).toBeInTheDocument();
    });

    it('renders Pro navigation with verification badge', async () => {
      localStorage.setItem('token', 'pro-jwt');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: {
          id: 'pro-1',
          name: 'Devon Pro',
          email: 'devon@dfwpro.com',
          role: 'pro',
        },
      });
      vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
        message: 'OK',
        profile: {
          verified: true,
          certificate_of_insurance: 'coi.pdf',
          business_registration: 'reg.pdf',
        },
      });

      render(
        <MemoryRouter future={ROUTER_FUTURE}>
          <AuthProvider>
            <Navigation />
          </AuthProvider>
        </MemoryRouter>
      );

      expect(await screen.findByRole('link', { name: /find jobs/i })).toHaveAttribute(
        'href',
        '/jobs'
      );
      expect(await screen.findByText('Verified')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /profile & verification/i })).toHaveAttribute(
        'href',
        '/profile'
      );
      expect(screen.queryByRole('link', { name: /post a job/i })).not.toBeInTheDocument();
    });
  });

  describe('Homeowner Dashboard (/dashboard)', () => {
    it('loads homeowner jobs via GET /api/jobs?homeownerId=...&status=all, displays status metrics, quotes, and supports cancel', async () => {
      localStorage.setItem('token', 'homeowner-jwt');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: {
          id: 'home-42',
          name: 'Riley Homeowner',
          email: 'riley@denton.tx',
          role: 'homeowner',
        },
      });
      vi.mocked(jobService.getJobs).mockResolvedValueOnce({
        success: true,
        count: 3,
        data: [
          {
            id: 'job-a',
            homeowner_id: 'home-42',
            service_name: 'Pressure Washing',
            title: 'Back Patio Wash',
            description: 'Clean stone patio',
            budget: 225,
            location: { city: 'Denton', zip: '76201' },
            status: 'open',
            quote_count: 3,
            created_at: '2026-12-01T12:00:00.000Z',
          },
          {
            id: 'job-b',
            homeowner_id: 'home-42',
            service_name: 'Window Cleaning',
            title: 'Full Exterior Windows',
            description: '20 windows total',
            budget: 320,
            location: { city: 'Lewisville', zip: '75057' },
            status: 'in_progress',
            quote_count: 2,
            created_at: '2026-11-28T12:00:00.000Z',
          },
          {
            id: 'job-c',
            homeowner_id: 'home-42',
            service_name: 'Gutter Cleaning',
            title: 'Fall Leaf Gutter Flush',
            description: 'All downspouts cleared',
            budget: 175,
            location: { city: 'Flower Mound', zip: '75028' },
            status: 'completed',
            quote_count: 1,
            created_at: '2026-11-15T12:00:00.000Z',
          },
        ],
      });
      vi.mocked(jobService.cancelJob).mockResolvedValueOnce({
        success: true,
        data: {
          id: 'job-a',
          title: 'Back Patio Wash',
          description: 'Clean stone patio',
          status: 'cancelled',
          created_at: '2026-12-01T12:00:00.000Z',
        },
      });

      render(
        <MemoryRouter initialEntries={['/dashboard']} future={ROUTER_FUTURE}>
          <AuthProvider>
            <Routes>
              <Route path="/dashboard" element={<Dashboard />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      );

      expect(await screen.findByText('Welcome back, Riley Homeowner')).toBeInTheDocument();
      expect(jobService.getJobs).toHaveBeenCalledWith({
        homeownerId: 'home-42',
        status: 'all',
      });

      expect(await screen.findByText('Back Patio Wash')).toBeInTheDocument();
      expect(screen.getByText('3 quotes')).toBeInTheDocument();
      expect(screen.getByText('Denton, TX 76201')).toBeInTheDocument();

      // Quick Cancel action on the open job
      fireEvent.click(screen.getByRole('button', { name: /^cancel$/i }));
      fireEvent.click(screen.getByRole('button', { name: /confirm cancel/i }));

      await waitFor(() => {
        expect(jobService.cancelJob).toHaveBeenCalledWith('job-a');
      });
      expect(await screen.findByText('Job has been cancelled.')).toBeInTheDocument();
    });

    it('hides Edit and Cancel controls for foreign open jobs whose homeowner_id does not match user.id', async () => {
      localStorage.setItem('token', 'homeowner-jwt');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: {
          id: 'home-42',
          name: 'Riley Homeowner',
          email: 'riley@denton.tx',
          role: 'homeowner',
        },
      });
      vi.mocked(jobService.getJobs).mockResolvedValueOnce({
        success: true,
        count: 2,
        data: [
          {
            id: 'job-own',
            homeowner_id: 'home-42',
            service_name: 'Pressure Washing',
            title: 'My Own Open Job',
            description: 'Clean front driveway',
            budget: 200,
            location: { city: 'Denton', zip: '76201' },
            status: 'open',
            quote_count: 1,
            created_at: '2026-12-01T12:00:00.000Z',
          },
          {
            id: 'job-foreign',
            homeowner_id: 'other-homeowner-999',
            service_name: 'Gutter Cleaning',
            title: 'Neighbor Open Job',
            description: 'Clear gutters on another account',
            budget: 180,
            location: { city: 'Lewisville', zip: '75057' },
            status: 'open',
            quote_count: 0,
            created_at: '2026-12-01T10:00:00.000Z',
          },
        ],
      });

      render(
        <MemoryRouter initialEntries={['/dashboard']} future={ROUTER_FUTURE}>
          <AuthProvider>
            <Routes>
              <Route path="/dashboard" element={<Dashboard />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      );

      expect(await screen.findByText('My Own Open Job')).toBeInTheDocument();
      expect(screen.getByText('Neighbor Open Job')).toBeInTheDocument();
      expect(screen.getAllByRole('button', { name: /^edit$/i })).toHaveLength(1);
      expect(screen.getAllByRole('button', { name: /^cancel$/i })).toHaveLength(1);
    });

    it('blocks invalid ZIP and empty city in the Edit modal without calling jobService.updateJob', async () => {
      localStorage.setItem('token', 'homeowner-jwt');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: {
          id: 'home-42',
          name: 'Riley Homeowner',
          email: 'riley@denton.tx',
          role: 'homeowner',
        },
      });
      vi.mocked(jobService.getJobs).mockResolvedValueOnce({
        success: true,
        count: 1,
        data: [
          {
            id: 'job-edit-1',
            homeowner_id: 'home-42',
            service_name: 'Pressure Washing',
            title: 'Back Patio Wash',
            description: 'Clean stone patio',
            budget: 225,
            location: { city: 'Flower Mound', zip: '75028' },
            status: 'open',
            quote_count: 0,
            created_at: '2026-12-01T12:00:00.000Z',
          },
        ],
      });
      vi.mocked(jobService.updateJob).mockResolvedValueOnce({
        success: true,
        data: {
          id: 'job-edit-1',
          homeowner_id: 'home-42',
          service_name: 'Pressure Washing',
          title: 'Back Patio Wash',
          description: 'Clean stone patio',
          budget: 225,
          location: { city: 'Corinth', zip: '76210' },
          status: 'open',
          quote_count: 0,
          created_at: '2026-12-01T12:00:00.000Z',
        },
      });

      render(
        <MemoryRouter initialEntries={['/dashboard']} future={ROUTER_FUTURE}>
          <AuthProvider>
            <Routes>
              <Route path="/dashboard" element={<Dashboard />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      );

      const editBtn = await screen.findByRole('button', { name: /^edit$/i });
      fireEvent.click(editBtn);

      // Invalid ZIP ("abcde") must be blocked client-side
      fireEvent.change(screen.getByLabelText(/zip code/i), { target: { value: 'abcde' } });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

      expect(await screen.findByText('Please enter a valid 5-digit ZIP code.')).toBeInTheDocument();
      expect(jobService.updateJob).not.toHaveBeenCalled();

      // Short 4-digit ZIP ("7620") must also be blocked
      fireEvent.change(screen.getByLabelText(/zip code/i), { target: { value: '7620' } });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));
      expect(screen.getByText('Please enter a valid 5-digit ZIP code.')).toBeInTheDocument();
      expect(jobService.updateJob).not.toHaveBeenCalled();

      // Empty city must be blocked rather than silently substituted with "Denton"
      fireEvent.change(screen.getByLabelText(/zip code/i), { target: { value: '76210' } });
      fireEvent.change(screen.getByLabelText(/^city/i), { target: { value: '   ' } });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

      expect(await screen.findByText(/city is required/i)).toBeInTheDocument();
      expect(jobService.updateJob).not.toHaveBeenCalled();

      // Valid city and 5-digit ZIP succeed
      fireEvent.change(screen.getByLabelText(/^city/i), { target: { value: 'Corinth' } });
      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

      await waitFor(() => {
        expect(jobService.updateJob).toHaveBeenCalledWith('job-edit-1', {
          title: 'Back Patio Wash',
          description: 'Clean stone patio',
          budget: 225,
          location: { city: 'Corinth', zip: '76210' },
        });
      });
      expect(await screen.findByText('Corinth, TX 76210')).toBeInTheDocument();
    });
  });

  describe('Pro Dashboard (/dashboard)', () => {
    it('renders Verification Readiness with graceful 404, merit stats, open Denton County jobs, and graceful /api/quotes/mine fallback', async () => {
      localStorage.setItem('token', 'pro-jwt');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: {
          id: 'pro-7',
          name: 'Chris Handyman',
          email: 'chris@dentonhandy.com',
          role: 'pro',
        },
      });
      vi.mocked(proService.getVerificationStatus).mockRejectedValueOnce({
        response: { status: 404 },
      });
      vi.mocked(proService.getMyProfile).mockResolvedValueOnce({
        message: 'OK',
        profile: {
          user_id: 'pro-7',
          business_name: 'Denton Precision Hardware',
          verified: false,
          rating: 4.8,
          completed_jobs: 12,
        },
      });
      vi.mocked(jobService.getJobs).mockResolvedValueOnce({
        success: true,
        count: 1,
        data: [
          {
            id: 'open-job-1',
            service_name: 'Knob & Lock Install/Replace',
            title: 'Install Front Entry Smart Lock',
            description: 'Replace Schlage deadbolt on front door.',
            budget: 140,
            location: { city: 'Frisco', zip: '75034' },
            status: 'open',
            created_at: '2026-12-02T08:00:00.000Z',
          },
        ],
      });
      // Simulate /api/quotes/mine returning 404 — should fall back gracefully
      vi.mocked(proService.getMyQuotes).mockRejectedValueOnce({
        response: { status: 404 },
      });

      render(
        <MemoryRouter initialEntries={['/dashboard']} future={ROUTER_FUTURE}>
          <AuthProvider>
            <Routes>
              <Route path="/dashboard" element={<Dashboard />} />
            </Routes>
          </AuthProvider>
        </MemoryRouter>
      );

      expect(await screen.findByText('Denton Precision Hardware')).toBeInTheDocument();
      expect(screen.getByText('Not Verified')).toBeInTheDocument();
      expect(screen.getByText('4.8')).toBeInTheDocument();
      expect(screen.getByText('12')).toBeInTheDocument();

      // Verification Readiness CTA links to /profile
      expect(screen.getByRole('link', { name: /complete verification/i })).toHaveAttribute(
        'href',
        '/profile'
      );

      // Open Denton County jobs feed
      expect(screen.getByText('Install Front Entry Smart Lock')).toBeInTheDocument();
      expect(screen.getByText('Frisco, TX 75034')).toBeInTheDocument();

      // Graceful empty quotes state without crashing
      expect(screen.getByText(/no quotes submitted yet/i)).toBeInTheDocument();
    });
  });
});
