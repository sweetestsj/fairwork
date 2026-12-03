import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  ArrowRight,
  Award,
  CheckCircle2,
  Clock,
  CloudRain,
  DollarSign,
  Droplets,
  Hammer,
  HeartHandshake,
  KeyRound,
  MapPin,
  ShieldCheck,
  Sparkles,
  Trees,
  Truck,
  Wrench,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { serviceService } from '../services/api';
import type { Service } from '../types/api';
import { Badge, Card, CardContent } from './ui';

interface FallbackService {
  slug: string;
  name: string;
  category: string;
  estimated_duration: number;
  description: string;
}

const FALLBACK_LAUNCH_SERVICES: FallbackService[] = [
  {
    slug: 'pressure-washing',
    name: 'Pressure Washing',
    category: 'Exterior Cleaning',
    estimated_duration: 120,
    description:
      'Restore driveways, walkways, patios, and siding with commercial-grade surface cleaning.',
  },
  {
    slug: 'window-cleaning',
    name: 'Window Cleaning',
    category: 'Exterior Cleaning',
    estimated_duration: 90,
    description:
      'Streak-free interior and exterior glass, sill, and screen cleaning for brighter rooms.',
  },
  {
    slug: 'junk-removal',
    name: 'Junk Removal',
    category: 'Hauling & Cleanup',
    estimated_duration: 90,
    description:
      'Fast garage cleanouts, bulky furniture hauling, and responsible yard debris removal.',
  },
  {
    slug: 'drywall-patch-repair',
    name: 'Drywall Patch & Repair',
    category: 'Interior Repair',
    estimated_duration: 120,
    description:
      'Clean hole patching, tape-and-bed repairs, and texture matching ready for paint.',
  },
  {
    slug: 'knob-lock-install',
    name: 'Knob & Lock Install/Replace',
    category: 'Handyman & Hardware',
    estimated_duration: 60,
    description:
      'Precision installation for deadbolts, smart locks, and interior or exterior door hardware.',
  },
  {
    slug: 'tree-bush-trimming',
    name: 'Tree & Bush Trimming',
    category: 'Lawn & Yard',
    estimated_duration: 120,
    description:
      'Healthy branch pruning, hedge shaping, and tidy green-waste cleanup for North Texas yards.',
  },
  {
    slug: 'gutter-cleaning',
    name: 'Gutter Cleaning',
    category: 'Exterior Cleaning',
    estimated_duration: 90,
    description:
      'Thorough leaf clearing, downspout flushing, and drainage checks before DFW storms.',
  },
];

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

const GUARANTEE_PILLARS = [
  {
    icon: DollarSign,
    title: '$0 Lead Fees',
    description:
      'Pros never pay to bid or message homeowners. Zero pay-per-lead taxes means fairer quotes for every Denton County project.',
  },
  {
    icon: ShieldCheck,
    title: 'Verified COI Pros',
    description:
      'Every bidding pro verifies an active Certificate of Insurance plus Texas business registration or sole-proprietor photo ID.',
  },
  {
    icon: CheckCircle2,
    title: 'Pay Only on Approved Completion',
    description:
      'Review the finished work before releasing payment. No upfront surprises or paying for jobs that were never finished.',
  },
  {
    icon: HeartHandshake,
    title: 'Transparent 6% Fee ($3 Min) — 100% of Tips to the Pro',
    description:
      'A simple 6% platform fee ($3 minimum) on completed jobs only, with 0% fee on tips so every dollar you tip goes straight to your pro.',
  },
  {
    icon: Award,
    title: 'Merit-Only Ranking (Zero Paid Placement)',
    description:
      'Nobody can buy the top spot. Pros rank strictly by verification status, verified customer reviews, and completed jobs.',
  },
];

