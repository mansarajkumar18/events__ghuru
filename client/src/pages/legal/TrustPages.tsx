import { Link } from 'react-router-dom';

function LegalShell({
  badge,
  title,
  subtitle,
  children,
}: {
  badge: string;
  title: string;
  subtitle: string;
  children: React.ReactNode;
}) {
  return (
    <div className="max-w-4xl mx-auto px-sm md:px-md py-xl flex flex-col gap-lg">
      <div className="flex flex-col gap-xs border-b border-border-line pb-md">
        <span className="px-sm py-micro rounded-full bg-purple-light text-electric-purple font-label text-label-sm uppercase w-fit">
          {badge}
        </span>
        <h1 className="font-headline text-headline-lg text-main-text">{title}</h1>
        <p className="font-body text-body-md text-muted-text">{subtitle}</p>
      </div>
      <div className="bg-card-surface border border-border-line rounded-lg p-lg flex flex-col gap-md font-body text-body-md text-main-text leading-relaxed">
        {children}
      </div>
    </div>
  );
}

export function AboutPage() {
  return (
    <LegalShell
      badge="About Event Ghuru"
      title="Discover. Book. Experience."
      subtitle="Event discovery and online ticket booking across Indian cities."
    >
      <p>
        Event Ghuru connects eventgoers with live concerts, comedy specials, food festivals, sports
        screenings, hands-on workshops, and technology meetups with instant QR ticket passes.
      </p>
      <p>
        Payments are processed in INR via Razorpay (UPI, cards, netbanking, and wallets) with
        GST-compliant fee breakdowns shown before payment. Organizers complete KYC verification
        before publishing paid ticketed events.
      </p>
      <div className="grid grid-cols-1 md:grid-cols-2 gap-md pt-xs">
        <div className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-micro">
          <h2 className="font-title text-title-md text-main-text">How Verified Organizers Work</h2>
          <p className="text-muted-text text-label-md">
            Before publishing paid events or receiving bank settlements, organizers submit business
            PAN, GSTIN (where applicable), proof of address, and bank account verification for
            manual Admin review. Changing bank details triggers an automatic 48-hour payout hold.
          </p>
        </div>
        <div className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-micro">
          <h2 className="font-title text-title-md text-main-text">How Secure Payments Work</h2>
          <p className="text-muted-text text-label-md">
            All ticket payments run through Razorpay Checkout in INR with server-side HMAC-SHA256
            signature verification and idempotent order handling. Full card or UPI credentials are
            never stored on Event Ghuru servers.
          </p>
        </div>
      </div>
      <div className="p-md rounded-md bg-page-bg border border-border-line text-label-md text-muted-text">
        <strong>Owner Verification Notice:</strong> Registered legal entity name, CIN/LLPIN, and
        registered office address are marked <em>[Pending Owner Legal Review]</em> until final
        pre-launch legal sign-off. Social media and mobile app store links are intentionally omitted
        until official channels launch.
      </div>
    </LegalShell>
  );
}

export function ContactPage() {
  return (
    <LegalShell
      badge="Customer & Organizer Support"
      title="Contact Event Ghuru"
      subtitle="Reach our team for ticket assistance, organizer onboarding, refunds, or grievance escalation."
    >
      <div className="grid grid-cols-1 md:grid-cols-2 gap-md">
        <div className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
          <h2 className="font-title text-title-md text-main-text">Attendee &amp; Booking Support</h2>
          <p className="text-muted-text">
            For QR ticket issues, duplicate charges, or cancellation queries, keep your Booking Code
            (e.g. EG-XXXXXX) handy.
          </p>
          <p className="font-label text-label-md">
            Email: <code>support@eventghuru.in</code>{' '}
            <span className="text-muted-text text-label-sm">[Confirm Inbox Before Launch]</span>
          </p>
          <p className="font-label text-label-md">
            Support Hours: 09:00 AM – 09:00 PM IST (Monday–Sunday)
          </p>
        </div>
        <div className="p-md rounded-md bg-page-bg border border-border-line flex flex-col gap-xs">
          <h2 className="font-title text-title-md text-main-text">Grievance &amp; Legal Desk</h2>
          <p className="text-muted-text">
            Grievance Officer &amp; registered office address: <em>[Pending Owner Legal Review]</em>.
          </p>
          <p className="font-label text-label-md">
            Grievance Email: <code>grievance@eventghuru.in</code>{' '}
            <span className="text-muted-text text-label-sm">[Confirm Inbox Before Launch]</span>
          </p>
          <p className="font-body text-label-sm text-muted-text">
            Hosting an event or need payout/KYC support?{' '}
            <Link to="/for-organizers" className="text-electric-purple underline">
              Visit For Organizers
            </Link>
            .
          </p>
        </div>
      </div>
      <div className="flex flex-wrap gap-sm pt-xs">
        <Link
          to="/help"
          className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center"
        >
          Browse Help &amp; FAQs
        </Link>
        <Link
          to="/refund-policy"
          className="min-h-[44px] px-md rounded-md bg-page-bg border border-border-line text-main-text font-label text-label-md inline-flex items-center"
        >
          Read Refund Policy
        </Link>
      </div>
    </LegalShell>
  );
}

