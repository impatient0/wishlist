import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { PublicItemDto, PublicItemGroupDto } from '../lib/api';
import { GroupCatalogueSlipModal } from './GroupCatalogueSlipModal';

const GROUP: PublicItemGroupDto = {
  id: 'grp-kb',
  name: 'PC Mechanical Keyboard',
  description: 'Happy with any one depending on budget.',
  coverItemId: null,
  coverImage: null,
};

function makeOption(overrides: Partial<PublicItemDto> & { id: string }): PublicItemDto {
  return {
    name: `Option ${overrides.id}`,
    description: `Full notes for ${overrides.id}.`,
    link: `https://shop.example/${overrides.id}`,
    price: { amount: 210, currency: 'USD' },
    convertedPrice: null,
    tags: ['tech', 'desk'],
    image: {
      kind: 'upload',
      url: `/uploads/${overrides.id}.png`,
      width: 1200,
      height: 900,
      bgColor: null,
      contentBox: null,
    },
    groupId: 'grp-kb',
    reservationStatus: 'available',
    ...overrides,
  };
}

const OPTIONS: PublicItemDto[] = [
  makeOption({ id: 'kb-1', name: 'Keychron Q1 Max', price: { amount: 210, currency: 'USD' } }),
  makeOption({
    id: 'kb-2',
    name: 'HHKB Hybrid Type-S',
    price: { amount: 340, currency: 'USD' },
    convertedPrice: { amount: 31280, currency: 'RUB' },
  }),
  makeOption({ id: 'kb-3', name: 'Mode Encore Split', price: null, image: null }),
];

describe('GroupCatalogueSlipModal (ADR 0009 & DESIGN.md §5.10)', () => {
  it('renders desktop inline option details for available, reserved_by_me, and reserved_by_other states', () => {
    const availHtml = renderToStaticMarkup(
      <GroupCatalogueSlipModal
        group={GROUP}
        items={OPTIONS}
        locale="en"
        isMobile={false}
        isPending={false}
        pendingItemId={null}
        backToItemId={null}
        expandedOptionId={null}
        onToggleExpanded={() => {}}
        onBackToPick={() => {}}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
      />,
    );

    expect(availHtml).toContain('modal-slip modal-slip-group');
    expect(availHtml).toContain('class="group-option-list"');
    expect(availHtml).not.toContain('class="cl-list"');
    expect(availHtml).toContain('PC Mechanical Keyboard');
    expect(availHtml).toContain('Happy with any one depending on budget.');
    expect(availHtml).toContain('Keychron Q1 Max');
    expect(availHtml).toContain('HHKB Hybrid Type-S');
    expect(availHtml).toContain('Mode Encore Split');
    expect(availHtml).toContain('Option 1');
    expect(availHtml).toContain('Option 2');
    expect(availHtml).toContain('Option 3');
    expect(availHtml).toContain('Any budget');
    expect(availHtml).toContain('rel="noreferrer noopener"');
    expect(availHtml).toContain('Reserve');
    expect(availHtml).toContain('· $340');
    expect(availHtml).not.toContain('← Back to my pick');
    expect(availHtml).not.toContain('class="slip-footer"');

    const mineItems = OPTIONS.map((opt) => ({
      ...opt,
      reservationStatus: opt.id === 'kb-2' ? ('reserved_by_me' as const) : ('reserved_by_me_sibling' as const),
    }));
    const mineHtml = renderToStaticMarkup(
      <GroupCatalogueSlipModal
        group={GROUP}
        items={mineItems}
        locale="en"
        isMobile={false}
        isPending={false}
        pendingItemId={null}
        backToItemId="kb-2"
        expandedOptionId={null}
        onToggleExpanded={() => {}}
        onBackToPick={() => {}}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
      />,
    );

    expect(mineHtml).toContain('← Back to my pick');
    expect(mineHtml).toContain('group-option-mine');
    expect(mineHtml).toContain('group-option-muted');
    expect(mineHtml).toContain('Your gift');
    expect(mineHtml).toContain('Cancel reservation');
    expect(mineHtml).toContain('Covered by your pick');
    expect(mineHtml).toContain('Switch to this option');
    expect(mineHtml).not.toContain('class="slip-footer"');

    const otherItems = OPTIONS.map((opt) => ({
      ...opt,
      reservationStatus: 'reserved_by_other' as const,
    }));
    const otherHtml = renderToStaticMarkup(
      <GroupCatalogueSlipModal
        group={GROUP}
        items={otherItems}
        locale="ru"
        isMobile={false}
        isPending={false}
        pendingItemId={null}
        backToItemId={null}
        expandedOptionId={null}
        onToggleExpanded={() => {}}
        onBackToPick={() => {}}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
      />,
    );

    expect(otherHtml).toContain('Недоступно');
    expect(otherHtml).toContain('class="slip-footer"');
    expect(otherHtml).toContain('ЗАБРОНИРОВАНО');
    expect(otherHtml).not.toContain('Забронировать');
    expect(otherHtml).not.toContain('Выбрать этот вариант');
    expect(otherHtml).not.toContain('Отменить бронь');
  });

  it('renders mobile Classifieds Rows with drawer accordion and zero instructional helper copy', () => {
    const mineItems = OPTIONS.map((opt) => ({
      ...opt,
      reservationStatus: opt.id === 'kb-1' ? ('reserved_by_me' as const) : ('reserved_by_me_sibling' as const),
    }));
    const html = renderToStaticMarkup(
      <GroupCatalogueSlipModal
        group={GROUP}
        items={mineItems}
        locale="en"
        isMobile={true}
        isPending={false}
        pendingItemId={null}
        backToItemId={null}
        expandedOptionId="kb-2"
        onToggleExpanded={() => {}}
        onBackToPick={() => {}}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
      />,
    );

    expect(html).toContain('class="cl-list"');
    expect(html).not.toContain('class="group-option-list"');
    expect(html).toContain('class="cl-item cl-item-mine"');
    expect(html).toContain('class="cl-item cl-item-muted"');
    expect(html).toContain('aria-expanded="false"');
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('class="cl-drawer"');
    expect(html).toContain('Full notes for kb-2.');
    expect(html).toContain('Switch to this option');
    expect(html).toContain('Yours');
    expect(html).toContain('Covered');
    expect(html).not.toMatch(/tap a row|нажмите на строку|expand photo/i);
  });

  it('omits empty group description and hides action buttons in mobile reserved_by_other drawers', () => {
    const otherItems = OPTIONS.map((opt) => ({
      ...opt,
      reservationStatus: 'reserved_by_other' as const,
    }));
    const html = renderToStaticMarkup(
      <GroupCatalogueSlipModal
        group={{ ...GROUP, description: '   ' }}
        items={otherItems}
        locale="ru"
        isMobile={true}
        isPending={false}
        pendingItemId={null}
        backToItemId={null}
        expandedOptionId="kb-1"
        onToggleExpanded={() => {}}
        onBackToPick={() => {}}
        onClose={() => {}}
        onReserve={() => {}}
        onUnreserve={() => {}}
      />,
    );

    expect(html).not.toContain('slip-group-note');
    expect(html).toContain('Занято');
    expect(html).toContain('ЗАБРОНИРОВАНО');
    expect(html).not.toContain('cl-drawer-actions');
    expect(html).toContain('Любой бюджет');
    expect(html).not.toContain('class="group-option-list"');
  });
});