const HOW_IT_WORKS_STEPS = [
  {
    step: '01',
    title: 'Post your Denton County job free',
    description:
      'Choose one of our 7 core home services, add your city & ZIP (Denton, Lewisville, Flower Mound, Frisco, Corinth, Little Elm), and share your target budget.',
  },
  {
    step: '02',
    title: 'Compare transparent local bids',
    description:
      'Verified, insured DFW pros review your scope and submit clear quotes at $0 lead cost—compare price, timing, ratings, and completed jobs side by side.',
  },
  {
    step: '03',
    title: 'Approve completion & tip directly',
    description:
      'Pay only once the job is completed to your satisfaction. Leave a verified review to help neighbors find trustworthy pros.',
  },
];

interface DisplayService {
  key: string;
  id?: string;
  name: string;
  category: string;
  estimated_duration: number;
  description: string;
}

const Home = () => {
  const { isAuthenticated, user } = useAuth();
  const [services, setServices] = useState<DisplayService[]>(
    FALLBACK_LAUNCH_SERVICES.map((s) => ({
      key: s.slug,
      name: s.name,
      category: s.category,
      estimated_duration: s.estimated_duration,
      description: s.description,
    }))
  );

  useEffect(() => {
    let active = true;

    const loadServices = async () => {
      try {
        const response = await serviceService.getServices();
        const apiServices: Service[] = Array.isArray(response) ? response : response?.data || [];
        if (active && apiServices.length > 0) {
          setServices(
            apiServices.map((svc) => ({
              key: svc.id,
              id: svc.id,
              name: svc.name,
              category: svc.category,
              estimated_duration: svc.estimated_duration,
              description: svc.description,
            }))
          );
        }
      } catch {
        // Fallback to the 7 canonical launch services already seeded in state
      }
    };

    loadServices();

    return () => {
      active = false;
    };
  }, []);

  const postJobHref = isAuthenticated && user?.role !== 'pro' ? '/jobs/new' : isAuthenticated ? '/dashboard' : '/register';

  return (
    <div className="bg-slate-50">
      {/* Hero Section */}
      <section className="border-b border-slate-200/80 bg-white">
        <div className="fw-container py-14 sm:py-20 lg:py-24">
          <div className="grid items-center gap-12 lg:grid-cols-12">
            <div className="lg:col-span-7">
              <div className="inline-flex items-center gap-2 text-sm font-semibold text-trust-700">
                <MapPin className="h-4 w-4 text-trust-600" aria-hidden="true" />
                <span>Serving Denton, Lewisville, Flower Mound, Frisco &amp; DFW</span>
              </div>

              <h1 className="mt-4 font-display text-4xl font-extrabold tracking-tight text-slate-900 sm:text-5xl lg:text-[3.25rem] lg:leading-[1.1]">
                Hire verified Denton County pros without the lead-fee markup.
              </h1>

              <p className="mt-5 max-w-2xl text-lg leading-relaxed text-slate-600">
                FairWork is the local-first home services marketplace built for Denton County
                homeowners and hardworking DFW pros. Post your project free, compare honest quotes
                from insured local pros, and pay only when you approve the finished work.
              </p>

              <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:items-center">
                <Link
                  to={postJobHref}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-brand-900 px-6 text-base font-semibold text-white shadow-sm transition-colors hover:bg-brand-800 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-700 focus-visible:ring-offset-2"
                >
                  <span>Post a Job Free</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>

                <Link
                  to="/register?role=pro"
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-slate-300 bg-white px-6 text-base font-semibold text-slate-800 shadow-sm transition-colors hover:border-slate-400 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                >
                  <ShieldCheck className="h-4 w-4 text-trust-600" aria-hidden="true" />
                  <span>Join as a Verified Pro</span>
                </Link>
              </div>

              <div className="mt-8 flex flex-wrap items-center gap-x-6 gap-y-2 text-sm text-slate-600">
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-trust-600" aria-hidden="true" />
                  Free to post for homeowners
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-trust-600" aria-hidden="true" />
                  COI &amp; ID checked before bidding
                </span>
                <span className="inline-flex items-center gap-1.5">
                  <CheckCircle2 className="h-4 w-4 text-trust-600" aria-hidden="true" />
                  Zero paid ad placement
                </span>
              </div>
            </div>

            {/* Trust Summary Panel */}
            <div className="lg:col-span-5">
              <div className="rounded-2xl border border-slate-200 bg-slate-900 p-7 text-white shadow-card-hover sm:p-8">
                <p className="text-xs font-semibold uppercase tracking-wider text-trust-300">
                  Built Differently for DFW
                </p>
                <h2 className="mt-2 font-display text-2xl font-bold text-white">
                  Fair economics for homeowners and local trades.
                </h2>
                <p className="mt-2 text-sm leading-relaxed text-slate-300">
                  Legacy lead sites charge pros up to $80 just to reply—costs that get baked right
                  into your quote. FairWork eliminates lead fees completely.
                </p>

                <dl className="mt-6 grid grid-cols-1 gap-4 border-t border-slate-800 pt-6 sm:grid-cols-3 lg:grid-cols-1">
                  <div className="flex items-baseline justify-between gap-4 border-b border-slate-800/80 pb-3 sm:block sm:border-b-0 sm:pb-0 lg:flex lg:border-b lg:pb-3">
                    <dt className="text-sm text-slate-300">Pro lead &amp; bidding fees</dt>
                    <dd className="font-display text-2xl font-bold text-trust-400">$0</dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 border-b border-slate-800/80 pb-3 sm:block sm:border-b-0 sm:pb-0 lg:flex lg:border-b lg:pb-3">
                    <dt className="text-sm text-slate-300">Completion-only platform fee</dt>
                    <dd className="font-display text-2xl font-bold text-white">
                      6% <span className="text-sm font-medium text-slate-400">($3 min)</span>
                    </dd>
                  </div>
                  <div className="flex items-baseline justify-between gap-4 sm:block lg:flex">
                    <dt className="text-sm text-slate-300">Tips paid directly to your pro</dt>
                    <dd className="font-display text-2xl font-bold text-warm-400">100%</dd>
                  </div>
                </dl>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 7 Launch Services Grid */}
      <section className="fw-section" aria-labelledby="launch-services-heading">
        <div className="fw-container">
          <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
            <div>
              <p className="text-sm font-semibold text-brand-700">Denton County Launch Catalog</p>
              <h2
                id="launch-services-heading"
                className="mt-1 font-display text-3xl font-bold text-slate-900"
              >
                7 Essential Home Services
              </h2>
              <p className="mt-2 max-w-2xl text-base text-slate-600">
                Select a service below to start a free job post and receive transparent bids from
                verified local pros.
              </p>
            </div>
            <Link
              to="/services"
              className="inline-flex items-center gap-1.5 text-sm font-semibold text-brand-800 hover:text-brand-950"
            >
              <span>Explore all services</span>
              <ArrowRight className="h-4 w-4" aria-hidden="true" />
            </Link>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
            {services.map((service) => {
              const Icon = getServiceIcon(service.name);
              const jobTarget = service.id
                ? `/jobs/new?serviceId=${encodeURIComponent(service.id)}`
                : `/jobs/new?service=${encodeURIComponent(service.name)}`;

              return (
                <Link
                  key={service.key}
                  to={jobTarget}
                  className="group block rounded-2xl focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
                >
                  <Card hoverable className="flex h-full flex-col">
                    <CardContent className="flex flex-1 flex-col p-6">
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-50 text-brand-800 transition-colors group-hover:bg-brand-900 group-hover:text-white">
                          <Icon className="h-5 w-5" aria-hidden="true" />
                        </div>
                        <Badge variant="neutral">{service.category}</Badge>
                      </div>

                      <h3 className="mt-4 font-display text-lg font-semibold text-slate-900 group-hover:text-brand-800">
                        {service.name}
                      </h3>

                      <p className="mt-2 flex-1 text-sm leading-relaxed text-slate-600">
                        {service.description}
                      </p>

                      <div className="mt-5 flex items-center justify-between border-t border-slate-100 pt-4 text-xs font-medium text-slate-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="h-3.5 w-3.5 text-slate-400" aria-hidden="true" />
                          Est. {service.estimated_duration} min
                        </span>
                        <span className="inline-flex items-center gap-1 font-semibold text-brand-800 group-hover:translate-x-0.5 transition-transform">
                          Request quotes
                          <ArrowRight className="h-3.5 w-3.5" aria-hidden="true" />
                        </span>
                      </div>
                    </CardContent>
                  </Card>
                </Link>
              );
            })}
          </div>
        </div>
      </section>

      {/* How FairWork Works */}
      <section
        className="border-y border-slate-200/80 bg-white fw-section"
        aria-labelledby="how-it-works-heading"
      >
        <div className="fw-container">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-trust-700">Simple &amp; Transparent</p>
            <h2
              id="how-it-works-heading"
              className="mt-1 font-display text-3xl font-bold text-slate-900"
            >
              How FairWork Works
            </h2>
            <p className="mt-2 text-base text-slate-600">
              From posting a quick job to approving finished work, every step is designed around
              clarity and local accountability.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-6 md:grid-cols-3">
            {HOW_IT_WORKS_STEPS.map((item) => (
              <div
                key={item.step}
                className="rounded-2xl border border-slate-200/90 bg-slate-50/70 p-6"
              >
                <span className="font-display text-sm font-bold text-brand-700">
                  STEP {item.step}
                </span>
                <h3 className="mt-2 font-display text-lg font-semibold text-slate-900">
                  {item.title}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-slate-600">{item.description}</p>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* The FairWork Guarantee */}
      <section className="fw-section" aria-labelledby="guarantee-heading">
        <div className="fw-container">
          <div className="max-w-2xl">
            <p className="text-sm font-semibold text-brand-700">Our Promise</p>
            <h2
              id="guarantee-heading"
              className="mt-1 font-display text-3xl font-bold text-slate-900"
            >
              The FairWork Guarantee
            </h2>
            <p className="mt-2 text-base text-slate-600">
              Five non-negotiable standards that protect Denton County homeowners and give honest
              DFW pros a level playing field.
            </p>
          </div>

          <div className="mt-10 grid grid-cols-1 gap-5 md:grid-cols-2 lg:grid-cols-3">
            {GUARANTEE_PILLARS.map((pillar) => {
              const Icon = pillar.icon;
              return (
                <Card key={pillar.title} className="h-full">
                  <CardContent className="p-6">
                    <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-trust-50 text-trust-700">
                      <Icon className="h-5 w-5" aria-hidden="true" />
                    </div>
                    <h3 className="mt-4 font-display text-base font-semibold text-slate-900">
                      {pillar.title}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-slate-600">
                      {pillar.description}
                    </p>
                  </CardContent>
                </Card>
              );
            })}
          </div>
        </div>
      </section>

      {/* Bottom Dual CTA */}
      <section className="pb-16 sm:pb-24">
        <div className="fw-container">
          <div className="rounded-3xl bg-brand-900 px-6 py-12 text-white shadow-card-hover sm:px-12 sm:py-14">
            <div className="flex flex-col items-start justify-between gap-8 lg:flex-row lg:items-center">
              <div className="max-w-2xl">
                <h2 className="font-display text-2xl font-bold text-white sm:text-3xl">
                  Ready to get your Denton County home project done right?
                </h2>
                <p className="mt-3 text-base text-brand-100">
                  Post a job in under a minute or join our growing network of verified DFW pros
                  with $0 lead fees.
                </p>
              </div>
              <div className="flex w-full flex-col gap-3 sm:w-auto sm:flex-row">
                <Link
                  to={postJobHref}
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl bg-white px-6 text-base font-semibold text-brand-950 transition-colors hover:bg-slate-100"
                >
                  <span>Post a Job Free</span>
                  <ArrowRight className="h-4 w-4" aria-hidden="true" />
                </Link>
                <Link
                  to="/register?role=pro"
                  className="inline-flex h-12 items-center justify-center gap-2 rounded-xl border border-brand-500 bg-brand-800 px-6 text-base font-semibold text-white transition-colors hover:bg-brand-700"
                >
                  <span>Join as a Verified Pro</span>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>
    </div>
  );
};

export default Home;
