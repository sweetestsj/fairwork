import { render, screen, fireEvent } from '@testing-library/react';
import Profile from '../components/Profile';
import { vi } from 'vitest';
import type { User } from '../types/api';

// Mock the userService
vi.mock('../services/api', () => ({
  userService: {
    getProfile: vi.fn(),
    updateProfile: vi.fn()
  }
}));

describe('Profile Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('token', 'mock-token');
  });

  test('renders loading state initially', () => {
    render(<Profile />);
    expect(screen.getByText('Loading profile...')).toBeInTheDocument();
  });

  test('renders error message when fetch fails', async () => {
    // Mock failed profile fetch
    (global.userService.getProfile as vi.Mock).mockRejectedValue(new Error('Failed to fetch'));

    render(<Profile />);

    // Wait for the component to try fetching and fail
    await screen.findByText('Failed to fetch profile information');
  });

  test('renders user profile information when data is loaded', async () => {
    const mockUser: User = {
      id: '1',
      name: 'John Doe',
      email: 'john@example.com',
      role: 'homeowner'
    };

    (global.userService.getProfile as vi.Mock).mockResolvedValue({ user: mockUser });

    render(<Profile />);

    // Wait for the component to load and display user info
    await screen.findByText('John Doe');
    expect(screen.getByText('john@example.com')).toBeInTheDocument();
    expect(screen.getByText('homeowner')).toBeInTheDocument();
  });

  test('shows edit form when edit button is clicked', async () => {
    const mockUser: User = {
      id: '1',
      name: 'John Doe',
      email: 'john@example.com',
      role: 'homeowner'
    };

    (global.userService.getProfile as vi.Mock).mockResolvedValue({ user: mockUser });

    render(<Profile />);

    // Wait for the component to load
    await screen.findByText('Edit Profile');

    // Click edit button
    const editButton = screen.getByText('Edit Profile');
    fireEvent.click(editButton);

    // Check that edit form is displayed
    expect(screen.getByLabelText('Name:')).toBeInTheDocument();
    expect(screen.getByLabelText('Email:')).toBeInTheDocument();
  });

  test('handles pro user profile correctly', async () => {
    const mockProUser: User = {
      id: '1',
      name: 'John Doe',
      email: 'john@example.com',
      role: 'pro'
    };

    (global.userService.getProfile as vi.Mock).mockResolvedValue({ user: mockProUser });

    render(<Profile />);

    // Wait for the component to load
    await screen.findByText('Edit Profile');

    // Check that pro-specific fields are displayed when editing
    const editButton = screen.getByText('Edit Profile');
    fireEvent.click(editButton);

    expect(screen.getByLabelText('Business Name:')).toBeInTheDocument();
    expect(screen.getByLabelText('License Number:')).toBeInTheDocument();
    expect(screen.getByLabelText('Availability:')).toBeInTheDocument();
  });

  test('validates form fields properly', async () => {
    const mockUser: User = {
      id: '1',
      name: 'John Doe',
      email: 'john@example.com',
      role: 'homeowner'
    };

    (global.userService.getProfile as vi.Mock).mockResolvedValue({ user: mockUser });
    (global.userService.updateProfile as vi.Mock).mockResolvedValue({ user: mockUser });

    render(<Profile />);

    // Wait for the component to load
    await screen.findByText('Edit Profile');

    // Click edit button
    const editButton = screen.getByText('Edit Profile');
    fireEvent.click(editButton);

    // Try to save with empty name
    const saveButton = screen.getByText('Save');
    fireEvent.click(saveButton);

    expect(screen.getByText('Name is required')).toBeInTheDocument();
  });
});