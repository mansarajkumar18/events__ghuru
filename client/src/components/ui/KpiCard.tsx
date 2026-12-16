export function KpiCard({
  label,
  value,
  delta,
  stroke = '#12B76A',
  points = '2,24 16,18 30,20 44,10 58,12 70,4',
}: {
  label: string;
  value: string;
  delta?: string;
  stroke?: string;
  points?: string;
}) {
  return (
    <article className="bg-card-surface border border-border-line rounded-lg p-md shadow-[0_8px_30px_rgba(11,16,38,0.06)] flex flex-col gap-xs">
      <span className="font-label text-label-sm uppercase text-muted-text">{label}</span>
      <div className="flex items-end justify-between gap-sm">
        <span className="font-price text-headline-md text-main-text tabular-nums">{value}</span>
        <svg width="72" height="28" viewBox="0 0 72 28" aria-hidden="true">
          <polyline fill="none" stroke={stroke} strokeWidth="2.5" points={points} />
        </svg>
      </div>
      {delta && (
        <span className="px-xs py-micro rounded-full bg-success/15 text-main-text font-label text-label-sm w-fit tabular-nums">
          {delta}
        </span>
      )}
    </article>
  );
}
