import type { ReactElement } from 'react';
import { BrowserRouter as Router, Link, Navigate, Route, Routes } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { AuthProvider, useAuth } from './context/AuthContext';
import Navigation from './components/Navigation';
import Home from './components/Home';
import Dashboard from './components/Dashboard';
import ServicesList from './components/ServicesList';
import JobsList from './components/JobsList';
import JobDetail from './components/JobDetail';
import LoginForm from './components/LoginForm';
import RegisterForm from './components/RegisterForm';
import Profile from './components/Profile';
import PostJobForm from './components/PostJobForm';
import ProsDirectory from './components/ProsDirectory';
import ProProfile from './components/ProProfile';
import AdminDashboard from './components/AdminDashboard';
import { SkeletonCard } from './components/ui';
import './App.css';

const ProtectedRoute = ({ children }: { children: ReactElement }) => {
  const { isAuthenticated, isLoading } = useAuth();

  if (isLoading) {
    return (
      <div className="fw-container py-10">
        <SkeletonCard />
      </div>
    );
  }

  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return children;
};

function AppShell() {
  return (
    <div className="flex min-h-screen flex-col bg-slate-50 text-slate-900">
      <Navigation />

      <main className="flex-1">
        <Routes>
          <Route path="/" element={<Home />} />
          <Route path="/dashboard" element={<Dashboard />} />
          <Route path="/admin" element={<AdminDashboard />} />
          <Route path="/services" element={<ServicesList />} />
          <Route path="/pros" element={<ProsDirectory />} />
          <Route path="/pros/:id" element={<ProProfile />} />
          <Route path="/jobs" element={<JobsList />} />
          <Route
            path="/jobs/new"
            element={
              <ProtectedRoute>
                <PostJobForm />
              </ProtectedRoute>
            }
          />
          <Route path="/jobs/:id" element={<JobDetail />} />
          <Route path="/login" element={<LoginForm />} />
          <Route path="/register" element={<RegisterForm />} />
          <Route path="/profile" element={<Profile />} />
        </Routes>
      </main>

      <footer className="border-t border-slate-200 bg-white">
        <div className="fw-container py-8">
          <div className="flex flex-col items-start justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-2.5">
              <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-brand-900 text-white">
                <ShieldCheck className="h-4 w-4 text-trust-400" aria-hidden="true" />
              </span>
              <div>
                <p className="font-display text-sm font-bold text-slate-900">FairWork</p>
                <p className="text-xs text-slate-500">
                  Denton County &amp; DFW Local Home Services • $0 Lead Fees • Merit-Only Ranking
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-5 text-xs font-medium text-slate-600">
              <Link to="/services" className="hover:text-slate-900">
                Services
              </Link>
              <Link to="/pros" className="hover:text-slate-900">
                Find Pros
              </Link>
              <Link to="/jobs" className="hover:text-slate-900">
                Open Jobs
              </Link>
              <Link to="/register?role=pro" className="hover:text-slate-900">
                Join as a Verified Pro
              </Link>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}

function App() {
  return (
    <Router future={{ v7_startTransition: true, v7_relativeSplatPath: true }}>
      <AuthProvider>
        <AppShell />
      </AuthProvider>
    </Router>
  );
}

export default App;
