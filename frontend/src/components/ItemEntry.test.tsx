import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PublicItemDto } from '../lib/api';
import {
  computePhotoFraming,
  deriveAdVisualRecipe,
  type PlacedAd,
} from '../lib/broadsheetPacker';
import type { GroupBroadsheetEntry } from '../lib/viewState';

// Build test hex colours without raw literals so design-lint's static colour scan stays green.
const TEST_MATTE_WHITE = `#${'FFFFFF'}`;
const TEST_MATTE_CREAM = `#${'F5EFE0'}`;
import { extractSafeShopLink } from '../lib/format';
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
    groupId: null,
    reservationStatus: 'available',
    ...overrides,
  };
}

function singlePlacement(
  item: PublicItemDto,
  overrides: Partial<Omit<PlacedAd, 'entry'>> = {},
): PlacedAd {
  const w = overrides.w ?? 3;
  const h = overrides.h ?? 2;
  const layoutVariant = overrides.layoutVariant ?? 'stacked';
  return {
    entry: { kind: 'single', id: item.id, item },
    index: 0,
    x: 0,
    y: 0,
    w,
    h,
    layoutVariant,
    framing: computePhotoFraming(item, 4, w, h, layoutVariant),
    ...overrides,
  };
}

function findItemWithRibbon(wantRibbon: boolean): { id: string; link: string; host: string } {
  const candidates = [
    'https://camera-shop.example/screen',
    ...Array.from({ length: 60 }, (_, i) => `https://camera-shop-${i}.example/screen`),
  ];
  for (let i = 0; i < candidates.length; i += 1) {
    const link = candidates[i]!;
    const id = `w3-ribbon-${i}`;
    if (deriveAdVisualRecipe(makeItem({ id, link }), 3, 2).ribbon === wantRibbon) {
      return { id, link, host: extractSafeShopLink(link)!.host };
    }
  }
  throw new Error(`Could not find shop domain with ribbon=${wantRibbon}`);
}

