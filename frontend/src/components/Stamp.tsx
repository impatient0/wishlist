import { useMemo } from 'react';
import { getStampStyle } from '../lib/stamps';

interface StampProps {
  itemId: string;
  variant: 'mine' | 'other';
  label: string;
}

// DESIGN.md §5.6: distressed ink rubber stamp with deterministic jitter and SVG alpha-cutout mask.
export function Stamp({ itemId, variant, label }: StampProps) {
  const style = useMemo(() => getStampStyle(itemId), [itemId]);
  const upperLabel = label.toUpperCase();

  return (
    <span
      className={`stamp ${variant === 'mine' ? 'stamp-mine' : 'stamp-other'}`}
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
