import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PublicItemDto } from '../lib/api';
import { computePhotoFraming, type PlacedAd } from '../lib/broadsheetPacker';
import { CatalogueSlipModal } from './CatalogueSlipModal';
import { ItemEntry } from './ItemEntry';

function makePublicItem(overrides: Partial<PublicItemDto> = {}): PublicItemDto {
  return {
    id: 'item-1',
    name: 'Keychron Q1 Pro',
    description: 'Grey aluminium chassis with tactile switches and ANSI layout.',
    link: 'https://geekboards.ru/product/q1-pro',
    price: { amount: 18500, currency: 'RUB' },
    convertedPrice: null,
    tags: ['техника', 'стол'],
      image: {
      kind: 'upload',
      url: '/uploads/kb.png',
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

describe('ItemEntry & CatalogueSlipModal (DESIGN.md §5.2, §5.6, §5.10)', () => {
  it('renders ItemEntry as a full-card button without № XX numbers or inline Reserve controls', () => {
    const item = makePublicItem();
    const placement: PlacedAd = {
      entry: { kind: 'single', id: item.id, item },
      index: 0,
      x: 0,
      y: 0,
      w: 4,
      h: 2,
      layoutVariant: 'split',
      framing: computePhotoFraming(item, 4, 4, 2, 'split'),
    };

    const html = renderToStaticMarkup(
      <ItemEntry placement={placement} locale="ru" onSelect={() => {}} />,
    );

    expect(html).toContain('entry-card entry-w4');
    expect(html).toContain('class="entry-hit"');
    expect(html).toContain('Keychron Q1 Pro');
    expect(html).toContain('Grey aluminium chassis');
    expect(html).toContain('geekboards.ru ↗');
    expect(html).not.toContain('№ 01');
    expect(html).not.toContain('Забронировать');
    expect(html).not.toContain('frame-corners');
  });

  it('renders typographic display ads with raw card-overlay stamp when photo-less and reserved', () => {
    const item = makePublicItem({
      id: 'typo-reserved',
      image: null,
      reservationStatus: 'reserved_by_me',
    });
    const placement: PlacedAd = {
      entry: { kind: 'single', id: item.id, item },
      index: 0,
      x: 0,
      y: 0,
      w: 2,
      h: 2,
      layoutVariant: 'stacked',
      framing: computePhotoFraming(item, 4, 2, 2, 'stacked'),
    };

    const html = renderToStaticMarkup(
      <ItemEntry placement={placement} locale="ru" onSelect={() => {}} />,
    );

    expect(html).toContain('entry-typo-body');
    expect(html).toContain('card-stamp-wrap');
    expect(html).toContain('stamp stamp-card stamp-mine stamp-long');
    expect(html).not.toContain('plate-stamp-backing');
    expect(html).toContain('ВАШ ПОДАРОК');
  });

  it('renders CatalogueSlipModal with pinned header, contain-fit photo, safe shop link, and pinned footer states', () => {
    const availableHtml = renderToStaticMarkup(
      <CatalogueSlipModal
        item={makePublicItem()}
        locale="en"
        isPending={false}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
      />,
    );

    expect(availableHtml).toContain('class="slip-backdrop"');
    expect(availableHtml).toContain('class="modal-slip "');
    expect(availableHtml).toContain('class="slip-photo-frame"');
    expect(availableHtml).toContain('rel="noreferrer noopener"');
    expect(availableHtml).toContain('Reserve');

    const mineHtml = renderToStaticMarkup(
      <CatalogueSlipModal
        item={makePublicItem({ reservationStatus: 'reserved_by_me' })}
        locale="en"
        isPending={false}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
      />,
    );
    expect(mineHtml).not.toContain('YOUR GIFT');
    expect(mineHtml).toContain('class="btn btn-secondary w-full"');
    expect(mineHtml).toContain('Cancel reservation');

    const takenHtml = renderToStaticMarkup(
      <CatalogueSlipModal
        item={makePublicItem({ reservationStatus: 'reserved_by_other' })}
        locale="ru"
        isPending={false}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
      />,
    );
    expect(takenHtml).toContain('class="modal-slip taken"');
    expect(takenHtml).toContain('stamp stamp-other stamp-long');
    expect(takenHtml).toContain('ЗАБРОНИРОВАНО');
    expect(takenHtml).not.toContain('Отменить бронь');

    const pickAnotherHtml = renderToStaticMarkup(
      <CatalogueSlipModal
        item={makePublicItem({ groupId: 'grp-kb', reservationStatus: 'reserved_by_me' })}
        locale="en"
        isPending={false}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
        onPickAnother={() => {}}
      />,
    );
    expect(pickAnotherHtml).toContain('class="slip-footer-pair"');
    expect(pickAnotherHtml).toContain('Pick another option');
    expect(pickAnotherHtml).toContain('Cancel reservation');

    const siblingHtml = renderToStaticMarkup(
      <CatalogueSlipModal
        item={makePublicItem({ reservationStatus: 'reserved_by_me_sibling' })}
        locale="ru"
        isPending={false}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
      />,
    );
    expect(siblingHtml).toContain('Скрыто вашей бронью');
    expect(siblingHtml).toContain('Выбрать этот вариант');
    expect(siblingHtml).not.toContain('Забронировать');
  });
});