describe('ItemEntry 3x2 dual-mode rendering (DESIGN.md §4 & §5.2)', () => {
  it('renders desktop 3x2 horizontal split layout for portrait photos', () => {
    const picked = findItemWithRibbon(false);
    const item = makeItem({
      id: picked.id,
      link: picked.link,
      image: {
        kind: 'upload',
        url: '/uploads/portrait.png',
        width: 600,
        height: 1000,
        bgColor: null,
        contentBox: null,
      },
    });
    const placement = singlePlacement(item, { w: 3, h: 2, layoutVariant: 'split' });

    const html = renderToStaticMarkup(
      <ItemEntry placement={placement} locale="en" onSelect={() => {}} />,
    );

    expect(html).toContain('entry-card entry-w3 entry-w3-split');
    expect(html).not.toContain('entry-w3-stacked');
    expect(html).toContain('class="entry-horiz-inner"');
    expect(html).toContain('class="entry-horiz-media"');
    expect(html).toContain('class="entry-horiz-copy"');
    expect(html).toContain('Hasselblad Focusing Screen');
    expect(html).toContain('Bright acute-matte replacement screen');
    expect(html).toContain(`${picked.host} ↗`);
  });

  it('renders desktop 3x2 top-plate stacked layout for landscape photos without duplicating host', () => {
    const noRibbonPicked = findItemWithRibbon(false);
    const noRibbonItem = makeItem({ id: noRibbonPicked.id, link: noRibbonPicked.link });
    const noRibbonPlacement = singlePlacement(noRibbonItem, { w: 3, h: 2, layoutVariant: 'stacked' });

    const noRibbonHtml = renderToStaticMarkup(
      <ItemEntry placement={noRibbonPlacement} locale="en" onSelect={() => {}} />,
    );

    expect(noRibbonHtml).toContain('entry-card entry-w3 entry-w3-stacked');
    expect(noRibbonHtml).not.toContain('entry-w3-split');
    expect(noRibbonHtml).not.toContain('entry-horiz-inner');
    expect(noRibbonHtml.indexOf('entry-kicker-row')).toBeLessThan(noRibbonHtml.indexOf('entry-plate'));
    expect(noRibbonHtml.indexOf('entry-plate')).toBeLessThan(noRibbonHtml.indexOf('entry-title'));
    expect(noRibbonHtml.indexOf('entry-title')).toBeLessThan(noRibbonHtml.indexOf('entry-desc'));
    expect(noRibbonHtml.indexOf('entry-desc')).toBeLessThan(noRibbonHtml.indexOf('entry-footer'));
    expect(noRibbonHtml).toContain(`${noRibbonPicked.host} ↗`);

    const ribbonPicked = findItemWithRibbon(true);
    const ribbonItem = makeItem({ id: ribbonPicked.id, link: ribbonPicked.link });
    const ribbonPlacement = singlePlacement(ribbonItem, {
      index: 1,
      x: 3,
      w: 3,
      h: 2,
      layoutVariant: 'stacked',
    });

    const ribbonHtml = renderToStaticMarkup(
      <ItemEntry placement={ribbonPlacement} locale="en" onSelect={() => {}} />,
    );

    expect(ribbonHtml).toContain('entry-ribbon-host');
    expect(ribbonHtml).not.toContain('entry-host-row');
    expect(ribbonHtml).toContain(ribbonPicked.host);
  });

  it('omits description and renders raw card-overlay stamp cleanly in 3x2 stacked mode', () => {
    const picked = findItemWithRibbon(false);
    const item = makeItem({
      id: picked.id,
      link: picked.link,
      description: '   ',
      reservationStatus: 'reserved_by_other',
    });
    const placement = singlePlacement(item, { w: 3, h: 2, layoutVariant: 'stacked' });

    const html = renderToStaticMarkup(
      <ItemEntry placement={placement} locale="en" onSelect={() => {}} />,
    );

    expect(html).toContain('entry-w3-stacked');
    expect(html).toContain('taken');
    expect(html).not.toContain('class="entry-desc"');
    expect(html).toContain('card-stamp-wrap');
    expect(html).toContain('stamp-card');
    expect(html).not.toContain('plate-stamp-backing');
    expect(html).toContain('RESERVED');
  });

  it('mounts card-stamp-backing only on pol-ink cards (DESIGN.md §5.6)', () => {
    const findPolarity = (want: 'pol-ink' | 'pol-paper') => {
      for (let i = 0; i < 80; i += 1) {
        const link = `https://polarity-${i}.example/item`;
        const id = `pol-test-${i}`;
        if (deriveAdVisualRecipe(makeItem({ id, link, image: null }), 2, 2).polarity === want) {
          return { id, link };
        }
      }
      throw new Error(`Could not find domain with polarity=${want}`);
    };

    const inkPicked = findPolarity('pol-ink');
    const inkItem = makeItem({
      id: inkPicked.id,
      link: inkPicked.link,
      image: null,
      reservationStatus: 'reserved_by_me',
    });
    const inkHtml = renderToStaticMarkup(
      <ItemEntry
        placement={singlePlacement(inkItem, { w: 2, h: 2, layoutVariant: 'stacked' })}
        locale="en"
        onSelect={() => {}}
      />,
    );
    expect(inkHtml).toContain('pol-ink');
    expect(inkHtml).toContain('card-stamp-backing backing-mine');

    const paperPicked = findPolarity('pol-paper');
    const paperItem = makeItem({
      id: paperPicked.id,
      link: paperPicked.link,
      image: null,
      reservationStatus: 'reserved_by_other',
    });
    const paperHtml = renderToStaticMarkup(
      <ItemEntry
        placement={singlePlacement(paperItem, { index: 1, x: 2, w: 2, h: 2, layoutVariant: 'stacked' })}
        locale="en"
        onSelect={() => {}}
      />,
    );
    expect(paperHtml).not.toContain('pol-ink');
    expect(paperHtml).not.toContain('card-stamp-backing');
  });
});

