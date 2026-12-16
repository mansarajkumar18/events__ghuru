import { useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import type { User } from '../../types';

export function LoginPage() {
  const { loginWithToken } = useAuth();
  const navigate = useNavigate();

  const [email, setEmail] = useState('aarav@eventghuru.in');
  const [password, setPassword] = useState('password123');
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
      if (res.user.role === 'ORGANIZER') navigate('/organizer/dashboard');
      else if (res.user.role === 'ADMIN') navigate('/admin/dashboard');
      else navigate('/');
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
          <p className="font-label text-purple-light uppercase text-label-sm">Demo Accounts (Seeded)</p>
          <button
            type="button"
            onClick={() => {
              setEmail('aarav@eventghuru.in');
              setPassword('password123');
            }}
            className="text-left hover:text-vibrant-orange"
          >
            Customer: <code>aarav@eventghuru.in</code> / <code>password123</code>
          </button>
          <button
            type="button"
            onClick={() => {
              setEmail('organizer@eventghuru.in');
              setPassword('password123');
            }}
            className="text-left hover:text-vibrant-orange"
          >
            Organizer: <code>organizer@eventghuru.in</code> / <code>password123</code>
          </button>
        </div>
      </div>

      <div className="lg:col-span-6 bg-card-surface border border-border-line rounded-xl p-xl shadow-sm">
        <h2 className="font-headline text-headline-md text-main-text">Welcome back</h2>
        <p className="font-body text-body-md text-muted-text mb-md">
          Sign in to your Event Ghuru account
        </p>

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
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-[52px] px-sm rounded-md border border-border-line"
            />
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-md bg-vibrant-orange text-deep-navy font-label text-label-lg hover:brightness-95"
          >
            {loading ? 'Signing In...' : 'Sign In'}
          </button>
        </form>

        <div className="mt-md pt-md border-t border-border-line flex flex-wrap justify-between gap-sm text-label-md font-label">
          <span>
            New here?{' '}
            <Link to="/register" className="text-electric-purple hover:underline">
              Create Profile
            </Link>
          </span>
          <Link to="/admin/login" className="text-muted-text hover:text-main-text">
            Admin 2FA Login →
          </Link>
        </div>
      </div>
    </div>
  );
}
