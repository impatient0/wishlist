// DESIGN.md §6: up to 4 faint inline-SVG ink specks in outer margins only, hidden below 1280px.
const BLOTS = [
  { side: 'left', offset: 12, top: 340, size: 22, rotate: 12 },
  { side: 'right', offset: 12, top: 240, size: 20, rotate: -30 },
  { side: 'right', offset: 14, top: 680, size: 24, rotate: 70 },
  { side: 'left', offset: 16, top: 820, size: 18, rotate: 0 },
] as const;

export function Specks() {
  return (
    <div aria-hidden="true">
      {BLOTS.map((blot, idx) => (
        <svg
          key={idx}
          className="speck"
          viewBox="0 0 40 40"
          style={{
            [blot.side]: `${blot.offset}px`,
            top: `${blot.top}px`,
            width: `${blot.size}px`,
            height: `${blot.size}px`,
            transform: `rotate(${blot.rotate}deg)`,
          }}
        >
          <path
            fill="currentColor"
            d="M20 3c6 1 9 6 13 9s5 10 1 15-9 9-15 9S7 33 5 27 3 15 8 10s7-8 12-7z"
          />
          <circle cx="36" cy="6" r="2" fill="currentColor" />
          <circle cx="4" cy="36" r="1.4" fill="currentColor" />
        </svg>
      ))}
    </div>
  );
}
