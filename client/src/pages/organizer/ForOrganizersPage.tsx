import { useEffect, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { useAuth } from '../../context/AuthContext';
import { apiFetch } from '../../lib/api';
import { formatInr } from '../../lib/format';

interface MetaFees {
  commissionPercent: number;
  convenienceFeePercent: number;
  gstPercent: number;
}

const STEPS = [
  {
    step: '01',
    icon: 'person_add',
    title: 'Create an Organizer Account',
    body: 'Sign up with your work email to unlock Organizer Studio and verification onboarding.',
  },
  {
    step: '02',
    icon: 'verified_user',
    title: 'Complete Business KYC',
    body: 'Submit PAN, GSTIN (if applicable), bank account & cancelled cheque for admin verification before paid events go live.',
  },
  {
    step: '03',
    icon: 'confirmation_number',
    title: 'Publish Events & Ticket Tiers',
    body: 'Configure sessions, seat maps or general admission tiers, event-specific refund terms, and submit for approval.',
  },
  {
    step: '04',
    icon: 'account_balance',
    title: 'Check-In & Bank Payouts',
    body: 'Scan attendee QR codes at the gate and track itemized net payables and settlement UTRs transparently.',
  },
];

export function ForOrganizersPage() {
  const { user } = useAuth();
  const [params] = useSearchParams();
  const accessNotice = params.get('access') === 'organizer-required';

  const [fees, setFees] = useState<MetaFees | null>(null);
  const [calcPrice, setCalcPrice] = useState(999);
  const [calcQty, setCalcQty] = useState(100);

  const commRate = fees?.commissionPercent ?? 8;
  const convRate = fees?.convenienceFeePercent ?? 6.5;
  const gstRate = fees?.gstPercent ?? 18;
  const grossSales = Math.max(0, calcPrice) * Math.max(0, calcQty);
  const commissionAmt = calcPrice === 0 ? 0 : Math.round(grossSales * (commRate / 100));
  const gstOnComm = calcPrice === 0 ? 0 : Math.round(commissionAmt * (gstRate / 100));
  const estimatedNetPayout = Math.max(0, grossSales - commissionAmt - gstOnComm);
  const attendeeFeePerTicket = calcPrice === 0 ? 0 : Math.round(calcPrice * (convRate / 100));
  const attendeeGstPerTicket = calcPrice === 0 ? 0 : Math.round(attendeeFeePerTicket * (gstRate / 100));
  const attendeeAllIn = calcPrice + attendeeFeePerTicket + attendeeGstPerTicket;

  useEffect(() => {
    apiFetch<MetaFees>('/events/meta')
      .then((res) =>
        setFees({
          commissionPercent: res.commissionPercent,
          convenienceFeePercent: res.convenienceFeePercent,
          gstPercent: res.gstPercent,
        })
      )
      .catch(() => setFees(null));
  }, []);

  const isOrganizerOrAdmin = user?.role === 'ORGANIZER' || user?.role === 'ADMIN';

  return (
    <div>
      <section className="bg-gradient-to-br from-deep-navy via-navy-surface to-electric-purple text-card-surface">
        <div className="max-w-container-max mx-auto px-sm md:px-md py-xl lg:py-2xl flex flex-col gap-md">
          {accessNotice && (
            <div className="p-sm rounded-md bg-warning/20 border border-warning/40 text-card-surface font-label text-label-md max-w-2xl">
              {user
                ? 'Your current account is a Customer profile. Sign in with an Organizer account or register a new Organizer account below to access Organizer Studio.'
                : 'Sign in with an Organizer account to access Organizer Studio.'}
            </div>
          )}

          <span className="px-sm py-micro rounded-full bg-card-surface/15 text-purple-light font-label text-label-sm uppercase w-fit">
            Event Ghuru Organizer Studio
          </span>
          <h1 className="font-headline text-display-lg-mobile md:text-display-lg max-w-3xl">
            Host live concerts, comedy, workshops &amp; summits across India.
          </h1>
          <p className="font-body text-body-lg text-purple-light max-w-2xl">
            Sell QR-verified passes via Razorpay UPI, cards, netbanking &amp; wallets with built-in
            KYC verification, gate check-in, and GST-compliant settlement reports.
          </p>

          <div className="flex flex-wrap gap-sm pt-xs">
            {isOrganizerOrAdmin ? (
              <Link
                to="/organizer/dashboard"
                className="min-h-[48px] px-lg rounded-md bg-electric-purple text-card-surface font-label text-label-lg inline-flex items-center gap-xs hover:brightness-110 transition"
              >
                <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                  dashboard
                </span>
                Open Organizer Studio
              </Link>
            ) : (
              <>
                <Link
                  to="/register?role=ORGANIZER&returnTo=%2Forganizer%2Fkyc"
                  className="min-h-[48px] px-lg rounded-md bg-electric-purple text-card-surface font-label text-label-lg inline-flex items-center gap-xs hover:brightness-110 transition"
                >
                  <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                    add_business
                  </span>
                  Register as Organizer
                </Link>
                <Link
                  to="/login?returnTo=%2Forganizer%2Fdashboard"
                  className="min-h-[48px] px-md rounded-md bg-navy-surface border border-card-surface/25 text-card-surface font-label text-label-lg inline-flex items-center"
                >
                  Organizer Sign In
                </Link>
              </>
            )}
          </div>
        </div>
      </section>

      <div className="max-w-container-max mx-auto px-sm md:px-md py-xl flex flex-col gap-xl">
        {/* Transparent Fees Card + Interactive Payout Calculator */}
        <section className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md">
          <div>
            <h2 className="font-headline text-headline-md text-main-text">
              Transparent Platform Pricing &amp; Payout Estimator
            </h2>
            <p className="font-body text-body-md text-muted-text">
              Free community events (₹0 ticket price) carry zero platform commission. Paid events use
              our live configured rates:
            </p>
          </div>
          <div className="grid grid-cols-1 md:grid-cols-3 gap-md">
            <div className="p-md rounded-md bg-page-bg border border-border-line">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Organizer Commission
              </span>
              <p className="font-headline text-headline-md text-main-text tabular-nums mt-micro">
                {fees ? `${fees.commissionPercent}%` : 'Configured on platform'}
              </p>
              <p className="font-body text-label-md text-muted-text mt-micro">
                Deducted from paid ticket subtotal (custom category/partner rates apply when approved).
              </p>
            </div>
            <div className="p-md rounded-md bg-page-bg border border-border-line">
              <span className="font-label text-label-sm uppercase text-muted-text">
                Attendee Convenience Fee
              </span>
              <p className="font-headline text-headline-md text-main-text tabular-nums mt-micro">
                {fees ? `${fees.convenienceFeePercent}%` : 'Configured on platform'}
              </p>
              <p className="font-body text-label-md text-muted-text mt-micro">
                Displayed transparently to ticket buyers before checkout.
              </p>
            </div>
            <div className="p-md rounded-md bg-page-bg border border-border-line">
              <span className="font-label text-label-sm uppercase text-muted-text">
                GST on Platform Fees
              </span>
              <p className="font-headline text-headline-md text-main-text tabular-nums mt-micro">
                {fees ? `${fees.gstPercent}%` : '18%'}
              </p>
              <p className="font-body text-label-md text-muted-text mt-micro">
                Applied strictly per Indian GST rules and itemized on booking &amp; payout statements.
              </p>
            </div>
          </div>

          <div className="pt-md border-t border-border-line grid grid-cols-1 lg:grid-cols-12 gap-md items-center">
            <div className="lg:col-span-6 grid grid-cols-1 sm:grid-cols-2 gap-sm">
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm uppercase text-secondary-text">
                  Ticket Base Price (₹)
                </span>
                <input
                  type="number"
                  min={0}
                  max={50000}
                  value={calcPrice}
                  onChange={(e) => setCalcPrice(Math.max(0, Number(e.target.value) || 0))}
                  className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md text-main-text tabular-nums"
                />
              </label>
              <label className="flex flex-col gap-micro">
                <span className="font-label text-label-sm uppercase text-secondary-text">
                  Tickets Sold
                </span>
                <input
                  type="number"
                  min={1}
                  max={50000}
                  value={calcQty}
                  onChange={(e) => setCalcQty(Math.max(1, Number(e.target.value) || 1))}
                  className="min-h-[44px] px-sm rounded-md border border-border-line bg-page-bg text-body-md text-main-text tabular-nums"
                />
              </label>
              <p className="sm:col-span-2 font-body text-caption text-secondary-text tabular-nums">
                Buyer sees all-in ticket price of <strong className="text-main-text">{calcPrice === 0 ? 'Free' : formatInr(attendeeAllIn)}</strong> ({formatInr(calcPrice)} + {formatInr(attendeeFeePerTicket)} fee + {formatInr(attendeeGstPerTicket)} GST).
              </p>
            </div>

            <div className="lg:col-span-6 p-md rounded-md bg-deep-navy text-card-surface grid grid-cols-2 sm:grid-cols-4 gap-sm tabular-nums">
              <div>
                <p className="font-label text-label-sm text-purple-light">Gross Ticket Sales</p>
                <p className="font-price text-title-md">{formatInr(grossSales)}</p>
              </div>
              <div>
                <p className="font-label text-label-sm text-purple-light">Commission ({commRate}%)</p>
                <p className="font-price text-title-md">−{formatInr(commissionAmt)}</p>
              </div>
              <div>
                <p className="font-label text-label-sm text-purple-light">GST on Comm.</p>
                <p className="font-price text-title-md">−{formatInr(gstOnComm)}</p>
              </div>
              <div>
                <p className="font-label text-label-sm text-vibrant-orange">Est. Net Payout</p>
                <p className="font-price text-title-md text-success">{formatInr(estimatedNetPayout)}</p>
              </div>
            </div>
          </div>
        </section>

        {/* How it works */}
        <section className="flex flex-col gap-md">
          <h2 className="font-headline text-headline-md text-main-text">How Hosting Works</h2>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-md">
            {STEPS.map((s) => (
              <div
                key={s.step}
                className="bg-card-surface border border-border-line rounded-lg p-md flex flex-col gap-xs"
              >
                <div className="flex items-center justify-between">
                  <span className="w-10 h-10 rounded-md bg-purple-light text-electric-purple inline-flex items-center justify-center">
                    <span className="material-symbols-outlined text-[20px]" aria-hidden="true">
                      {s.icon}
                    </span>
                  </span>
                  <span className="font-label text-label-sm text-muted-text tabular-nums">
                    STEP {s.step}
                  </span>
                </div>
                <h3 className="font-title text-title-md text-main-text mt-xs">{s.title}</h3>
                <p className="font-body text-body-md text-muted-text">{s.body}</p>
              </div>
            ))}
          </div>
        </section>
      </div>
    </div>
  );
}
