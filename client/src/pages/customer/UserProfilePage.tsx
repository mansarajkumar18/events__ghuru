import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/api';
import { CITIES } from '../../context/CityContext';
import { formatDateTime } from '../../lib/format';
import { EmptyState } from '../../components/ui/StateViews';
import { SavedSearchAlertsManager } from '../../components/discovery/SavedSearchAlertBox';
import type { CoinTransactionDoc, User } from '../../types';

const INTEREST_OPTIONS = [
  'Concerts',
  'Comedy',
  'Food Festivals',
  'Sports',
  'Workshops',
  'Tech & Meetups',
  'Arts & Culture',
];

export function UserProfilePage() {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [city, setCity] = useState(user?.city || 'Chennai');
  const [interests, setInterests] = useState<string[]>(user?.interests || []);
  const [marketingOptIn, setMarketingOptIn] = useState<boolean>(user?.marketingOptIn ?? true);
  const [savedAttendees, setSavedAttendees] = useState<
    Array<{ name: string; email: string; phone: string }>
  >(user?.savedAttendees || []);

  const [newAttName, setNewAttName] = useState('');
  const [newAttEmail, setNewAttEmail] = useState('');
  const [newAttPhone, setNewAttPhone] = useState('');

  const [coinsData, setCoinsData] = useState<{
    balance: number;
    rules: string[];
    transactions: CoinTransactionDoc[];
  } | null>(null);

  const [savedMsg, setSavedMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (!user) return;
    setName(user.name || '');
    setPhone(user.phone || '');
    setCity(user.city || 'Chennai');
    setInterests(user.interests || []);
    setMarketingOptIn(user.marketingOptIn ?? true);
    setSavedAttendees(user.savedAttendees || []);

    apiFetch<{ balance: number; rules: string[]; transactions: CoinTransactionDoc[] }>(
      '/users/coins'
    )
      .then(setCoinsData)
      .catch(() => setCoinsData(null));
  }, [user?.id]);

  if (!user) {
    return (
      <div className="max-w-container-max mx-auto px-sm md:px-md py-2xl">
        <EmptyState
          icon="person"
          title="Sign in to manage your profile"
          message="View Ghuru Coins history, saved attendees, and notification preferences."
          ctaLabel="Login"
          ctaTo="/login?returnTo=/profile"
        />
      </div>
    );
  }

  const toggleInterest = (item: string) => {
    setInterests((prev) =>
      prev.includes(item) ? prev.filter((x) => x !== item) : [...prev, item]
    );
  };

  const persistProfile = async (
    nextAttendees = savedAttendees,
    msg = 'Profile preferences updated!'
  ) => {
    setSaving(true);
    setSavedMsg('');
    setErrorMsg('');
    try {
      await apiFetch<{ user: User }>('/users/profile', {
        method: 'PATCH',
        body: JSON.stringify({
          name,
          phone,
          city,
          interests,
          marketingOptIn,
          savedAttendees: nextAttendees,
        }),
      });
      await refreshUser();
      setSavedMsg(msg);
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Unable to save profile');
    } finally {
      setSaving(false);
    }
  };

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await persistProfile();
  };

  const addAttendee = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newAttName.trim() || !newAttEmail.trim()) return;
    const next = [
      ...savedAttendees,
      { name: newAttName.trim(), email: newAttEmail.trim(), phone: newAttPhone.trim() },
    ];
    setSavedAttendees(next);
    setNewAttName('');
    setNewAttEmail('');
    setNewAttPhone('');
    await persistProfile(next, 'Saved attendee added!');
  };

  const removeAttendee = async (idx: number) => {
    const next = savedAttendees.filter((_, i) => i !== idx);
    setSavedAttendees(next);
    await persistProfile(next, 'Saved attendee removed.');
  };

  const balance = coinsData?.balance ?? user.ghuruCoins;

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      {/* Header Banner */}
      <section className="bg-deep-navy text-card-surface rounded-lg p-lg flex flex-wrap items-center justify-between gap-md">
        <div className="flex items-center gap-md">
          <span className="w-16 h-16 rounded-full bg-electric-purple text-card-surface font-headline text-headline-md inline-flex items-center justify-center shrink-0">
            {user.name.slice(0, 2).toUpperCase()}
          </span>
          <div>
            <h1 className="font-headline text-headline-lg">{user.name}</h1>
            <p className="font-body text-body-md text-purple-light">
              {user.email} • {user.city}
            </p>
          </div>
        </div>
        <div className="bg-navy-surface border border-card-surface/15 rounded-lg p-md flex items-center gap-md">
          <div>
            <span className="font-label text-label-sm uppercase text-purple-light">
              Ghuru Coins Balance
            </span>
            <p className="font-headline text-headline-md text-card-surface tabular-nums">
              {balance} Coins
            </p>
          </div>
          <span className="material-symbols-outlined text-[32px] text-purple-light" aria-hidden="true">
            toll
          </span>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <form
          onSubmit={saveProfile}
          className="lg:col-span-7 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md"
        >
          <h2 className="font-headline text-title-md text-main-text">Preferences &amp; Contact</h2>
          {savedMsg && <p role="status" className="font-label text-label-md text-success">{savedMsg}</p>}
          {errorMsg && <p role="alert" className="font-label text-label-md text-error">{errorMsg}</p>}
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Full Name</span>
            <input
              type="text"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="h-[48px] px-sm rounded-md border border-border-line"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Phone</span>
            <input
              type="tel"
              value={phone}
              onChange={(e) => setPhone(e.target.value)}
              className="h-[48px] px-sm rounded-md border border-border-line"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Default City</span>
            <select
              value={city}
              onChange={(e) => setCity(e.target.value)}
              className="h-[48px] px-sm rounded-md border border-border-line"
            >
              {CITIES.filter((c) => c !== 'All').map((c) => (
                <option key={c} value={c}>
                  {c}
                </option>
              ))}
            </select>
          </label>

          <div className="flex flex-col gap-xs">
            <span className="font-label text-label-md">Event Interests</span>
            <div className="flex flex-wrap gap-xs">
              {INTEREST_OPTIONS.map((item) => {
                const active = interests.includes(item);
                return (
                  <button
                    key={item}
                    type="button"
                    onClick={() => toggleInterest(item)}
                    className={`min-h-[36px] px-sm rounded-full font-label text-label-sm transition ${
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

          <label className="flex items-start gap-xs p-sm rounded-md bg-page-bg border border-border-line cursor-pointer">
            <input
              type="checkbox"
              checked={marketingOptIn}
              onChange={(e) => setMarketingOptIn(e.target.checked)}
              className="mt-1 rounded text-electric-purple"
            />
            <span className="font-body text-label-md text-main-text">
              Receive notifications about new concerts, waitlist openings &amp; event reminders.
            </span>
          </label>

          <button
            type="submit"
            disabled={saving}
            className="min-h-[48px] px-lg rounded-md bg-deep-navy text-card-surface font-label text-label-lg w-fit disabled:opacity-60"
          >
            {saving ? 'Saving...' : 'Save Preferences'}
          </button>
        </form>

        <div className="lg:col-span-5 flex flex-col gap-md">
          {/* Ghuru Coins Rules & Real Transaction Ledger */}
          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <div className="flex items-center justify-between gap-xs">
              <h2 className="font-headline text-title-md text-main-text">Ghuru Coins Wallet</h2>
              <span className="px-xs py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm tabular-nums">
                {balance} Coins
              </span>
            </div>
            <ul className="list-disc pl-5 font-body text-label-md text-muted-text flex flex-col gap-micro">
              {(coinsData?.rules || [
                'Earn 100 Ghuru Coins on account registration.',
                'Earn 2% cashback in Coins on every confirmed booking.',
                'Checkout redemption is coming soon — earned Coins stay banked safely.',
              ]).map((r) => (
                <li key={r}>{r}</li>
              ))}
            </ul>
            <div className="border-t border-border-line pt-xs flex flex-col gap-xs">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Recent Coin History
              </span>
              {!coinsData || coinsData.transactions.length === 0 ? (
                <p className="font-body text-label-md text-muted-text">
                  {balance > 0
                    ? 'No individual ledger entries recorded for your opening balance yet. New bookings and rewards will log here automatically.'
                    : 'No coin transactions recorded yet.'}
                </p>
              ) : (
                <div className="flex flex-col gap-xs max-h-52 overflow-y-auto">
                  {coinsData.transactions.map((tx) => (
                    <div
                      key={tx.id}
                      className="flex items-center justify-between gap-xs p-xs rounded bg-page-bg border border-border-line text-label-sm"
                    >
                      <div className="min-w-0">
                        <p className="font-label text-main-text truncate">{tx.reason}</p>
                        <p className="text-muted-text tabular-nums">{formatDateTime(tx.createdAt)}</p>
                      </div>
                      <span
                        className={`font-price tabular-nums shrink-0 ${
                          tx.delta >= 0 ? 'text-success' : 'text-error'
                        }`}
                      >
                        {tx.delta >= 0 ? `+${tx.delta}` : tx.delta}
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </section>

          {/* Saved Attendees */}
          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">Saved Attendees</h2>
            {savedAttendees.length === 0 ? (
              <p className="font-body text-label-md text-muted-text">
                Add frequent companions for faster checkout fill.
              </p>
            ) : (
              savedAttendees.map((att, idx) => (
                <div
                  key={`${att.email}-${idx}`}
                  className="p-sm rounded-md bg-page-bg border border-border-line flex items-center justify-between gap-xs"
                >
                  <div className="min-w-0">
                    <p className="font-label text-label-lg truncate">{att.name}</p>
                    <p className="font-body text-label-sm text-muted-text truncate">
                      {att.email} {att.phone ? `• ${att.phone}` : ''}
                    </p>
                  </div>
                  <button
                    type="button"
                    aria-label={`Remove ${att.name}`}
                    onClick={() => removeAttendee(idx)}
                    className="text-muted-text hover:text-error shrink-0"
                  >
                    <span className="material-symbols-outlined text-[18px]">delete</span>
                  </button>
                </div>
              ))
            )}
            <form onSubmit={addAttendee} className="grid grid-cols-1 gap-xs pt-xs border-t border-border-line">
              <input
                type="text"
                placeholder="Companion full name"
                value={newAttName}
                onChange={(e) => setNewAttName(e.target.value)}
                className="h-[40px] px-sm rounded-md border border-border-line text-label-md"
              />
              <input
                type="email"
                placeholder="Email address"
                value={newAttEmail}
                onChange={(e) => setNewAttEmail(e.target.value)}
                className="h-[40px] px-sm rounded-md border border-border-line text-label-md"
              />
              <input
                type="tel"
                placeholder="Mobile (optional)"
                value={newAttPhone}
                onChange={(e) => setNewAttPhone(e.target.value)}
                className="h-[40px] px-sm rounded-md border border-border-line text-label-md"
              />
              <button
                type="submit"
                className="min-h-[40px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-sm w-fit"
              >
                Add Saved Attendee
              </button>
            </form>

            <SavedSearchAlertsManager />

            <div className="flex flex-wrap gap-xs pt-xs border-t border-border-line">
              <Link
                to="/my-bookings"
                className="min-h-[40px] px-sm rounded-md bg-purple-light text-electric-purple font-label text-label-md inline-flex items-center"
              >
                My Bookings
              </Link>
              <Link
                to="/reviews"
                className="min-h-[40px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-md inline-flex items-center"
              >
                My Reviews
              </Link>
              <Link
                to="/wishlist"
                className="min-h-[40px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-md inline-flex items-center"
              >
                Wishlist
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
