import axios from 'axios';
import { FormEvent, useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { Building2, CheckCircle2, KeyRound, Save, ShieldCheck, User as UserIcon } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { proService, userService } from '../services/api';
import type { ApiErrorResponse, ProProfile, User, VerificationStatus } from '../types/api';
import ProVerification from './ProVerification';
import {
  Alert,
  Badge,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  SkeletonCard,
  StarRating,
  Textarea,
} from './ui';

const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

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

const isUnauthorizedError = (err: unknown): boolean => {
  if (axios.isAxiosError(err)) {
    return err.response?.status === 401;
  }
  if (typeof err === 'object' && err !== null && 'response' in err) {
    const response = (err as { response?: { status?: number } }).response;
    return response?.status === 401;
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

const formatRoleLabel = (role: User['role']): string => {
  if (role === 'pro') return 'Service Pro';
  if (role === 'admin') return 'Administrator';
  return 'Homeowner';
};

const Profile = () => {
  const { updateSession, logout } = useAuth();

  const [profile, setProfile] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Account form state (/api/auth/profile)
  const [accountName, setAccountName] = useState<string>('');
  const [accountEmail, setAccountEmail] = useState<string>('');
  const [accountPhone, setAccountPhone] = useState<string>('');
  const [isSavingAccount, setIsSavingAccount] = useState<boolean>(false);
  const [accountError, setAccountError] = useState<string | null>(null);
  const [accountSuccess, setAccountSuccess] = useState<string | null>(null);

  // Change password state (/api/auth/password)
  const [currentPassword, setCurrentPassword] = useState<string>('');
  const [newPassword, setNewPassword] = useState<string>('');
  const [confirmNewPassword, setConfirmNewPassword] = useState<string>('');
  const [isSavingPassword, setIsSavingPassword] = useState<boolean>(false);
  const [passwordError, setPasswordError] = useState<string | null>(null);
  const [passwordSuccess, setPasswordSuccess] = useState<string | null>(null);

  // Pro Business Profile state (/api/pros/me)
  const [proProfile, setProProfile] = useState<ProProfile | null>(null);
  const [proLoading, setProLoading] = useState<boolean>(false);
  const [proLoadError, setProLoadError] = useState<string | null>(null);
  const [businessName, setBusinessName] = useState<string>('');
  const [licenseNumber, setLicenseNumber] = useState<string>('');
  const [serviceArea, setServiceArea] = useState<string>('');
  const [bio, setBio] = useState<string>('');
  const [isSavingPro, setIsSavingPro] = useState<boolean>(false);
  const [proSaveError, setProSaveError] = useState<string | null>(null);
  const [proSaveSuccess, setProSaveSuccess] = useState<string | null>(null);

  useEffect(() => {
    let active = true;

    const loadAll = async () => {
      const token = localStorage.getItem('token');
      if (!token) {
        if (active) {
          setLoadError('Please log in to view and manage your profile.');
          setLoading(false);
        }
        return;
      }

      setLoading(true);
      setLoadError(null);

      try {
        const userResponse = await userService.getProfile();
        if (!active) return;

        const fetchedUser = userResponse?.user;
        if (!fetchedUser) {
          setLoadError('Unable to load your account profile.');
          setLoading(false);
          return;
        }

        setProfile(fetchedUser);
        setAccountName(fetchedUser.name || '');
        setAccountEmail(fetchedUser.email || '');
        setAccountPhone(fetchedUser.phone || '');
        setLoading(false);

        if (fetchedUser.role === 'pro') {
          setProLoading(true);
          setProLoadError(null);
          try {
            const proResponse = await proService.getMyProfile();
            if (!active) return;
            const fetchedPro = proResponse?.profile ?? null;
            setProProfile(fetchedPro);
            setBusinessName(fetchedPro?.business_name || '');
            setLicenseNumber(fetchedPro?.license_number || '');
            setServiceArea(fetchedPro?.service_area || '');
            setBio(fetchedPro?.bio || '');
          } catch (proErr) {
            if (!active) return;
            if (isNotFoundError(proErr)) {
              // New Pro without a pros row yet — gracefully render empty editable form with NO error banner
              setProProfile(null);
              setBusinessName('');
              setLicenseNumber('');
              setServiceArea('');
              setBio('');
            } else {
              setProLoadError(
                extractApiError(proErr, 'Unable to load your Pro business profile.')
              );
            }
          } finally {
            if (active) {
              setProLoading(false);
            }
          }
        }
      } catch (err) {
        if (!active) return;
        if (isUnauthorizedError(err)) {
          logout();
          setLoadError('Your session has expired. Please log in again.');
        } else {
          setLoadError(extractApiError(err, 'Failed to fetch profile information.'));
        }
        setLoading(false);
      }
    };

    loadAll();

    return () => {
      active = false;
    };
  }, [logout]);

  const handleAccountSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    if (!profile) return;

    setAccountError(null);
    setAccountSuccess(null);

    const trimmedName = accountName.trim();
    const trimmedEmail = accountEmail.trim();
    const trimmedPhone = accountPhone.trim();

    if (!trimmedName) {
      setAccountError('Full name is required.');
      return;
    }

    if (!trimmedEmail) {
      setAccountError('Email address is required.');
      return;
    }

    if (!EMAIL_PATTERN.test(trimmedEmail)) {
      setAccountError('Please enter a valid email address.');
      return;
    }

    setIsSavingAccount(true);
    try {
      const payload =
        trimmedPhone.length > 0 || profile.phone
          ? { name: trimmedName, email: trimmedEmail, phone: trimmedPhone }
          : { name: trimmedName, email: trimmedEmail };

      const response = await userService.updateProfile(payload);

      const updatedUser = response.user;
      if (response.token) {
        localStorage.setItem('token', response.token);
      }
      updateSession(updatedUser, response.token);
      setProfile(updatedUser);
      setAccountName(updatedUser.name || '');
      setAccountEmail(updatedUser.email || '');
      setAccountPhone(updatedUser.phone || '');
      setAccountSuccess('Account details updated successfully.');
    } catch (err) {
      setAccountError(extractApiError(err, 'Failed to update account details.'));
    } finally {
      setIsSavingAccount(false);
    }
  };

  const handlePasswordSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setPasswordError(null);
    setPasswordSuccess(null);

    if (!currentPassword) {
      setPasswordError('Please enter your current password.');
      return;
    }
    if (newPassword.length < 6) {
      setPasswordError('New password must be at least 6 characters long.');
      return;
    }
    if (newPassword !== confirmNewPassword) {
      setPasswordError('New passwords do not match.');
      return;
    }

    setIsSavingPassword(true);
    try {
      await userService.changePassword({
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmNewPassword('');
      setPasswordSuccess('Password updated successfully.');
    } catch (err) {
      setPasswordError(extractApiError(err, 'Failed to update password.'));
    } finally {
      setIsSavingPassword(false);
    }
  };

  const handleProProfileSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setProSaveError(null);
    setProSaveSuccess(null);

    const trimmedBusiness = businessName.trim();
    const trimmedLicense = licenseNumber.trim();
    const trimmedArea = serviceArea.trim();
    const trimmedBio = bio.trim();

    if (!trimmedBusiness) {
      setProSaveError('Business name is required for Service Pros.');
      return;
    }

    setIsSavingPro(true);
    try {
      const payload: {
        business_name: string;
        license_number?: string;
        service_area?: string;
        bio?: string;
      } = { business_name: trimmedBusiness };

      if (trimmedLicense.length > 0 || proProfile?.license_number) {
        payload.license_number = trimmedLicense;
      }
      if (trimmedArea.length > 0 || proProfile?.service_area) {
        payload.service_area = trimmedArea;
      }
      if (trimmedBio.length > 0 || proProfile?.bio) {
        payload.bio = trimmedBio;
      }

      const response = await proService.updateMyProfile(payload);
      const savedPro = response?.profile ?? null;
      setProProfile(savedPro);
      setBusinessName(savedPro?.business_name || trimmedBusiness);
      setLicenseNumber(savedPro?.license_number || '');
      setServiceArea(savedPro?.service_area || '');
      setBio(savedPro?.bio || '');
      setProSaveSuccess('Business profile saved successfully.');
    } catch (err) {
      setProSaveError(extractApiError(err, 'Failed to save business profile.'));
    } finally {
      setIsSavingPro(false);
    }
  };

  const handleVerificationUpdated = useCallback((status: VerificationStatus) => {
    setProProfile((prev) =>
      prev
        ? {
            ...prev,
            verified: status.verified,
            certificate_of_insurance: status.certificate_of_insurance,
            business_registration: status.business_registration,
          }
        : prev
    );
  }, []);

  if (loading) {
    return (
      <div className="fw-container py-8 sm:py-12">
        <div className="mx-auto max-w-4xl space-y-4" aria-busy="true">
          <p className="text-sm font-medium text-slate-500">Loading profile...</p>
          <SkeletonCard />
          <SkeletonCard />
        </div>
      </div>
    );
  }

  if (loadError || !profile) {
    return (
      <div className="fw-container py-10">
        <div className="mx-auto max-w-xl space-y-4">
          <Alert variant="error" title="Profile Unavailable">
            {loadError || 'No user profile data available.'}
          </Alert>
          <Link
            to="/login"
            className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white hover:bg-brand-800"
          >
            Go to Log In
          </Link>
        </div>
      </div>
    );
  }

  const isPro = profile.role === 'pro';

  return (
    <div className="fw-container py-8 sm:py-12">
      <div className="mx-auto max-w-4xl space-y-6">
        {/* Profile Header Summary */}
        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
          <div>
            <div className="flex flex-wrap items-center gap-2.5">
              <h1 className="font-display text-3xl font-bold text-slate-900">{profile.name}</h1>
              <Badge variant={isPro ? 'info' : 'default'}>{formatRoleLabel(profile.role)}</Badge>
              {isPro && proProfile?.verified && (
                <Badge variant="verified" icon={<ShieldCheck className="h-3.5 w-3.5" />}>
                  Verified Pro
                </Badge>
              )}
            </div>
            <p className="mt-1 text-sm text-slate-600">{profile.email}</p>
          </div>

          <Link
            to="/dashboard"
            className="inline-flex h-10 shrink-0 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
          >
            Back to Dashboard
          </Link>
        </div>

        {/* Account Details Card (All Authenticated Users) */}
        <Card>
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-xl">
              <UserIcon className="h-5 w-5 text-brand-700" aria-hidden="true" />
              <span>Account Details</span>
            </CardTitle>
            <CardDescription>
              Update your name and contact email used across FairWork Denton County.
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-2">
            <form noValidate onSubmit={handleAccountSubmit} className="space-y-4">
              {accountError && (
                <Alert variant="error" onDismiss={() => setAccountError(null)}>
                  {accountError}
                </Alert>
              )}

              {accountSuccess && (
                <Alert variant="success" onDismiss={() => setAccountSuccess(null)}>
                  {accountSuccess}
                </Alert>
              )}

              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                <Input
                  label="Full Name"
                  id="account-name"
                  name="name"
                  type="text"
                  value={accountName}
                  onChange={(e) => setAccountName(e.target.value)}
                  required
                />

                <Input
                  label="Email Address"
                  id="account-email"
                  name="email"
                  type="email"
                  value={accountEmail}
                  onChange={(e) => setAccountEmail(e.target.value)}
                  required
                />

                <Input
                  label="Phone Number (Optional)"
                  id="account-phone"
                  name="phone"
                  type="tel"
                  placeholder="e.g., 940-555-0199"
                  value={accountPhone}
                  onChange={(e) => setAccountPhone(e.target.value)}
                />
              </div>

              <div className="flex justify-end pt-1">
                <Button
                  type="submit"
                  isLoading={isSavingAccount}
                  leftIcon={<Save className="h-4 w-4" />}
                >
                  {isSavingAccount ? 'Saving...' : 'Save Account Details'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Change Password Card */}
        <Card data-testid="change-password-card">
          <CardHeader>
            <CardTitle className="flex items-center gap-2 text-xl">
              <KeyRound className="h-5 w-5 text-brand-700" aria-hidden="true" />
              <span>Change Password</span>
            </CardTitle>
            <CardDescription>
              Update your FairWork password anytime for account security.
            </CardDescription>
          </CardHeader>
          <CardContent className="pt-2">
            <form noValidate onSubmit={handlePasswordSubmit} className="space-y-4">
              {passwordError && (
                <Alert variant="error" onDismiss={() => setPasswordError(null)}>
                  {passwordError}
                </Alert>
              )}
              {passwordSuccess && (
                <Alert variant="success" onDismiss={() => setPasswordSuccess(null)}>
                  {passwordSuccess}
                </Alert>
              )}
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-3">
                <Input
                  label="Current Password"
                  id="current-password"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                />
                <Input
                  label="New Password"
                  id="new-password"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                />
                <Input
                  label="Confirm New Password"
                  id="confirm-new-password"
                  type="password"
                  autoComplete="new-password"
                  value={confirmNewPassword}
                  onChange={(e) => setConfirmNewPassword(e.target.value)}
                />
              </div>
              <div className="flex justify-end pt-1">
                <Button type="submit" variant="outline" isLoading={isSavingPassword}>
                  {isSavingPassword ? 'Updating Password...' : 'Update Password'}
                </Button>
              </div>
            </form>
          </CardContent>
        </Card>

        {/* Pro Business Profile Section (Pros Only) */}
        {isPro && (
          <>
            <Card>
              <CardHeader>
                <CardTitle className="flex items-center gap-2 text-xl">
                  <Building2 className="h-5 w-5 text-brand-700" aria-hidden="true" />
                  <span>Pro Business Profile</span>
                </CardTitle>
                <CardDescription>
                  Displayed to Denton County homeowners when you submit quotes and in the
                  merit-ranked Pro directory.
                </CardDescription>
              </CardHeader>

              <CardContent className="space-y-5 pt-2">
                {proLoading ? (
                  <SkeletonCard />
                ) : (
                  <>
                    {proLoadError && <Alert variant="error">{proLoadError}</Alert>}

                    {/* Read-only Merit Summary when Pro profile exists */}
                    {proProfile && (
                      <div className="grid grid-cols-1 gap-3 rounded-xl border border-slate-200 bg-slate-50/70 p-4 sm:grid-cols-3">
                        <div>
                          <p className="text-xs font-medium text-slate-500">Verification</p>
                          <div className="mt-1.5">
                            <Badge variant={proProfile.verified ? 'verified' : 'neutral'}>
                              {proProfile.verified ? 'Verified' : 'Not Yet Verified'}
                            </Badge>
                          </div>
                        </div>

                        <div>
                          <p className="text-xs font-medium text-slate-500">Merit Rating</p>
                          <div className="mt-1.5">
                            <StarRating value={Number(proProfile.rating ?? 0)} showValue size="sm" />
                          </div>
                        </div>

                        <div>
                          <p className="text-xs font-medium text-slate-500">Completed Jobs</p>
                          <p className="mt-1 inline-flex items-center gap-1.5 font-display text-lg font-bold text-slate-900">
                            <CheckCircle2 className="h-4 w-4 text-trust-600" aria-hidden="true" />
                            <span>{Number(proProfile.completed_jobs ?? 0)}</span>
                          </p>
                        </div>
                      </div>
                    )}

                    <form noValidate onSubmit={handleProProfileSubmit} className="space-y-4">
                      {proSaveError && (
                        <Alert variant="error" onDismiss={() => setProSaveError(null)}>
                          {proSaveError}
                        </Alert>
                      )}

                      {proSaveSuccess && (
                        <Alert variant="success" onDismiss={() => setProSaveSuccess(null)}>
                          {proSaveSuccess}
                        </Alert>
                      )}

                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        <Input
                          label="Business Name"
                          id="pro-business-name"
                          name="business_name"
                          type="text"
                          placeholder="e.g., Lone Star Exterior Wash LLC"
                          value={businessName}
                          onChange={(e) => setBusinessName(e.target.value)}
                          required
                        />

                        <Input
                          label="License Number (Optional)"
                          id="pro-license-number"
                          name="license_number"
                          type="text"
                          placeholder="Leave blank if not required for your trade"
                          value={licenseNumber}
                          onChange={(e) => setLicenseNumber(e.target.value)}
                          hint="Texas sole proprietors for non-licensed trades like pressure washing or window cleaning can leave this blank."
                        />

                        <Input
                          label="Service Area (Optional)"
                          id="pro-service-area"
                          name="service_area"
                          type="text"
                          placeholder="e.g., Denton, Lewisville, Flower Mound"
                          value={serviceArea}
                          onChange={(e) => setServiceArea(e.target.value)}
                        />
                      </div>

                      <Textarea
                        label="About Your Business (Optional)"
                        id="pro-bio"
                        name="bio"
                        rows={3}
                        placeholder="Share your experience, equipment, and specialties..."
                        value={bio}
                        onChange={(e) => setBio(e.target.value)}
                      />

                      <div className="flex justify-end pt-1">
                        <Button
                          type="submit"
                          isLoading={isSavingPro}
                          leftIcon={<Save className="h-4 w-4" />}
                        >
                          {isSavingPro ? 'Saving Business Profile...' : 'Save Business Profile'}
                        </Button>
                      </div>
                    </form>
                  </>
                )}
              </CardContent>
            </Card>

            {/* Embedded ProVerification Section */}
            <ProVerification
              userRole={profile.role}
              onVerificationUpdated={handleVerificationUpdated}
            />
          </>
        )}
      </div>
    </div>
  );
};

export default Profile;