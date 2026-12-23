import { useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import { CITIES } from '../../context/CityContext';
import type { User } from '../../types';

const INTERESTS = ['Concerts', 'Comedy', 'Food Festivals', 'Sports', 'Workshops', 'Tech & Meetups', 'Arts & Culture'];

export function RegisterOnboardingPage() {
  const { loginWithToken } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const targetRole = params.get('role') === 'ORGANIZER' ? 'ORGANIZER' : 'USER';
  const rawReturnTo = params.get('returnTo') || '';
  const safeReturnTo = rawReturnTo.startsWith('/') && !rawReturnTo.startsWith('//') ? rawReturnTo : '';

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [phone, setPhone] = useState('');
  const [password, setPassword] = useState('');
  const [city, setCity] = useState('Chennai');
  const [interests, setInterests] = useState<string[]>(['Concerts', 'Comedy']);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const toggleInterest = (item: string) => {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{ token: string; user: User }>('/auth/register', {
        method: 'POST',
        body: JSON.stringify({ name, email, phone, password, city, interests, role: targetRole }),
      });
      loginWithToken(res.token, res.user);
      if (safeReturnTo) navigate(safeReturnTo, { replace: true });
      else if (res.user.role === 'ORGANIZER') navigate('/organizer/kyc', { replace: true });
      else navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Registration failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-2xl mx-auto px-sm md:px-md py-xl">
      <div className="bg-card-surface border border-border-line rounded-xl p-xl shadow-sm flex flex-col gap-md">
        <div>
          <span className="px-sm py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm uppercase">
            {targetRole === 'ORGANIZER'
              ? 'Organizer Account Onboarding'
              : 'Earn 100 Ghuru Coins on Signup'}
          </span>
          <h1 className="font-headline text-headline-lg text-main-text mt-xs">
            {targetRole === 'ORGANIZER'
              ? 'Register Your Organizer Account'
              : 'Create Your Event Ghuru Profile'}
          </h1>
        </div>

        {error && (
          <div className="p-sm rounded-md bg-error/15 text-error font-label text-label-md">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-md">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Full Name *</span>
              <input
                required
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter full name"
                className="h-[52px] px-sm rounded-md border border-border-line"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Phone Number</span>
              <input
                type="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 10-digit mobile number"
                className="h-[52px] px-sm rounded-md border border-border-line"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Email Address *</span>
              <input
                required
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-[52px] px-sm rounded-md border border-border-line"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Home City</span>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="h-[52px] px-sm rounded-md border border-border-line"
              >
                {CITIES.filter((c) => c !== 'All').map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-micro md:col-span-2">
              <span className="font-label text-label-md">Password *</span>
              <input
                required
                minLength={6}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="h-[52px] px-sm rounded-md border border-border-line"
              />
            </label>
          </div>

          <div className="flex flex-col gap-xs">
            <h2 className="font-headline text-title-md text-main-text">What do you love?</h2>
            <div className="flex flex-wrap gap-xs">
              {INTERESTS.map((item) => {
                const active = interests.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleInterest(item)}
                    className={`min-h-[40px] px-md rounded-full font-label text-label-md transition ${
                      active
                        ? 'bg-deep-navy text-card-surface'
                        : 'bg-page-bg border border-border-line text-main-text'
                    }`}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
          >
            {loading ? 'Creating Profile...' : 'Complete Registration'}
          </button>
        </form>

        <p className="text-center font-label text-label-md text-muted-text">
          Already registered?{' '}
          <Link
            to={safeReturnTo ? `/login?returnTo=${encodeURIComponent(safeReturnTo)}` : '/login'}
            className="text-electric-purple hover:underline"
          >
            Sign In
          </Link>
        </p>
      </div>
    </div>
  );
}
