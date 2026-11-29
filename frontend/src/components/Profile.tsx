import axios from 'axios';
import { useEffect, useState } from 'react';
import { userService } from '../services/api';
import type { User } from '../types/api';
import './Profile.css';

const Profile = () => {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);
  const [isEditing, setIsEditing] = useState<boolean>(false);
  const [formData, setFormData] = useState({
    name: '',
    email: ''
  });
  const [updateError, setUpdateError] = useState<string | null>(null);
  const [updateSuccess, setUpdateSuccess] = useState<string | null>(null);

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
        setFormData({
          name: userData.user.name || '',
          email: userData.user.email || ''
        });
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

  const handleInputChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData(prev => ({
      ...prev,
      [name]: value
    }));
    // Clear any previous error when user starts typing
    if (updateError) {
      setUpdateError(null);
    }
  };

  const handleUpdateProfile = async (e: React.FormEvent) => {
    e.preventDefault();

    try {
      const response = await userService.updateProfile(formData);

      // Update local state with the updated user data
      setUser(response.user);
      setUpdateSuccess('Profile updated successfully!');

      // Reset success message after 3 seconds
      setTimeout(() => {
        setUpdateSuccess(null);
      }, 3000);

      setIsEditing(false);
    } catch (err) {
      console.error('Error updating profile:', err);
      if (axios.isAxiosError(err)) {
        if (err.response?.status === 400) {
          setUpdateError(err.response.data.error || 'Invalid input data');
        } else if (err.response?.status === 409) {
          setUpdateError(err.response.data.error || 'Email already in use');
        } else {
          setUpdateError('Failed to update profile. Please try again.');
        }
      } else {
        setUpdateError('Network error. Please try again.');
      }
    }
  };

  const handleCancelEdit = () => {
    if (user) {
      setFormData({
        name: user.name || '',
        email: user.email || ''
      });
    }
    setIsEditing(false);
    setUpdateError(null);
    setUpdateSuccess(null);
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

      {updateSuccess && (
        <div className="success-message">{updateSuccess}</div>
      )}

      {updateError && (
        <div className="error-message">{updateError}</div>
      )}

      {isEditing ? (
        <form onSubmit={handleUpdateProfile} className="profile-form">
          <div className="profile-field">
            <label htmlFor="name">Name:</label>
            <input
              type="text"
              id="name"
              name="name"
              value={formData.name}
              onChange={handleInputChange}
              required
            />
          </div>

          <div className="profile-field">
            <label htmlFor="email">Email:</label>
            <input
              type="email"
              id="email"
              name="email"
              value={formData.email}
              onChange={handleInputChange}
              required
            />
          </div>

          <div className="profile-actions">
            <button type="submit" className="btn btn-primary">Update Profile</button>
            <button type="button" onClick={handleCancelEdit} className="btn btn-secondary">Cancel</button>
          </div>
        </form>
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
          <button
            onClick={() => setIsEditing(true)}
            className="btn btn-edit"
          >
            Edit Profile
          </button>
        </div>
      )}
    </div>
  );
};

export default Profile;
