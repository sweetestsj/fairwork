import axios from 'axios';
import { ChangeEvent, FormEvent, useCallback, useEffect, useRef, useState } from 'react';
import { Clock, FileCheck2, FileText, ShieldAlert, ShieldCheck, Upload, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { proService } from '../services/api';
import type { ApiErrorResponse, UserRole, VerificationStatus } from '../types/api';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  SkeletonCard,
} from './ui';

export interface ProVerificationProps {
  /** Optional role passed from Profile.tsx when embedded */
  userRole?: UserRole;
  /** Callback notified whenever verification status is updated after upload */
  onVerificationUpdated?: (status: VerificationStatus) => void;
}

const ALLOWED_MIME_TYPES: readonly string[] = [
  'application/pdf',
  'image/jpeg',
  'image/png',
];

const MAX_FILE_SIZE_BYTES = 5 * 1024 * 1024; // 5 MB

const EMPTY_VERIFICATION: VerificationStatus = {
  verified: false,
  certificate_of_insurance: null,
  business_registration: null,
};

const isNotFoundError = (err: unknown): boolean => {
  if (axios.isAxiosError(err)) {
    return err.response?.status === 404;
  }
  if (typeof err === 'object' && err !== null && 'response' in err) {
    const response = (err as { response?: { status?: number } }).response;
    return response?.status === 404;
  }
  return false;
};

