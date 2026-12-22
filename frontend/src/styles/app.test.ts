import { describe, expect, it } from 'vitest';
import appCss from './app.css?raw';

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('broadsheet CSS invariants (DESIGN.md §4, §5.2, §5.7, §5.10, §6, §8)', () => {
  it('keeps .link at 44px on touch and collapses it under fine-pointer hover', () => {
    const cleaned = stripCssComments(appCss);
    const finePointerMarker = '@media (hover: hover) and (pointer: fine)';
    const markerIndex = cleaned.indexOf(finePointerMarker);
    expect(markerIndex).toBeGreaterThan(0);

    const touchCss = cleaned.slice(0, markerIndex);
    const finePointerCss = cleaned.slice(markerIndex);

    expect(touchCss).toMatch(/\.link\s*\{[^}]*min-height:\s*44px;/);
    expect(touchCss).toMatch(/\.link-inline\s*\{[^}]*min-height:\s*0;[^}]*display:\s*inline;/);
    expect(finePointerCss).toMatch(/\.link\s*\{[^}]*min-height:\s*0;/);
  });

  it('pins the recovery slip fixed with zero layout shift and 44px touch controls', () => {
    const cleaned = stripCssComments(appCss);
    const finePointerMarker = '@media (hover: hover) and (pointer: fine)';
    const markerIndex = cleaned.indexOf(finePointerMarker);
    expect(markerIndex).toBeGreaterThan(0);

    const touchCss = cleaned.slice(0, markerIndex);
    const finePointerCss = cleaned.slice(markerIndex);

    expect(touchCss).toMatch(/\.recovery-slip-anchor\s*\{[^}]*position:\s*fixed;/);
    expect(touchCss).toMatch(/\.recovery-slip-btn\s*\{[^}]*min-height:\s*44px;/);
    expect(touchCss).toMatch(/\.btn-icon\s*\{[^}]*min-width:\s*44px;/);
    expect(touchCss).toMatch(/\.recovery-slip-close\s*\{[^}]*min-width:\s*44px;[^}]*min-height:\s*44px;/);
    expect(touchCss).toMatch(/\.recovery-icon-copy\s*\{[^}]*width:\s*19px;/);
    expect(touchCss).toMatch(/\.recovery-icon-scissors\s*\{[^}]*width:\s*21px;/);

    expect(finePointerCss).toMatch(/\.recovery-slip-btn\s*\{[^}]*min-height:\s*32px;/);
    expect(finePointerCss).toMatch(/\.recovery-icon-copy\s*\{[^}]*width:\s*16px;/);
    expect(finePointerCss).toMatch(/\.recovery-icon-scissors\s*\{[^}]*width:\s*18px;/);
  });

  it('widens public broadsheet to 1760px, hides specks below 1920px, and omits rejected corner-square frames', () => {
    const cleaned = stripCssComments(appCss);
    expect(cleaned).toMatch(/\.page-shell\s*\{[^}]*max-width:\s*1200px;/);
    expect(cleaned).toMatch(/\.page-shell-public\s*\{[^}]*max-width:\s*1760px;/);
    expect(cleaned).toMatch(/@media\s*\(max-width:\s*1919px\)\s*\{[^}]*\.speck\s*\{[^}]*display:\s*none;/);
    expect(cleaned).not.toContain('frame-corners');
  });

  it('renders Catalogue Slip as a mobile bottom sheet and centred desktop modal with contain-fit photo', () => {
    const cleaned = stripCssComments(appCss);
    expect(cleaned).toMatch(/\.slip-backdrop\s*\{[^}]*align-items:\s*flex-end;/);
    expect(cleaned).toMatch(/\.modal-slip\s*\{[^}]*border-top:\s*3px solid var\(--ink\);/);
    expect(cleaned).toMatch(/\.slip-photo-frame img\s*\{[^}]*object-fit:\s*contain;/);
  });

  it('defines Choice Card specimen strips and Group Catalogue Slip layouts with 44px touch targets', () => {
    const cleaned = stripCssComments(appCss);
    const finePointerMarker = '@media (hover: hover) and (pointer: fine)';
    const markerIndex = cleaned.indexOf(finePointerMarker);
    const touchCss = cleaned.slice(0, markerIndex);
    const finePointerCss = cleaned.slice(markerIndex);

    expect(cleaned).toMatch(/\.specimen-strip\s*\{[^}]*grid-auto-flow:\s*column;/);
    expect(cleaned).toMatch(/\.specimen-strip-vertical\s*\{[^}]*grid-auto-flow:\s*row;/);
    expect(cleaned).toMatch(/\.modal-slip\.modal-slip-group\s*\{[^}]*max-width:\s*640px;/);
    expect(cleaned).toMatch(/\.cl-drawer\s*\{[^}]*border-top:\s*1px dashed var\(--ink\);/);
    expect(cleaned).toMatch(/\.group-option:first-child:not\(\.group-option-mine\)\s*\{/);
    expect(cleaned).toMatch(/\.group-option:last-child:not\(\.group-option-mine\)\s*\{/);
    expect(touchCss).toMatch(/\.link-btn\s*\{[^}]*min-height:\s*44px;/);
    expect(finePointerCss).toMatch(/\.link-btn\s*\{[^}]*min-height:\s*0;/);
  });

  it('defines the Admin Ledger 1px midpoint-tick comb bracket with 14px tick-tip-to-photo gap', () => {
    const cleaned = stripCssComments(appCss);
    expect(cleaned).toMatch(/\.ledger-shell::before\s*\{[^}]*left:\s*56px;[^}]*z-index:\s*1;/);
    expect(cleaned).toMatch(/\.ledger-group-cluster \.ledger-row\s*\{[^}]*grid-template-columns:\s*69px 64px minmax\(0, 1fr\);/);
    expect(cleaned).toMatch(/\.ledger-group-cluster \.ledger-row::before\s*\{[^}]*left:\s*62px;[^}]*width:\s*1px;/);
    expect(cleaned).toMatch(/\.ledger-group-cluster \.ledger-row:first-child::before\s*\{[^}]*top:\s*50%;/);
    expect(cleaned).toMatch(/\.ledger-group-cluster \.ledger-row:last-child::before\s*\{[^}]*bottom:\s*50%;/);
    expect(cleaned).toMatch(/\.ledger-group-cluster \.ledger-row::after\s*\{[^}]*left:\s*62px;[^}]*top:\s*50%;[^}]*width:\s*7px;[^}]*height:\s*1px;/);
    expect(cleaned).toMatch(/\.ledger-group-cluster \.ledger-row\s*\{[^}]*grid-template-columns:\s*69px 64px minmax\(0, 1fr\) 136px 104px auto;[^}]*column-gap:\s*14px;/);
    expect(cleaned).toMatch(/\.conflict-banner\s*\{[^}]*border-left:\s*4px solid var\(--vermilion\);/);
  });
});
