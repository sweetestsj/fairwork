import axios from 'axios';
import { ChangeEvent, FormEvent, useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { ArrowLeft, Briefcase, MapPin, PlusCircle, ShieldCheck } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { jobService, serviceService } from '../services/api';
import type { ApiErrorResponse, Service } from '../types/api';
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
  SkeletonCard,
  Textarea,
} from './ui';

interface PostJobFormState {
  serviceId: string;
  title: string;
  city: string;
  zip: string;
  budget: string;
  description: string;
}

const ZIP_PATTERN = /^\d{5}$/;

const extractApiError = (err: unknown, fallback: string): string => {
  if (axios.isAxiosError<ApiErrorResponse>(err)) {
    return err.response?.data?.message || err.response?.data?.error || err.message || fallback;
  }
  if (err instanceof Error && err.message) {
    return err.message;
  }
  return fallback;
};

const PostJobForm = () => {
  const { user } = useAuth();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();

  const serviceIdParam = searchParams.get('serviceId')?.trim() || '';
  const serviceNameParam = searchParams.get('service')?.trim() || '';

  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState<boolean>(user?.role !== 'pro');
  const [loadError, setLoadError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [formData, setFormData] = useState<PostJobFormState>({
    serviceId: '',
    title: '',
    city: '',
    zip: '',
    budget: '',
    description: '',
  });

  const isProUser = user?.role === 'pro';

  const loadServices = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const response = await serviceService.getServices();
      const list = Array.isArray(response) ? response : response?.data || [];
      setServices(list);

      if (serviceIdParam || serviceNameParam) {
        const matched =
          (serviceIdParam && list.find((svc) => svc.id === serviceIdParam)) ||
          (serviceNameParam &&
            list.find((svc) => svc.name.toLowerCase() === serviceNameParam.toLowerCase()));

        if (matched) {
          setFormData((prev) => ({
            ...prev,
            serviceId: prev.serviceId || matched.id,
          }));
        }
      }
    } catch (err) {
      setLoadError(extractApiError(err, 'Failed to load Denton County services. Please try again.'));
    } finally {
      setLoading(false);
    }
  }, [serviceIdParam, serviceNameParam]);

  useEffect(() => {
    if (isProUser) {
      setLoading(false);
      return;
    }

    let active = true;

    const run = async () => {
      setLoading(true);
      setLoadError(null);
      try {
        const response = await serviceService.getServices();
        if (!active) return;
        const list = Array.isArray(response) ? response : response?.data || [];
        setServices(list);

        if (serviceIdParam || serviceNameParam) {
          const matched =
            (serviceIdParam && list.find((svc) => svc.id === serviceIdParam)) ||
            (serviceNameParam &&
              list.find((svc) => svc.name.toLowerCase() === serviceNameParam.toLowerCase()));

          if (matched) {
            setFormData((prev) => ({
              ...prev,
              serviceId: prev.serviceId || matched.id,
            }));
          }
        }
      } catch (err) {
        if (!active) return;
        setLoadError(
          extractApiError(err, 'Failed to load Denton County services. Please try again.')
        );
      } finally {
        if (active) {
          setLoading(false);
        }
      }
    };

    run();

    return () => {
      active = false;
    };
  }, [isProUser, serviceIdParam, serviceNameParam]);

  const handleChange = (
    e: ChangeEvent<HTMLInputElement | HTMLTextAreaElement | HTMLSelectElement>
  ) => {
    const { name, value } = e.target;
    setFormData((prev) => ({
      ...prev,
      [name]: value,
    }));
  };

  const handleSubmit = async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    setSubmitError(null);

    const trimmedTitle = formData.title.trim();
    const trimmedCity = formData.city.trim();
    const trimmedZip = formData.zip.trim();
    const trimmedDescription = formData.description.trim();
    const budgetValue = Number(formData.budget);

    if (!formData.serviceId) {
      setSubmitError('Please select a service for your job.');
      return;
    }

    if (!trimmedTitle) {
      setSubmitError('Please enter a job title.');
      return;
    }

    if (!trimmedCity) {
      setSubmitError('Please enter your Denton County city.');
      return;
    }

    if (!ZIP_PATTERN.test(trimmedZip)) {
      setSubmitError('Please enter a valid 5-digit ZIP code (e.g., 76201).');
      return;
    }

    if (!formData.budget.trim() || !Number.isFinite(budgetValue) || budgetValue <= 0) {
      setSubmitError('Estimated budget must be a valid amount greater than $0.');
      return;
    }

    if (!trimmedDescription) {
      setSubmitError('Please enter a clear job description so pros can quote accurately.');
      return;
    }

    setIsSubmitting(true);
    try {
      await jobService.createJob({
        service_id: formData.serviceId,
        title: trimmedTitle,
        description: trimmedDescription,
        budget: budgetValue,
        location: {
          city: trimmedCity,
          zip: trimmedZip,
        },
      });

      navigate('/dashboard');
    } catch (err) {
      setSubmitError(
        extractApiError(err, 'Could not post your job. Please review your details and try again.')
      );
    } finally {
      setIsSubmitting(false);
    }
  };

  if (isProUser) {
    return (
      <div className="fw-container py-10">
        <div className="mx-auto max-w-2xl">
          <Card>
            <CardHeader>
              <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-800">
                <Briefcase className="h-6 w-6" aria-hidden="true" />
              </div>
              <CardTitle className="text-2xl">Only homeowner accounts post jobs</CardTitle>
              <CardDescription>
                You are signed in as a FairWork Service Pro. Browse open Denton County requests and
                submit free quotes ($0 lead fees) from the job board or your Pro Dashboard.
              </CardDescription>
            </CardHeader>
            <CardContent className="flex flex-wrap gap-3 pt-2">
              <Link
                to="/jobs"
                className="inline-flex h-10 items-center justify-center gap-2 rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-800"
              >
                <Briefcase className="h-4 w-4" aria-hidden="true" />
                <span>Find Open Jobs</span>
              </Link>
              <Link
                to="/dashboard"
                className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800 transition-colors hover:bg-slate-50"
              >
                Go to Pro Dashboard
              </Link>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  return (
    <div className="fw-container py-8 sm:py-12">
      <div className="mx-auto max-w-2xl">
        <Link
          to="/jobs"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-slate-600 transition-colors hover:text-brand-900"
        >
          <ArrowLeft className="h-4 w-4" aria-hidden="true" />
          <span>Back to Job Board</span>
        </Link>

        <div className="mt-4">
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-trust-700">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            <span>Denton County Home Services • Free to Post</span>
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900">Post a New Job</h1>
          <p className="mt-2 text-sm leading-relaxed text-slate-600">
            Describe your project below to receive clear, competitive bids from COI-verified local
            pros. You pay nothing to post and only pay upon approved completion.
          </p>
        </div>

        <div className="mt-6">
          {loading ? (
            <div className="space-y-4" aria-busy="true">
              <p className="text-sm font-medium text-slate-500">Loading services...</p>
              <SkeletonCard />
            </div>
          ) : loadError ? (
            <Card>
              <CardContent className="space-y-4 p-6">
                <Alert variant="error" title="Unable to load services">
                  {loadError}
                </Alert>
                <Button variant="outline" onClick={loadServices}>
                  Try Again
                </Button>
              </CardContent>
            </Card>
          ) : (
            <Card>
              <CardHeader>
                <CardTitle>Project Details</CardTitle>
                <CardDescription>
                  All fields are required so verified pros can send accurate quotes right away.
                </CardDescription>
              </CardHeader>

              <CardContent className="pt-2">
                <form noValidate onSubmit={handleSubmit} className="space-y-5">
                  <Select
                    label="Service"
                    id="serviceId"
                    name="serviceId"
                    placeholder="Select a service"
                    value={formData.serviceId}
                    onChange={handleChange}
                    required
                    options={services.map((svc) => ({
                      value: svc.id,
                      label: `${svc.name} (${svc.category})`,
                    }))}
                  />

                  <Input
                    label="Job Title"
                    id="title"
                    name="title"
                    type="text"
                    placeholder="e.g., Driveway & Patio Pressure Washing"
                    value={formData.title}
                    onChange={handleChange}
                    required
                  />

                  <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                    <Input
                      label="Denton County City"
                      id="city"
                      name="city"
                      type="text"
                      placeholder="Denton, Flower Mound, Lewisville..."
                      value={formData.city}
                      onChange={handleChange}
                      required
                    />

                    <Input
                      label="ZIP Code"
                      id="zip"
                      name="zip"
                      type="text"
                      inputMode="numeric"
                      maxLength={5}
                      placeholder="76201"
                      value={formData.zip}
                      onChange={handleChange}
                      hint="5-digit Denton County / DFW ZIP"
                      required
                    />
                  </div>

                  <Input
                    label="Estimated Budget ($)"
                    id="budget"
                    name="budget"
                    type="number"
                    min="1"
                    step="0.01"
                    placeholder="250"
                    value={formData.budget}
                    onChange={handleChange}
                    hint="Your target budget helps pros tailor scope and materials."
                    required
                  />

                  <Textarea
                    label="Job Description"
                    id="description"
                    name="description"
                    rows={5}
                    placeholder="Share approximate square footage, number of stories or items, gate/access notes, and your preferred timeline..."
                    value={formData.description}
                    onChange={handleChange}
                    hint="The more specific your scope, the more accurate your side-by-side quotes."
                    required
                  />

                  {submitError && (
                    <Alert variant="error" title="Please check your job details">
                      {submitError}
                    </Alert>
                  )}

                  <div className="flex flex-col-reverse gap-3 border-t border-slate-100 pt-5 sm:flex-row sm:items-center sm:justify-between">
                    <p className="inline-flex items-center gap-1.5 text-xs text-slate-500">
                      <ShieldCheck className="h-4 w-4 text-trust-600" aria-hidden="true" />
                      <span>Only COI-verified FairWork pros can bid on your job.</span>
                    </p>

                    <Button
                      type="submit"
                      size="lg"
                      isLoading={isSubmitting}
                      leftIcon={<PlusCircle className="h-4 w-4" />}
                    >
                      {isSubmitting ? 'Posting Job...' : 'Post Job'}
                    </Button>
                  </div>
                </form>
              </CardContent>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
};

export default PostJobForm;