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
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [acceptedTerms, setAcceptedTerms] = useState(true);
  const [city, setCity] = useState('Chennai');
  const [interests, setInterests] = useState<string[]>(['Concerts', 'Comedy']);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const passwordStrength =
    password.length === 0
      ? null
      : password.length >= 10 && /[A-Z]/.test(password) && /\d/.test(password)
        ? { label: 'Strong', color: 'text-success' }
        : password.length >= 6
          ? { label: 'Good', color: 'text-warning' }
          : { label: 'Too short', color: 'text-error' };

  const toggleInterest = (item: string) => {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (password !== confirmPassword) {
      setError('Passwords do not match. Please re-enter carefully.');
      return;
    }
    if (!acceptedTerms) {
      setError('Please accept the Terms & Conditions and Privacy Policy to continue.');
      return;
    }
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
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl grid grid-cols-1 lg:grid-cols-12 gap-xl items-start eg-page-enter">
      <div className="relative overflow-hidden lg:col-span-5 bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface rounded-xl p-lg md:p-xl flex flex-col gap-md shadow-lg">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -bottom-24 left-0 h-64 w-64 rounded-full bg-electric-purple/25 blur-3xl"
        />
        <span className="relative px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase w-fit">
          {targetRole === 'ORGANIZER'
            ? 'Organizer Onboarding'
            : 'Event Ghuru Community'}
        </span>
        <h1 className="relative font-headline text-display-lg-mobile md:text-headline-lg">
          {targetRole === 'ORGANIZER'
            ? 'Register Your Organizer Account'
            : 'Join the Events Ghuru Community'}
        </h1>
        <p className="relative font-body text-body-lg text-purple-light">
          Discover events, book experiences and create unforgettable memories with upfront all-in pricing and instant QR tickets.
        </p>
      </div>

      <div className="lg:col-span-7 bg-card-surface border border-border-line rounded-xl p-lg md:p-xl shadow-md flex flex-col gap-md">
        <div>
          <h2 className="font-headline text-headline-md text-main-text">
            {targetRole === 'ORGANIZER' ? 'Organizer Profile Details' : 'Create Your Account'}
          </h2>
          <p className="font-body text-body-sm text-secondary-text">
            Quick setup — personalize your home feed with your city and favorite moods.
          </p>
        </div>

        {error && (
          <div role="alert" className="p-sm rounded-md bg-error/15 border border-error/25 text-error font-label text-label-md">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-md">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-sm">
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md text-main-text">Full Name *</span>
              <input
                required
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="Enter full name"
                className="h-[52px] px-sm rounded-md border border-border-line bg-page-bg/40 focus:bg-card-surface focus:border-electric-purple transition-colors"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md text-main-text">Phone Number</span>
              <input
                type="tel"
                autoComplete="tel"
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="+91 10-digit mobile number"
                className="h-[52px] px-sm rounded-md border border-border-line bg-page-bg/40 focus:bg-card-surface focus:border-electric-purple transition-colors"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md text-main-text">Email Address *</span>
              <input
                required
                type="email"
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="h-[52px] px-sm rounded-md border border-border-line bg-page-bg/40 focus:bg-card-surface focus:border-electric-purple transition-colors"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md text-main-text">Home City</span>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="h-[52px] px-sm rounded-md border border-border-line bg-page-bg/40 focus:bg-card-surface focus:border-electric-purple transition-colors"
              >
                {CITIES.filter((c) => c !== 'All').map((c) => (
                  <option key={c} value={c}>{c}</option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md text-main-text">Password *</span>
              <div className="relative flex items-center">
                <input
                  required
                  minLength={6}
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="Minimum 6 characters"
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
              {passwordStrength && (
                <span className={`font-label text-label-sm ${passwordStrength.color}`}>
                  Password strength: {passwordStrength.label}
                </span>
              )}
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md text-main-text">Confirm Password *</span>
              <input
                required
                minLength={6}
                type={showPassword ? 'text' : 'password'}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                placeholder="Re-enter password"
                className="h-[52px] px-sm rounded-md border border-border-line bg-page-bg/40 focus:bg-card-surface focus:border-electric-purple transition-colors"
              />
            </label>
          </div>

          <div className="flex flex-col gap-xs">
            <h3 className="font-headline text-title-md text-main-text">What do you love?</h3>
            <div className="flex flex-wrap gap-xs">
              {INTERESTS.map((item) => {
                const active = interests.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    aria-pressed={active}
                    onClick={() => toggleInterest(item)}
                    className={`min-h-[44px] px-md rounded-full font-label text-label-md transition-colors motion-reduce:transition-none ${
                      active
                        ? 'bg-deep-navy text-card-surface'
                        : 'bg-page-bg border border-border-line text-main-text hover:border-electric-purple'
                    }`}
                  >
                    {item}
                  </button>
                );
              })}
            </div>
          </div>

          <label className="flex items-start gap-xs font-body text-body-sm text-secondary-text cursor-pointer">
            <input
              type="checkbox"
              checked={acceptedTerms}
              onChange={(e) => setAcceptedTerms(e.target.checked)}
              className="mt-1 w-4 h-4 accent-electric-purple"
            />
            <span>
              I agree to the{' '}
              <Link to="/terms" className="text-electric-purple hover:underline">
                Terms &amp; Conditions
              </Link>{' '}
              and{' '}
              <Link to="/privacy" className="text-electric-purple hover:underline">
                Privacy Policy
              </Link>
              .
            </span>
          </label>

          <button
            type="submit"
            disabled={loading}
            className="w-full min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:bg-purple-deep active:scale-[0.98] transition-all duration-150 motion-reduce:transition-none disabled:opacity-60 disabled:cursor-not-allowed"
          >
            {loading ? 'Creating Profile...' : 'Create Account'}
          </button>
        </form>

        <p className="text-center font-label text-label-md text-secondary-text">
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
