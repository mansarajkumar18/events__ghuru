import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { TESTING_DEMO_ACCOUNTS } from '../../config/testingDemoCreds';
import type { User } from '../../types';

export function LoginPage() {
  const { loginWithToken } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const rawReturnTo = params.get('returnTo') || '';
  const reason = params.get('reason') || '';
  const safeReturnTo = rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//') ? rawReturnTo : '';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState('');
  const [forgotStatus, setForgotStatus] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);

  const handleForgotPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotBusy(true);
    setForgotStatus('');
    try {
      const res = await apiFetch<{ message?: string }>('/auth/forgot-password', {
        method: 'POST',
        body: JSON.stringify({ email: forgotEmail }),
      });
      setForgotStatus(
        res.message || 'If an account matches this email, recovery steps will be sent shortly.'
      );
    } catch (err) {
      setForgotStatus(err instanceof Error ? err.message : 'Unable to send reset request');
    } finally {
      setForgotBusy(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ token: string; user: User }>('/auth/login', {
        method: 'POST',
        body: JSON.stringify({ email, password }),
      });
      loginWithToken(res.token, res.user);
      if (safeReturnTo) {
        navigate(safeReturnTo, { replace: true });
      } else if (res.user.role === 'ORGANIZER') {
        navigate('/organizer/dashboard', { replace: true });
      } else {
        navigate('/', { replace: true });
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Login failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 lg:grid-cols-12 gap-xl items-center eg-page-enter">
      <div className="relative overflow-hidden lg:col-span-6 bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface rounded-xl p-lg md:p-xl flex flex-col gap-md shadow-lg">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-24 right-0 h-64 w-64 rounded-full bg-electric-purple/25 blur-3xl"
        />
        <span className="relative px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase w-fit">
          Event Ghuru Account
        </span>
        <h1 className="relative font-headline text-display-lg-mobile md:text-headline-lg">
          Discover. Book. Experience.
        </h1>
        <p className="relative font-body text-body-lg text-purple-light">
          Access instant QR tickets, saved wishlists, Ghuru Coins rewards, and one-tap checkouts across India.
        </p>
        <div className="bg-navy-surface/80 border border-card-surface/15 rounded-lg p-md flex flex-col gap-xs text-label-md">
          <p className="font-label text-purple-light uppercase text-label-sm">Hosting an Event?</p>
          <p className="font-body text-body-md text-purple-light">
            Sign in with your Organizer credentials or learn how KYC verification &amp; Razorpay payouts work.
          </p>
          <Link to="/for-organizers" className="font-label text-label-md text-vibrant-orange hover:underline w-fit">
            Explore Organizer Studio →
          </Link>
        </div>
        {/* TEMPORARY TESTING DEMO PANEL — REMOVE BEFORE PRODUCTION LAUNCH */}
        <div className="bg-deep-navy/90 border border-electric-purple/40 rounded-lg p-md flex flex-col gap-xs text-label-md">
          <div className="flex items-center justify-between gap-xs">
            <p className="font-label text-purple-light uppercase text-label-sm">
              Testing Phase Demo Accounts
            </p>
            <span className="px-xs py-0.5 rounded bg-electric-purple/25 text-purple-light font-label text-label-sm">
              Temporary QA
            </span>
          </div>
          <button
            type="button"
            onClick={() => {
              setEmail(TESTING_DEMO_ACCOUNTS.customer.email);
              setPassword(TESTING_DEMO_ACCOUNTS.customer.password);
              setError('');
            }}
            className="text-left p-xs rounded bg-navy-surface/80 hover:bg-electric-purple/25 border border-card-surface/10 transition"
          >
            <span className="font-label text-card-surface block">Fill Customer Demo</span>
            <span className="font-body text-label-sm text-purple-light">
              <code>{TESTING_DEMO_ACCOUNTS.customer.email}</code> /{' '}
              <code>{TESTING_DEMO_ACCOUNTS.customer.password}</code>
            </span>
          </button>
          <button
            type="button"
            onClick={() => {
              setEmail(TESTING_DEMO_ACCOUNTS.organizer.email);
              setPassword(TESTING_DEMO_ACCOUNTS.organizer.password);
              setError('');
            }}
            className="text-left p-xs rounded bg-navy-surface/80 hover:bg-electric-purple/25 border border-card-surface/10 transition"
          >
            <span className="font-label text-card-surface block">Fill Organizer Demo</span>
            <span className="font-body text-label-sm text-purple-light">
              <code>{TESTING_DEMO_ACCOUNTS.organizer.email}</code> /{' '}
              <code>{TESTING_DEMO_ACCOUNTS.organizer.password}</code>
            </span>
          </button>
        </div>
      </div>

      <div className="lg:col-span-6 bg-card-surface border border-border-line rounded-xl p-lg md:p-xl shadow-md">
        <h2 className="font-headline text-headline-md text-main-text">Welcome Back!</h2>
        <p className="font-body text-body-md text-secondary-text mb-md">
          Your next unforgettable experience is just one step away.
        </p>

        {(reason === 'wishlist' || reason === 'follow' || safeReturnTo) && (
          <div className="mb-md p-sm rounded-md bg-purple-light/60 border border-electric-purple/25 text-main-text font-body text-label-md flex items-start gap-xs">
            <span className="material-symbols-outlined text-[18px] text-electric-purple shrink-0 mt-0.5" aria-hidden="true">
              {reason === 'wishlist' ? 'favorite' : reason === 'follow' ? 'person_add' : 'info'}
            </span>
            <span>
              {reason === 'wishlist'
                ? 'Sign in to save events to your Wishlist across devices — we will return you straight back.'
                : reason === 'follow'
                  ? 'Sign in to follow this organizer for updates on upcoming shows — we will return you straight back.'
                  : 'Sign in to continue — we will take you straight back to your previous page.'}
            </span>
          </div>
        )}

        {error && (
          <div role="alert" className="mb-md p-sm rounded-md bg-error/15 border border-error/25 text-error font-label text-label-md">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-md">
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md text-main-text">Email Address</span>
            <input
              required
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-[52px] px-sm rounded-md border border-border-line bg-page-bg/40 focus:bg-card-surface focus:border-electric-purple transition-colors"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md text-main-text">Password</span>
            <div className="relative flex items-center">
              <input
                required
                type={showPassword ? 'text' : 'password'}
                autoComplete="current-password"
                placeholder="Enter your password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="w-full h-[52px] pl-sm pr-12 rounded-md border border-border-line bg-page-bg/40 focus:bg-card-surface focus:border-electric-purple transition-colors"
              />
              <button
                type="button"
                onClick={() => setShowPassword((v) => !v)}
                aria-label={showPassword ? 'Hide password' : 'Show password'}
                className="absolute right-1 w-[44px] h-[44px] rounded-md text-secondary-text hover:text-main-text inline-flex items-center justify-center"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  {showPassword ? 'visibility_off' : 'visibility'}
                </span>
              </button>
            </div>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:bg-purple-deep active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-md pt-md border-t border-border-line flex flex-wrap justify-between gap-sm text-label-md font-label">
          <span>
            New here?{' '}
            <Link
              to={safeReturnTo ? `/register?returnTo=${encodeURIComponent(safeReturnTo)}` : '/register'}
              className="text-electric-purple hover:underline"
            >
              Create Profile
            </Link>
          </span>
          <button
            type="button"
            onClick={() => {
              setForgotOpen((o) => !o);
              if (!forgotEmail && email) setForgotEmail(email);
            }}
            className="text-muted-text hover:text-electric-purple hover:underline"
          >
            Forgot password?
          </button>
        </div>

        {forgotOpen && (
          <form
            onSubmit={handleForgotPassword}
            className="mt-md p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs"
          >
            <p className="font-label text-label-md text-main-text">Password Recovery</p>
            <div className="flex flex-col sm:flex-row gap-xs">
              <input
                type="email"
                required
                value={forgotEmail}
                onChange={(e) => setForgotEmail(e.target.value)}
                placeholder="Enter registered email"
                className="flex-1 h-[44px] px-sm rounded-md border border-border-line bg-card-surface"
              />
              <button
                type="submit"
                disabled={forgotBusy}
                className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-sm shrink-0"
              >
                {forgotBusy ? 'Sending...' : 'Request Reset'}
              </button>
            </div>
            {forgotStatus && (
              <p className="font-body text-label-sm text-muted-text">{forgotStatus}</p>
            )}
          </form>
        )}
      </div>
    </div>
  );
}
