import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { apiFetch } from '../../lib/api';
import { useAuth } from '../../context/AuthContext';
import {
  TESTING_DEMO_ACCOUNTS,
  computeTestingTotpCode,
  getTotpSecondsRemaining,
} from '../../config/testingDemoCreds';
import type { User } from '../../types';

export function AdminLoginPage() {
  const { loginWithToken } = useAuth();
  const navigate = useNavigate();
  const [params] = useSearchParams();
  const rawReturnTo = params.get('returnTo') || '';
  const safeReturnTo =
    rawReturnTo.startsWith('/admin') && !rawReturnTo.startsWith('//')
      ? rawReturnTo
      : '/admin/dashboard';

  useEffect(() => {
    const prevTitle = document.title;
    document.title = 'Admin Sign In — Event Ghuru Control';
    let robots = document.querySelector('meta[name="robots"]');
    const created = !robots;
    if (!robots) {
      robots = document.createElement('meta');
      robots.setAttribute('name', 'robots');
      document.head.appendChild(robots);
    }
    const prevContent = robots.getAttribute('content');
    robots.setAttribute('content', 'noindex, nofollow');
    return () => {
      document.title = prevTitle;
      if (created) robots?.remove();
      else if (prevContent !== null) robots?.setAttribute('content', prevContent);
      else robots?.removeAttribute('content');
    };
  }, []);

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [totpCode, setTotpCode] = useState('');
  const [useRecovery, setUseRecovery] = useState(false);
  const [recoveryCode, setRecoveryCode] = useState('');
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [liveDemoTotp, setLiveDemoTotp] = useState('');
  const [totpSecs, setTotpSecs] = useState(getTotpSecondsRemaining());

  useEffect(() => {
    let active = true;
    const tick = async () => {
      try {
        const code = await computeTestingTotpCode(TESTING_DEMO_ACCOUNTS.admin.totpSecret);
        if (active) {
          setLiveDemoTotp(code);
          setTotpSecs(getTotpSecondsRemaining());
        }
      } catch {
        // ignore WebCrypto errors in unsupported contexts
      }
    };
    tick();
    const id = window.setInterval(tick, 1000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, []);

  const fillDemoAdmin = async () => {
    setUseRecovery(false);
    setEmail(TESTING_DEMO_ACCOUNTS.admin.email);
    setPassword(TESTING_DEMO_ACCOUNTS.admin.password);
    const code = await computeTestingTotpCode(TESTING_DEMO_ACCOUNTS.admin.totpSecret);
    setTotpCode(code);
    setLiveDemoTotp(code);
    setError('');
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLoading(true);
    setError('');
    try {
      const res = await apiFetch<{
        token: string;
        user: User;
        requiresTotpEnrollment?: boolean;
      }>('/auth/admin-login', {
        method: 'POST',
        body: JSON.stringify(
          useRecovery
            ? { email, password, recoveryCode }
            : { email, password, totpCode }
        ),
      });
      loginWithToken(res.token, res.user);
      navigate(res.requiresTotpEnrollment ? '/admin/security?enroll=1' : safeReturnTo, {
        replace: true,
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Admin authentication failed');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-deep-navy text-card-surface flex items-center justify-center p-md">
      <div className="w-full max-w-md bg-navy-surface border border-card-surface/15 rounded-xl p-xl flex flex-col gap-md shadow-2xl">
        <div className="flex items-center gap-xs">
          <span className="w-10 h-10 rounded-sm bg-electric-purple inline-flex items-center justify-center">
            <span className="material-symbols-outlined" aria-hidden="true">admin_panel_settings</span>
          </span>
          <div>
            <h1 className="font-headline text-title-md">Event Ghuru Control</h1>
            <p className="font-label text-label-sm uppercase text-purple-light">
              2FA Hardware / TOTP Enforced
            </p>
          </div>
        </div>

        {error && (
          <div className="p-sm rounded-md bg-error/20 text-card-surface font-label text-label-md border border-error">
            {error}
          </div>
        )}

        <form onSubmit={handleSubmit} className="flex flex-col gap-sm">
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md text-purple-light">Admin Email</span>
            <input
              required
              type="email"
              autoComplete="email"
              placeholder="admin@company.in"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="h-[48px] px-sm rounded-md bg-deep-navy border border-card-surface/20 text-card-surface"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md text-purple-light">Password</span>
            <input
              required
              type="password"
              autoComplete="current-password"
              placeholder="Enter admin password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              className="h-[48px] px-sm rounded-md bg-deep-navy border border-card-surface/20 text-card-surface"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <div className="flex justify-between items-center">
              <span className="font-label text-label-md text-purple-light">
                {useRecovery
                  ? 'Single-Use Recovery Code'
                  : '6-Digit Authenticator Code'}
              </span>
              <button
                type="button"
                onClick={() => setUseRecovery((v) => !v)}
                className="text-xs text-vibrant-orange hover:underline"
              >
                {useRecovery ? 'Use 6-Digit TOTP' : 'Use Recovery Code'}
              </button>
            </div>
            {useRecovery ? (
              <input
                required
                type="text"
                value={recoveryCode}
                onChange={(e) => setRecoveryCode(e.target.value)}
                placeholder="XXXX-XXXX"
                className="h-[48px] px-sm rounded-md bg-deep-navy border border-card-surface/20 text-card-surface font-price tracking-widest text-center text-title-md uppercase"
              />
            ) : (
              <input
                required
                type="text"
                inputMode="numeric"
                autoComplete="one-time-code"
                maxLength={6}
                placeholder="000000"
                value={totpCode}
                onChange={(e) => setTotpCode(e.target.value)}
                className="h-[48px] px-sm rounded-md bg-deep-navy border border-card-surface/20 text-card-surface font-price tracking-widest text-center text-title-md tabular-nums"
              />
            )}
          </label>

          <button
            type="submit"
            disabled={loading}
            className="mt-xs min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
          >
            {loading ? 'Verifying 2FA...' : 'Verify & Enter Control Center'}
          </button>
        </form>

        {/* TEMPORARY TESTING DEMO BOX — REMOVE BEFORE PRODUCTION LAUNCH */}
        <div className="rounded-lg bg-deep-navy/80 border border-electric-purple/40 p-sm flex flex-col gap-xs text-label-sm">
          <div className="flex items-center justify-between gap-xs">
            <span className="font-label uppercase text-purple-light">
              Testing Phase Admin Demo
            </span>
            <span className="px-xs py-0.5 rounded bg-electric-purple/25 text-purple-light tabular-nums whitespace-nowrap shrink-0">
              {liveDemoTotp ? `TOTP ${liveDemoTotp} (${totpSecs}s)` : 'Temporary QA'}
            </span>
          </div>
          <p className="text-purple-light/90">
            Email: <code className="whitespace-nowrap">{TESTING_DEMO_ACCOUNTS.admin.email}</code>
          </p>
          <p className="text-purple-light/90">
            Pass: <code className="whitespace-nowrap">{TESTING_DEMO_ACCOUNTS.admin.password}</code>
          </p>
          <p className="text-purple-light/80">
            TOTP Key: <code className="whitespace-nowrap">{TESTING_DEMO_ACCOUNTS.admin.totpSecret}</code>
          </p>
          <button
            type="button"
            onClick={fillDemoAdmin}
            className="min-h-[38px] px-sm rounded-md bg-navy-surface border border-electric-purple/50 text-card-surface font-label hover:bg-electric-purple/25 transition"
          >
            Fill Test Admin Credentials
          </button>
        </div>

        <Link to="/" className="text-center font-label text-label-md text-purple-light hover:underline">
          ← Back to Customer Marketplace
        </Link>
      </div>
    </div>
  );
}
