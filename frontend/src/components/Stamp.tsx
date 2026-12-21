import { useMemo } from 'react';
import { getStampStyle } from '../lib/stamps';

interface StampProps {
  itemId: string;
  variant: 'mine' | 'other';
  label: string;
  // Production renders enlarged raw card-overlay stamps on public ad cards and footer stamps in CatalogueSlipModal (DESIGN.md §5.6).
  compact?: boolean;
  // True on pol-ink cards so light mode can mount a paper backing slip behind the stamp (DESIGN.md §5.6).
  backed?: boolean;
}

// DESIGN.md §5.6: distressed raw ink rubber stamp with deterministic jitter and SVG alpha-cutout mask.
export function Stamp({ itemId, variant, label, compact = false, backed = false }: StampProps) {
  const style = useMemo(() => getStampStyle(itemId, compact), [itemId, compact]);
  const upperLabel = label.toUpperCase();
  const variantClass = variant === 'mine' ? 'stamp-mine' : 'stamp-other';
  const longClass = upperLabel.length >= 10 ? 'stamp-long' : '';

  if (compact) {
    const transform = `translate(calc(${style.dx}px * var(--stamp-dx-scale, 1)), ${style.dy}px) rotate(${style.rotationDeg}deg)`;
    const stampEl = (
      <span
        className={`stamp stamp-card ${variantClass} ${longClass}`.trim()}
        role="status"
        aria-label={upperLabel}
        style={{
          transform: backed ? undefined : transform,
          WebkitMaskImage: style.maskImage,
          maskImage: style.maskImage,
        }}
      >
        {upperLabel}
      </span>
    );

    if (backed) {
      return (
        <span
          className={`card-stamp-backing ${variant === 'mine' ? 'backing-mine' : ''}`.trim()}
          style={{ transform }}
        >
          {stampEl}
        </span>
      );
    }

    return stampEl;
  }

  return (
    <span
      className={`stamp ${variantClass} ${longClass}`.trim()}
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
