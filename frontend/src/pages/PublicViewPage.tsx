import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { CatalogueSlipModal } from '../components/CatalogueSlipModal';
import { ColophonFooter } from '../components/ColophonFooter';
import { GroupCatalogueSlipModal } from '../components/GroupCatalogueSlipModal';
import { ItemEntry } from '../components/ItemEntry';
import { LangToggle, ModeToggle } from '../components/LangModeToggles';
import { MastheadNotice } from '../components/MastheadNotice';
import { RecoveryModal } from '../components/RecoveryModal';
import { RecoverySticker } from '../components/RecoverySticker';
import {
  ApiError,
  fetchPublicView,
  recoverVisitorSession,
  reservePublicItem,
  rotateVisitorRecoveryCode,
  unreservePublicItem,
  type PublicViewResponse,
} from '../lib/api';
import {
  getLogicalColumns,
  packBroadsheet,
  type LogicalColumns,
} from '../lib/broadsheetPacker';
import { copyToClipboard } from '../lib/clipboard';
import { formatBudgetBounds, formatLongDate } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { ColorMode, Locale } from '../lib/prefs';
import { buildRecoveryShareUrl } from '../lib/routing';
import {
  ALL_TAG,
  DISPLAY_CURRENCIES,
  applyGroupReservation,
  applyGroupUnreservation,
  buildBroadsheetEntries,
  collectViewTags,
  countMyReservations,
  filterPublicItems,
  sortGroupOptions,
  resolveSlipModalAfterUnreserve,
  type AvailabilityFilter,
  type BroadsheetEntry,
  type DisplayCurrency,
  type SlipModalState,
} from '../lib/viewState';

interface PublicViewPageProps {
  slug: string;
  initialRecoveryCode: string | null;
  onConsumeInitialRecoveryCode: () => void;
  locale: Locale;
  mode: ColorMode;
  onToggleLocale: () => void;
  onToggleMode: () => void;
  onToast: (message: string) => void;
}

type LoadState = 'loading' | 'ready' | 'notFound' | 'error';

const COLUMN_BREAKPOINTS = [
  '(min-width: 640px)',
  '(min-width: 1024px)',
  '(min-width: 1360px)',
  '(min-width: 1680px)',
] as const;

function readCurrentLogicalColumns(): LogicalColumns {
  if (typeof window === 'undefined') {
    return 4;
  }
  return getLogicalColumns(window.innerWidth);
}

