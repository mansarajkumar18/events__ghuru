interface CheckoutStepperBannerProps {
  currentStep: 1 | 2 | 3 | 4;
  title: string;
  subtitle: string;
  eventTitle?: string;
}

const STEPS = [
  { id: 1, label: 'Select Tickets' },
  { id: 2, label: 'Review Cart' },
  { id: 3, label: 'Attendee Details' },
  { id: 4, label: 'Payment' },
] as const;

export function CheckoutStepperBanner({
  currentStep,
  title,
  subtitle,
  eventTitle,
}: CheckoutStepperBannerProps) {
  return (
    <section className="relative overflow-hidden rounded-xl bg-gradient-to-br from-midnight via-deep-navy to-navy-surface text-card-surface p-md md:p-lg shadow-md">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 right-0 h-56 w-56 rounded-full bg-electric-purple/25 blur-3xl"
      />
      <div className="relative flex flex-col gap-md">
        <div className="flex flex-wrap items-center justify-between gap-sm">
          <div>
            <span className="px-sm py-micro rounded-full bg-card-surface/10 border border-card-surface/15 text-purple-light font-label text-label-sm uppercase inline-block">
              Step {currentStep} of 4{eventTitle ? ` · ${eventTitle}` : ''}
            </span>
            <h1 className="font-headline text-display-lg-mobile md:text-headline-lg text-card-surface mt-xs">
              {title}
            </h1>
            <p className="font-body text-body-md text-purple-light mt-micro">{subtitle}</p>
          </div>
        </div>

        {/* Accessible 4-Step Progress Bar */}
        <ol
          aria-label="Checkout progress"
          className="grid grid-cols-2 sm:grid-cols-4 gap-xs pt-xs border-t border-card-surface/10"
        >
          {STEPS.map((step) => {
            const done = step.id < currentStep;
            const active = step.id === currentStep;
            return (
              <li
                key={step.id}
                aria-current={active ? 'step' : undefined}
                className="flex items-center gap-xs min-w-0"
              >
                <span
                  className={`w-7 h-7 rounded-full shrink-0 inline-flex items-center justify-center font-label text-label-sm tabular-nums ${
                    done
                      ? 'bg-success text-card-surface'
                      : active
                        ? 'bg-vibrant-orange text-deep-navy'
                        : 'bg-card-surface/10 text-purple-light border border-card-surface/20'
                  }`}
                >
                  {done ? (
                    <span className="material-symbols-outlined text-[16px]" aria-hidden="true">
                      check
                    </span>
                  ) : (
                    step.id
                  )}
                </span>
                <span
                  className={`font-label text-label-sm truncate ${
                    active ? 'text-card-surface' : done ? 'text-purple-light' : 'text-purple-light/65'
                  }`}
                >
                  {step.label}
                </span>
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
