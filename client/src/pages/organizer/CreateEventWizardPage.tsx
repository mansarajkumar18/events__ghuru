import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { OrganizerLayout } from '../../components/layout/OrganizerLayout';
import { apiFetch } from '../../lib/api';
import { CITIES } from '../../context/CityContext';
import { ImageUploadCropper } from '../../components/ui/ImageUploadCropper';

const CATEGORIES = ['Concerts', 'Comedy', 'Food Festivals', 'Sports', 'Workshops', 'Tech & Meetups', 'Arts & Culture'];

export function CreateEventWizardPage() {
  const navigate = useNavigate();
  const [title, setTitle] = useState('');
  const [subtitle, setSubtitle] = useState('');
  const [category, setCategory] = useState('Concerts');
  const [city, setCity] = useState('Chennai');
  const [venueName, setVenueName] = useState('');
  const [dateDisplay, setDateDisplay] = useState('Sat, 26 Dec 2026 • 7:00 PM IST');
  const [description, setDescription] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [coverAlt, setCoverAlt] = useState('');
  const [tierName, setTierName] = useState('General Admission');
  const [tierPrice, setTierPrice] = useState(799);
  const [tierCapacity, setTierCapacity] = useState(250);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');

  const handlePublish = async (publishMode: 'SUBMIT' | 'DRAFT') => {
    setSubmitting(true);
    setError('');
    try {
      await apiFetch('/organizer/events', {
        method: 'POST',
        body: JSON.stringify({
          title,
          subtitle,
          category,
          city,
          venueName,
          dateDisplay,
          description,
          coverImage: coverImage || undefined,
          coverAlt: coverAlt || undefined,
          publishMode,
          ticketTiers: [
            {
              tierId: 'tier-1',
              name: tierName,
              description: 'Instant QR ticket with verified entry',
              priceInr: Number(tierPrice),
              capacity: Number(tierCapacity),
              sold: 0,
              perks: ['Instant QR entry'],
              status: 'AVAILABLE',
            },
          ],
        }),
      });
      navigate('/organizer/dashboard');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create event');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <OrganizerLayout>
      <div>
        <h1 className="font-headline text-headline-lg text-main-text">Create Event Wizard</h1>
        <p className="font-body text-body-md text-muted-text">
          Configure event details, ticket tiers &amp; venue information, then submit for Admin Approval.
        </p>
      </div>

      {error && <div className="p-sm rounded-md bg-error/15 text-error font-label text-label-md">{error}</div>}

      <div className="grid grid-cols-1 lg:grid-cols-12 gap-lg items-start">
        <div className="lg:col-span-8 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <h2 className="font-headline text-title-md text-main-text">Event Description &amp; Venue</h2>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Event Title *</span>
            <input
              required
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="e.g., Indie Monsoon Unplugged — Besant Nagar"
              className="h-[48px] px-sm rounded-md border border-border-line"
            />
          </label>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Tagline / Subtitle</span>
            <input
              type="text"
              value={subtitle}
              onChange={(e) => setSubtitle(e.target.value)}
              placeholder="2-hour acoustic night with curated artisan food stalls"
              className="h-[48px] px-sm rounded-md border border-border-line"
            />
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-sm">
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Category</span>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value)}
                className="h-[48px] px-sm rounded-md border border-border-line"
              >
                {CATEGORIES.map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">City</span>
              <select
                value={city}
                onChange={(e) => setCity(e.target.value)}
                className="h-[48px] px-sm rounded-md border border-border-line"
              >
                {CITIES.filter((c) => c !== 'All').map((c) => <option key={c} value={c}>{c}</option>)}
              </select>
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Venue Name *</span>
              <input
                required
                type="text"
                value={venueName}
                onChange={(e) => setVenueName(e.target.value)}
                placeholder="Phoenix Marketcity Courtyard"
                className="h-[48px] px-sm rounded-md border border-border-line"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Date &amp; Time (IST)</span>
              <input
                type="text"
                value={dateDisplay}
                onChange={(e) => setDateDisplay(e.target.value)}
                className="h-[48px] px-sm rounded-md border border-border-line"
              />
            </label>
          </div>
          <label className="flex flex-col gap-micro">
            <span className="font-label text-label-md">Full Event Description *</span>
            <textarea
              required
              rows={4}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Describe the lineup, gate opening timings, seating, and entry guidelines..."
              className="p-sm rounded-md border border-border-line"
            />
          </label>

          <ImageUploadCropper
            value={coverImage}
            altValue={coverAlt}
            onChange={(url, alt) => {
              setCoverImage(url);
              setCoverAlt(alt);
            }}
          />

          <div className="border-t border-border-line pt-md grid grid-cols-1 sm:grid-cols-3 gap-sm">
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Primary Tier Name</span>
              <input
                type="text"
                value={tierName}
                onChange={(e) => setTierName(e.target.value)}
                className="h-[48px] px-sm rounded-md border border-border-line"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Price (₹)</span>
              <input
                type="number"
                value={tierPrice}
                onChange={(e) => setTierPrice(Number(e.target.value))}
                className="h-[48px] px-sm rounded-md border border-border-line tabular-nums"
              />
            </label>
            <label className="flex flex-col gap-micro">
              <span className="font-label text-label-md">Capacity</span>
              <input
                type="number"
                value={tierCapacity}
                onChange={(e) => setTierCapacity(Number(e.target.value))}
                className="h-[48px] px-sm rounded-md border border-border-line tabular-nums"
              />
            </label>
          </div>
        </div>

        {/* Checklist Sidebar */}
        <aside className="lg:col-span-4 bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <h2 className="font-headline text-title-md text-main-text">Publish Checklist</h2>
          <ul className="flex flex-col gap-xs text-body-md">
            <li className="flex items-center gap-xs">
              <span className={`material-symbols-outlined text-[18px] ${title ? 'text-success' : 'text-muted-text'}`}>
                check_circle
              </span>
              Event title &amp; venue set
            </li>
            <li className="flex items-center gap-xs">
              <span className={`material-symbols-outlined text-[18px] ${description ? 'text-success' : 'text-muted-text'}`}>
                check_circle
              </span>
              Full description provided
            </li>
            <li className="flex items-center gap-xs">
              <span className={`material-symbols-outlined text-[18px] ${coverImage ? 'text-success' : 'text-muted-text'}`}>
                check_circle
              </span>
              16:10 cover photo uploaded ({coverImage ? 'Custom ready' : 'Category default'})
            </li>
            <li className="flex items-center gap-xs">
              <span className="material-symbols-outlined text-[18px] text-success">check_circle</span>
              Transparent INR pricing configured
            </li>
          </ul>

          <button
            type="button"
            disabled={submitting}
            onClick={() => handlePublish('SUBMIT')}
            className="w-full min-h-[48px] rounded-md bg-electric-purple text-card-surface font-label text-label-lg hover:brightness-110 transition"
          >
            {submitting ? 'Submitting...' : 'Submit for Approval'}
          </button>
          <button
            type="button"
            disabled={submitting}
            onClick={() => handlePublish('DRAFT')}
            className="w-full min-h-[44px] rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-md"
          >
            Save as Draft
          </button>
        </aside>
      </div>
    </OrganizerLayout>
  );
}
