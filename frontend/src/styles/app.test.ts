import { describe, expect, it } from 'vitest';
import appCss from './app.css?raw';

function stripCssComments(css: string): string {
  return css.replace(/\/\*[\s\S]*?\*\//g, '');
}

describe('touch-first link tap targets (DESIGN.md §5.2, §8)', () => {
  it('keeps .link and .shop-caption at 44px on touch and collapses them under fine-pointer hover', () => {
    const cleaned = stripCssComments(appCss);
    const finePointerMarker = '@media (hover: hover) and (pointer: fine)';
    const markerIndex = cleaned.indexOf(finePointerMarker);
    expect(markerIndex).toBeGreaterThan(0);

    const touchCss = cleaned.slice(0, markerIndex);
    const finePointerCss = cleaned.slice(markerIndex);

    expect(touchCss).toMatch(/\.link\s*\{[^}]*min-height:\s*44px;/);
    expect(touchCss).toMatch(/\.shop-caption\s*\{[^}]*min-height:\s*44px;/);
    expect(touchCss).toMatch(/\.link-inline\s*\{[^}]*min-height:\s*0;[^}]*display:\s*inline;/);

    expect(finePointerCss).toMatch(/\.link\s*\{[^}]*min-height:\s*0;/);
    expect(finePointerCss).toMatch(/\.shop-caption\s*\{[^}]*min-height:\s*20px;/);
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
});
