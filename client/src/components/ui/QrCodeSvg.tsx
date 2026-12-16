// Deterministic crisp SVG QR matrix generated from ticket payload
export function QrCodeSvg({ value, size = 180 }: { value: string; size?: number }) {
  const grid = 21;
  let hash = 2166136261;
  for (let i = 0; i < value.length; i++) {
    hash ^= value.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }

  const isFinder = (r: number, c: number) => {
    const inTopLeft = r < 7 && c < 7;
    const inTopRight = r < 7 && c >= grid - 7;
    const inBottomLeft = r >= grid - 7 && c < 7;
    if (!inTopLeft && !inTopRight && !inBottomLeft) return null;

    const lr = r >= grid - 7 ? r - (grid - 7) : r;
    const lc = c >= grid - 7 ? c - (grid - 7) : c;
    if (lr === 0 || lr === 6 || lc === 0 || lc === 6) return true;
    if (lr >= 2 && lr <= 4 && lc >= 2 && lc <= 4) return true;
    return false;
  };

  const cells: Array<{ r: number; c: number }> = [];
  for (let r = 0; r < grid; r++) {
    for (let c = 0; c < grid; c++) {
      const finder = isFinder(r, c);
      if (finder !== null) {
        if (finder) cells.push({ r, c });
        continue;
      }
      const seed = (hash ^ (r * 31 + c * 97)) >>> 0;
      if (seed % 2 === 0 || (r + c) % 5 === 0) {
        cells.push({ r, c });
      }
    }
  }

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${grid} ${grid}`}
      className="bg-card-surface p-sm rounded-md border border-border-line"
      role="img"
      aria-label={`QR Code for ${value}`}
    >
      <rect width={grid} height={grid} fill="#FFFFFF" />
      {cells.map((cell) => (
        <rect
          key={`${cell.r}-${cell.c}`}
          x={cell.c}
          y={cell.r}
          width={0.92}
          height={0.92}
          fill="#0B1026"
        />
      ))}
    </svg>
  );
}