export function HelpFaqPage() {
  const faqs = [
    {
      q: 'Where do I receive my QR tickets after booking?',
      a: 'Confirmed tickets appear immediately on the Confirmation screen and inside My Bookings with scannable QR codes.',
    },
    {
      q: 'Are convenience fees and GST included in checkout?',
      a: 'Yes. Base ticket price, convenience fee, and 18% GST on the platform fee are itemized before payment so the final INR amount matches your payment receipt.',
    },
    {
      q: 'How do cancellations and refunds work?',
      a: 'Eligibility depends on the event-specific cancellation policy shown before booking or whether an organizer cancels/reschedules an event. Request a cancellation from My Bookings to review policy terms and refund amount before confirming.',
    },
    {
      q: 'Who can submit event reviews?',
      a: 'Only attendees with a confirmed booking for that event can publish a verified review, and authors may edit their review within 30 days.',
    },
    {
      q: 'How do Ghuru Coins work?',
      a: 'New accounts earn 100 Ghuru Coins on signup and confirmed bookings earn 2% cashback in Coins. Checkout redemption is coming soon — earned balances remain tracked safely in your Profile.',
    },
    {
      q: 'Where can I download my GST receipt or invoice?',
      a: 'Open My Bookings and click Invoice on any confirmed booking to view and print or save a PDF receipt with itemized ticket subtotal, convenience fee, and GST.',
    },
    {
      q: 'How do I host an event on Event Ghuru?',
      a: 'Visit the For Organizers page to register an Organizer account, submit KYC documents, and create events for Admin approval.',
    },
  ];

  return (
    <LegalShell
      badge="Help & FAQ"
      title="Frequently Asked Questions"
      subtitle="Honest answers on tickets, payments, refunds, and hosting."
    >
      <div className="flex flex-col gap-sm">
        {faqs.map((item) => (
          <div key={item.q} className="p-md rounded-md bg-page-bg border border-border-line">
            <h2 className="font-title text-title-md text-main-text">{item.q}</h2>
            <p className="text-muted-text mt-micro">{item.a}</p>
          </div>
        ))}
      </div>
    </LegalShell>
  );
}

export function TermsPage() {
  return (
    <LegalShell
      badge="Legal • [Pending Owner Legal Review]"
      title="Terms of Service"
      subtitle="Effective terms governing use of Event Ghuru marketplace and ticket bookings."
    >
      <p className="p-sm rounded-md bg-warning/10 border border-warning/30 text-label-md">
        <strong>Owner Legal Sign-Off Required:</strong> Standard marketplace draft terms below.
        Replace bracketed entity details with approved legal counsel text prior to public launch.
      </p>
      <h2 className="font-title text-title-md">1. Platform Role</h2>
      <p>
        Event Ghuru ([Legal Entity Name — Pending Owner Review]) operates an online ticketing and
        event discovery marketplace connecting attendees with independent event organizers.
      </p>
      <h2 className="font-title text-title-md">2. Bookings, Pricing &amp; Entry</h2>
      <p>
        Ticket prices are set by organizers in INR. Applicable convenience fees and GST are shown
        prior to checkout. Entry requires a valid QR ticket and venue-mandated ID check where
        specified.
      </p>
      <h2 className="font-title text-title-md">3. Event Changes &amp; Cancellations</h2>
      <p>
        If an event is cancelled or materially rescheduled, refunds are governed by our{' '}
        <Link to="/refund-policy" className="text-electric-purple underline">
          Refund &amp; Cancellation Policy
        </Link>
        .
      </p>
    </LegalShell>
  );
}

export function PrivacyPage() {
  return (
    <LegalShell
      badge="Legal • [Pending Owner Legal Review]"
      title="Privacy Policy"
      subtitle="How Event Ghuru collects, masks, and protects attendee and organizer personal data."
    >
      <p className="p-sm rounded-md bg-warning/10 border border-warning/30 text-label-md">
        <strong>Owner Legal Sign-Off Required:</strong> Review compliance wording for India DPDP Act
        and insert Data Protection / Grievance Officer contact before public launch.
      </p>
      <h2 className="font-title text-title-md">1. Data We Collect</h2>
      <p>
        We collect account details (name, email, phone, city), booking/ticket records, and — for
        verified organizers — KYC and bank settlement records. Card details are processed securely
        by Razorpay and are not stored in full by Event Ghuru.
      </p>
      <h2 className="font-title text-title-md">2. Privacy Controls</h2>
      <p>
        Attendee and organizer sensitive identifiers (phone, email, PAN, GSTIN, bank numbers) are
        masked in administrative views and access-logged per role permissions.
      </p>
    </LegalShell>
  );
}

export function RefundPolicyPage() {
  return (
    <LegalShell
      badge="Legal • [Pending Owner Legal Review]"
      title="Refund &amp; Cancellation Policy"
      subtitle="Clear rules for attendee cancellations, event cancellations, and Razorpay credit timelines."
    >
      <p className="p-sm rounded-md bg-warning/10 border border-warning/30 text-label-md">
        <strong>Owner Legal Sign-Off Required:</strong> Confirm exact customer cancellation cutoff
        and convenience-fee refund policy with Finance &amp; Legal before launch.
      </p>
      <h2 className="font-title text-title-md">1. Organizer-Cancelled or Postponed Events</h2>
      <p>
        If an event is cancelled by the organizer, confirmed bookings are eligible for a full refund
        back to the original Razorpay payment instrument (UPI, card, netbanking, or wallet).
      </p>
      <h2 className="font-title text-title-md">2. Attendee-Initiated Cancellations</h2>
      <p>
        Eligibility follows the cancellation policy stated on each event&apos;s detail page prior to
        booking. Once an event has started or ended, tickets are non-refundable unless cancelled by
        the organizer.
      </p>
      <h2 className="font-title text-title-md">3. Processing Timeline</h2>
      <p>
        Approved refunds are initiated to your original payment method and typically reflect within
        5–7 business days depending on your bank or UPI issuer.
      </p>
    </LegalShell>
  );
}
