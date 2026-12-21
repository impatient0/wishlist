import { useMemo } from 'react';
import { getStampStyle } from '../lib/stamps';

interface StampProps {
  itemId: string;
  variant: 'mine' | 'other';
  label: string;
  // Production renders compact paper-backed plate stamps on public ad cards and full stamps in CatalogueSlipModal (DESIGN.md §5.6).
  compact?: boolean;
}

// DESIGN.md §5.6: distressed ink rubber stamp with deterministic jitter and SVG alpha-cutout mask.
export function Stamp({ itemId, variant, label, compact = false }: StampProps) {
  const style = useMemo(() => getStampStyle(itemId, compact), [itemId, compact]);
  const upperLabel = label.toUpperCase();
  const variantClass = variant === 'mine' ? 'stamp-mine' : 'stamp-other';

  if (compact) {
    return (
      <span
        className={`plate-stamp-backing ${variant === 'mine' ? 'backing-mine' : ''}`}
        style={{ transform: `rotate(${style.rotationDeg}deg)` }}
      >
        <span
          className={`stamp stamp-mini ${variantClass}`}
          role="status"
          aria-label={upperLabel}
          style={{
            WebkitMaskImage: style.maskImage,
            maskImage: style.maskImage,
          }}
        >
          {upperLabel}
        </span>
      </span>
    );
  }

  return (
    <span
      className={`stamp ${variantClass}`}
      role="status"
      aria-label={upperLabel}
      style={{
        transform: `translate(${style.dx}px, ${style.dy}px) rotate(${style.rotationDeg}deg)`,
        WebkitMaskImage: style.maskImage,
        maskImage: style.maskImage,
      }}
    >
      {upperLabel}
    </span>
  );
}
