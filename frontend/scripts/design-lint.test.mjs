import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { lintFile } from './design-lint.mjs';

function hasRule(violations, rule) {
  return violations.some((v) => v.includes(`[${rule}]`));
}

describe('design-lint rules (DESIGN.md §10)', () => {
  it('catches bare and prefixed rounded/shadow utilities without false positives on identifiers or comments', () => {
    assert.equal(hasRule(lintFile('src/A.tsx', '<div className="rounded" />'), 'forbidden-rounded'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<div className="hover:rounded" />'), 'forbidden-rounded'), true);
    assert.equal(
      hasRule(lintFile('src/A.tsx', '<div className={`btn ${active ? "shadow" : ""}`} />'), 'forbidden-shadow'),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/A.tsx', 'const btnClass = `px-2 ${on ? "rounded" : ""}`;'), 'forbidden-rounded'),
      true,
    );
    assert.equal(hasRule(lintFile('src/A.tsx', '<div className="shadow-md" />'), 'forbidden-shadow'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<div className="shadow-[0_4px_12px_#000]" />'), 'forbidden-shadow'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.x { @apply rounded shadow; }'), 'forbidden-rounded'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.x { @apply rounded shadow; }'), 'forbidden-shadow'), true);

    assert.deepEqual(
      lintFile('src/lib/format.ts', 'const rounded = Math.round(amount);\nreturn rounded;'),
      [],
    );
    assert.deepEqual(
      lintFile('src/A.tsx', '// hard-6 shadow (via .modal)\n<div className="shadow-hard-2 shadow-hard-3 shadow-hard-6 shadow-none" />'),
      [],
    );
  });

  it('rejects non-zero border-radius in CSS, HTML styles, and inline JSX while allowing 0', () => {
    assert.equal(hasRule(lintFile('src/A.css', '.card { border-radius: 4px; }'), 'forbidden-border-radius'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.card { border-top-left-radius: 0.25rem; }'), 'forbidden-border-radius'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<div style={{ borderRadius: 4 }} />'), 'forbidden-border-radius'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', "<div style={{ borderRadius: '50%' }} />"), 'forbidden-border-radius'), true);
    assert.equal(hasRule(lintFile('index.html', '<style>.a { border-radius: 2px; }</style>'), 'forbidden-border-radius'), true);

    assert.deepEqual(lintFile('src/A.css', '* { border-radius: 0; }'), []);
    assert.deepEqual(lintFile('src/A.css', '* { border-radius: 0px 0 0 0; }'), []);
    assert.deepEqual(lintFile('src/A.tsx', '<div style={{ borderRadius: 0 }} />'), []);
  });

  it('rejects soft box-shadow and invalid var() blur while allowing none and crisp 0-blur hard offsets', () => {
    assert.equal(hasRule(lintFile('src/A.css', '.a { box-shadow: 0 2px 6px var(--ink); }'), 'forbidden-box-shadow'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.a { box-shadow: inset 0 1px 2px var(--ink); }'), 'forbidden-box-shadow'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.a { box-shadow: 2px 2px 0 var(--ink), 0 4px 8px var(--ink); }'), 'forbidden-box-shadow'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.a { box-shadow: 0 2px var(--blur) var(--ink); }'), 'forbidden-box-shadow'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', "<div style={{ boxShadow: '0 4px 12px var(--ink)' }} />"), 'forbidden-box-shadow'), true);

    assert.deepEqual(lintFile('src/A.css', '.a { box-shadow: none; }'), []);
    assert.deepEqual(lintFile('src/A.css', '.a { box-shadow: 2px 2px 0 var(--ink); }'), []);
    assert.deepEqual(lintFile('src/A.css', '.a { box-shadow: inset 0 3px 0 var(--vermilion); }'), []);
    assert.deepEqual(lintFile('src/A.css', '.a { box-shadow: 0 0 0 1px var(--ink); }'), []);
  });

  it('rejects rgb/rgba/hsl/hsla/oklch literals outside src/styles/tokens.css', () => {
    for (const expr of [
      'rgb(0, 0, 0)',
      'rgba(0, 0, 0, 0.5)',
      'hsl(0 0% 0%)',
      'hsla(0, 0%, 0%, 0.5)',
      'oklch(0.5 0.2 30)',
    ]) {
      assert.equal(hasRule(lintFile('src/A.css', `.a { color: ${expr}; }`), 'raw-color-fn'), true, expr);
      assert.equal(hasRule(lintFile('src/A.tsx', `<div style={{ color: '${expr}' }} />`), 'raw-color-fn'), true, expr);
      assert.deepEqual(lintFile('src/styles/tokens.css', `:root { --c: ${expr}; }`), []);
    }
  });

  it('rejects raw CSS gradients except the single .perf radial-gradient in src/styles/app.css', () => {
    assert.equal(
      hasRule(lintFile('src/styles/app.css', '.other { background: radial-gradient(circle, var(--ink), transparent); }'), 'forbidden-css-gradient'),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/styles/app.css', '.perf { background: linear-gradient(var(--ink), var(--paper)); }'), 'forbidden-css-gradient'),
      true,
    );
    assert.equal(
      hasRule(
        lintFile(
          'src/styles/app.css',
          '.perf { background: radial-gradient(circle, var(--paper), transparent), radial-gradient(circle, var(--ink), transparent); }',
        ),
        'forbidden-css-gradient',
      ),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/A.css', '.perf { background: radial-gradient(circle, var(--paper), transparent); }'), 'forbidden-css-gradient'),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/A.css', '.a { background: repeating-linear-gradient(45deg, var(--ink) 0 2px, transparent 2px 4px); }'), 'forbidden-css-gradient'),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/A.css', '.a { background: conic-gradient(var(--ink), var(--paper)); }'), 'forbidden-css-gradient'),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/A.tsx', "<div style={{ backgroundImage: 'linear-gradient(var(--ink), var(--paper))' }} />"), 'forbidden-css-gradient'),
      true,
    );

    assert.deepEqual(
      lintFile(
        'src/styles/app.css',
        '.perf {\n  background-image: radial-gradient(\n    circle,\n    var(--paper) 0 2.6px,\n    transparent 3.5px\n  );\n}',
      ),
      [],
    );
  });

  it('rejects font sizes below 12px while allowing 12px and larger', () => {
    assert.equal(hasRule(lintFile('src/A.tsx', '<span className="text-[10px]" />'), 'forbidden-font-size'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<span className="text-[11px]" />'), 'forbidden-font-size'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<span className="text-[0.6875rem]" />'), 'forbidden-font-size'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<span style={{ fontSize: 11 }} />'), 'forbidden-font-size'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.a { font-size: 11.5px; }'), 'forbidden-font-size'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.a { font-size: 0.7em; }'), 'forbidden-font-size'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.a { font-size: 8pt; }'), 'forbidden-font-size'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.a { font-size: clamp(10px, 2vw, 20px); }'), 'forbidden-font-size'), true);

    assert.deepEqual(lintFile('src/A.tsx', '<span className="text-[12px] text-[0.75rem] text-[9pt]" />'), []);
    assert.deepEqual(lintFile('src/A.css', '.a { font-size: 12px; } .b { font-size: clamp(30px, 5.5vw, 56px); }'), []);
  });

  it('rejects outline-none and outline: none/0 while allowing visible focus rings', () => {
    assert.equal(hasRule(lintFile('src/A.tsx', '<button className="focus:outline-none" />'), 'forbidden-outline-none'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', "<button style={{ outline: 'none' }} />"), 'forbidden-outline-none'), true);
    assert.equal(hasRule(lintFile('src/A.css', ':focus-visible { outline: none; }'), 'forbidden-outline-none'), true);
    assert.equal(hasRule(lintFile('src/A.css', ':focus-visible { outline: 0; }'), 'forbidden-outline-none'), true);

    assert.deepEqual(lintFile('src/A.css', ':focus-visible { outline: 2px solid var(--ink); }'), []);
  });

  it('rejects disallowed transition utilities while allowing transition-none and CSS filter transition', () => {
    assert.equal(hasRule(lintFile('src/A.tsx', '<div className="transition-all" />'), 'forbidden-transition'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<div className="transition-colors" />'), 'forbidden-transition'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<div className="transition" />'), 'forbidden-transition'), true);
    assert.equal(hasRule(lintFile('src/A.css', '.a { @apply transition; }'), 'forbidden-transition'), true);

    assert.deepEqual(lintFile('src/A.tsx', '<div className="transition-none" />'), []);
    assert.deepEqual(lintFile('src/A.css', '.photo img { transition: filter 150ms ease-out; }'), []);
  });

  it('rejects external font/CDN/asset URLs without flagging SVG xmlns or test/copy strings', () => {
    assert.equal(
      hasRule(lintFile('index.html', '<link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter" />'), 'forbidden-external-url'),
      true,
    );
    assert.equal(
      hasRule(lintFile('index.html', '<link rel="preconnect" href="https://fonts.gstatic.com" />'), 'forbidden-external-url'),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/fonts.css', "@import url('https://fonts.googleapis.com/css2?family=Inter');"), 'forbidden-external-url'),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/fonts.css', "src: url('https://example.com/font.woff2');"), 'forbidden-external-url'),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/A.ts', "const url = 'https://cdn.jsdelivr.net/npm/pkg/style.css';"), 'forbidden-external-url'),
      true,
    );
    assert.equal(
      hasRule(lintFile('src/A.ts', "const url = '//fonts.googleapis.com/css?family=Roboto';"), 'forbidden-external-url'),
      true,
    );

    assert.deepEqual(lintFile('src/A.tsx', '<svg xmlns="http://www.w3.org/2000/svg" />'), []);
    assert.deepEqual(lintFile('src/A.tsx', '<input placeholder="https://" />'), []);
    assert.deepEqual(lintFile('src/lib/format.test.ts', "extractSafeShopLink('https://example.com/item?id=1');"), []);
    assert.deepEqual(lintFile('src/fonts.css', "src: url('@fontsource/pt-serif/files/pt-serif-latin-400-normal.woff2');"), []);
  });

  it('rejects ad-* CSS classes that trigger ad-blocker cosmetic filters while allowing neutral suffixes and prefixes', () => {
    assert.equal(hasRule(lintFile('src/A.css', '.ad-card { display: flex; }'), 'forbidden-adblock-class'), true);
    assert.equal(hasRule(lintFile('src/A.css', 'html .entry-card.ad-w3 { padding: 0; }'), 'forbidden-adblock-class'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<article className="ad-card entry-w3" />'), 'forbidden-adblock-class'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', '<div className={`ad-plate ${ok ? "has-photo" : ""}`} />'), 'forbidden-adblock-class'), true);
    assert.equal(hasRule(lintFile('src/A.tsx', "const cardClass = ['ad-card', 'entry-w3'].join(' ');"), 'forbidden-adblock-class'), true);
    assert.equal(hasRule(lintFile('index.html', '<div class="ad-grid-packed"></div>'), 'forbidden-adblock-class'), true);

    assert.deepEqual(lintFile('src/A.css', '.entry-card { display: flex; } .masthead-title {} .slip-head-row {}'), []);
    assert.deepEqual(lintFile('src/A.css', '/* .ad-card comment */ .entry-card::after { content: ".ad-card"; }'), []);
    assert.deepEqual(lintFile('src/A.tsx', '<article className="entry-card masthead-title slip-head-row" />'), []);
    assert.deepEqual(lintFile('src/A.tsx', "const cardClass = ['entry-card', 'entry-w3'].join(' ');"), []);
    assert.deepEqual(lintFile('src/lib/test.ts', "const id = 'ad-1';"), []);
  });
});
