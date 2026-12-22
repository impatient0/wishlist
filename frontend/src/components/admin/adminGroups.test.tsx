import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { AdminItemDto, AdminItemGroupDto } from '../../lib/api';
import { ALL_TAG } from '../../lib/viewState';
import { GroupDeleteModal } from './GroupDeleteModal';
import { GroupFormModal } from './GroupFormModal';
import { ItemFormModal } from './ItemFormModal';
import { ItemsLedger } from './ItemsLedger';
import { ViewBuilder } from './ViewBuilder';

function makeItem(overrides: Partial<AdminItemDto> & { id: string; name: string }): AdminItemDto {
  return {
    description: '',
    link: 'https://shop.example/item',
    price: { amount: 210, currency: 'USD' },
    tags: ['tech'],
    image: null,
    groupId: null,
    archivedAt: null,
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

function makeGroup(
  overrides: Partial<AdminItemGroupDto> & { id: string; name: string },
): AdminItemGroupDto {
  return {
    description: 'Pick any one.',
    coverItemId: null,
    coverImage: null,
    itemIds: [],
    createdAt: '2026-12-20T10:00:00.000Z',
    updatedAt: '2026-12-20T10:00:00.000Z',
    ...overrides,
  };
}

const KB_IMAGE = {
  kind: 'upload' as const,
  url: '/uploads/kb.webp',
  width: 800,
  height: 600,
  bgColor: null,
  contentBox: null,
};

describe('Admin item groups UI (DESIGN.md §5.3, §5.10 & ADR 0009)', () => {
  it('renders grouped items strictly adjacent with group header, comb bracket, sequential numbering, and cover chip', () => {
    const group = makeGroup({
      id: 'grp-kb',
      name: 'PC Mechanical Keyboard',
      coverItemId: 'kb-1',
      itemIds: ['kb-1', 'kb-2'],
    });
    const emptyGroup = makeGroup({ id: 'grp-empty', name: 'Espresso Tools', itemIds: [] });
    const kb1 = makeItem({
      id: 'kb-1',
      name: 'Keychron Q1 Max',
      price: { amount: 210, currency: 'USD' },
      image: KB_IMAGE,
      groupId: 'grp-kb',
    });
    const kettle = makeItem({
      id: 'kettle',
      name: 'Fellow Stagg EKG',
      price: { amount: 195, currency: 'USD' },
      tags: ['coffee'],
      groupId: null,
    });
    const kb2 = makeItem({
      id: 'kb-2',
      name: 'HHKB Hybrid Type-S',
      price: { amount: 340, currency: 'USD' },
      groupId: 'grp-kb',
    });

    const html = renderToStaticMarkup(
      <ItemsLedger
        locale="en"
        items={[kb1, kettle, kb2]}
        catalogItems={[kb1, kettle, kb2]}
        groups={[group, emptyGroup]}
        allTags={['coffee', 'tech']}
        loading={false}
        error={null}
        statusTab="active"
        selectedTag={ALL_TAG}
        searchQuery=""
        pendingItemIds={new Set()}
        onRetry={() => {}}
        onStatusTabChange={() => {}}
        onTagChange={() => {}}
        onSearchChange={() => {}}
        onNewItem={() => {}}
        onNewGroup={() => {}}
        onEditItem={() => {}}
        onEditGroup={() => {}}
        onDeleteGroup={() => {}}
        onArchiveToggle={() => {}}
        onDeleteItem={() => {}}
      />,
    );

    expect(html).toContain('+ New group');
    expect(html).toContain('ledger-group-cluster');
    expect(html).toContain('ledger-group-header');
    expect(html).toContain('ledger-group-bracket-wrap');
    expect(html).toContain('PC Mechanical Keyboard');
    expect(html).toContain('2\u00A0options');
    expect(html).toContain('$210 – $340');
    expect(html).toContain('Cover: Keychron Q1 Max');
    expect(html).toContain('Edit group');
    expect(html).toContain('class="cover-chip">Cover</span>');
    expect(html).toContain('Espresso Tools');
    expect(html).toContain('0\u00A0options');
    // Keychron and HHKB are clustered strictly adjacent before the standalone kettle.
    expect(html.indexOf('Keychron Q1 Max')).toBeLessThan(html.indexOf('HHKB Hybrid Type-S'));
    expect(html.indexOf('HHKB Hybrid Type-S')).toBeLessThan(html.indexOf('Fellow Stagg EKG'));
    expect(html).toContain('№\u00A001');
    expect(html).toContain('№\u00A002');
    expect(html).toContain('№\u00A003');
    // Zero spoiler copy on admin surfaces (ADR 0004).
    expect(html).not.toMatch(/reserved|забронирован|your gift|ваш подарок/i);
  });

  it('hides empty groups when searching, filtering by tag, or viewing archived items', () => {
    const emptyGroup = makeGroup({ id: 'grp-empty', name: 'Espresso Tools', itemIds: [] });

    const html = renderToStaticMarkup(
      <ItemsLedger
        locale="ru"
        items={[]}
        catalogItems={[]}
        groups={[emptyGroup]}
        allTags={[]}
        loading={false}
        error={null}
        statusTab="archived"
        selectedTag={ALL_TAG}
        searchQuery=""
        pendingItemIds={new Set()}
        onRetry={() => {}}
        onStatusTabChange={() => {}}
        onTagChange={() => {}}
        onSearchChange={() => {}}
        onNewItem={() => {}}
        onNewGroup={() => {}}
        onEditItem={() => {}}
        onEditGroup={() => {}}
        onDeleteGroup={() => {}}
        onArchiveToggle={() => {}}
        onDeleteItem={() => {}}
      />,
    );

    expect(html).toContain('+ Новая группа');
    expect(html).not.toContain('Espresso Tools');
    expect(html).toContain('Архив пуст.');

    const searchHtml = renderToStaticMarkup(
      <ItemsLedger
        locale="en"
        items={[]}
        catalogItems={[]}
        groups={[emptyGroup]}
        allTags={['coffee']}
        loading={false}
        error={null}
        statusTab="active"
        selectedTag="coffee"
        searchQuery=""
        pendingItemIds={new Set()}
        onRetry={() => {}}
        onStatusTabChange={() => {}}
        onTagChange={() => {}}
        onSearchChange={() => {}}
        onNewItem={() => {}}
        onNewGroup={() => {}}
        onEditItem={() => {}}
        onEditGroup={() => {}}
        onDeleteGroup={() => {}}
        onArchiveToggle={() => {}}
        onDeleteItem={() => {}}
      />,
    );
    expect(searchHtml).not.toContain('Espresso Tools');
  });

  it('renders GroupFormModal with member multi-select, other-group indicator, 3-mode cover picker, and delete action', () => {
    const groupA = makeGroup({
      id: 'grp-a',
      name: 'PC Mechanical Keyboard',
      coverItemId: 'kb-1',
      itemIds: ['kb-1'],
    });
    const groupB = makeGroup({ id: 'grp-b', name: 'Coffee Gear', itemIds: ['kettle'] });
    const kb1 = makeItem({ id: 'kb-1', name: 'Keychron Q1 Max', image: KB_IMAGE, groupId: 'grp-a' });
    const kettle = makeItem({
      id: 'kettle',
      name: 'Fellow Stagg EKG',
      groupId: 'grp-b',
      archivedAt: '2026-12-21T00:00:00.000Z',
    });

    const html = renderToStaticMarkup(
      <GroupFormModal
        initialGroup={groupA}
        catalogItems={[kb1, kettle]}
        allGroups={[groupA, groupB]}
        locale="en"
        onClose={() => {}}
        onSaved={() => {}}
        onGroupPersisted={() => {}}
        onDeleted={() => {}}
        onUnauthorized={() => {}}
      />,
    );

    expect(html).toContain('Edit group');
    expect(html).toContain('id="group-name"');
    expect(html).toContain('id="group-desc"');
    expect(html).toContain('Auto (last created)');
    expect(html).toContain('Pick from options');
    expect(html).toContain('Upload / URL');
    expect(html).toContain('cover-choice-btn-selected');
    expect(html).toContain('In: “Coffee Gear”');
    expect(html).toContain('Archived');
    expect(html).toContain('Delete');
  });

  it('renders GroupDeleteModal clearly stating member items will be ungrouped, not deleted', () => {
    const group = makeGroup({ id: 'grp-a', name: 'PC Mechanical Keyboard' });
    const enHtml = renderToStaticMarkup(
      <GroupDeleteModal
        group={group}
        locale="en"
        pending={false}
        error={null}
        onClose={() => {}}
        onConfirm={() => {}}
      />,
    );
    expect(enHtml).toContain('ungrouped and will NOT be deleted');

    const ruHtml = renderToStaticMarkup(
      <GroupDeleteModal
        group={group}
        locale="ru"
        pending={false}
        error={null}
        onClose={() => {}}
        onConfirm={() => {}}
      />,
    );
    expect(ruHtml).toContain('станут отдельными позициями и не будут удалены');
  });

  it('renders optional group selector in ItemFormModal', () => {
    const group = makeGroup({ id: 'grp-kb', name: 'PC Mechanical Keyboard' });
    const htmlWithGroups = renderToStaticMarkup(
      <ItemFormModal
        initialItem={makeItem({ id: 'kb-1', name: 'Keychron Q1 Max', groupId: 'grp-kb' })}
        groups={[group]}
        currencyOptions={['USD', 'RUB']}
        locale="en"
        onClose={() => {}}
        onSaved={() => {}}
        onItemPersisted={() => {}}
        onUnauthorized={() => {}}
      />,
    );
    expect(htmlWithGroups).toContain('id="item-group"');
    expect(htmlWithGroups).toContain('None');
    expect(htmlWithGroups).toContain('PC Mechanical Keyboard');
    expect(htmlWithGroups).toContain('value="grp-kb"');

    const htmlNoGroups = renderToStaticMarkup(
      <ItemFormModal
        initialItem={null}
        groups={[]}
        currencyOptions={['USD', 'RUB']}
        locale="ru"
        onClose={() => {}}
        onSaved={() => {}}
        onItemPersisted={() => {}}
        onUnauthorized={() => {}}
      />,
    );
    expect(htmlNoGroups).toContain('Без группы');
    expect(htmlNoGroups).toContain('Группы создаются кнопкой «+ Новая группа» в списке подарков.');
  });

  it('renders spoiler-free group badges on grouped items inside ViewBuilder overrides and preview', () => {
    const group = makeGroup({ id: 'grp-kb', name: 'PC Mechanical Keyboard', itemIds: ['kb-1'] });
    const kb1 = makeItem({ id: 'kb-1', name: 'Keychron Q1 Max', groupId: 'grp-kb' });
    const book = makeItem({ id: 'book-1', name: 'Bringhurst Typography', groupId: null });

    const html = renderToStaticMarkup(
      <ViewBuilder
        initialView={null}
        activeCatalog={[kb1, book]}
        groups={[group]}
        fxRates={{ USD: 1, RUB: 100 }}
        currencyOptions={['USD', 'RUB']}
        locale="en"
        onBack={() => {}}
        onSaved={() => {}}
        onCopyLink={() => {}}
        onUnauthorized={() => {}}
      />,
    );

    const badgeMatches = html.match(/class="group-badge">§ PC Mechanical Keyboard<\/span>/g) ?? [];
    // Rendered once in override picker row and once in live draft preview row.
    expect(badgeMatches).toHaveLength(2);
    expect(html).not.toMatch(/reserved|забронирован|your gift|ваш подарок/i);
  });
});
