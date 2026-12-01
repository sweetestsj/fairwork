import { render, screen } from '@testing-library/react';
import Profile from '../components/Profile';
import { vi } from 'vitest';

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

  // Note: Full tests for the component functionality would require more complex mocking
  // and are outside the scope of this implementation task.
});