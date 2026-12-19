import { useRef, useState } from 'react';
import { apiFetch } from '../../lib/api';

interface Props {
  value: string;
  altValue: string;
  onChange: (url: string, alt: string) => void;
}

export function ImageUploadCropper({ value, altValue, onChange }: Props) {
  const fileRef = useRef<HTMLInputElement>(null);
  const [sourceImg, setSourceImg] = useState<HTMLImageElement | null>(null);
  const [zoom, setZoom] = useState(1);
  const [offsetX, setOffsetX] = useState(0);
  const [offsetY, setOffsetY] = useState(0);
  const [altText, setAltText] = useState(altValue || '');
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState('');
  const [statusMsg, setStatusMsg] = useState('');

  const handleSelectFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError('');
    setStatusMsg('');
    if (!file.type.startsWith('image/')) {
      setError('Please choose a JPEG, PNG, or WebP image file.');
      return;
    }
    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setSourceImg(img);
        setZoom(1);
        setOffsetX(0);
        setOffsetY(0);
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const cropAndUpload = async () => {
    if (!sourceImg) return;
    setUploading(true);
    setError('');
    setStatusMsg('');
    try {
      const targetW = 1200;
      const targetH = 750; // exact 16:10 aspect
      const canvas = document.createElement('canvas');
      canvas.width = targetW;
      canvas.height = targetH;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas unavailable');

      const baseScale = Math.max(targetW / sourceImg.width, targetH / sourceImg.height);
      const scale = baseScale * zoom;
      const drawW = sourceImg.width * scale;
      const drawH = sourceImg.height * scale;
      const dx = (targetW - drawW) / 2 + (offsetX / 100) * (drawW / 2);
      const dy = (targetH - drawH) / 2 + (offsetY / 100) * (drawH / 2);

      ctx.fillStyle = '#0B1026';
      ctx.fillRect(0, 0, targetW, targetH);
      ctx.drawImage(sourceImg, dx, dy, drawW, drawH);

      const dataUrl = canvas.toDataURL('image/webp', 0.84);
      const mimeType = dataUrl.startsWith('data:image/webp') ? 'image/webp' : 'image/jpeg';

      const res = await apiFetch<{ url: string; width: number; height: number; altText: string }>(
        '/organizer/media/upload',
        {
          method: 'POST',
          body: JSON.stringify({
            mimeType,
            dataBase64: dataUrl,
            width: targetW,
            height: targetH,
            altText: altText.trim(),
          }),
        }
      );
      onChange(res.url, altText.trim());
      setSourceImg(null);
      setStatusMsg(`Cropped (${res.width}×${res.height}) & uploaded cleanly.`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Image upload failed');
    } finally {
      setUploading(false);
    }
  };

  return (
    <div className="bg-page-bg border border-border-line rounded-lg p-md flex flex-col gap-sm">
      <div className="flex flex-wrap items-center justify-between gap-sm">
        <div>
          <p className="font-label text-label-md text-main-text">
            Event Cover Banner (16:10 • Auto-resized to 1200×750)
          </p>
          <p className="font-body text-label-sm text-muted-text">
            Upload a high-contrast banner photo (WebP, JPEG, or PNG).
          </p>
        </div>
        <input
          ref={fileRef}
          type="file"
          accept="image/png,image/jpeg,image/webp"
          onChange={handleSelectFile}
          className="hidden"
        />
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="min-h-[44px] px-md rounded-md bg-deep-navy text-card-surface font-label text-label-md inline-flex items-center gap-xs hover:bg-navy-surface"
        >
          <span className="material-symbols-outlined text-[18px]" aria-hidden="true">
            add_photo_alternate
          </span>
          Choose Image
        </button>
      </div>

      {error && (
        <p className="p-xs rounded-md bg-error/15 text-error font-label text-label-sm">{error}</p>
      )}
      {statusMsg && (
        <p className="p-xs rounded-md bg-success/15 text-main-text font-label text-label-sm">
          {statusMsg}
        </p>
      )}

      {sourceImg ? (
        <div className="bg-card-surface border border-border-line rounded-md p-sm flex flex-col gap-sm">
          <div className="relative aspect-[16/10] w-full max-w-md mx-auto overflow-hidden rounded-md bg-deep-navy border border-border-line">
            <img
              src={sourceImg.src}
              alt="Crop preview"
              style={{
                transform: `translate(${offsetX}%, ${offsetY}%) scale(${zoom})`,
              }}
              className="w-full h-full object-cover"
            />
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-sm text-label-sm font-label">
            <label className="flex flex-col gap-micro">
              Zoom ({zoom.toFixed(1)}x)
              <input
                type="range"
                min={1}
                max={2.4}
                step={0.1}
                value={zoom}
                onChange={(e) => setZoom(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-micro">
              Horizontal Pan
              <input
                type="range"
                min={-30}
                max={30}
                step={2}
                value={offsetX}
                onChange={(e) => setOffsetX(Number(e.target.value))}
              />
            </label>
            <label className="flex flex-col gap-micro">
              Vertical Pan
              <input
                type="range"
                min={-30}
                max={30}
                step={2}
                value={offsetY}
                onChange={(e) => setOffsetY(Number(e.target.value))}
              />
            </label>
          </div>
          <div className="flex flex-wrap gap-xs justify-end">
            <button
              type="button"
              onClick={() => setSourceImg(null)}
              className="min-h-[44px] px-md rounded-md border border-border-line font-label text-label-md"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={uploading}
              onClick={cropAndUpload}
              className="min-h-[44px] px-md rounded-md bg-electric-purple text-card-surface font-label text-label-md disabled:opacity-50"
            >
              {uploading ? 'Uploading...' : 'Crop & Save Banner'}
            </button>
          </div>
        </div>
      ) : (
        value && (
          <div className="aspect-[16/10] w-full max-w-sm rounded-md overflow-hidden border border-border-line bg-deep-navy">
            <img src={value} alt={altText || 'Selected event banner'} className="w-full h-full object-cover" />
          </div>
        )
      )}

      <label className="flex flex-col gap-micro">
        <span className="font-label text-label-sm text-main-text">
          Image Description (Alt Text for Accessibility)
        </span>
        <input
          type="text"
          value={altText}
          onChange={(e) => {
            setAltText(e.target.value);
            onChange(value, e.target.value);
          }}
          placeholder="Describe what appears on the banner (e.g. Outdoor acoustic stage at sunset)"
          className="min-h-[44px] px-sm rounded-md border border-border-line bg-card-surface text-body-md"
        />
      </label>
    </div>
  );
}