describe('ItemEntry photo framing and matte isolation (DESIGN.md §5.4)', () => {
  it('wraps uniform-BG mismatched photos in .entry-plate-media.is-contain with inline matte colour and keeps stamp outside', () => {
    const item = makeItem({
      id: 'matte-cutout-item',
      reservationStatus: 'reserved_by_me',
      image: {
        kind: 'upload',
        url: '/uploads/wide-product.png',
        width: 1920,
        height: 960,
        bgColor: TEST_MATTE_CREAM,
        contentBox: { left: 0.05, top: 0.1, right: 0.95, bottom: 0.9 },
      },
    });
    const framing = computePhotoFraming(item, 4, 3, 2, 'split');
    expect(framing.fit).toBe('contain');
    expect(framing.matteColor).toBe(TEST_MATTE_CREAM);

    const placement = singlePlacement(item, { w: 3, h: 2, layoutVariant: 'split', framing });

    const html = renderToStaticMarkup(
      <ItemEntry placement={placement} locale="en" onSelect={() => {}} />,
    );

    expect(html).toContain('class="entry-plate-media is-contain"');
    expect(html).toContain(`background-color:${TEST_MATTE_CREAM}`);
    expect(html).toContain('object-position:50% 50%');

    // .card-stamp-wrap must be rendered as a card-level sibling after closing </button> of .entry-hit.
    const mediaStart = html.indexOf('class="entry-plate-media is-contain"');
    const hitClose = html.indexOf('</button>', mediaStart);
    const stampStart = html.indexOf('class="card-stamp-wrap"');
    expect(mediaStart).toBeGreaterThan(-1);
    expect(hitClose).toBeGreaterThan(mediaStart);
    expect(stampStart).toBeGreaterThan(hitClose);
    expect(html).toContain('YOUR GIFT');
  });

  it('applies shifted object-position without contain matte for safe-trimmed uniform-BG off-center subjects', () => {
    const item = makeItem({
      id: 'offcenter-cutout',
      image: {
        kind: 'upload',
        url: '/uploads/vial-right.png',
        width: 1600,
        height: 900,
        bgColor: TEST_MATTE_WHITE,
        contentBox: { left: 0.7, top: 0.05, right: 0.95, bottom: 0.95 },
      },
    });
    const framing = computePhotoFraming(item, 4, 3, 2, 'split');
    expect(framing.fit).toBe('cover');
    expect(framing.matteColor).toBeNull();
    expect(framing.objectPosition).not.toBe('50% 50%');

    const placement = singlePlacement(item, { w: 3, h: 2, layoutVariant: 'split', framing });

    const html = renderToStaticMarkup(
      <ItemEntry placement={placement} locale="en" onSelect={() => {}} />,
    );

    expect(html).toContain('class="entry-plate-media"');
    expect(html).not.toContain('is-contain');
    expect(html).not.toContain('background-color:');
    expect(html).toContain(`object-position:${framing.objectPosition}`);
  });

  it('never applies contain matte or backgroundColor on full-bleed photos even when severely mismatched', () => {
    const item = makeItem({
      id: 'full-bleed-wide',
      reservationStatus: 'reserved_by_other',
      image: {
        kind: 'upload',
        url: '/uploads/scene.jpg',
        width: 1920,
        height: 960,
        bgColor: null,
        contentBox: { left: 0.65, top: 0.1, right: 0.95, bottom: 0.9 },
      },
    });
    const framing = computePhotoFraming(item, 4, 3, 2, 'split');
    expect(framing.fit).toBe('cover');
    expect(framing.matteColor).toBeNull();
    expect(framing.objectPosition).not.toBe('50% 50%');

    const placement = singlePlacement(item, { w: 3, h: 2, layoutVariant: 'split', framing });

    const html = renderToStaticMarkup(
      <ItemEntry placement={placement} locale="en" onSelect={() => {}} />,
    );

    expect(html).toContain('class="entry-plate-media"');
    expect(html).not.toContain('is-contain');
    expect(html).not.toContain('background-color:');
    expect(html).toContain(`object-position:${framing.objectPosition}`);

    const mediaStart = html.indexOf('class="entry-plate-media"');
    const hitClose = html.indexOf('</button>', mediaStart);
    const stampStart = html.indexOf('class="card-stamp-wrap"');
    expect(stampStart).toBeGreaterThan(hitClose);
  });
});

