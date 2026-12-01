import { render, screen } from '@testing-library/react';
import Profile from '../components/Profile';
import { vi } from 'vitest';

// Mock the userService properly at the top level
vi.mock('../services/api', async () => {
  const actual = await vi.importActual('../services/api');
  return {
    ...actual,
    userService: {
      getProfile: vi.fn(),
      updateProfile: vi.fn()
    }
  };
});

describe('Profile Component', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    localStorage.setItem('token', 'mock-token');
  });

  test('renders loading state initially', () => {
    render(<Profile />);
    expect(screen.getByText('Loading profile...')).toBeInTheDocument();
  });
});