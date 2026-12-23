import { useMemo } from 'react';
import QRCode from 'qrcode';

// Real ISO/IEC 18004 scannable QR code rendered cleanly as crisp SVG
export function QrCodeSvg({ value, size = 180 }: { value: string; size?: number }) {
  const matrix = useMemo(() => {
    const qr = QRCode.create(value || 'EVENT-GHURU', { errorCorrectionLevel: 'M' });
    const count = qr.modules.size;
    const cells: Array<{ r: number; c: number }> = [];
    for (let r = 0; r < count; r++) {
      for (let c = 0; c < count; c++) {
        if (qr.modules.get(r, c)) {
          cells.push({ r, c });
        }
      }
    }
    return { count, cells };
  }, [value]);

  const margin = 2;
  const total = matrix.count + margin * 2;

  return (
    <svg
      width={size}
      height={size}
      viewBox={`0 0 ${total} ${total}`}
      className="bg-card-surface p-xs rounded-md border border-border-line"
      role="img"
      aria-label={`Scannable QR Code for ${value}`}
    >
      <rect width={total} height={total} fill="#FFFFFF" />
      {matrix.cells.map((cell) => (
        <rect
          key={`${cell.r}-${cell.c}`}
          x={cell.c + margin}
          y={cell.r + margin}
          width={1}
          height={1}
          fill="#0B1026"
        />
      ))}
    </svg>
  );
}
