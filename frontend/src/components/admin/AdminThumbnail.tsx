import { useId, useState } from 'react';
import { formatItemNumber } from '../../lib/format';

interface AdminThumbnailProps {
  imageUrl: string | null;
  alt: string;
  catalogNumber?: number;
}

// DESIGN.md §5.3 & §5.4: 64x48 admin thumbnails are always rendered in full colour.
export function AdminThumbnail({ imageUrl, alt, catalogNumber }: AdminThumbnailProps) {
  const patternId = useId();
  const [brokenUrl, setBrokenUrl] = useState<string | null>(null);
  const showImage = imageUrl !== null && brokenUrl !== imageUrl;

  if (showImage) {
    return (
      <div className="ledger-thumb">
        <img
          src={imageUrl}
          alt={alt}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setBrokenUrl(imageUrl)}
        />
      </div>
    );
  }

  return (
    <div className="ledger-thumb" aria-hidden="true">
      <svg viewBox="0 0 64 48" xmlns="http://www.w3.org/2000/svg">
        <defs>
          <pattern
            id={patternId}
            width="6"
            height="6"
            patternUnits="userSpaceOnUse"
            patternTransform="rotate(45)"
          >
            <line x1="0" y1="0" x2="0" y2="6" stroke="currentColor" strokeWidth="0.8" opacity="0.16" />
          </pattern>
        </defs>
        <rect width="64" height="48" fill={`url(#${patternId})`} />
        <text
          x="32"
          y="29"
          textAnchor="middle"
          fill="var(--ink-2)"
          fontFamily="JetBrains Mono, monospace"
          fontSize="12"
          fontWeight="700"
        >
          {catalogNumber !== undefined ? formatItemNumber(catalogNumber) : '—'}
        </text>
      </svg>
    </div>
  );
}
