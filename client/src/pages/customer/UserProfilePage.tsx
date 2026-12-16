import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/api';
import { CITIES } from '../../context/CityContext';
import { EmptyState } from '../../components/ui/StateViews';
import type { User } from '../../types';

export function UserProfilePage() {
  const { user, refreshUser } = useAuth();
  const [name, setName] = useState(user?.name || '');
  const [phone, setPhone] = useState(user?.phone || '');
  const [city, setCity] = useState(user?.city || 'Chennai');
  const [savedMsg, setSavedMsg] = useState('');

  if (!user) {
    return (
      <div className="max-w-container-max mx-auto px-sm md:px-md py-2xl">
        <EmptyState
          icon="person"
          title="Sign in to manage your profile"
          message="View Ghuru Coins, saved attendees, and notification preferences."
          ctaLabel="Login"
          ctaTo="/login"
        />
      </div>
    );
  }

  const saveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    await apiFetch<{ user: User }>('/users/profile', {
      method: 'PATCH',
      body: JSON.stringify({ name, phone, city }),
    });
    await refreshUser();
    setSavedMsg('Profile preferences updated!');
  };

  return (
    <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      {/* Header Banner */}
      <section className="bg-deep-navy text-card-surface rounded-lg p-lg flex flex-wrap items-center justify-between gap-md">
        <div className="flex items-center gap-md">
          <span className="w-16 h-16 rounded-full bg-electric-purple text-card-surface font-headline text-headline-md inline-flex items-center justify-center">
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
            <p className="font-headline text-headline-md text-vibrant-orange tabular-nums">
              {user.ghuruCoins} Coins
            </p>
          </div>
          <span className="material-symbols-outlined text-[32px] text-vibrant-orange">toll</span>
        </div>
      </section>

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg">
        <form
          onSubmit={saveProfile}
          className="lg:col-span-7 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md"
        >
          <h2 className="font-headline text-title-md text-main-text">Preferences &amp; Contact</h2>
          {savedMsg && (
            <p className="font-label text-label-md text-success">{savedMsg}</p>
          )}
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
                <option key={c} value={c}>{c}</option>
              ))}
            </select>
          </label>
          <button
            type="submit"
            className="min-h-[48px] px-lg rounded-md bg-deep-navy text-card-surface font-label text-label-lg w-fit"
          >
            Save Preferences
          </button>
        </form>

        <div className="lg:col-span-5 flex flex-col gap-md">
          <section className="bg-gradient-to-br from-deep-navy to-electric-purple text-card-surface rounded-lg p-lg flex flex-col gap-xs">
            <h2 className="font-headline text-title-md">Invite friends, earn ₹100</h2>
            <p className="font-body text-body-md text-purple-light">
              Share your code <strong className="text-card-surface">GHURU-{user.name.slice(0, 4).toUpperCase()}</strong> and earn 100 Ghuru Coins on every friend&apos;s first booking.
            </p>
          </section>

          <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-sm">
            <h2 className="font-headline text-title-md text-main-text">
              Saved Attendees &amp; Quick Links
            </h2>
            {(user.savedAttendees || []).map((att, idx) => (
              <div key={idx} className="p-sm rounded-md bg-page-bg border border-border-line">
                <p className="font-label text-label-lg">{att.name}</p>
                <p className="font-body text-label-md text-muted-text">{att.email} • {att.phone}</p>
              </div>
            ))}
            <div className="flex flex-wrap gap-xs pt-xs">
              <Link to="/my-bookings" className="min-h-[40px] px-sm rounded-md bg-purple-light text-electric-purple font-label text-label-md inline-flex items-center">
                My Bookings
              </Link>
              <Link to="/organizer/kyc" className="min-h-[40px] px-sm rounded-md bg-page-bg border border-border-line font-label text-label-md inline-flex items-center">
                Become an Organizer
              </Link>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
