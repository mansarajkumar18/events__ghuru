import { useEffect, useState } from 'react';
import { Button, ButtonLink, Card, FilterChip, FormField, INPUT_CLASS, Tooltip } from '../../components/ui/Primitives';
import { StatusPill } from '../../components/ui/StatusPill';
import { KpiCard } from '../../components/ui/KpiCard';
import { EventCard } from '../../components/ui/EventCard';
import {
  CardSkeleton,
  EmptyState,
  ErrorRetry,
  PastEventState,
  SoldOutState,
} from '../../components/ui/StateViews';
import {
  CategoryTile,
  CitySelector,
  CityTile,
  PriceBlock,
  RatingBlock,
  TrustBadge,
  WishlistButton,
} from '../../components/ui/DiscoveryTiles';
import {
  ActiveFilterChips,
  FilterFacetGroup,
  PaginationBar,
  SortSelect,
} from '../../components/ui/DiscoveryControls';
import { CommandPalette, Drawer, Modal, ToastBanner } from '../../components/ui/Overlays';
import { DataTable, FunnelChart, QueueRow, TrendChart } from '../../components/ui/DataTable';
import {
  GroupAvatarStack,
  MediaUploadCard,
  PlanTimelineCard,
  QrPassCard,
  SplitPayRow,
  Stepper,
  TrustPassportCard,
  VoteBar,
} from '../../components/ui/FlowPrimitives';
import { SearchAutocompleteInput } from '../../components/ui/SearchAutocompleteInput';
import type { EventDoc } from '../../types';
import { formatDateTimeIst, formatInr } from '../../lib/format';

const SAMPLE_EVENT: EventDoc = {
  _id: 'gallery-ev-1',
  slug: 'anirudh-live-in-concert-chennai',
  title: 'Anirudh Live in Concert — Hukum World Tour',
  subtitle: 'Full stadium production with live orchestra',
  category: 'Concerts',
  moodTags: ['This Weekend', 'Concerts'],
  city: 'Chennai',
  neighborhood: 'Nandanam',
  venueName: 'YMCA Grounds',
  address: 'Nandanam, Chennai',
  distanceKm: 2.5,
  lat: 13.0358,
  lng: 80.2442,
  coverImage: '/media/events/concerts.jpg',
  galleryImages: [],
  dateBadge: 'SAT • 26 DEC',
  dateDisplay: formatDateTimeIst('2026-12-26T13:00:00.000Z'),
  startAt: '2026-12-26T13:00:00.000Z',
  timeBucket: 'THIS_WEEKEND',
  availabilityStatus: 'FAST_FILLING',
  status: 'LIVE',
  featured: true,
  trending: true,
  reasonTag: 'Instant QR ticket',
  minPriceInr: 1499,
  minAllInPriceInr: 1613,
  ratingAvg: 4.9,
  ratingCount: 128,
  organizerPgId: 'org-1',
  organizerName: 'Noise & Grains Live',
  organizerVerified: true,
  description: 'Sample gallery preview event.',
  highlights: ['Instant QR Pass', 'No-Surprise All-In Price'],
  lineup: [],
  sessions: [],
  ticketTiers: [],
  addOns: [],
};

const CONTRAST_AUDIT = [
  { pair: 'Primary Text on Card (#111827 / #FFFFFF)', ratio: '17.74:1', grade: 'WCAG AAA' },
  { pair: 'Secondary Body on Card (#4B5563 / #FFFFFF)', ratio: '7.56:1', grade: 'WCAG AAA (Min Floor)' },
  { pair: 'Caption Text on Card (#6B7280 / #FFFFFF)', ratio: '4.83:1', grade: 'WCAG AA (>=13px only)' },
  { pair: 'White Text on Navy Anchor (#FFFFFF / #0B1026)', ratio: '18.92:1', grade: 'WCAG AAA' },
  { pair: 'White Text on Deep Purple (#FFFFFF / #5B21B6)', ratio: '9.54:1', grade: 'WCAG AAA' },
  { pair: 'Navy Text on Orange Book CTA (#0B1026 / #FF6B1A)', ratio: '6.61:1', grade: 'WCAG AA Bold' },
];