const extractApiError = (err: unknown, fallback: string): string => {
  if (axios.isAxiosError<ApiErrorResponse>(err)) {
    return err.response?.data?.message || err.response?.data?.error || err.message || fallback;
  }
  if (typeof err === 'object' && err !== null && 'response' in err) {
    const data = (err as { response?: { data?: ApiErrorResponse } }).response?.data;
    if (data?.message) return data.message;
    if (data?.error) return data.error;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
};

const extractFilename = (filePath: string): string => {
  const parts = filePath.split('/');
  return parts[parts.length - 1] || filePath;
};

const ProVerification = ({ userRole, onVerificationUpdated }: ProVerificationProps = {}) => {
  const { user: authUser } = useAuth();
  const effectiveRole = userRole ?? authUser?.role;
  const shouldHide = effectiveRole !== undefined && effectiveRole !== 'pro';

  const [verificationStatus, setVerificationStatus] =
    useState<VerificationStatus>(EMPTY_VERIFICATION);
  const [loading, setLoading] = useState<boolean>(!shouldHide);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [selectedCoi, setSelectedCoi] = useState<File | null>(null);
  const [selectedBusinessReg, setSelectedBusinessReg] = useState<File | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  const coiInputRef = useRef<HTMLInputElement>(null);
  const businessRegInputRef = useRef<HTMLInputElement>(null);

  const fetchVerification = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await proService.getVerificationStatus();
      setVerificationStatus(response?.profile ?? EMPTY_VERIFICATION);
    } catch (err) {
      if (isNotFoundError(err)) {
        setVerificationStatus(EMPTY_VERIFICATION);
      } else {
        setLoadError(
          extractApiError(err, 'Unable to load verification status. Please try again.')
        );
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (shouldHide) {
      setLoading(false);
      return;
    }

    let active = true;

    const run = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const response = await proService.getVerificationStatus();
        if (!active) return;
        setVerificationStatus(response?.profile ?? EMPTY_VERIFICATION);
      } catch (err) {
        if (!active) return;
        if (isNotFoundError(err)) {
          // New Pro with no pros row yet — treat cleanly as unverified with no uploads
          setVerificationStatus(EMPTY_VERIFICATION);
        } else {
          setLoadError(
            extractApiError(err, 'Unable to load verification status. Please try again.')
          );
        }
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    run();

    return () => {
      active = false;
    };
  }, [shouldHide]);

  if (shouldHide) {
    return null;
  }

  const validateAndSelectFile = (
    e: ChangeEvent<HTMLInputElement>,
    field: 'certificate_of_insurance' | 'business_registration'
  ) => {
    const file = e.target.files?.[0];
    setSuccessMessage(null);

    if (!file) {
      return;
    }

    if (!ALLOWED_MIME_TYPES.includes(file.type)) {
      setUploadError('Invalid file type. Only PDF, JPEG, and PNG files are allowed.');
      e.target.value = '';
      return;
    }

    if (file.size > MAX_FILE_SIZE_BYTES) {
      setUploadError('File size exceeds the 5 MB limit. Please upload a smaller file.');
      e.target.value = '';
      return;
    }

    setUploadError(null);
    if (field === 'certificate_of_insurance') {
      setSelectedCoi(file);
    } else {
      setSelectedBusinessReg(file);
    }
  };

  const clearSelectedFile = (field: 'certificate_of_insurance' | 'business_registration') => {
    if (field === 'certificate_of_insurance') {
      setSelectedCoi(null);
      if (coiInputRef.current) coiInputRef.current.value = '';
    } else {
      setSelectedBusinessReg(null);
      if (businessRegInputRef.current) businessRegInputRef.current.value = '';
    }
  };

  const handleUploadSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!selectedCoi && !selectedBusinessReg) {
      setUploadError('Please select at least one verification document to upload.');
      return;
    }

    setIsUploading(true);
    setUploadError(null);
    setSuccessMessage(null);

    try {
      const formData = new FormData();
      if (selectedCoi) {
        formData.append('certificate_of_insurance', selectedCoi);
      }
      if (selectedBusinessReg) {
        formData.append('business_registration', selectedBusinessReg);
      }

      const uploadResponse = await proService.uploadCredentials(formData);

      let updatedStatus: VerificationStatus;
      if (uploadResponse?.profile) {
        updatedStatus = {
          ...verificationStatus,
          ...uploadResponse.profile,
        };
      } else {
        const refreshed = await proService.getVerificationStatus();
        updatedStatus = refreshed?.profile ?? verificationStatus;
      }

      setVerificationStatus(updatedStatus);
      onVerificationUpdated?.(updatedStatus);
      setSelectedCoi(null);
      setSelectedBusinessReg(null);
      if (coiInputRef.current) coiInputRef.current.value = '';
      if (businessRegInputRef.current) businessRegInputRef.current.value = '';
      setSuccessMessage(
        'Verification documents uploaded successfully. Your credentials are now pending review.'
      );
    } catch (err) {
      setUploadError(
        extractApiError(err, 'Failed to upload verification documents. Please try again.')
      );
    } finally {
      setIsUploading(false);
    }
  };

  if (loading) {
    return (
      <div className="space-y-3" aria-busy="true">
        <p className="text-sm font-medium text-slate-500">Loading verification status...</p>
        <SkeletonCard />
      </div>
    );
  }

  const isVerified = Boolean(verificationStatus.verified);
  const hasCoi = Boolean(verificationStatus.certificate_of_insurance);
  const hasBusinessReg = Boolean(verificationStatus.business_registration);
  const isPendingReview = !isVerified && (hasCoi || hasBusinessReg);

  return (
    <Card>
      <CardHeader className="flex flex-col justify-between gap-3 sm:flex-row sm:items-start">
        <div>
          <CardTitle className="flex items-center gap-2 text-xl">
            <ShieldCheck className="h-5 w-5 text-trust-600" aria-hidden="true" />
            <span>Pro Verification &amp; Credentials</span>
          </CardTitle>
          <CardDescription className="mt-1">
            Verification is required before bidding on Denton County jobs. Upload your active
            Certificate of Insurance (COI) and Business Registration or Sole Proprietor Government
            Photo ID.
          </CardDescription>
        </div>

        <div className="shrink-0">
          {isVerified ? (
            <Badge variant="verified" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
              Verified
            </Badge>
          ) : isPendingReview ? (
            <Badge variant="warning" icon={<Clock className="h-3.5 w-3.5" />}>
              Pending Review
            </Badge>
          ) : (
            <Badge variant="neutral" icon={<ShieldAlert className="h-3.5 w-3.5" />}>
              Not Verified
            </Badge>
          )}
        </div>
      </CardHeader>

      <CardContent className="space-y-6 pt-2">
        {loadError && (
          <Alert variant="error" title="Could not check verification status">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <span>{loadError}</span>
              <Button variant="outline" size="sm" onClick={fetchVerification}>
                Retry
              </Button>
            </div>
          </Alert>
        )}

        {isVerified ? (
          <Alert variant="success" title="You are a Verified FairWork Pro">
            Your Certificate of Insurance and business credentials are approved. You can submit
            unlimited free quotes ($0 lead fees) on open Denton County jobs.
          </Alert>
        ) : isPendingReview ? (
          <Alert variant="warning" title="Credentials Pending Review">
            We have received your uploaded document(s). Once approved, you can bid free on open
            Denton County jobs. You can also upload any remaining document below without overwriting
            existing uploads.
          </Alert>
        ) : (
          <Alert variant="info" title="Verification Required to Bid">
            Upload your Certificate of Insurance (COI) and Business Registration or Sole Proprietor
            Government Photo ID below so Denton County homeowners know you are insured and vetted.
          </Alert>
        )}

        {/* Current Document Status Indicators */}
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-900">
                  Certificate of Insurance (COI)
                </p>
              </div>
              {hasCoi ? (
                <Badge variant="success" icon={<FileCheck2 className="h-3 w-3" />}>
                  Uploaded
                </Badge>
              ) : (
                <Badge variant="neutral">Not uploaded yet</Badge>
              )}
            </div>
            {verificationStatus.certificate_of_insurance && (
              <p className="mt-2 truncate text-xs text-slate-600">
                File: {extractFilename(verificationStatus.certificate_of_insurance)}
              </p>
            )}
          </div>

          <div className="rounded-xl border border-slate-200 bg-slate-50/70 p-4">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                <FileText className="h-4 w-4 shrink-0 text-brand-700" aria-hidden="true" />
                <p className="text-sm font-semibold text-slate-900">
                  Business Registration / Sole Proprietor Photo ID
                </p>
              </div>
              {hasBusinessReg ? (
                <Badge variant="success" icon={<FileCheck2 className="h-3 w-3" />}>
                  Uploaded
                </Badge>
              ) : (
                <Badge variant="neutral">Not uploaded yet</Badge>
              )}
            </div>
            {verificationStatus.business_registration && (
              <p className="mt-2 truncate text-xs text-slate-600">
                File: {extractFilename(verificationStatus.business_registration)}
              </p>
            )}
          </div>
        </div>

        {/* Upload Form */}
        <form onSubmit={handleUploadSubmit} className="space-y-4 border-t border-slate-100 pt-5">
          <div>
            <h3 className="font-display text-base font-semibold text-slate-900">
              {isVerified ? 'Update Verification Documents' : 'Upload Verification Documents'}
            </h3>
            <p className="mt-1 text-xs text-slate-500">
              Accepted formats: PDF, JPEG, or PNG (max 5 MB per file). You may upload one or both
              documents at once.
            </p>
          </div>

          {uploadError && (
            <Alert variant="error" onDismiss={() => setUploadError(null)}>
              {uploadError}
            </Alert>
          )}

          {successMessage && (
            <Alert variant="success" onDismiss={() => setSuccessMessage(null)}>
              {successMessage}
            </Alert>
          )}

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4">
              <label
                htmlFor="certificate-of-insurance"
                className="block text-sm font-medium text-slate-800"
              >
                Certificate of Insurance (COI)
              </label>
              <p className="mt-0.5 text-xs text-slate-500">PDF, JPG, or PNG • Max 5 MB</p>
              <input
                ref={coiInputRef}
                type="file"
                id="certificate-of-insurance"
                name="certificate_of_insurance"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={(e) => validateAndSelectFile(e, 'certificate_of_insurance')}
                disabled={isUploading}
                className="mt-3 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-brand-800 hover:file:bg-brand-100"
              />
              {selectedCoi && (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-800">
                  <span className="truncate font-medium">Selected: {selectedCoi.name}</span>
                  <button
                    type="button"
                    onClick={() => clearSelectedFile('certificate_of_insurance')}
                    aria-label="Remove selected Certificate of Insurance"
                    className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>

            <div className="rounded-xl border border-dashed border-slate-300 bg-white p-4">
              <label
                htmlFor="business-registration"
                className="block text-sm font-medium text-slate-800"
              >
                Business Registration or Sole Proprietor Photo ID
              </label>
              <p className="mt-0.5 text-xs text-slate-500">PDF, JPG, or PNG • Max 5 MB</p>
              <input
                ref={businessRegInputRef}
                type="file"
                id="business-registration"
                name="business_registration"
                accept=".pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png"
                onChange={(e) => validateAndSelectFile(e, 'business_registration')}
                disabled={isUploading}
                className="mt-3 block w-full text-xs text-slate-600 file:mr-3 file:rounded-lg file:border-0 file:bg-brand-50 file:px-3 file:py-1.5 file:text-xs file:font-semibold file:text-brand-800 hover:file:bg-brand-100"
              />
              {selectedBusinessReg && (
                <div className="mt-2.5 flex items-center justify-between gap-2 rounded-lg bg-emerald-50 px-2.5 py-1.5 text-xs text-emerald-800">
                  <span className="truncate font-medium">
                    Selected: {selectedBusinessReg.name}
                  </span>
                  <button
                    type="button"
                    onClick={() => clearSelectedFile('business_registration')}
                    aria-label="Remove selected Business Registration"
                    className="rounded p-0.5 text-emerald-700 hover:bg-emerald-100"
                  >
                    <X className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              )}
            </div>
          </div>

          <div className="flex justify-end">
            <Button
              type="submit"
              isLoading={isUploading}
              disabled={isUploading || (!selectedCoi && !selectedBusinessReg)}
              leftIcon={<Upload className="h-4 w-4" />}
            >
              {isUploading ? 'Uploading Documents...' : 'Upload Verification Documents'}
            </Button>
          </div>
        </form>
      </CardContent>
    </Card>
  );
};

export default ProVerification;