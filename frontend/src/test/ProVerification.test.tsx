import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ProVerification from '../components/ProVerification';
import { proService } from '../services/api';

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

describe('ProVerification Component (M2.4)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('renders Verified badge and uploaded file indicators for verified pros', async () => {
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      message: 'OK',
      profile: {
        verified: true,
        certificate_of_insurance: 'uploads/pros/coi-2026.pdf',
        business_registration: 'uploads/pros/tx-dba.png',
      },
    });

    render(<ProVerification userRole="pro" />);

    expect(await screen.findByText('Verified')).toBeInTheDocument();
    expect(screen.getByText(/you are a verified fairwork pro/i)).toBeInTheDocument();
    expect(screen.getAllByText('Uploaded')).toHaveLength(2);
    expect(screen.getByText(/coi-2026\.pdf/i)).toBeInTheDocument();
    expect(screen.getByText(/tx-dba\.png/i)).toBeInTheDocument();
  });

  it('renders Pending Review badge when credentials are uploaded but not yet approved', async () => {
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      message: 'OK',
      profile: {
        verified: false,
        certificate_of_insurance: 'uploads/pros/insurance.pdf',
        business_registration: null,
      },
    });

    render(<ProVerification userRole="pro" />);

    expect(await screen.findByText('Pending Review')).toBeInTheDocument();
    expect(screen.getByText('Uploaded')).toBeInTheDocument();
    expect(screen.getByText('Not uploaded yet')).toBeInTheDocument();
  });

  it('handles HTTP 404 gracefully as Not Verified with upload controls and zero error alerts', async () => {
    vi.mocked(proService.getVerificationStatus).mockRejectedValueOnce({
      response: { status: 404, data: { message: 'Pro profile not found' } },
    });

    render(<ProVerification userRole="pro" />);

    expect(await screen.findByText('Not Verified')).toBeInTheDocument();
    expect(screen.getAllByText('Not uploaded yet')).toHaveLength(2);
    expect(screen.getByLabelText(/certificate of insurance/i)).toBeInTheDocument();
    expect(
      screen.getByLabelText(/business registration or sole proprietor photo id/i)
    ).toBeInTheDocument();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('does not render for homeowner users', () => {
    const { container } = render(<ProVerification userRole="homeowner" />);
    expect(container).toBeEmptyDOMElement();
    expect(proService.getVerificationStatus).not.toHaveBeenCalled();
  });

  it('rejects invalid file types client-side without calling uploadCredentials', async () => {
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      profile: {
        verified: false,
        certificate_of_insurance: null,
        business_registration: null,
      },
    });

    render(<ProVerification userRole="pro" />);

    const coiInput = (await screen.findByLabelText(
      /certificate of insurance/i
    )) as HTMLInputElement;
    const badFile = new File(['malware'], 'payload.exe', {
      type: 'application/x-msdownload',
    });

    fireEvent.change(coiInput, { target: { files: [badFile] } });

    expect(
      await screen.findByText(/only pdf, jpeg, and png files are allowed/i)
    ).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /upload verification documents/i })
    ).toBeDisabled();
    expect(proService.uploadCredentials).not.toHaveBeenCalled();
  });

  it('rejects files larger than 5 MB client-side while preserving sibling valid file selections', async () => {
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      profile: {
        verified: false,
        certificate_of_insurance: null,
        business_registration: null,
      },
    });

    render(<ProVerification userRole="pro" />);

    const coiInput = await screen.findByLabelText(/certificate of insurance/i);
    const regInput = screen.getByLabelText(/business registration or sole proprietor photo id/i);

    const validCoi = new File(['pdf-bytes'], 'valid-coi.pdf', { type: 'application/pdf' });
    fireEvent.change(coiInput, { target: { files: [validCoi] } });
    expect(screen.getByText(/selected: valid-coi\.pdf/i)).toBeInTheDocument();

    const oversizedReg = new File(['x'], 'huge-scan.png', { type: 'image/png' });
    Object.defineProperty(oversizedReg, 'size', { value: 6 * 1024 * 1024 });

    fireEvent.change(regInput, { target: { files: [oversizedReg] } });

    expect(await screen.findByText(/exceeds the 5 mb limit/i)).toBeInTheDocument();
    // Valid COI selection stays intact
    expect(screen.getByText(/selected: valid-coi\.pdf/i)).toBeInTheDocument();
    expect(proService.uploadCredentials).not.toHaveBeenCalled();
  });

  it('uploads single COI file via FormData to POST /api/pros/credentials and updates UI state', async () => {
    const onVerificationUpdated = vi.fn();
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      profile: {
        verified: false,
        certificate_of_insurance: null,
        business_registration: null,
      },
    });
    vi.mocked(proService.uploadCredentials).mockResolvedValueOnce({
      message: 'Credentials uploaded',
      profile: {
        verified: false,
        certificate_of_insurance: 'uploads/coi-new.pdf',
        business_registration: null,
      },
    });

    render(<ProVerification userRole="pro" onVerificationUpdated={onVerificationUpdated} />);

    const coiInput = await screen.findByLabelText(/certificate of insurance/i);
    const coiFile = new File(['%PDF-1.4'], 'coi-new.pdf', { type: 'application/pdf' });
    fireEvent.change(coiInput, { target: { files: [coiFile] } });

    const submitButton = screen.getByRole('button', { name: /upload verification documents/i });
    expect(submitButton).toBeEnabled();
    fireEvent.click(submitButton);

    expect(
      await screen.findByText(/verification documents uploaded successfully/i)
    ).toBeInTheDocument();

    expect(proService.uploadCredentials).toHaveBeenCalledTimes(1);
    const submittedFormData = vi.mocked(proService.uploadCredentials).mock.calls[0][0];
    expect(submittedFormData).toBeInstanceOf(FormData);
    expect(submittedFormData.get('certificate_of_insurance')).toBe(coiFile);
    expect(submittedFormData.get('business_registration')).toBeNull();

    expect(screen.getByText('Pending Review')).toBeInTheDocument();
    expect(screen.getByText(/coi-new\.pdf/i)).toBeInTheDocument();
    expect(onVerificationUpdated).toHaveBeenCalledWith(
      expect.objectContaining({
        verified: false,
        certificate_of_insurance: 'uploads/coi-new.pdf',
      })
    );
  });

  it('uploads both COI and Business Registration files in a single FormData request and handles API errors', async () => {
    vi.mocked(proService.getVerificationStatus).mockResolvedValueOnce({
      profile: {
        verified: false,
        certificate_of_insurance: null,
        business_registration: null,
      },
    });
    vi.mocked(proService.uploadCredentials)
      .mockRejectedValueOnce({
        response: { status: 400, data: { message: 'Server rejected upload' } },
      })
      .mockResolvedValueOnce({
        message: 'Uploaded both',
        profile: {
          verified: false,
          certificate_of_insurance: 'uploads/coi.pdf',
          business_registration: 'uploads/id.jpg',
        },
      });

    render(<ProVerification userRole="pro" />);

    const coiInput = await screen.findByLabelText(/certificate of insurance/i);
    const regInput = screen.getByLabelText(/business registration or sole proprietor photo id/i);

    const coiFile = new File(['pdf'], 'coi.pdf', { type: 'application/pdf' });
    const regFile = new File(['jpg'], 'id.jpg', { type: 'image/jpeg' });

    fireEvent.change(coiInput, { target: { files: [coiFile] } });
    fireEvent.change(regInput, { target: { files: [regFile] } });

    fireEvent.click(screen.getByRole('button', { name: /upload verification documents/i }));

    expect(await screen.findByText('Server rejected upload')).toBeInTheDocument();

    // Retry succeeds with both files still attached
    fireEvent.click(screen.getByRole('button', { name: /upload verification documents/i }));

    await waitFor(() => {
      expect(proService.uploadCredentials).toHaveBeenCalledTimes(2);
    });
    const dualFormData = vi.mocked(proService.uploadCredentials).mock.calls[1][0];
    expect(dualFormData.get('certificate_of_insurance')).toBe(coiFile);
    expect(dualFormData.get('business_registration')).toBe(regFile);
    expect(await screen.findAllByText('Uploaded')).toHaveLength(2);
  });
});