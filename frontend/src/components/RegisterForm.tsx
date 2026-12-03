import axios from 'axios';
import { ChangeEvent, FormEvent, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ShieldCheck, UserPlus } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { authService } from '../services/api';
import type { ApiErrorResponse, User, UserRole } from '../types/api';
import {
  Alert,
  Button,
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
  Input,
  Select,
} from './ui';

export interface RegisterFormProps {
  onRegister?: (user: User) => void;
}

interface RegisterFormState {
  name: string;
  email: string;
  password: string;
  confirmPassword: string;
  role: 'homeowner' | 'pro';
}

const normalizeRoleParam = (roleParam: string | null): 'homeowner' | 'pro' | null => {
  const normalized = roleParam?.trim().toLowerCase();
  if (normalized === 'pro' || normalized === 'homeowner') {
    return normalized;
  }
  return null;
};

const getInitialRole = (roleParam: string | null): 'homeowner' | 'pro' => {
  return normalizeRoleParam(roleParam) ?? 'homeowner';
};

const RegisterForm = ({ onRegister }: RegisterFormProps = {}) => {
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const { login } = useAuth();
  const roleParam = searchParams.get('role');

  const [formData, setFormData] = useState<RegisterFormState>({
    name: '',
    email: '',
    password: '',
    confirmPassword: '',
    role: getInitialRole(roleParam),
  });
  const [error, setError] = useState<string>('');
  const [loading, setLoading] = useState<boolean>(false);

  useEffect(() => {
    const normalizedRole = normalizeRoleParam(roleParam);
    if (normalizedRole) {
      setFormData((prev) => ({ ...prev, role: normalizedRole }));
    }
  }, [roleParam]);

  const handleChange = (e: ChangeEvent<HTMLInputElement | HTMLSelectElement>) => {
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

    if (formData.password !== formData.confirmPassword) {
      setError('Passwords do not match');
      setLoading(false);
      return;
    }

    try {
      const response = await authService.register({
        name: formData.name,
        email: formData.email,
        password: formData.password,
        role: formData.role as UserRole,
      });
      login(response.token, response.user);
      onRegister?.(response.user);
      navigate('/dashboard');
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err) && err.response?.data) {
        setError(
          err.response.data.message ||
            err.response.data.error ||
            'Registration failed. Please try again.'
        );
      } else if (err instanceof Error && err.message) {
        setError(err.message);
      } else {
        setError('An unknown error occurred during registration');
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
            <CardTitle className="text-2xl">Create your FairWork account</CardTitle>
            <CardDescription>
              {formData.role === 'pro'
                ? 'Join DFW Pros — bid free with $0 lead fees once your COI is verified.'
                : 'Post Denton County home service jobs free and compare verified local quotes.'}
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
                label="Full Name"
                type="text"
                id="name"
                name="name"
                autoComplete="name"
                placeholder="Jordan Miller"
                value={formData.name}
                onChange={handleChange}
                required
              />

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

              <Select
                label="Account Type"
                id="role"
                name="role"
                value={formData.role}
                onChange={handleChange}
                hint={
                  formData.role === 'pro'
                    ? 'You can upload your Certificate of Insurance and business info right after sign-up.'
                    : 'Free to post jobs and compare transparent local bids.'
                }
                options={[
                  { value: 'homeowner', label: 'Homeowner — Post jobs & hire local pros' },
                  { value: 'pro', label: 'Service Pro — Bid free ($0 lead fees)' },
                ]}
              />

              <Input
                label="Password"
                type="password"
                id="password"
                name="password"
                autoComplete="new-password"
                placeholder="At least 8 characters"
                value={formData.password}
                onChange={handleChange}
                required
              />

              <Input
                label="Confirm Password"
                type="password"
                id="confirmPassword"
                name="confirmPassword"
                autoComplete="new-password"
                placeholder="Re-enter your password"
                value={formData.confirmPassword}
                onChange={handleChange}
                required
              />

              <Button
                type="submit"
                fullWidth
                size="lg"
                isLoading={loading}
                leftIcon={<UserPlus className="h-4 w-4" />}
              >
                {loading ? 'Creating Account...' : 'Register'}
              </Button>
            </form>

            <p className="mt-6 text-center text-sm text-slate-600">
              Already have an account?{' '}
              <Link to="/login" className="font-semibold text-brand-800 hover:text-brand-950">
                Log in
              </Link>
            </p>
          </CardContent>
        </Card>
      </div>
    </div>
  );
};

export default RegisterForm;
