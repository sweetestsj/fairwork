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

const DEV_QUICK_ACCOUNTS = [
  { label: 'Admin', username: 'admin', password: 'admin' },
  { label: 'Homeowner 1', username: 'homeowner1', password: 'homeowner1' },
  { label: 'Pro 1 (Verified)', username: 'pro1', password: 'pro1' },
  { label: 'Pro 2 (Pending)', username: 'pro2', password: 'pro2' },
] as const;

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
      navigate(response.user?.role === 'admin' ? '/admin' : '/dashboard');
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

  const showDevQuickFill = import.meta.env.MODE !== 'production' || import.meta.env.VITE_SHOW_DEV_LOGIN !== 'false';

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
              Access your Denton County homeowner projects, DFW Pro dashboard, or Admin console.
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
                label="Email or Username"
                type="text"
                id="email"
                name="email"
                autoComplete="username"
                placeholder="you@example.com or admin / homeowner1 / pro1"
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

            {showDevQuickFill && (
              <div
                className="mt-5 rounded-xl border border-slate-200 bg-slate-50 p-3.5"
                data-testid="dev-quick-login"
              >
                <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">
                  Staging Test Accounts (Quick Fill)
                </p>
                <div className="grid grid-cols-2 gap-2">
                  {DEV_QUICK_ACCOUNTS.map((acct) => (
                    <button
                      key={acct.username}
                      type="button"
                      onClick={() =>
                        setFormData({ email: acct.username, password: acct.password })
                      }
                      className="rounded-lg border border-slate-200 bg-white px-2.5 py-1.5 text-left text-xs font-medium text-slate-700 transition-colors hover:border-brand-600 hover:bg-brand-50 hover:text-brand-900"
                    >
                      <span className="block font-semibold text-slate-900">{acct.label}</span>
                      <span className="text-[11px] text-slate-500">
                        {acct.username} / {acct.password}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            )}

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
