import axios from 'axios';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Clock,
  CloudRain,
  Droplets,
  Hammer,
  KeyRound,
  MapPin,
  Sparkles,
  Trees,
  Truck,
  Wrench,
} from 'lucide-react';
import { serviceService } from '../services/api';
import type { ApiErrorResponse, Service } from '../types/api';
import { Alert, Badge, Button, Card, CardContent, EmptyState, SkeletonCard } from './ui';

const getServiceIcon = (name: string) => {
  const lower = name.toLowerCase();
  if (lower.includes('pressure')) return Droplets;
  if (lower.includes('window')) return Sparkles;
  if (lower.includes('junk') || lower.includes('haul')) return Truck;
  if (lower.includes('drywall') || lower.includes('patch')) return Hammer;
  if (lower.includes('knob') || lower.includes('lock')) return KeyRound;
  if (lower.includes('tree') || lower.includes('bush')) return Trees;
  if (lower.includes('gutter')) return CloudRain;
  return Wrench;
};

const ServicesList = () => {
  const [services, setServices] = useState<Service[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [error, setError] = useState<string | null>(null);

  const loadServices = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const response = await serviceService.getServices();
      const data = Array.isArray(response) ? response : response?.data || [];
      setServices(data);
    } catch (err) {
      if (axios.isAxiosError<ApiErrorResponse>(err)) {
        setError(
          err.response?.data?.message ||
            err.response?.data?.error ||
            'Failed to load available services.'
        );
      } else {
        setError('Failed to load available services. Please try again.');
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    let active = true;

    const run = async () => {
      setLoading(true);
      setError(null);
      try {
        const response = await serviceService.getServices();
        if (!active) return;
        const data = Array.isArray(response) ? response : response?.data || [];
        setServices(data);
      } catch (err) {
        if (!active) return;
        if (axios.isAxiosError<ApiErrorResponse>(err)) {
          setError(
            err.response?.data?.message ||
              err.response?.data?.error ||
              'Failed to load available services.'
          );
        } else {
          setError('Failed to load available services. Please try again.');
        }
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
  }, []);

  return (
    <div className="fw-container py-8 sm:py-12">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
        <div>
          <p className="inline-flex items-center gap-1.5 text-sm font-semibold text-trust-700">
            <MapPin className="h-4 w-4" aria-hidden="true" />
            <span>Denton County Launch Catalog</span>
          </p>
          <h1 className="mt-1 font-display text-3xl font-bold text-slate-900">
            Available Services
          </h1>
          <p className="mt-2 max-w-2xl text-base text-slate-600">
            Choose a home service below to post your job for free and compare transparent bids from
            insured local pros with $0 lead fees.
          </p>
        </div>

        <Link
          to="/jobs/new"
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-xl bg-brand-900 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
        >
          <span>Post a Custom Job</span>
          <ArrowRight className="h-4 w-4" aria-hidden="true" />
        </Link>
      </div>

      {loading ? (
        <div className="mt-8 space-y-4" aria-busy="true">
          <p className="text-sm font-medium text-slate-500">Loading services...</p>
          <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
            <SkeletonCard />
            <SkeletonCard />
            <SkeletonCard />
          </div>
        </div>
      ) : error ? (
        <div className="mt-8 space-y-4">
          <Alert variant="error" title="Unable to fetch services">
            {error}
          </Alert>
          <Button variant="outline" onClick={loadServices}>
            Retry
          </Button>
        </div>
      ) : services.length === 0 ? (
        <EmptyState
          className="mt-8"
          icon={<Wrench className="h-6 w-6" />}
          title="No services available yet"
          description="Check back shortly as we publish Denton County launch services."
        />
      ) : (
        <div className="mt-8 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3">
          {services.map((service) => {
            const Icon = getServiceIcon(service.name);
            return (
              <Card key={service.id} hoverable className="flex h-full flex-col">
                <CardContent className="flex flex-1 flex-col p-6">
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-800">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <Badge variant="neutral">{service.category}</Badge>
                  </div>

                  <h2 className="mt-4 font-display text-xl font-semibold text-slate-900">
                    {service.name}
                  </h2>

                  <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
                    {service.description}
                  </p>

                  {service.estimated_duration !== undefined && (
                    <div className="mt-4 inline-flex items-center gap-1.5 text-xs font-medium text-slate-500">
                      <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                      <span>Est. {service.estimated_duration} min</span>
                    </div>
                  )}

                  <div className="mt-5 border-t border-slate-100 pt-4">
                    <Link
                      to={`/jobs/new?serviceId=${encodeURIComponent(service.id)}`}
                      className="inline-flex h-10 w-full items-center justify-center gap-2 rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white transition-colors hover:bg-brand-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                    >
                      <span>Post this Service</span>
                      <ArrowRight className="h-4 w-4" aria-hidden="true" />
                    </Link>
                  </div>
                </CardContent>
              </Card>
            );
          })}
        </div>
      )}
    </div>
  );
};

export default ServicesList;
