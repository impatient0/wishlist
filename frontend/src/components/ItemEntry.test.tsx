import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PublicItemDto } from '../lib/api';
import { deriveAdVisualRecipe, type PlacedAd } from '../lib/broadsheetPacker';
import { ItemEntry } from './ItemEntry';

function makeItem(overrides: Partial<PublicItemDto> = {}): PublicItemDto {
  return {
    id: 'w3-item',
    name: 'Hasselblad Focusing Screen',
    description: 'Bright acute-matte replacement screen in protective archival box.',
    link: 'https://camera-shop.example/screen',
    price: { amount: 14500, currency: 'RUB' },
    convertedPrice: null,
    tags: ['фото'],
    image: {
      kind: 'upload',
      url: '/uploads/screen.png',
      width: 1800,
      height: 900,
      bgColor: null,
      contentBox: null,
    },
    reservationStatus: 'available',
    ...overrides,
  };
}

function findItemIdWithRibbon(wantRibbon: boolean): string {
  for (let i = 0; i < 60; i += 1) {
    const id = `w3-ribbon-${i}`;
    if (deriveAdVisualRecipe(makeItem({ id }), 3, 2).ribbon === wantRibbon) {
      return id;
    }
  }
  throw new Error(`Could not find item id with ribbon=${wantRibbon}`);
}

describe('ItemEntry 3x2 dual-mode rendering (DESIGN.md §4 & §5.2)', () => {
  it('renders desktop 3x2 horizontal split layout for portrait photos', () => {
    const item = makeItem({
      id: findItemIdWithRibbon(false),
      image: {
        kind: 'upload',
        url: '/uploads/portrait.png',
        width: 600,
        height: 1000,
        bgColor: null,
        contentBox: null,
      },
    });
    const placement: PlacedAd = {
      item,
      index: 0,
      x: 0,
      y: 0,
      w: 3,
      h: 2,
      layoutVariant: 'split',
    };

    const html = renderToStaticMarkup(
      <ItemEntry placement={placement} locale="en" onSelect={() => {}} />,
    );

    expect(html).toContain('ad-card ad-w3 ad-w3-split');
    expect(html).not.toContain('ad-w3-stacked');
    expect(html).toContain('class="ad-horiz-inner"');
    expect(html).toContain('class="ad-horiz-media"');
    expect(html).toContain('class="ad-horiz-copy"');
    expect(html).toContain('Hasselblad Focusing Screen');
    expect(html).toContain('Bright acute-matte replacement screen');
    expect(html).toContain('camera-shop.example ↗');
  });

  it('renders desktop 3x2 top-plate stacked layout for landscape photos without duplicating host', () => {
    const noRibbonItem = makeItem({ id: findItemIdWithRibbon(false) });
    const noRibbonPlacement: PlacedAd = {
      item: noRibbonItem,
      index: 0,
      x: 0,
      y: 0,
      w: 3,
      h: 2,
      layoutVariant: 'stacked',
    };

    const noRibbonHtml = renderToStaticMarkup(
      <ItemEntry placement={noRibbonPlacement} locale="en" onSelect={() => {}} />,
    );

    expect(noRibbonHtml).toContain('ad-card ad-w3 ad-w3-stacked');
    expect(noRibbonHtml).not.toContain('ad-w3-split');
    expect(noRibbonHtml).not.toContain('ad-horiz-inner');
    expect(noRibbonHtml.indexOf('ad-kicker-row')).toBeLessThan(noRibbonHtml.indexOf('ad-plate'));
    expect(noRibbonHtml.indexOf('ad-plate')).toBeLessThan(noRibbonHtml.indexOf('ad-title'));
    expect(noRibbonHtml.indexOf('ad-title')).toBeLessThan(noRibbonHtml.indexOf('ad-desc'));
    expect(noRibbonHtml.indexOf('ad-desc')).toBeLessThan(noRibbonHtml.indexOf('ad-footer'));
    expect(noRibbonHtml).toContain('camera-shop.example ↗');

    const ribbonItem = makeItem({ id: findItemIdWithRibbon(true) });
    const ribbonPlacement: PlacedAd = {
      item: ribbonItem,
      index: 1,
      x: 3,
      y: 0,
      w: 3,
      h: 2,
      layoutVariant: 'stacked',
    };

    const ribbonHtml = renderToStaticMarkup(
      <ItemEntry placement={ribbonPlacement} locale="en" onSelect={() => {}} />,
    );

    expect(ribbonHtml).toContain('ad-ribbon-host');
    expect(ribbonHtml).not.toContain('ad-host-row');
    expect(ribbonHtml).toContain('camera-shop.example');
  });

  it('omits description and renders paper-backed stamp cleanly in 3x2 stacked mode', () => {
    const item = makeItem({
      id: findItemIdWithRibbon(false),
      description: '   ',
      reservationStatus: 'reserved_by_other',
    });
    const placement: PlacedAd = {
      item,
      index: 0,
      x: 0,
      y: 0,
      w: 3,
      h: 2,
      layoutVariant: 'stacked',
    };

    const html = renderToStaticMarkup(
      <ItemEntry placement={placement} locale="en" onSelect={() => {}} />,
    );

    expect(html).toContain('ad-w3-stacked');
    expect(html).toContain('taken');
    expect(html).not.toContain('class="ad-desc"');
    expect(html).toContain('plate-stamp-wrap');
    expect(html).toContain('RESERVED');
  });
});
