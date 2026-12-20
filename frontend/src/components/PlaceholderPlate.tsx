import { useId } from 'react';
import { formatItemNumber } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { Locale } from '../lib/prefs';

interface PlaceholderPlateProps {
  catalogNumber: number;
  locale: Locale;
}

// DESIGN.md §5.2 & §5.4: framed 4:3 --paper-sunk plate with diagonal hatching, crop marks, and centred № XX · БЕЗ ФОТО / NO PHOTO.
export function PlaceholderPlate({ catalogNumber, locale }: PlaceholderPlateProps) {
  const patternId = useId();
  const dict = getDictionary(locale);
  const label = `${formatItemNumber(catalogNumber)} · ${dict.noPhoto.toUpperCase()}`;

  return (
    <svg
      viewBox="0 0 320 240"
      preserveAspectRatio="xMidYMid slice"
      xmlns="http://www.w3.org/2000/svg"
      role="img"
      aria-label={label}
    >
      <defs>
        <pattern
          id={patternId}
          width="10"
          height="10"
          patternUnits="userSpaceOnUse"
          patternTransform="rotate(45)"
        >
          <line x1="0" y1="0" x2="0" y2="10" stroke="currentColor" strokeWidth="0.9" opacity="0.14" />
        </pattern>
      </defs>
      <rect width="320" height="240" fill={`url(#${patternId})`} />
      <g stroke="currentColor" strokeWidth="1.2" opacity="0.55" fill="none">
        <path d="M16 28V16h12M304 28V16h-12M16 212v12h12M304 212v12h-12" />
      </g>
      <rect
        x="48"
        y="94"
        width="224"
        height="52"
        fill="var(--paper)"
        stroke="currentColor"
        strokeWidth="1.2"
      />
      <rect
        x="52"
        y="98"
        width="216"
        height="44"
        fill="none"
        stroke="currentColor"
        strokeWidth="0.7"
        opacity="0.65"
      />
      <text
        x="160"
        y="124"
        textAnchor="middle"
        fill="var(--ink)"
        fontFamily="JetBrains Mono, monospace"
        fontSize="12"
        fontWeight="700"
        letterSpacing="1.1"
      >
        {label}
      </text>
    </svg>
  );
}
