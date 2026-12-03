import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import JobsList from '../components/JobsList';
import PostJobForm from '../components/PostJobForm';
import { AuthProvider } from '../context/AuthContext';
import { jobService, serviceService, userService } from '../services/api';
import type { Job, JobLocation, Service, User } from '../types/api';
import { formatLocation, parseLocationFields } from '../utils/formatLocation';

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

const SERVICES: Service[] = [
  {
    id: 'svc-pw',
    name: 'Pressure Washing',
    description: 'Driveway and patio wash',
    category: 'Exterior Cleaning',
    estimated_duration: 120,
  },
  {
    id: 'svc-gc',
    name: 'Gutter Cleaning',
    description: 'Leaf clearing and downspout flush',
    category: 'Exterior Cleaning',
    estimated_duration: 90,
  },
];

const HOMEOWNER_USER: User = {
  id: 'homeowner-1',
  name: 'Jordan Miller',
  email: 'jordan@denton.tx',
  role: 'homeowner',
};

const PRO_USER: User = {
  id: 'pro-1',
  name: 'Casey Pro',
  email: 'casey@dfwpros.com',
  role: 'pro',
};

describe('M1.5 PostJobForm & JobsList CRUD', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.clear();
  });

  describe('PostJobForm', () => {
    it('preselects service from ?serviceId= query param and submits structured Denton County JSONB location', async () => {
      vi.mocked(serviceService.getServices).mockResolvedValueOnce({
        success: true,
        count: SERVICES.length,
        data: SERVICES,
      });
      vi.mocked(jobService.createJob).mockResolvedValueOnce({
        success: true,
        data: {
          id: 'job-new',
          title: 'Driveway & Patio Wash',
          description: '2-car driveway plus back patio.',
          budget: 275,
          location: { city: 'Denton', zip: '76201' },
          status: 'open',
          created_at: '2026-12-01T10:00:00.000Z',
        },
      });

      render(
        <MemoryRouter initialEntries={['/jobs/new?serviceId=svc-pw']} future={ROUTER_FUTURE}>
          <Routes>
            <Route path="/jobs/new" element={<PostJobForm />} />
            <Route path="/dashboard" element={<div>Homeowner Dashboard Page</div>} />
          </Routes>
        </MemoryRouter>
      );

      const serviceSelect = (await screen.findByLabelText(/service/i)) as HTMLSelectElement;
      expect(serviceSelect.value).toBe('svc-pw');

      fireEvent.change(screen.getByLabelText(/job title/i), {
        target: { value: 'Driveway & Patio Wash' },
      });
      fireEvent.change(screen.getByLabelText(/denton county city/i), {
        target: { value: 'Denton' },
      });
      fireEvent.change(screen.getByLabelText(/zip code/i), {
        target: { value: '76201' },
      });
      fireEvent.change(screen.getByLabelText(/estimated budget/i), {
        target: { value: '275' },
      });
      fireEvent.change(screen.getByLabelText(/job description/i), {
        target: { value: '2-car driveway plus back patio.' },
      });

      fireEvent.click(screen.getByRole('button', { name: /post job/i }));

      expect(await screen.findByText('Homeowner Dashboard Page')).toBeInTheDocument();
      expect(jobService.createJob).toHaveBeenCalledWith({
        service_id: 'svc-pw',
        title: 'Driveway & Patio Wash',
        description: '2-car driveway plus back patio.',
        budget: 275,
        location: { city: 'Denton', zip: '76201' },
      });
    });

    it('preselects service from ?service= query param (case-insensitive)', async () => {
      vi.mocked(serviceService.getServices).mockResolvedValueOnce({
        success: true,
        count: SERVICES.length,
        data: SERVICES,
      });

      render(
        <MemoryRouter
          initialEntries={['/jobs/new?service=gutter%20cleaning']}
          future={ROUTER_FUTURE}
        >
          <PostJobForm />
        </MemoryRouter>
      );

      const serviceSelect = (await screen.findByLabelText(/service/i)) as HTMLSelectElement;
      expect(serviceSelect.value).toBe('svc-gc');
    });

    it('keeps form mounted with user values intact on validation errors and API submit errors', async () => {
      vi.mocked(serviceService.getServices).mockResolvedValueOnce({
        success: true,
        count: SERVICES.length,
        data: SERVICES,
      });
      vi.mocked(jobService.createJob).mockRejectedValueOnce(new Error('Server temporarily unavailable'));

      render(
        <MemoryRouter initialEntries={['/jobs/new']} future={ROUTER_FUTURE}>
          <PostJobForm />
        </MemoryRouter>
      );

      const serviceSelect = await screen.findByLabelText(/service/i);
      fireEvent.change(serviceSelect, { target: { value: 'svc-pw' } });
      fireEvent.change(screen.getByLabelText(/job title/i), {
        target: { value: 'Front Walk Pressure Wash' },
      });
      fireEvent.change(screen.getByLabelText(/denton county city/i), {
        target: { value: 'Flower Mound' },
      });
      // Invalid 3-digit ZIP
      fireEvent.change(screen.getByLabelText(/zip code/i), {
        target: { value: '750' },
      });
      fireEvent.change(screen.getByLabelText(/estimated budget/i), {
        target: { value: '220' },
      });
      fireEvent.change(screen.getByLabelText(/job description/i), {
        target: { value: 'Clean front walkway and porch steps.' },
      });

      fireEvent.click(screen.getByRole('button', { name: /post job/i }));

      // Validation error shown inline while form stays mounted and populated
      expect(await screen.findByText(/valid 5-digit zip code/i)).toBeInTheDocument();
      expect(screen.getByDisplayValue('Front Walk Pressure Wash')).toBeInTheDocument();
      expect(screen.getByDisplayValue('Flower Mound')).toBeInTheDocument();
      expect(jobService.createJob).not.toHaveBeenCalled();

      // Fix ZIP -> API fails -> form STILL stays mounted and populated!
      fireEvent.change(screen.getByLabelText(/zip code/i), {
        target: { value: '75028' },
      });
      fireEvent.click(screen.getByRole('button', { name: /post job/i }));

      expect(await screen.findByText(/server temporarily unavailable/i)).toBeInTheDocument();
      expect(screen.getByDisplayValue('Front Walk Pressure Wash')).toBeInTheDocument();
      expect(screen.getByDisplayValue('75028')).toBeInTheDocument();
      expect(screen.getByRole('button', { name: /post job/i })).toBeInTheDocument();
    });

    it('shows homeowner-only notice for Pro users instead of letting them hit 403', async () => {
      localStorage.setItem('token', 'pro-token');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: PRO_USER,
      });

      render(
        <MemoryRouter initialEntries={['/jobs/new']} future={ROUTER_FUTURE}>
          <AuthProvider>
            <PostJobForm />
          </AuthProvider>
        </MemoryRouter>
      );

      expect(await screen.findByText(/only homeowner accounts post jobs/i)).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /find open jobs/i })).toHaveAttribute('href', '/jobs');
      expect(screen.getByRole('link', { name: /go to pro dashboard/i })).toHaveAttribute(
        'href',
        '/dashboard'
      );
    });
  });

  describe('JobsList Filters & Homeowner-Only Edit/Cancel CRUD', () => {
    const MIXED_JOBS: Job[] = [
      {
        id: 'job-own-open',
        homeowner_id: HOMEOWNER_USER.id,
        homeowner_name: HOMEOWNER_USER.name,
        service_name: 'Pressure Washing',
        category: 'Exterior Cleaning',
        title: 'My Open Driveway Wash',
        description: 'Need oil stains removed from driveway.',
        budget: 240,
        location: { city: 'Denton', zip: '76201' },
        status: 'open',
        quote_count: 2,
        created_at: '2026-12-01T10:00:00.000Z',
      },
      {
        id: 'job-own-progress',
        homeowner_id: HOMEOWNER_USER.id,
        homeowner_name: HOMEOWNER_USER.name,
        service_name: 'Gutter Cleaning',
        category: 'Exterior Cleaning',
        title: 'My In-Progress Gutters',
        description: 'Clear second floor gutters.',
        budget: 190,
        location: 'Flower Mound, TX',
        status: 'in_progress',
        quote_count: 1,
        created_at: '2026-11-30T10:00:00.000Z',
      },
      {
        id: 'job-other-open',
        homeowner_id: 'other-homeowner-99',
        homeowner_name: 'Sam Neighbor',
        service_name: 'Junk Removal',
        category: 'Hauling & Cleanup',
        title: 'Neighbor Garage Cleanout',
        description: 'Old couch and boxes.',
        budget: 300,
        location: { city: 'Lewisville', zip: '75057' },
        status: 'open',
        quote_count: 0,
        created_at: '2026-11-29T10:00:00.000Z',
      },
    ];

    it('passes status param to GET /api/jobs and shows Edit & Cancel ONLY on own open jobs', async () => {
      localStorage.setItem('token', 'homeowner-token');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: HOMEOWNER_USER,
      });
      vi.mocked(jobService.getJobs).mockResolvedValue({
        success: true,
        count: MIXED_JOBS.length,
        data: MIXED_JOBS,
      });

      render(
        <MemoryRouter future={ROUTER_FUTURE}>
          <AuthProvider>
            <JobsList />
          </AuthProvider>
        </MemoryRouter>
      );

      expect(await screen.findByText('My Open Driveway Wash')).toBeInTheDocument();
      expect(screen.getByText('Denton, TX 76201')).toBeInTheDocument();
      expect(screen.getByText('Flower Mound, TX')).toBeInTheDocument();
      expect(screen.getByText('Lewisville, TX 75057')).toBeInTheDocument();
      expect(screen.getByRole('link', { name: /post a job/i })).toHaveAttribute(
        'href',
        '/jobs/new'
      );

      // Only 1 job is both owned by HOMEOWNER_USER AND status === 'open'
      await waitFor(() => {
        expect(screen.getAllByRole('button', { name: /^edit$/i })).toHaveLength(1);
      });
      expect(screen.getAllByRole('button', { name: /cancel job/i })).toHaveLength(1);

      // Changing Status dropdown passes status param to GET /api/jobs
      fireEvent.change(screen.getByLabelText('Status'), { target: { value: 'in_progress' } });
      await waitFor(() => {
        expect(jobService.getJobs).toHaveBeenLastCalledWith(
          expect.objectContaining({ status: 'in_progress' })
        );
      });
      expect(screen.getByText('My In-Progress Gutters')).toBeInTheDocument();
      expect(screen.queryByText('My Open Driveway Wash')).not.toBeInTheDocument();
    });

    it('hides Edit and Cancel controls completely for Pro users', async () => {
      localStorage.setItem('token', 'pro-token');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: PRO_USER,
      });
      vi.mocked(jobService.getJobs).mockResolvedValueOnce({
        success: true,
        count: MIXED_JOBS.length,
        data: MIXED_JOBS,
      });

      render(
        <MemoryRouter future={ROUTER_FUTURE}>
          <AuthProvider>
            <JobsList />
          </AuthProvider>
        </MemoryRouter>
      );

      expect(await screen.findByText('Find Open Denton County Jobs')).toBeInTheDocument();
      expect(screen.getByText('My Open Driveway Wash')).toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /cancel job/i })).not.toBeInTheDocument();
    });

    it('edits an own open job via modal (PUT /api/jobs/:id) and cancels via confirmation modal (DELETE /api/jobs/:id)', async () => {
      localStorage.setItem('token', 'homeowner-token');
      vi.mocked(userService.getProfile).mockResolvedValueOnce({
        message: 'OK',
        user: HOMEOWNER_USER,
      });
      vi.mocked(jobService.getJobs).mockResolvedValueOnce({
        success: true,
        count: 1,
        data: [MIXED_JOBS[0]],
      });
      vi.mocked(jobService.updateJob).mockResolvedValueOnce({
        success: true,
        data: {
          ...MIXED_JOBS[0],
          title: 'Updated Driveway & Sidewalk Wash',
          budget: 310,
          location: { city: 'Corinth', zip: '76210' },
        },
      });
      vi.mocked(jobService.cancelJob).mockResolvedValueOnce({
        success: true,
        data: {
          ...MIXED_JOBS[0],
          title: 'Updated Driveway & Sidewalk Wash',
          budget: 310,
          location: { city: 'Corinth', zip: '76210' },
          status: 'cancelled',
        },
      });

      render(
        <MemoryRouter future={ROUTER_FUTURE}>
          <AuthProvider>
            <JobsList />
          </AuthProvider>
        </MemoryRouter>
      );

      // Wait for AuthContext hydration to reveal Edit button
      const editButton = await screen.findByRole('button', { name: /^edit$/i });
      fireEvent.click(editButton);

      expect(screen.getByRole('dialog')).toBeInTheDocument();
      fireEvent.change(screen.getByLabelText(/job title/i), {
        target: { value: 'Updated Driveway & Sidewalk Wash' },
      });
      fireEvent.change(screen.getByLabelText(/denton county city/i), {
        target: { value: 'Corinth' },
      });
      fireEvent.change(screen.getByLabelText(/zip code/i), {
        target: { value: '76210' },
      });
      fireEvent.change(screen.getByLabelText(/estimated budget/i), {
        target: { value: '310' },
      });

      fireEvent.click(screen.getByRole('button', { name: /save changes/i }));

      expect(await screen.findByText('Updated Driveway & Sidewalk Wash')).toBeInTheDocument();
      expect(screen.getByText('Corinth, TX 76210')).toBeInTheDocument();
      expect(jobService.updateJob).toHaveBeenCalledWith('job-own-open', {
        title: 'Updated Driveway & Sidewalk Wash',
        description: 'Need oil stains removed from driveway.',
        budget: 310,
        location: { city: 'Corinth', zip: '76210' },
      });

      // Now cancel the job
      fireEvent.click(screen.getByRole('button', { name: /cancel job/i }));
      expect(screen.getByRole('dialog')).toBeInTheDocument();
      fireEvent.click(screen.getByRole('button', { name: /confirm cancel/i }));

      await waitFor(() => {
        expect(jobService.cancelJob).toHaveBeenCalledWith('job-own-open');
      });
      expect(await screen.findByText('Job has been cancelled.')).toBeInTheDocument();
      // Edit/Cancel buttons disappear once cancelled
      expect(screen.queryByRole('button', { name: /^edit$/i })).not.toBeInTheDocument();
      expect(screen.queryByRole('button', { name: /cancel job/i })).not.toBeInTheDocument();
    });
  });

  describe('formatLocation & parseLocationFields numeric JSONB safety', () => {
    it('formats and parses numeric JSONB zip values cleanly without throwing', () => {
      const numericZipLocation = {
        city: 'Denton',
        zip: 76201 as unknown as string,
      } as JobLocation;

      expect(formatLocation(numericZipLocation)).toBe('Denton, TX 76201');
      expect(parseLocationFields(numericZipLocation)).toEqual({
        city: 'Denton',
        zip: '76201',
        address: '',
      });

      const stringifiedNumericZip = '{"city":"Lewisville","zip":75057}';
      expect(formatLocation(stringifiedNumericZip)).toBe('Lewisville, TX 75057');
      expect(parseLocationFields(stringifiedNumericZip)).toEqual({
        city: 'Lewisville',
        zip: '75057',
        address: '',
      });
    });
  });
});
