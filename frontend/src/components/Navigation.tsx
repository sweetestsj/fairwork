import { useEffect, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { LogOut, Menu, PlusCircle, ShieldCheck, X } from 'lucide-react';
import { useAuth } from '../context/AuthContext';
import { proService } from '../services/api';
import type { VerificationStatus } from '../types/api';
import { Badge } from './ui';

export interface NavigationProps {
  /** Optional legacy props preserved for backwards compatibility with isolated tests */
  isLoggedIn?: boolean;
  userName?: string;
  onLogout?: () => void;
}

const Navigation = ({
  isLoggedIn: propIsLoggedIn,
  userName: propUserName,
  onLogout: propOnLogout,
}: NavigationProps = {}) => {
  const { user, isAuthenticated, logout } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [verification, setVerification] = useState<VerificationStatus | null>(null);

  const effectiveIsLoggedIn = isAuthenticated || Boolean(propIsLoggedIn);
  const effectiveRole = user?.role;
  const effectiveUserName = user?.name || propUserName;

  useEffect(() => {
    setMobileMenuOpen(false);
  }, [location.pathname]);

  useEffect(() => {
    let active = true;

    if (!effectiveIsLoggedIn || effectiveRole !== 'pro') {
      setVerification(null);
      return;
    }

    const fetchVerification = async () => {
      try {
        const res = await proService.getVerificationStatus();
        if (active && res?.profile) {
          setVerification(res.profile);
        }
      } catch {
        // Gracefully ignore 404 (new pro with no verification row yet) or transient errors
        if (active) {
          setVerification({
            verified: false,
            certificate_of_insurance: null,
            business_registration: null,
          });
        }
      }
    };

    fetchVerification();

    return () => {
      active = false;
    };
  }, [effectiveIsLoggedIn, effectiveRole, location.pathname]);

  const handleLogout = () => {
    logout();
    propOnLogout?.();
    setMobileMenuOpen(false);
    navigate('/');
  };

  const isActive = (path: string) =>
    path === '/' ? location.pathname === '/' : location.pathname.startsWith(path);

  const navLinkClass = (path: string) =>
    [
      'inline-flex items-center gap-1.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors',
      isActive(path)
        ? 'bg-brand-50 text-brand-900 font-semibold'
        : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900',
    ].join(' ');

  const renderVerificationBadge = () => {
    if (!verification) {
      return <Badge variant="neutral">Unverified</Badge>;
    }
    if (verification.verified) {
      return <Badge variant="verified">Verified</Badge>;
    }
    if (verification.certificate_of_insurance || verification.business_registration) {
      return <Badge variant="warning">Pending</Badge>;
    }
    return <Badge variant="neutral">Unverified</Badge>;
  };

  const renderDesktopLinks = () => {
    if (!effectiveIsLoggedIn) {
      return (
        <>
          <Link to="/services" className={navLinkClass('/services')}>
            Services
          </Link>
          <Link to="/pros" className={navLinkClass('/pros')}>
            Find Pros
          </Link>
          <Link to="/jobs" className={navLinkClass('/jobs')}>
            Open Jobs
          </Link>
          <div className="ml-2 flex items-center gap-2 border-l border-slate-200 pl-4">
            <Link
              to="/login"
              className="inline-flex h-9 items-center justify-center rounded-lg px-3.5 text-sm font-semibold text-slate-700 transition-colors hover:bg-slate-100 hover:text-slate-900"
            >
              Log In
            </Link>
            <Link
              to="/register"
              className="inline-flex h-9 items-center justify-center rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
            >
              Get Started
            </Link>
          </div>
        </>
      );
    }

    if (effectiveRole === 'admin') {
      return (
        <>
          <Link to="/admin" className={navLinkClass('/admin')}>
            Admin Console
          </Link>
          <Link to="/jobs" className={navLinkClass('/jobs')}>
            Jobs
          </Link>
          <Link to="/pros" className={navLinkClass('/pros')}>
            Find Pros
          </Link>
          <Link to="/services" className={navLinkClass('/services')}>
            Services
          </Link>
          <div className="ml-2 flex items-center gap-3 border-l border-slate-200 pl-4">
            <Badge variant="verified">Admin</Badge>
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        </>
      );
    }

    if (effectiveRole === 'pro') {
      return (
        <>
          <Link to="/dashboard" className={navLinkClass('/dashboard')}>
            Dashboard
          </Link>
          <Link to="/jobs" className={navLinkClass('/jobs')}>
            Find Jobs
          </Link>
          <Link to="/pros" className={navLinkClass('/pros')}>
            Find Pros
          </Link>
          <Link to="/profile" className={navLinkClass('/profile')}>
            <span>Profile &amp; Verification</span>
            {renderVerificationBadge()}
          </Link>
          <div className="ml-2 flex items-center gap-3 border-l border-slate-200 pl-4">
            {effectiveUserName && (
              <span className="hidden text-sm font-medium text-slate-600 xl:inline">
                {effectiveUserName}
              </span>
            )}
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        </>
      );
    }

    // Homeowner (default authenticated role)
    return (
      <>
        <Link to="/dashboard" className={navLinkClass('/dashboard')}>
          Dashboard
        </Link>
        <Link to="/jobs" className={navLinkClass('/jobs')}>
          Jobs
        </Link>
        <Link to="/pros" className={navLinkClass('/pros')}>
          Find Pros
        </Link>
        <Link to="/services" className={navLinkClass('/services')}>
          Services
        </Link>
        <Link to="/profile" className={navLinkClass('/profile')}>
          Profile
        </Link>
        <Link
          to="/jobs/new"
          className="ml-1 inline-flex h-9 items-center gap-1.5 rounded-lg bg-brand-900 px-3.5 text-sm font-semibold text-white shadow-sm transition-colors hover:bg-brand-800"
        >
          <PlusCircle className="h-4 w-4" aria-hidden="true" />
          <span>Post a Job</span>
        </Link>
        <div className="ml-2 flex items-center gap-3 border-l border-slate-200 pl-3">
          {effectiveUserName && (
            <span className="hidden text-sm font-medium text-slate-600 xl:inline">
              {effectiveUserName}
            </span>
          )}
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex h-9 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 text-sm font-medium text-slate-700 transition-colors hover:border-slate-300 hover:bg-slate-50 hover:text-slate-900"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Logout</span>
          </button>
        </div>
      </>
    );
  };

  const renderMobileLinks = () => {
    if (!effectiveIsLoggedIn) {
      return (
        <div className="flex flex-col gap-1">
          <Link to="/services" className={navLinkClass('/services')}>
            Services
          </Link>
          <Link to="/pros" className={navLinkClass('/pros')}>
            Find Pros
          </Link>
          <Link to="/jobs" className={navLinkClass('/jobs')}>
            Open Jobs
          </Link>
          <div className="mt-3 flex flex-col gap-2 border-t border-slate-200 pt-3">
            <Link
              to="/login"
              className="inline-flex h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-800"
            >
              Log In
            </Link>
            <Link
              to="/register"
              className="inline-flex h-10 items-center justify-center rounded-lg bg-brand-900 px-4 text-sm font-semibold text-white"
            >
              Get Started
            </Link>
          </div>
        </div>
      );
    }

    if (effectiveRole === 'admin') {
      return (
        <div className="flex flex-col gap-1">
          <Link to="/admin" className={navLinkClass('/admin')}>
            Admin Console
          </Link>
          <Link to="/jobs" className={navLinkClass('/jobs')}>
            Jobs
          </Link>
          <Link to="/pros" className={navLinkClass('/pros')}>
            Find Pros
          </Link>
          <Link to="/services" className={navLinkClass('/services')}>
            Services
          </Link>
          <div className="mt-3 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      );
    }

    if (effectiveRole === 'pro') {
      return (
        <div className="flex flex-col gap-1">
          <Link to="/dashboard" className={navLinkClass('/dashboard')}>
            Dashboard
          </Link>
          <Link to="/jobs" className={navLinkClass('/jobs')}>
            Find Jobs
          </Link>
          <Link to="/pros" className={navLinkClass('/pros')}>
            Find Pros
          </Link>
          <Link to="/profile" className={navLinkClass('/profile')}>
            <span>Profile &amp; Verification</span>
            {renderVerificationBadge()}
          </Link>
          <div className="mt-3 border-t border-slate-200 pt-3">
            <button
              type="button"
              onClick={handleLogout}
              className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700"
            >
              <LogOut className="h-4 w-4" aria-hidden="true" />
              <span>Logout</span>
            </button>
          </div>
        </div>
      );
    }

    return (
      <div className="flex flex-col gap-1">
        <Link to="/dashboard" className={navLinkClass('/dashboard')}>
          Dashboard
        </Link>
        <Link to="/jobs/new" className={navLinkClass('/jobs/new')}>
          Post a Job
        </Link>
        <Link to="/jobs" className={navLinkClass('/jobs')}>
          Jobs
        </Link>
        <Link to="/pros" className={navLinkClass('/pros')}>
          Find Pros
        </Link>
        <Link to="/services" className={navLinkClass('/services')}>
          Services
        </Link>
        <Link to="/profile" className={navLinkClass('/profile')}>
          Profile
        </Link>
        <div className="mt-3 border-t border-slate-200 pt-3">
          <button
            type="button"
            onClick={handleLogout}
            className="inline-flex h-10 w-full items-center justify-center gap-1.5 rounded-lg border border-slate-300 bg-white px-4 text-sm font-semibold text-slate-700"
          >
            <LogOut className="h-4 w-4" aria-hidden="true" />
            <span>Logout</span>
          </button>
        </div>
      </div>
    );
  };

  return (
    <header className="sticky top-0 z-40 border-b border-slate-200/90 bg-white/95 backdrop-blur-sm shadow-nav">
      <nav aria-label="Main navigation" className="fw-container">
        <div className="flex h-16 items-center justify-between gap-4">
          <Link
            to="/"
            className="inline-flex items-center gap-2.5 rounded-lg focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-600 focus-visible:ring-offset-2"
          >
            <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-brand-900 text-white shadow-sm">
              <ShieldCheck className="h-5 w-5 text-trust-400" aria-hidden="true" />
            </span>
            <span className="flex items-baseline gap-1.5">
              <span className="font-display text-xl font-extrabold tracking-tight text-slate-900">
                FairWork
              </span>
              <span className="hidden rounded bg-slate-100 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-slate-600 sm:inline">
                Denton
              </span>
            </span>
          </Link>

          <div className="hidden items-center gap-1 md:flex">{renderDesktopLinks()}</div>

          <button
            type="button"
            onClick={() => setMobileMenuOpen((prev) => !prev)}
            aria-label="Toggle navigation menu"
            aria-expanded={mobileMenuOpen}
            className="inline-flex items-center justify-center rounded-lg p-2 text-slate-600 transition-colors hover:bg-slate-100 hover:text-slate-900 md:hidden"
          >
            {mobileMenuOpen ? (
              <X className="h-6 w-6" aria-hidden="true" />
            ) : (
              <Menu className="h-6 w-6" aria-hidden="true" />
            )}
          </button>
        </div>

        {mobileMenuOpen && (
          <div className="border-t border-slate-200 py-4 md:hidden">{renderMobileLinks()}</div>
        )}
      </nav>
    </header>
  );
};

export default Navigation;