export function PublicViewPage({
  slug,
  initialRecoveryCode,
  onConsumeInitialRecoveryCode,
  locale,
  mode,
  onToggleLocale,
  onToggleMode,
  onToast,
}: PublicViewPageProps) {
  const dict = getDictionary(locale);
  const dictRef = useRef(dict);
  dictRef.current = dict;

  const [loadState, setLoadState] = useState<LoadState>('loading');
  const [data, setData] = useState<PublicViewResponse | null>(null);
  const [currency, setCurrency] = useState<DisplayCurrency>('ORIG');
  const [avail, setAvail] = useState<AvailabilityFilter>('available');
  const [selectedTag, setSelectedTag] = useState<string>(ALL_TAG);
  const [slipModal, setSlipModal] = useState<SlipModalState | null>(null);
  const [expandedOptionId, setExpandedOptionId] = useState<string | null>(null);
  const [cols, setCols] = useState<LogicalColumns>(() => readCurrentLogicalColumns());
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [sessionCode, setSessionCode] = useState<string | null>(null);
  const [showSticker, setShowSticker] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(initialRecoveryCode === null);

  const recoveryStartedRef = useRef(false);
  const activeCurrencyRef = useRef<DisplayCurrency>('ORIG');
  const availRef = useRef<AvailabilityFilter>('available');
  const dataRef = useRef<PublicViewResponse | null>(null);
  const slipModalRef = useRef<SlipModalState | null>(null);
  const requestSeqRef = useRef(0);
  const today = useMemo(() => new Date(), []);

  useEffect(() => {
    activeCurrencyRef.current = currency;
  }, [currency]);

  useEffect(() => {
    availRef.current = avail;
  }, [avail]);

  useEffect(() => {
    dataRef.current = data;
  }, [data]);

  useEffect(() => {
    slipModalRef.current = slipModal;
  }, [slipModal]);

  useEffect(() => {
    document.title = data ? data.view.name : dict.edition;
  }, [data, dict.edition]);

  // DESIGN.md §4: subscribe only to logical column breakpoint transitions so layout stays synced with zero resize chatter.
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
      return;
    }
    const queries = COLUMN_BREAKPOINTS.map((query) => window.matchMedia(query));
    const handleChange = () => {
      setCols(readCurrentLogicalColumns());
    };
    handleChange();
    for (const mq of queries) {
      mq.addEventListener('change', handleChange);
    }
    return () => {
      for (const mq of queries) {
        mq.removeEventListener('change', handleChange);
      }
    };
  }, []);

  // ADR 0007: redeem #recover=<code> once on load (hash already stripped in main.tsx before first render).
  useEffect(() => {
    if (initialRecoveryCode === null || recoveryStartedRef.current) {
      return;
    }
    recoveryStartedRef.current = true;
    const code = initialRecoveryCode;
    onConsumeInitialRecoveryCode();

    void (async () => {
      try {
        const result = await recoverVisitorSession(code);
        setSessionCode(code.trim().toUpperCase());
        onToast(dictRef.current.recDoneCount(result.reservedCount));
      } catch (err) {
        if (err instanceof ApiError && err.status === 429) {
          onToast(dictRef.current.recRateLimited);
        } else if (err instanceof ApiError && err.status === 404) {
          onToast(dictRef.current.recInvalid);
        } else {
          onToast(dictRef.current.actionFailed);
        }
      } finally {
        setRecoveryReady(true);
      }
    })();
  }, [initialRecoveryCode, onConsumeInitialRecoveryCode, onToast]);

  const loadView = useCallback(
    async (
      requestedCurrency: DisplayCurrency,
      options: { background?: boolean; revertCurrencyOnFxError?: DisplayCurrency } = {},
    ) => {
      const seq = requestSeqRef.current + 1;
      requestSeqRef.current = seq;
      if (!options.background && data === null) {
        setLoadState('loading');
      }

      try {
        const response = await fetchPublicView(
          slug,
          requestedCurrency === 'ORIG' ? null : requestedCurrency,
        );
        if (requestSeqRef.current !== seq) {
          return;
        }
        setData(response);
        setLoadState('ready');
      } catch (err) {
        if (requestSeqRef.current !== seq) {
          return;
        }
        if (err instanceof ApiError && err.status === 404) {
          setLoadState('notFound');
          return;
        }
        if (err instanceof ApiError && err.code === 'FX_UNAVAILABLE') {
          onToast(dictRef.current.fxUnavailable);
          if (options.revertCurrencyOnFxError !== undefined) {
            setCurrency(options.revertCurrencyOnFxError);
          }
          if (data !== null) {
            setLoadState('ready');
            return;
          }
        }
        if (options.background && data !== null) {
          onToast(dictRef.current.actionFailed);
          if (options.revertCurrencyOnFxError !== undefined) {
            setCurrency(options.revertCurrencyOnFxError);
          }
          return;
        }
        setLoadState('error');
      }
    },
    [data, onToast, slug],
  );

  const initialLoadDoneRef = useRef(false);
  useEffect(() => {
    if (!recoveryReady || initialLoadDoneRef.current) {
      return;
    }
    initialLoadDoneRef.current = true;
    void loadView(activeCurrencyRef.current);
  }, [recoveryReady, loadView]);

  const handleCurrencyChange = (next: DisplayCurrency) => {
    if (next === currency) {
      return;
    }
    const previous = currency;
    setCurrency(next);
    void loadView(next, { background: true, revertCurrencyOnFxError: previous });
  };

  const setItemPending = (itemId: string, pending: boolean) => {
    setPendingIds((prev) => {
      const next = new Set(prev);
      if (pending) {
        next.add(itemId);
      } else {
        next.delete(itemId);
      }
      return next;
    });
  };

  const isGroupBusy = (groupId: string | null): boolean => {
    if (groupId === null || data === null) {
      return false;
    }
    for (const item of data.items) {
      if (item.groupId === groupId && pendingIds.has(item.id)) {
        return true;
      }
    }
    return false;
  };

  const handleReserve = async (itemId: string) => {
    const target = data?.items.find((item) => item.id === itemId);
    if (pendingIds.has(itemId) || isGroupBusy(target?.groupId ?? null)) {
      return;
    }
    setItemPending(itemId, true);
    try {
      const result = await reservePublicItem(slug, itemId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              hasVisitorSession: true,
              items: applyGroupReservation(prev.items, itemId, result.switchedFromItemId),
            }
          : prev,
      );
      const activeModal = slipModalRef.current;
      if (result.recoveryCode) {
        setSessionCode(result.recoveryCode);
        setShowSticker(true);
        if (activeModal?.kind === 'group') {
          setExpandedOptionId(itemId);
        }
      } else if (result.switchedFromItemId !== undefined) {
        onToast(dictRef.current.switchedToast);
        if (activeModal?.kind === 'group' && activeModal.backToItemId !== null) {
          setSlipModal({ kind: 'single', itemId });
          setExpandedOptionId(null);
        } else if (activeModal?.kind === 'group') {
          setExpandedOptionId(itemId);
        }
      } else {
        onToast(dictRef.current.reservedToast);
        if (activeModal?.kind === 'group') {
          setExpandedOptionId(itemId);
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_RESERVED') {
        onToast(dictRef.current.alreadyReserved);
        void loadView(activeCurrencyRef.current, { background: true });
      } else if (err instanceof ApiError && err.status === 404) {
        onToast(dictRef.current.notFoundHead);
        void loadView(activeCurrencyRef.current, { background: true });
      } else {
        onToast(dictRef.current.actionFailed);
      }
    } finally {
      setItemPending(itemId, false);
    }
  };

  const handleUnreserve = async (itemId: string) => {
    const target = data?.items.find((item) => item.id === itemId);
    if (pendingIds.has(itemId) || isGroupBusy(target?.groupId ?? null)) {
      return;
    }
    setItemPending(itemId, true);
    try {
      await unreservePublicItem(slug, itemId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: applyGroupUnreservation(prev.items, itemId),
            }
          : prev,
      );
      onToast(dictRef.current.cancelledToast);
      const nextModal = resolveSlipModalAfterUnreserve(
        slipModalRef.current,
        itemId,
        availRef.current,
      );
      if (nextModal !== slipModalRef.current) {
        slipModalRef.current = nextModal;
        setSlipModal(nextModal);
      }
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
        onToast(dictRef.current.actionFailed);
        void loadView(activeCurrencyRef.current, { background: true });
      } else {
        onToast(dictRef.current.actionFailed);
      }
    } finally {
      setItemPending(itemId, false);
    }
  };

  const handleSelectEntry = (entry: BroadsheetEntry) => {
    setExpandedOptionId(null);
    if (entry.kind === 'group') {
      setSlipModal({ kind: 'group', groupId: entry.group.id, backToItemId: null });
    } else {
      setSlipModal({ kind: 'single', itemId: entry.item.id });
    }
  };

  const isBackItemStillReserved = (backToItemId: string | null): boolean =>
    backToItemId !== null &&
    (dataRef.current?.items.some(
      (item) => item.id === backToItemId && item.reservationStatus === 'reserved_by_me',
    ) ??
      false);

  const handleCloseGroupModal = () => {
    const activeModal = slipModalRef.current;
    const keptExisting =
      activeModal?.kind === 'group' && isBackItemStillReserved(activeModal.backToItemId);
    slipModalRef.current = null;
    setSlipModal(null);
    setExpandedOptionId(null);
    if (keptExisting) {
      onToast(dictRef.current.keptToast);
    }
  };

  const handleBackToPick = () => {
    const activeModal = slipModalRef.current;
    if (activeModal?.kind === 'group' && activeModal.backToItemId !== null) {
      const keptExisting = isBackItemStillReserved(activeModal.backToItemId);
      const nextModal: SlipModalState = { kind: 'single', itemId: activeModal.backToItemId };
      slipModalRef.current = nextModal;
      setSlipModal(nextModal);
      setExpandedOptionId(null);
      if (keptExisting) {
        onToast(dictRef.current.keptToast);
      }
    }
  };

  const handleCopyCode = async (code: string) => {
    const ok = await copyToClipboard(code);
    onToast(ok ? dict.copiedCode : dict.copyFailed);
  };

  const handleCopyLink = async (code: string) => {
    const url = buildRecoveryShareUrl(window.location.origin, slug, code);
    const ok = await copyToClipboard(url);
    onToast(ok ? dict.copiedLink : dict.copyFailed);
  };

  const handleRedeemFromModal = async (code: string): Promise<string | null> => {
    try {
      const result = await recoverVisitorSession(code);
      setSessionCode(code.trim().toUpperCase());
      setModalOpen(false);
      await loadView(activeCurrencyRef.current, { background: true });
      onToast(dict.recDoneCount(result.reservedCount));
      return null;
    } catch (err) {
      if (err instanceof ApiError && err.status === 429) {
        return dict.recRateLimited;
      }
      if (err instanceof ApiError && err.status === 404) {
        return dict.recInvalid;
      }
      return dict.actionFailed;
    }
  };

  const handleRotateFromModal = async (): Promise<string | null> => {
    try {
      const result = await rotateVisitorRecoveryCode();
      setSessionCode(result.recoveryCode);
      onToast(dict.rotated);
      return null;
    } catch {
      return dict.actionFailed;
    }
  };

  const allItems = data?.items ?? [];
  const allGroups = data?.groups ?? [];
  const groupsById = useMemo(
    () => new Map(allGroups.map((group) => [group.id, group])),
    [allGroups],
  );
  const tags = useMemo(() => collectViewTags(allItems), [allItems]);
  const mineCount = useMemo(() => countMyReservations(allItems), [allItems]);
  const totalEntriesCount = useMemo(
    () => buildBroadsheetEntries(allItems, allGroups).length,
    [allItems, allGroups],
  );
  const visibleItems = useMemo(
    () => filterPublicItems(allItems, avail, selectedTag),
    [allItems, avail, selectedTag],
  );
  const visibleEntries = useMemo(
    () => buildBroadsheetEntries(visibleItems, allGroups),
    [visibleItems, allGroups],
  );
  const packed = useMemo(() => packBroadsheet(visibleEntries, cols, true), [visibleEntries, cols]);
  const selectedSingleItem = useMemo(
    () =>
      slipModal?.kind === 'single'
        ? (allItems.find((item) => item.id === slipModal.itemId) ?? null)
        : null,
    [allItems, slipModal],
  );
  const selectedGroup = useMemo(
    () => (slipModal?.kind === 'group' ? (groupsById.get(slipModal.groupId) ?? null) : null),
    [groupsById, slipModal],
  );
  const selectedGroupItems = useMemo(() => {
    if (slipModal?.kind !== 'group') {
      return [];
    }
    const members = allItems.filter(
      (item) =>
        item.groupId === slipModal.groupId &&
        (slipModal.backToItemId !== null ||
          selectedTag === ALL_TAG ||
          item.tags.includes(selectedTag)),
    );
    return sortGroupOptions(members);
  }, [allItems, selectedTag, slipModal]);

  // Reset stale tag selection if a background reload removes the active tag.
  useEffect(() => {
    if (selectedTag !== ALL_TAG && !tags.includes(selectedTag)) {
      setSelectedTag(ALL_TAG);
    }
  }, [selectedTag, tags]);

  if (loadState === 'notFound') {
    return (
      <MastheadNotice
        date={today}
        locale={locale}
        mode={mode}
        heading={dict.notFoundHead}
        body={dict.notFoundBody}
        onToggleLocale={onToggleLocale}
        onToggleMode={onToggleMode}
      />
    );
  }

  if (loadState === 'error') {
    return (
      <MastheadNotice
        date={today}
        locale={locale}
        mode={mode}
        heading={dict.loadErrorHead}
        body={dict.loadErrorBody}
        onToggleLocale={onToggleLocale}
        onToggleMode={onToggleMode}
      >
        <div className="mt-6">
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => {
              setLoadState('loading');
              void loadView(activeCurrencyRef.current);
            }}
          >
            {dict.retry}
          </button>
        </div>
      </MastheadNotice>
    );
  }

  if (loadState === 'loading' || data === null) {
    return (
      <main className="page-shell page-shell-public">
        <div className="folio-strip">
          <span className="t-label t-ink2 pb-1">{formatLongDate(today, locale)}</span>
          <span className="t-label t-ink2 pb-1 folio-edition">{dict.edition}</span>
          <div className="text-right">
            <span className="inline-flex items-center gap-3">
              <LangToggle locale={locale} onToggle={onToggleLocale} />
              <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
            </span>
          </div>
        </div>
        <div className="oxford" />
        <p className="italic text-[17px] t-ink2 text-center py-12">{dict.loading}</p>
        <div className="oxford" />
      </main>
    );
  }

  const budgetText = formatBudgetBounds(data.view, locale);
  const hasDescription = data.view.description.trim().length > 0;
  const hasVisitorSession = data.hasVisitorSession;
  const showApproxInColophon = data.displayCurrency !== null;
  const selectedSingleGroupId = selectedSingleItem?.groupId ?? null;
  const selectedSingleGroupMemberCount =
    selectedSingleGroupId !== null
      ? allItems.filter((item) => item.groupId === selectedSingleGroupId).length
      : 0;
  const canPickAnotherOption =
    selectedSingleItem !== null &&
    selectedSingleItem.reservationStatus === 'reserved_by_me' &&
    selectedSingleGroupId !== null &&
    groupsById.has(selectedSingleGroupId) &&
    selectedSingleGroupMemberCount >= 2;
  const activeGroupPendingItemId =
    selectedGroupItems.find((item) => pendingIds.has(item.id))?.id ?? null;

  return (
    <main className="page-shell page-shell-public">
      <header>
        <div className="folio-strip">
          <span className="t-label t-ink2 pb-1">{formatLongDate(today, locale)}</span>
          <span className="t-label t-ink2 pb-1 folio-edition">{dict.edition}</span>
          <div className="text-right">
            <button
              type="button"
              className={`corner-coupon ${hasVisitorSession ? 'corner-coupon-active' : ''}`}
              onClick={() => setModalOpen(true)}
            >
              <span aria-hidden="true">✂</span>
              <span>{hasVisitorSession ? dict.myCode : dict.haveCode}</span>
            </button>
          </div>
        </div>

        <div className="oxford" />
        <h1 className="t-display-900 masthead-title">{data.view.name}</h1>
        <div className="oxford" />

        <div className="sub-bar">
          <div className="sub-lang">
            <LangToggle locale={locale} onToggle={onToggleLocale} />
          </div>
          <div className="sub-counter t-mono">
            {budgetText ? (
              <>
                <span className="font-bold">{budgetText}</span>
                <span className="t-ink2">{` · ${dict.itemsCount(totalEntriesCount)}`}</span>
              </>
            ) : (
              <span className="font-bold">{dict.itemsCount(totalEntriesCount)}</span>
            )}
          </div>
          <div className="sub-mode">
            <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
          </div>
        </div>

        {hasDescription ? (
          <p className="lede">{data.view.description}</p>
        ) : (
          <div className="h-3" aria-hidden="true" />
        )}
      </header>

      {showSticker && sessionCode ? (
        <RecoverySticker
          locale={locale}
          code={sessionCode}
          onCopyCode={() => void handleCopyCode(sessionCode)}
          onCopyLink={() => void handleCopyLink(sessionCode)}
          onDismiss={() => setShowSticker(false)}
        />
      ) : null}

      <div className={`controls-bar ${tags.length === 0 ? 'controls-bar-solo' : ''}`}>
        <div className="tabs flex-1" role="tablist" aria-label={dict.edition}>
          <button
            type="button"
            role="tab"
            aria-selected={avail === 'available'}
            className={`tab ${avail === 'available' ? 'tab-active' : ''}`}
            onClick={() => setAvail('available')}
          >
            {dict.free}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={avail === 'all'}
            className={`tab ${avail === 'all' ? 'tab-active' : ''}`}
            onClick={() => setAvail('all')}
          >
            {dict.all}
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={avail === 'mine'}
            className={`tab ${avail === 'mine' ? 'tab-active' : ''}`}
            onClick={() => setAvail('mine')}
          >
            {mineCount > 0 ? `${dict.mine} (${mineCount})` : dict.mine}
          </button>
        </div>

        <div className="cur-bar">
          <span className="t-label t-ink2">{dict.curLabel}</span>
          <div className="cur-strip" role="group" aria-label={dict.curLabel}>
            {DISPLAY_CURRENCIES.map(({ code, glyph }) => {
              const active = currency === code;
              return (
                <button
                  key={code}
                  type="button"
                  className={`cur-cell ${active ? 'cur-on' : ''}`}
                  aria-pressed={active}
                  onClick={() => handleCurrencyChange(code)}
                >
                  {glyph ?? dict.orig}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {tags.length > 0 ? (
        <div className="rubric-bar" role="group" aria-label={dict.rubric}>
          <span className="t-label t-ink2 mr-1">{dict.rubric}:</span>
          <button
            type="button"
            className={`rubric-btn ${selectedTag === ALL_TAG ? 'rubric-on' : ''}`}
            aria-pressed={selectedTag === ALL_TAG}
            onClick={() => setSelectedTag(ALL_TAG)}
          >
            {dict.all}
          </button>
          {tags.map((tag) => {
            const active = selectedTag === tag;
            return (
              <button
                key={tag}
                type="button"
                className={`rubric-btn ${active ? 'rubric-on' : ''}`}
                aria-pressed={active}
                onClick={() => setSelectedTag(tag)}
              >
                #{tag}
              </button>
            );
          })}
        </div>
      ) : null}

      <section
        className="entry-grid-packed"
        style={{ gridTemplateColumns: `repeat(${packed.subCols}, minmax(0, 1fr))` }}
        aria-label={data.view.name}
      >
        {packed.placed.length > 0 ? (
          packed.placed.map((placement) => (
            <ItemEntry
              key={`${placement.entry.kind}:${placement.entry.id}`}
              placement={placement}
              locale={locale}
              onSelect={handleSelectEntry}
            />
          ))
        ) : (
          <div className="empty-cell t-ink2">
            {avail === 'mine' ? dict.emptyMine : dict.empty}
          </div>
        )}
      </section>

      <ColophonFooter locale={locale} showApprox={showApproxInColophon} />

      {selectedSingleItem ? (
        <CatalogueSlipModal
          item={selectedSingleItem}
          locale={locale}
          isPending={pendingIds.has(selectedSingleItem.id)}
          onClose={() => setSlipModal(null)}
          onReserve={(id) => void handleReserve(id)}
          onUnreserve={(id) => void handleUnreserve(id)}
          onPickAnother={
            canPickAnotherOption && selectedSingleGroupId !== null
              ? () => {
                  setExpandedOptionId(null);
                  setSlipModal({
                    kind: 'group',
                    groupId: selectedSingleGroupId,
                    backToItemId: selectedSingleItem.id,
                  });
                }
              : undefined
          }
        />
      ) : null}

      {selectedGroup && selectedGroupItems.length > 0 && slipModal?.kind === 'group' ? (
        <GroupCatalogueSlipModal
          group={selectedGroup}
          items={selectedGroupItems}
          locale={locale}
          isMobile={cols === 2}
          isPending={activeGroupPendingItemId !== null}
          pendingItemId={activeGroupPendingItemId}
          backToItemId={slipModal.backToItemId}
          expandedOptionId={expandedOptionId}
          onToggleExpanded={(itemId) =>
            setExpandedOptionId((prev) => (prev === itemId ? null : itemId))
          }
          onBackToPick={handleBackToPick}
          onClose={handleCloseGroupModal}
          onReserve={(id) => void handleReserve(id)}
          onUnreserve={(id) => void handleUnreserve(id)}
        />
      ) : null}

      {modalOpen ? (
        <RecoveryModal
          locale={locale}
          initialTab={hasVisitorSession ? 'mine' : 'enter'}
          hasVisitorSession={hasVisitorSession}
          sessionCode={sessionCode}
          onClose={() => setModalOpen(false)}
          onRedeem={handleRedeemFromModal}
          onRotate={handleRotateFromModal}
          onCopyCode={(code) => void handleCopyCode(code)}
          onCopyLink={(code) => void handleCopyLink(code)}
        />
      ) : null}
    </main>
  );
}
