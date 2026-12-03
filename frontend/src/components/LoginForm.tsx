import axios from 'axios';
import { ChangeEvent, FormEvent, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { LogIn, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/api';
import type { ApiErrorResponse, LoginCredentials, User } from '../types/api';
import { Alert, Button, Card, CardContent, CardDescription, CardHeader, CardTitle, Input } from './ui';

export interface LoginFormProps {
  onLogin?: (user: User) => void;
}

const LoginForm = ({ onLogin }: LoginFormProps = {}) => {
  const navigate = useNavigate();
  const { login } = useAuth();
  const [formData, setFormData] = useState<LoginCredentials>({
    email: '',
    password: '',
  });
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  const handleChange = (e: ChangeEvent<HTMLInputElement>) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setLoading(true);
    setError('');

    try {
      const response = await authService.login(formData);
      login(response.token, response.user);
      onLogin?.(response.user);
      navigate('/dashboard');
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err) && err.response?.data) {
        setError(
          err.response.data.message || err.response.data.error || 'Invalid email or password'
        );
      } else if (err instanceof Error && err.message) {
        setError(err.message);
      } else {
        setError('An unknown error occurred during login');
      }
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="fw-container flex min-h-[calc(100vh-10rem)] items-center justify-center py-12">
      <div className="w-full max-w-md">
        <Card>
          <CardHeader className="text-center">
            <div className="mx-auto mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-900 text-white shadow-sm">
              <ShieldCheck className="h-6 w-6 text-trust-400" aria-hidden="true" />
            </div>
            <CardTitle className="text-2xl">Log in to FairWork</CardTitle>
            <CardDescription>
              Access your Denton County homeowner projects or DFW Pro dashboard.
            </CardDescription>
          </CardHeader>

          <CardContent className="pt-2">
            {error && (
              <Alert variant="error" className="mb-5">
                {error}
              </Alert>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <Input
                label="Email"
                type="email"
                id="email"
                name="email"
                autoComplete="email"
                placeholder="you@example.com"
                value={formData.email}
                onChange={handleChange}
                required
              />

              <Input
                label="Password"
                type="password"
                id="password"
                name="password"
                autoComplete="current-password"
                placeholder="Enter your password"
                value={formData.password}
                onChange={handleChange}
                required
              />

              <Button
                type="submit"
                fullWidth
                size="lg"
                isLoading={loading}
                leftIcon={<LogIn className="h-4 w-4" />}
              >
                {loading ? 'Logging in...' : 'Log In'}
              </Button>
            </form>

            <p className="mt-6 text-center text-sm text-slate-600">
              New to FairWork?{' '}
              <Link to="/register" className="font-semibold text-brand-800 hover:text-brand-950">
                Create a free account
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default LoginForm;