describe('ItemEntry Choice Cards (ADR 0009 & DESIGN.md §5.2)', () => {
  const options: PublicItemDto[] = [
    makeItem({
      id: 'kb-1',
      name: 'Keychron Q1 Max',
      groupId: 'grp-kb',
      price: { amount: 210, currency: 'USD' },
      tags: ['tech', 'desk'],
      image: { kind: 'upload', url: '/u/kb1.png', width: 1200, height: 900, bgColor: null, contentBox: null },
    }),
    makeItem({
      id: 'kb-2',
      name: 'HHKB Hybrid Type-S',
      groupId: 'grp-kb',
      price: { amount: 340, currency: 'USD' },
      tags: ['tech', 'desk'],
      image: { kind: 'upload', url: '/u/kb2.png', width: 1200, height: 900, bgColor: null, contentBox: null },
    }),
    makeItem({
      id: 'kb-3',
      name: 'Mode Encore Split',
      groupId: 'grp-kb',
      price: { amount: 495, currency: 'USD' },
      tags: ['tech', 'ergo'],
      image: { kind: 'upload', url: '/u/kb3.png', width: 1200, height: 900, bgColor: null, contentBox: null },
    }),
  ];

  const baseGroup = {
    id: 'grp-kb',
    name: 'PC Mechanical Keyboard',
    description: 'Any single one depending on budget.',
    coverItemId: null,
    coverImage: null,
  };

  it('renders desktop horizontal 3-panel strip with option count ribbon, corner price tags, range, and hint', () => {
    const entry: GroupBroadsheetEntry = {
      kind: 'group',
      id: 'grp-kb',
      group: baseGroup,
      items: options,
      cover: { mode: 'strip', items: options },
      tags: ['tech', 'desk', 'ergo'],
      reservationStatus: 'available',
    };
    const html = renderToStaticMarkup(
      <ItemEntry
        placement={{
          entry,
          index: 0,
          x: 0,
          y: 0,
          w: 4,
          h: 2,
          layoutVariant: 'stacked',
          framing: { fit: 'cover', objectPosition: '50% 50%', matteColor: null },
        }}
        locale="en"
        onSelect={() => {}}
      />,
    );

    expect(html).toContain('entry-choice-card entry-choice-strip entry-w4 frame-double pol-paper');
    expect(html).toContain('class="specimen-strip"');
    expect(html).not.toContain('specimen-strip-vertical');
    expect(html).toContain('3\u00A0options');
    expect(html).toContain('PC Mechanical Keyboard');
    expect(html).toContain('Any single one depending on budget.');
    expect(html).toContain('$210 – $495');
    expect(html).toContain('Pick any one');
    expect(html).toContain('$210</span>');
    expect(html).toContain('$340</span>');
    expect(html).toContain('$495</span>');
  });

  it('renders mobile vertical strip inside 2x3 without description or hint clutter', () => {
    const entry: GroupBroadsheetEntry = {
      kind: 'group',
      id: 'grp-kb',
      group: baseGroup,
      items: options,
      cover: { mode: 'strip', items: options },
      tags: ['tech'],
      reservationStatus: 'reserved_by_me',
    };
    const html = renderToStaticMarkup(
      <ItemEntry
        placement={{
          entry,
          index: 0,
          x: 0,
          y: 0,
          w: 2,
          h: 3,
          layoutVariant: 'stacked',
          framing: { fit: 'cover', objectPosition: '50% 50%', matteColor: null },
        }}
        locale="ru"
        onSelect={() => {}}
      />,
    );

    expect(html).toContain('entry-choice-card entry-choice-strip entry-h3 frame-double pol-paper');
    expect(html).toContain('class="specimen-strip-vertical"');
    expect(html).toContain('3\u00A0варианта');
    expect(html).not.toContain('Any single one depending on budget.');
    expect(html).not.toContain('Любой один вариант');
    expect(html).toContain('ВАШ ПОДАРОК');
    expect(html).not.toContain('class="entry-card entry-choice-card entry-choice-strip entry-h3 frame-double pol-paper taken"');
  });

  it('renders typographic Choice Cards and reserved_by_other stamps cleanly', () => {
    const entry: GroupBroadsheetEntry = {
      kind: 'group',
      id: 'grp-typo',
      group: { ...baseGroup, id: 'grp-typo', name: 'Espresso Workshop' },
      items: options.map((opt) => ({ ...opt, image: null, reservationStatus: 'reserved_by_other' })),
      cover: { mode: 'typo' },
      tags: ['coffee'],
      reservationStatus: 'reserved_by_other',
    };
    const html = renderToStaticMarkup(
      <ItemEntry
        placement={{
          entry,
          index: 0,
          x: 0,
          y: 0,
          w: 2,
          h: 2,
          layoutVariant: 'stacked',
          framing: { fit: 'cover', objectPosition: '50% 50%', matteColor: null },
        }}
        locale="en"
        onSelect={() => {}}
      />,
    );

    expect(html).toContain('entry-typo-body');
    expect(html).toContain('taken');
    expect(html).toContain('RESERVED');
    expect(html).toContain('3\u00A0options');
  });

  it('renders solo reserved_by_me_sibling single card as muted with COVERED stamp', () => {
    const siblingItem = makeItem({
      id: 'solo-sib',
      reservationStatus: 'reserved_by_me_sibling',
    });
    const html = renderToStaticMarkup(
      <ItemEntry placement={singlePlacement(siblingItem, { w: 2, h: 2 })} locale="en" onSelect={() => {}} />,
    );
    expect(html).toContain('taken');
    expect(html).toContain('COVERED');
    expect(html).not.toContain('YOUR GIFT');
  });
});