export function DesignSystemGalleryPage() {
  const [roleTheme, setRoleTheme] = useState<'customer' | 'organizer' | 'admin'>('customer');
  const [reducedMotion, setReducedMotion] = useState(false);
  const [demoState, setDemoState] = useState<'default' | 'loading' | 'empty' | 'error'>('default');
  const [city, setCity] = useState('Chennai');
  const [searchQ, setSearchQ] = useState('');
  const [mood, setMood] = useState('weekend');
  const [facet, setFacet] = useState('Concerts');
  const [sort, setSort] = useState('recommended');
  const [page, setPage] = useState(1);
  const [saved, setSaved] = useState(false);
  const [drawerOpen, setDrawerOpen] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [cmdOpen, setCmdOpen] = useState(false);
  const [toastMsg, setToastMsg] = useState('Saved design configuration snapshot.');

  useEffect(() => {
    const root = document.documentElement;
    if (reducedMotion) root.setAttribute('data-reduced-motion', 'true');
    else root.removeAttribute('data-reduced-motion');
    return () => root.removeAttribute('data-reduced-motion');
  }, [reducedMotion]);

  const tableRows =
    demoState === 'empty'
      ? []
      : [
          { id: 'r1', code: 'EG-84920A', event: 'Anirudh Live — Chennai', amount: 6358, status: 'CAPTURED' },
          { id: 'r2', code: 'EG-71042C', event: 'Alexander Babu Live', amount: 860, status: 'CAPTURED' },
          { id: 'r3', code: 'EG-66219K', event: 'Alexander Babu Live', amount: 1613, status: 'WEBHOOK_MISSED' },
        ];

  return (
    <div data-role-theme={roleTheme} className="min-h-screen bg-page-bg text-main-text">
      <header className="bg-deep-navy text-card-surface border-b border-navy-surface sticky top-0 z-30">
        <div className="max-w-container-max mx-auto px-sm md:px-md py-sm flex flex-wrap items-center justify-between gap-sm">
          <div>
            <span className="font-label text-label-sm uppercase text-purple-light">
              Internal System Reference • Phase 2
            </span>
            <h1 className="font-headline text-headline-md text-card-surface">
              Event Ghuru Component &amp; Token Gallery
            </h1>
          </div>

          <div className="flex flex-wrap items-center gap-xs">
            <div className="inline-flex rounded-md bg-navy-surface p-micro" role="group" aria-label="Role temperature preview">
              {(['customer', 'organizer', 'admin'] as const).map((r) => (
                <button
                  key={r}
                  type="button"
                  onClick={() => setRoleTheme(r)}
                  className={`min-h-[36px] px-sm rounded-sm font-label text-label-sm capitalize transition ${
                    roleTheme === r ? 'bg-electric-purple text-card-surface' : 'text-purple-light'
                  }`}
                >
                  {r}
                </button>
              ))}
            </div>

            <button
              type="button"
              onClick={() => setReducedMotion((v) => !v)}
              aria-pressed={reducedMotion}
              className={`min-h-[44px] px-sm rounded-md font-label text-label-sm border ${
                reducedMotion
                  ? 'bg-vibrant-orange text-deep-navy border-vibrant-orange'
                  : 'bg-navy-surface text-card-surface border-card-surface/20'
              }`}
            >
              {reducedMotion ? 'Reduced Motion: ON' : 'Reduced Motion: OFF'}
            </button>
          </div>
        </div>
      </header>

      <main className="max-w-container-max mx-auto px-sm md:px-md py-lg flex flex-col gap-xl">
        {/* Global Gallery State Switcher */}
        <section className="bg-card-surface border border-border-line rounded-lg p-md shadow-sm flex flex-wrap items-center justify-between gap-sm">
          <div>
            <h2 className="font-headline text-title-md text-main-text">Global State Tester</h2>
            <p className="font-body text-body-sm text-secondary-text">
              Toggle loading, empty, error, and active component states across data widgets.
            </p>
          </div>
          <div className="flex flex-wrap gap-xs">
            {(['default', 'loading', 'empty', 'error'] as const).map((st) => (
              <FilterChip key={st} active={demoState === st} onClick={() => setDemoState(st)}>
                State: {st}
              </FilterChip>
            ))}
          </div>
        </section>

        {/* 1. Buttons & Status Pills */}
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-lg text-main-text">1. Actions, Chips &amp; Status</h2>
          <Card className="p-md flex flex-col gap-md">
            <div className="flex flex-wrap items-center gap-sm">
              <Button variant="book" size="lg">Book Tickets (Orange CTA Only)</Button>
              <Button variant="primary">Primary Action</Button>
              <Button variant="navy">Navy Action</Button>
              <Button variant="secondary">Secondary</Button>
              <Button variant="danger">Destructive</Button>
              <Button variant="primary" loading>Processing</Button>
              <Button variant="book" disabled>Disabled Book</Button>
              <Tooltip content="All-in price includes base ticket, convenience fee & GST.">
                <Button variant="secondary" size="sm">Hover / Focus Tooltip</Button>
              </Tooltip>
              <ButtonLink to="/" variant="ghost">Back Home</ButtonLink>
            </div>
            <div className="flex flex-wrap items-center gap-xs">
              <StatusPill label="Available / Capt." tone="success" />
              <StatusPill label="Fast Filling / Pending" tone="warning" />
              <StatusPill label="Sold Out / Critical" tone="error" />
              <StatusPill label="Featured / Studio" tone="purple" />
              <StatusPill label="Info" tone="info" />
              <StatusPill label="Neutral / Ended" tone="neutral" />
            </div>
          </Card>
        </section>

        {/* 2. Discovery Header Controls, Search & Facets */}
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-lg text-main-text">2. Discovery Controls &amp; City Accents</h2>
          <Card className="p-md flex flex-col gap-md">
            <div className="flex flex-wrap items-center gap-sm">
              <CitySelector cities={['Chennai', 'Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad', 'All']} value={city} onChange={setCity} variant="light" />
              <div className="flex-1 min-w-[240px] border border-border-line rounded-md px-sm min-h-[44px] flex items-center">
                <SearchAutocompleteInput value={searchQ} onChange={setSearchQ} city={city} placeholder="Search events, venues, artists..." onPickQuery={(q) => setSearchQ(q)} />
              </div>
              <SortSelect
                value={sort}
                onChange={setSort}
                options={[
                  { value: 'recommended', label: 'Recommended' },
                  { value: 'soonest', label: 'Soonest' },
                  { value: 'price_asc', label: 'Price: Low to High' },
                ]}
              />
            </div>

            <div className="flex flex-wrap gap-xs">
              {[
                ['tonight', 'Tonight', 'bolt'],
                ['weekend', 'This Weekend', 'weekend'],
                ['under499', 'Under ₹499', 'sell'],
                ['family', 'Family', 'family_restroom'],
              ].map(([id, label, icon]) => (
                <FilterChip key={id} icon={icon} active={mood === id} onClick={() => setMood(id)}>
                  {label}
                </FilterChip>
              ))}
            </div>

            <FilterFacetGroup
              title="Category Facet"
              selected={facet}
              onSelect={setFacet}
              options={[
                { value: 'Concerts', label: 'Concerts', count: 2 },
                { value: 'Comedy', label: 'Comedy', count: 1 },
                { value: 'Workshops', label: 'Workshops', count: 1 },
                { value: 'Tech & Meetups', label: 'Tech & Meetups', count: 1 },
              ]}
            />

            <ActiveFilterChips
              chips={[
                { key: 'city', label: `City: ${city}`, onRemove: () => setCity('All') },
                { key: 'cat', label: `Category: ${facet}`, onRemove: () => setFacet('All') },
              ]}
              onClearAll={() => {
                setCity('All');
                setFacet('All');
              }}
            />
          </Card>

          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-5 gap-sm">
            {['Chennai', 'Bengaluru', 'Mumbai', 'Delhi NCR', 'Hyderabad'].map((ct, i) => (
              <CityTile key={ct} name={ct} eventCount={i === 0 ? 3 : 1} selected={city === ct} onClick={() => setCity(ct)} />
            ))}
          </div>

          <div className="grid grid-cols-2 sm:grid-cols-4 gap-sm">
            <CategoryTile name="Concerts" description="Live arena tours & acoustics" count={2} to="/explore?category=Concerts" />
            <CategoryTile name="Comedy" description="Stand-up specials & club nights" count={1} to="/explore?category=Comedy" />
            <CategoryTile name="Workshops" description="Hands-on pottery & studio sessions" count={1} to="/explore?category=Workshops" />
            <CategoryTile name="Sports" description="Club screenings launching soon" count={0} to="/explore" disabled />
          </div>
        </section>

        {/* 3. Event Cards (All 4 Variants + States) */}
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-lg text-main-text">3. Event Card Variants (Poster, Compact, List, Map)</h2>
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-md">
            <EventCard event={SAMPLE_EVENT} variant="poster" wishlisted={saved} onToggleWishlist={() => setSaved((s) => !s)} loading={demoState === 'loading'} />
            <EventCard event={{ ...SAMPLE_EVENT, _id: 'g2', title: 'Alexander Babu — Sold Out Preview', availabilityStatus: 'SOLD_OUT', isSoldOut: true }} variant="poster" loading={demoState === 'loading'} />
            <EventCard event={{ ...SAMPLE_EVENT, _id: 'g3', title: 'Past Archive Show — Ended State', isEnded: true }} variant="poster" loading={demoState === 'loading'} />
          </div>
          <EventCard event={SAMPLE_EVENT} variant="list" wishlisted={saved} onToggleWishlist={() => setSaved((s) => !s)} />
          <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
            <EventCard event={SAMPLE_EVENT} variant="compact" />
            <EventCard event={SAMPLE_EVENT} variant="map" />
          </div>
        </section>

        {/* 4. Pricing, Trust, Ratings, States, Overlays */}
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-lg text-main-text">4. Pricing Breakup, States &amp; Overlays</h2>
          <Card className="p-md flex flex-wrap items-start justify-between gap-md">
            <PriceBlock baseInr={1499} convenienceFeeInr={97} gstInr={17} discountInr={0} />
            <div className="flex flex-col gap-xs">
              <TrustBadge verified label="KYC Verified Organizer" />
              <RatingBlock avg={4.9} count={128} />
            </div>
            <WishlistButton saved={saved} onToggle={() => setSaved((v) => !v)} />
            <div className="flex flex-wrap gap-xs">
              <Button variant="secondary" onClick={() => setDrawerOpen(true)}>Open Drawer</Button>
              <Button variant="secondary" onClick={() => setModalOpen(true)}>Open Modal</Button>
              <Button variant="primary" onClick={() => setCmdOpen(true)}>Open Command Palette (Ctrl+K)</Button>
            </div>
          </Card>

          {toastMsg && <ToastBanner tone="success" message={toastMsg} onDismiss={() => setToastMsg('')} />}
          {demoState === 'loading' && <CardSkeleton count={3} />}
          {demoState === 'empty' && <EmptyState title="No Events in Selected Filter" message="Switch cities or clear dates to discover live events across India." ctaLabel="Reset Filters" onAction={() => setDemoState('default')} />}
          {demoState === 'error' && <ErrorRetry message="Timed out communicating with backend." onRetry={() => setDemoState('default')} />}
          <SoldOutState eventTitle={SAMPLE_EVENT.title} onJoinWaitlist={() => {}} />
          <PastEventState eventTitle="IPL Fan Screening Carnival" />
        </section>

        {/* 5. Admin & Organizer Cockpit Data Components */}
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-lg text-main-text">5. Admin &amp; Organizer Data Components</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-md">
            <KpiCard label="Gross GMV" value={formatInr(8831)} subtitle="Net GMV ₹8,831" delta="+3 orders" loading={demoState === 'loading'} />
            <KpiCard label="Active Live Events" value="7" subtitle="Reconciled 4 surfaces" delta="0 pending" deltaTone="neutral" stroke="var(--eg-purple)" loading={demoState === 'loading'} />
            <KpiCard label="Payment Success" value="75%" subtitle="3/4 captured" delta="1 failed retry" deltaTone="error" stroke="var(--eg-warning)" loading={demoState === 'loading'} />
            <KpiCard label="Tickets Issued" value="4" subtitle="Avg ₹2,208" delta="100% digital QR" loading={demoState === 'loading'} />
          </div>

          <QueueRow severity="CRITICAL" label="Webhook Reconciliation Break" count={1} detail="Order EG-66219K missing confirmation" ageLabel="4h" to="/admin/payments?tab=reconciliation" />

          <DataTable
            rows={tableRows}
            loading={demoState === 'loading'}
            error={demoState === 'error' ? 'Sample table fetch failure' : ''}
            onRetry={() => setDemoState('default')}
            columns={[
              { key: 'code', header: 'Booking', render: (r) => <span className="font-label text-purple-deep">{r.code}</span> },
              { key: 'event', header: 'Event', render: (r) => r.event },
              { key: 'amount', header: 'Amount', align: 'right', render: (r) => formatInr(r.amount) },
              { key: 'status', header: 'Status', render: (r) => <StatusPill label={r.status} tone={r.status === 'CAPTURED' ? 'success' : 'warning'} /> },
            ]}
            bulkActions={(ids, clear) => (
              <Button size="sm" variant="navy" onClick={clear}>
                Export {ids.length} Selected
              </Button>
            )}
            rowActions={() => <Button size="sm" variant="secondary">Inspect</Button>}
          />

          <PaginationBar page={page} totalPages={4} onPageChange={setPage} />

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-md">
            <Card className="p-md">
              <h3 className="font-headline text-title-md text-main-text mb-xs">Trend Chart (Single Chart Palette)</h3>
              <TrendChart points={[
                { label: 'Mon', primary: 2400, secondary: 1600 },
                { label: 'Tue', primary: 4200, secondary: 2800 },
                { label: 'Wed', primary: 1900, secondary: 1200 },
                { label: 'Thu', primary: 6358, secondary: 4100 },
              ]} />
            </Card>
            <Card className="p-md">
              <h3 className="font-headline text-title-md text-main-text mb-xs">Funnel Chart (&lt;1% + Dual %)</h3>
              <FunnelChart stages={[
                { label: 'Event Views', count: 398, pctFromFirstLabel: '100%', pctFromPrevLabel: '—', pctValue: 100 },
                { label: 'Event Detail', count: 74, pctFromFirstLabel: '18.6%', pctFromPrevLabel: '18.6%', pctValue: 19 },
                { label: 'Payment Attempted', count: 4, pctFromFirstLabel: '1%', pctFromPrevLabel: '5.4%', pctValue: 2 },
                { label: 'Payment Succeeded', count: 1, pctFromFirstLabel: '<1%', pctFromPrevLabel: '25%', pctValue: 1 },
              ]} />
            </Card>
          </div>
        </section>

        {/* 6. Forms, Media, QR & Signature UI Primitives */}
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-lg text-main-text">6. Forms, Stepper, Media, QR &amp; Preview Primitives</h2>
          <Card className="p-md flex flex-col gap-md">
            <Stepper steps={['Basics', 'Schedule & Venue', 'Ticket Tiers', 'Publish']} currentIdx={1} />
            <div className="grid grid-cols-1 md:grid-cols-3 gap-md">
              <FormField label="Event Title" required helpText="Visible on customer search & cards.">
                <input className={INPUT_CLASS} defaultValue="" placeholder="e.g. Marina Acoustic Sunset" />
              </FormField>
              <FormField label="Validation Error State" required error="Ticket price must be 0 or at least ₹50.">
                <input className={INPUT_CLASS} defaultValue="25" />
              </FormField>
              <FormField label="Disabled Input State">
                <input className={INPUT_CLASS} disabled value="Locked post-publish" />
              </FormField>
            </div>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
              <MediaUploadCard label="Cover Poster Asset" fileName="concerts.jpg" altText="Stadium crowd under stage lights" onSelectMockFile={() => {}} />
              <QrPassCard ticketCode="EG-84920A-T1" eventTitle="Anirudh Live in Concert" dateDisplay="Sat, 26 Dec 2026 • 6:30 PM IST" seatLabel="Gold Zone • Seat B3" holderName="Aarav Sharma" />
            </div>
            <div className="grid grid-cols-1 md:grid-cols-3 gap-md pt-xs border-t border-border-line">
              <div className="space-y-xs">
                <GroupAvatarStack members={[{ initials: 'AS', paid: true }, { initials: 'MK', paid: true }, { initials: 'RK', paid: false }, { initials: 'VP', paid: false }]} />
                <VoteBar optionLabel="Sat, 7:30 PM • Gold Zone" votes={3} totalVotes={4} selected />
                <SplitPayRow memberName="Aarav Sharma" amountLabel="₹1,613" paid />
              </div>
              <TrustPassportCard organizerName="Noise & Grains Live" kycStatus="VERIFIED" metricsSummary="5 live shows • 0 disputed payouts • 24h median refund" />
              <div className="p-sm rounded-md bg-page-bg border border-border-line space-y-xs">
                <PlanTimelineCard stepTime="6:30 PM" title="Arrive Gate 2 — YMCA Grounds" subtitle="QR Pass ready • Filter coffee meetup nearby" />
                <PlanTimelineCard stepTime="7:30 PM" title="Show Begins" subtitle="Main arena doors open 6:00 PM IST" />
              </div>
            </div>
          </Card>
        </section>

        {/* 7. Type & Contrast Accessibility Audit Table */}
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-lg text-main-text">7. Token Contrast &amp; Typography Floor Audit</h2>
          <Card className="p-md overflow-x-auto">
            <table className="w-full text-left border-collapse text-body-sm">
              <thead>
                <tr className="border-b border-border-line font-label text-label-sm uppercase text-secondary-text">
                  <th className="py-xs pr-md">Token Pair</th>
                  <th className="py-xs pr-md">Ratio</th>
                  <th className="py-xs">Compliance Grade</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border-line">
                {CONTRAST_AUDIT.map((row) => (
                  <tr key={row.pair}>
                    <td className="py-xs pr-md font-medium">{row.pair}</td>
                    <td className="py-xs pr-md font-price tabular-nums">{row.ratio}</td>
                    <td className="py-xs"><StatusPill label={row.grade} tone="success" /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </Card>
        </section>
      </main>

      <Drawer open={drawerOpen} title="Preview Drawer" subtitle="Slide-over inspection panel" onClose={() => setDrawerOpen(false)}>
        <p className="font-body text-body-md text-secondary-text">
          Unified slide-over drawer with Escape key close, sticky dark header, and focus-visible ring.
        </p>
      </Drawer>
      <Modal open={modalOpen} title="Confirmation Dialog" onClose={() => setModalOpen(false)}>
        <p className="font-body text-body-md text-secondary-text mb-md">
          Example confirmation dialog using single-source radius, elevation, and 44px touch targets.
        </p>
        <div className="flex justify-end gap-xs">
          <Button variant="secondary" onClick={() => setModalOpen(false)}>Cancel</Button>
          <Button variant="primary" onClick={() => setModalOpen(false)}>Confirm</Button>
        </div>
      </Modal>
      <CommandPalette
        open={cmdOpen}
        onClose={() => setCmdOpen(false)}
        items={[
          { id: 'c1', label: 'Admin Dashboard', category: 'Control Center', to: '/admin/dashboard', shortcut: 'G D' },
          { id: 'c2', label: 'Payments Ledger', category: 'Finance', to: '/admin/payments', shortcut: 'G P' },
          { id: 'c3', label: 'Customer Home', category: 'Marketplace', to: '/', shortcut: 'G H' },
        ]}
      />
    </div>
  );
}
