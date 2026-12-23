import { useEffect, useState } from 'react';

const CATEGORY_FALLBACK: Record<string, { asset: string; icon: string; gradient: string }> = {
  Concerts: {
    asset: '/media/events/concerts.jpg',
    icon: 'music_note',
    gradient: 'from-deep-navy via-navy-surface to-electric-purple',
  },
  Comedy: {
    asset: '/media/events/comedy.jpg',
    icon: 'theater_comedy',
    gradient: 'from-deep-navy via-[#2A1B4E] to-electric-purple',
  },
  'Food Festivals': {
    asset: '/media/events/food.jpg',
    icon: 'restaurant',
    gradient: 'from-deep-navy via-[#311A2E] to-electric-purple',
  },
  Sports: {
    asset: '/media/events/sports.jpg',
    icon: 'sports_cricket',
    gradient: 'from-deep-navy via-navy-surface to-[#4C1D95]',
  },
  Workshops: {
    asset: '/media/events/workshop.jpg',
    icon: 'palette',
    gradient: 'from-[#1B1F3B] via-navy-surface to-electric-purple',
  },
  'Tech & Meetups': {
    asset: '/media/events/tech.jpg',
    icon: 'terminal',
    gradient: 'from-deep-navy via-[#172554] to-electric-purple',
  },
  'Arts & Culture': {
    asset: '/media/events/indie.jpg',
    icon: 'museum',
    gradient: 'from-deep-navy via-[#2E1065] to-electric-purple',
  },
};

export function getCategoryFallbackUrl(category?: string): string {
  return CATEGORY_FALLBACK[category || 'Concerts']?.asset || '/media/events/concerts.jpg';
}

export function EventImage({
  src,
  alt,
  category,
  aspectClass = 'aspect-[16/10]',
  sizes = '(max-width: 768px) 100vw, (max-width: 1200px) 50vw, 33vw',
  eager = false,
  className = '',
  imgClassName = '',
}: {
  src?: string | null;
  alt: string;
  category?: string;
  aspectClass?: string;
  sizes?: string;
  eager?: boolean;
  className?: string;
  imgClassName?: string;
}) {
  const fallbackMeta = CATEGORY_FALLBACK[category || 'Concerts'] || CATEGORY_FALLBACK.Concerts;
  const resolvedInitial =
    src && !src.includes('lh3.googleusercontent.com') ? src : fallbackMeta.asset;

  const [currentSrc, setCurrentSrc] = useState(resolvedInitial);
  const [loaded, setLoaded] = useState(false);
  const [failedAll, setFailedAll] = useState(false);

  useEffect(() => {
    if (currentSrc !== resolvedInitial) {
      setLoaded(false);
      setFailedAll(false);
      setCurrentSrc(resolvedInitial);
    }
  }, [resolvedInitial]);

  const handleError = () => {
    if (currentSrc !== fallbackMeta.asset) {
      setCurrentSrc(fallbackMeta.asset);
      return;
    }
    setFailedAll(true);
    setLoaded(true);
  };

  return (
    <div
      className={`relative w-full overflow-hidden bg-deep-navy ${aspectClass} ${className}`}
    >
      {!loaded && !failedAll && (
        <div
          className="absolute inset-0 eg-shimmer pointer-events-none"
          aria-hidden="true"
        />
      )}

      {failedAll ? (
        <div
          role="img"
          aria-label={alt}
          className={`w-full h-full bg-gradient-to-br ${fallbackMeta.gradient} flex flex-col items-center justify-center gap-xs p-sm text-center`}
        >
          <span
            className="material-symbols-outlined text-[40px] text-purple-light"
            aria-hidden="true"
          >
            {fallbackMeta.icon}
          </span>
          <span className="font-label text-label-sm text-purple-light line-clamp-1">
            {category || 'Live Event'}
          </span>
        </div>
      ) : (
        <img
          src={currentSrc}
          alt={alt}
          sizes={sizes}
          loading={eager ? 'eager' : 'lazy'}
          decoding="async"
          onLoad={() => setLoaded(true)}
          onError={handleError}
          className={`w-full h-full object-cover transition-opacity duration-200 ${
            loaded ? 'opacity-100' : 'opacity-0'
          } ${imgClassName}`}
        />
      )}
    </div>
  );
}
