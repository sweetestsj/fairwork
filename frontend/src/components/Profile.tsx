import axios from 'axios';
import { useEffect, useState } from 'react';
import { userService } from '../services/api';
import type { User, UpdateProfilePayload } from '../types/api';
import './Profile.css';

// Define a more specific interface for pro users to avoid 'as any' casts
interface ProUser extends User {
  business_name?: string;
  license_number?: string;
  availability?: string;
}

const Profile = () => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [editData, setEditData] = useState<UpdateProfilePayload>({
    name: '',
    email: '',
    business_name: '',
    license_number: '',
    availability: ''
  });
  const [saveError, setSaveError] = useState<string | null>(null);

  useEffect(() => {
    const fetchUserProfile = async () => {
      try {
        const token = localStorage.getItem('token');
        if (!token) {
          setError('No authentication token found');
          setLoading(false);
          return;
        }

        const userData = await userService.getProfile();
        setUser(userData.user);

        // Type guard to ensure we have a proper user object
        if (userData.user && typeof userData.user === 'object') {
          setEditData({
            name: userData.user.name || '',
            email: userData.user.email || '',
            business_name: userData.user.role === 'pro' ? (userData.user as ProUser).business_name || '' : '',
            license_number: userData.user.role === 'pro' ? (userData.user as ProUser).license_number || '' : '',
            availability: userData.user.role === 'pro' ? (userData.user as ProUser).availability || '' : ''
          });
        }
      } catch (err) {
        console.error('Error fetching profile:', err);
        if (axios.isAxiosError(err) && err.response?.status === 401) {
          localStorage.removeItem('token');
          window.location.href = '/login';
        } else {
          setError('Failed to fetch profile information');
        }
      } finally {
        setLoading(false);
      }
    };

    fetchUserProfile();
  }, []);

  const handleEdit = () => {
    setIsEditing(true);
  };

  const handleCancel = () => {
    setIsEditing(false);
    if (user) {
      setEditData({
        name: user.name || '',
        email: user.email || '',
        business_name: user.role === 'pro' ? (user as ProUser).business_name || '' : '',
        license_number: user.role === 'pro' ? (user as ProUser).license_number || '' : '',
        availability: user.role === 'pro' ? (user as ProUser).availability || '' : ''
      });
    }
  };

  const handleSave = async () => {
    if (!user) return;

    try {
      // Basic validation
      if (!editData.name?.trim()) {
        setSaveError('Name is required');
        return;
      }

      if (!editData.email?.trim()) {
        setSaveError('Email is required');
        return;
      }

      const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
      if (!emailRegex.test(editData.email)) {
        setSaveError('Invalid email format');
        return;
      }

      // Pro-specific validation
      if (user.role === 'pro') {
        if (!editData.business_name?.trim()) {
          setSaveError('Business name is required for pros');
          return;
        }

        if (!editData.license_number?.trim()) {
          setSaveError('License number is required for pros');
          return;
        }
      }

      // Prepare payload for update
      const payload: UpdateProfilePayload = {
        name: editData.name,
        email: editData.email
      };

      // Add pro-specific fields if user is a pro
      if (user.role === 'pro') {
        payload.business_name = editData.business_name;
        payload.license_number = editData.license_number;
        payload.availability = editData.availability;
      }

      const response = await userService.updateProfile(payload);

      // Update local state with new data
      setUser(response.user);
      setIsEditing(false);
      setSaveError(null);
    } catch (err) {
      console.error('Error updating profile:', err);
      if (axios.isAxiosError(err)) {
        setSaveError(err.response?.data?.error || 'Failed to update profile');
      } else {
        setSaveError('Failed to update profile');
      }
    }
  };

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => {
    const { name, value } = e.target;
    setEditData(prev => ({
      ...prev,
      [name]: value
    }));
  };

  if (loading) {
    return <div className="profile loading">Loading profile...</div>;
  }

  if (error) {
    return <div className="profile error">{error}</div>;
  }

  if (!user) {
    return <div className="profile">No user data available</div>;
  }

  return (
    <div className="profile">
      <h1>User Profile</h1>

      {isEditing ? (
        <div className="profile-edit">
          <div className="profile-field">
            <label>Name:</label>
            <input
              type="text"
              name="name"
              value={editData.name}
              onChange={handleInputChange}
            />
          </div>

          <div className="profile-field">
            <label>Email:</label>
            <input
              type="email"
              name="email"
              value={editData.email}
              onChange={handleInputChange}
            />
          </div>

          {user.role === 'pro' && (
            <>
              <div className="profile-field">
                <label>Business Name:</label>
                <input
                  type="text"
                  name="business_name"
                  value={editData.business_name}
                  onChange={handleInputChange}
                />
              </div>

              <div className="profile-field">
                <label>License Number:</label>
                <input
                  type="text"
                  name="license_number"
                  value={editData.license_number}
                  onChange={handleInputChange}
                />
              </div>

              <div className="profile-field">
                <label>Availability:</label>
                <textarea
                  name="availability"
                  value={editData.availability}
                  onChange={handleInputChange}
                  rows={3}
                />
              </div>
            </>
          )}

          {saveError && <div className="profile-error">{saveError}</div>}

          <div className="profile-actions">
            <button onClick={handleSave} className="btn btn-primary">Save</button>
            <button onClick={handleCancel} className="btn btn-secondary">Cancel</button>
          </div>
        </div>
      ) : (
        <div className="profile-info">
          <div className="profile-field">
            <label>Name:</label>
            <span>{user.name || 'N/A'}</span>
          </div>
          <div className="profile-field">
            <label>Email:</label>
            <span>{user.email || 'N/A'}</span>
          </div>
          <div className="profile-field">
            <label>Role:</label>
            <span>{user.role || 'User'}</span>
          </div>

          {user.role === 'pro' && (
            <>
              <div className="profile-field">
                <label>Business Name:</label>
                <span>{(user as ProUser).business_name || 'N/A'}</span>
              </div>
              <div className="profile-field">
                <label>License Number:</label>
                <span>{(user as ProUser).license_number || 'N/A'}</span>
              </div>
              <div className="profile-field">
                <label>Availability:</label>
                <span>{(user as ProUser).availability || 'N/A'}</span>
              </div>
            </>
          )}

          <div className="profile-actions">
            <button onClick={handleEdit} className="btn btn-primary">Edit Profile</button>
          </div>
        </div>
      )}
    </div>
  );
};

export default Profile;
