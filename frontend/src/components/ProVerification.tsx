import { useEffect, useState } from 'react';
import { userService } from '../services/api';
import type { User } from '../types/api';

interface VerificationStatus {
  certificate_of_insurance: string | null;
  business_registration: string | null;
  verified: boolean;
}

const ProVerification = () => {
  const [user, setUser] = useState<User | null>(null);
  const [verificationStatus, setVerificationStatus] = useState<VerificationStatus | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isUploading, setIsUploading] = useState<boolean>(false);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [successMessage, setSuccessMessage] = useState<string | null>(null);

  useEffect(() => {
    const fetchProfileAndVerificationStatus = async () => {
      try {
        const profileResponse = await userService.getProfile();
        setUser(profileResponse.user);

        if (profileResponse.user.role === 'pro') {
          // Fetch verification status for pros
          const response = await userService.getVerificationStatus();
          setVerificationStatus(response.profile);
        }
      } catch (err) {
        console.error('Error fetching profile or verification status:', err);
        setError('Failed to load verification information');
      } finally {
        setLoading(false);
      }
    };

    fetchProfileAndVerificationStatus();
  }, []);

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>, fileType: 'certificate_of_insurance' | 'business_registration') => {
    if (!user || user.role !== 'pro') return;

    const files = e.target.files;
    if (!files || files.length === 0) return;

    // Validate file types and size (more robust validation)
    const file = files[0];

    // Check for valid MIME types to avoid spoofing
    const validMimeTypes = [
      'application/pdf',
      'image/jpeg',
      'image/png'
    ];

    if (!validMimeTypes.includes(file.type)) {
      setUploadError('Only PDF, JPG, and PNG files are allowed');
      return;
    }

    if (file.size > 5 * 1024 * 1024) { // 5MB limit
      setUploadError('File size must be less than 5MB');
      return;
    }

    setIsUploading(true);
    setUploadError(null);
    setSuccessMessage(null);

    try {
      const formData = new FormData();

      // Add file to form data with correct field name - this matches backend expectations
      formData.append(fileType, file);

      await userService.uploadCredentials(formData);

      // Refresh verification status after successful upload
      const response = await userService.getVerificationStatus();
      setVerificationStatus(response.profile);
      setSuccessMessage('Credentials uploaded successfully. Awaiting verification.');
    } catch (err: any) {
      console.error('Error uploading credentials:', err);
      // Better error handling for different types of errors
      if (err.response?.data?.message) {
        setUploadError(err.response.data.message);
      } else {
        setUploadError('Failed to upload credentials');
      }
    } finally {
      setIsUploading(false);
    }
  };

  if (loading) {
    return <div className="pro-verification loading">Loading verification status...</div>;
  }

  if (error) {
    return <div className="pro-verification error">{error}</div>;
  }

  if (!user) {
    return <div className="pro-verification">No user data available</div>;
  }

  // Only show verification panel for pros
  if (user.role !== 'pro') {
    return null;
  }

  const isVerified = verificationStatus?.verified || false;

  return (
    <div className="pro-verification">
      <h2>Verification Status</h2>

      <div className="verification-badge">
        <span className={`badge ${isVerified ? 'verified' : 'unverified'}`}>
          {isVerified ? 'Verified' : 'Not Verified'}
        </span>
      </div>

      {!isVerified && (
        <div className="verification-upload">
          <h3>Upload Credentials</h3>
          <p>Please upload your Certificate of Insurance and Business Registration to verify your account.</p>

          {uploadError && <div className="error-message">{uploadError}</div>}
          {successMessage && <div className="success-message">{successMessage}</div>}

          <div className="file-upload">
            <label htmlFor="certificate-of-insurance">Certificate of Insurance (PDF, JPG, PNG - Max 5MB)</label>
            <input
              type="file"
              id="certificate-of-insurance"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => handleFileUpload(e, 'certificate_of_insurance')}
              disabled={isUploading}
            />

            <label htmlFor="business-registration">Business Registration (PDF, JPG, PNG - Max 5MB)</label>
            <input
              type="file"
              id="business-registration"
              accept=".pdf,.jpg,.jpeg,.png"
              onChange={(e) => handleFileUpload(e, 'business_registration')}
              disabled={isUploading}
            />
          </div>
        </div>
      )}

      {isVerified && (
        <div className="verification-info">
          <h3>Verification Status</h3>
          <p>Your account has been successfully verified. You can now provide services on FairWork.</p>
        </div>
      )}
    </div>
  );
};

export default ProVerification;