import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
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
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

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
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 lg:grid-cols-12 gap-xl items-center">
      <div className="lg:col-span-6 bg-gradient-to-br from-deep-navy via-navy-surface to-electric-purple text-card-surface rounded-xl p-xl flex flex-col gap-md">
        <span className="px-sm py-micro rounded-full bg-card-surface/15 text-purple-light font-label text-label-sm uppercase w-fit">
          Event Ghuru Account
        </span>
        <h1 className="font-headline text-display-lg-mobile md:text-headline-lg">
          Discover. Book. Experience.
        </h1>
        <p className="font-body text-body-lg text-purple-light">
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
      </div>

      <div className="lg:col-span-6 bg-card-surface border border-border-line rounded-xl p-xl shadow-sm">
        <h2 className="font-headline text-headline-md text-main-text">Welcome back</h2>
        <p className="font-body text-body-md text-muted-text mb-md">
          Sign in to your Event Ghuru account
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
          <div className="mb-md p-sm rounded-md bg-error/15 text-error font-label text-label-md">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-md">
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Email Address</span>
            <input
              required
              type="email"
              autoComplete="email"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-[52px] px-sm rounded-md border border-border-line"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Password</span>
            <input
              required
              type="password"
              autoComplete="current-password"
              placeholder="Enter your password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-[52px] px-sm rounded-md border border-border-line"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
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
          <Link to="/help" className="text-muted-text hover:text-main-text">
            Need help signing in?
          </Link>
        </div>
      </div>
    </div>
  );
}
