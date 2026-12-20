import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ColophonFooter } from '../components/ColophonFooter';
import { ItemEntry } from '../components/ItemEntry';
import { LangToggle, ModeToggle } from '../components/LangModeToggles';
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
import { copyToClipboard } from '../lib/clipboard';
import { formatBudgetBounds, formatLongDate } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { ColorMode, Locale } from '../lib/prefs';
import { buildRecoveryShareUrl } from '../lib/routing';
import {
  ALL_TAG,
  DISPLAY_CURRENCIES,
  collectViewTags,
  countMyReservations,
  indexAndFilterItems,
  updateItemReservationStatus,
  type AvailabilityFilter,
  type DisplayCurrency,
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
  const [pendingIds, setPendingIds] = useState<ReadonlySet<string>>(() => new Set());
  const [sessionCode, setSessionCode] = useState<string | null>(null);
  const [showSticker, setShowSticker] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [recoveryReady, setRecoveryReady] = useState(initialRecoveryCode === null);

  const recoveryStartedRef = useRef(false);
  const activeCurrencyRef = useRef<DisplayCurrency>('ORIG');
  const requestSeqRef = useRef(0);
  const today = useMemo(() => new Date(), []);

  useEffect(() => {
    activeCurrencyRef.current = currency;
  }, [currency]);

  useEffect(() => {
    document.title = data ? data.view.name : dict.edition;
  }, [data, dict.edition]);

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

  const handleReserve = async (itemId: string) => {
    if (pendingIds.has(itemId)) {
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
              items: updateItemReservationStatus(prev.items, itemId, 'reserved_by_me'),
            }
          : prev,
      );
      if (result.recoveryCode) {
        setSessionCode(result.recoveryCode);
        setShowSticker(true);
      } else if (avail === 'available') {
        onToast(dict.reservedToast);
      }
    } catch (err) {
      if (err instanceof ApiError && err.code === 'ALREADY_RESERVED') {
        onToast(dict.alreadyReserved);
        void loadView(activeCurrencyRef.current, { background: true });
      } else if (err instanceof ApiError && err.status === 404) {
        onToast(dict.notFoundHead);
        void loadView(activeCurrencyRef.current, { background: true });
      } else {
        onToast(dict.actionFailed);
      }
    } finally {
      setItemPending(itemId, false);
    }
  };

  const handleUnreserve = async (itemId: string) => {
    if (pendingIds.has(itemId)) {
      return;
    }
    setItemPending(itemId, true);
    try {
      await unreservePublicItem(slug, itemId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              items: updateItemReservationStatus(prev.items, itemId, 'available'),
            }
          : prev,
      );
      onToast(dict.cancelledToast);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403 || err.status === 404)) {
        onToast(dict.actionFailed);
        void loadView(activeCurrencyRef.current, { background: true });
      } else {
        onToast(dict.actionFailed);
      }
    } finally {
      setItemPending(itemId, false);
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
  const tags = useMemo(() => collectViewTags(allItems), [allItems]);
  const mineCount = useMemo(() => countMyReservations(allItems), [allItems]);
  const visibleItems = useMemo(
    () => indexAndFilterItems(allItems, avail, selectedTag),
    [allItems, avail, selectedTag],
  );

  // Reset stale tag selection if a background reload removes the active tag.
  useEffect(() => {
    if (selectedTag !== ALL_TAG && !tags.includes(selectedTag)) {
      setSelectedTag(ALL_TAG);
    }
  }, [selectedTag, tags]);

  if (loadState === 'notFound') {
    return (
      <main className="px-4 py-20 flex justify-center">
        <div className="w-full max-w-[560px] text-center">
          <div className="flex flex-wrap items-center justify-between gap-3 t-label t-ink2 pb-2">
            <span>{formatLongDate(today, locale)}</span>
            <span className="inline-flex items-center gap-3">
              <LangToggle locale={locale} onToggle={onToggleLocale} />
              <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
            </span>
          </div>
          <div className="oxford" />
          <h1 className="t-display-900 masthead-title">{dict.notFoundHead}</h1>
          <div className="oxford" />
          <p className="italic text-[17px] pt-5 mx-auto max-w-[52ch]">{dict.notFoundBody}</p>
          <ColophonFooter locale={locale} showApprox={false} />
        </div>
      </main>
    );
  }

  if (loadState === 'error') {
    return (
      <main className="px-4 py-20 flex justify-center">
        <div className="w-full max-w-[560px] text-center">
          <div className="flex flex-wrap items-center justify-between gap-3 t-label t-ink2 pb-2">
            <span>{formatLongDate(today, locale)}</span>
            <span className="inline-flex items-center gap-3">
              <LangToggle locale={locale} onToggle={onToggleLocale} />
              <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
            </span>
          </div>
          <div className="oxford" />
          <h1 className="t-display-900 masthead-title">{dict.loadErrorHead}</h1>
          <div className="oxford" />
          <p className="italic text-[17px] pt-5 mx-auto max-w-[52ch]">{dict.loadErrorBody}</p>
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
          <ColophonFooter locale={locale} showApprox={false} />
        </div>
      </main>
    );
  }

  if (loadState === 'loading' || data === null) {
    return (
      <main className="page-shell">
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

  return (
    <main className="page-shell">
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
          <div className="sub-counter t-mono text-[13px] tracking-wide uppercase">
            {budgetText ? (
              <>
                <span className="font-bold">{budgetText}</span>
                <span className="t-ink2">{` · ${dict.itemsCount(allItems.length)}`}</span>
              </>
            ) : (
              <span className="font-bold">{dict.itemsCount(allItems.length)}</span>
            )}
          </div>
          <div className="sub-mode">
            <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
          </div>
        </div>

        {hasDescription ? (
          <p
            className="italic text-[17px] text-center py-4 mx-auto"
            style={{ maxWidth: '72ch', textWrap: 'balance' }}
          >
            {data.view.description}
          </p>
        ) : (
          <div className="h-4" aria-hidden="true" />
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

      <section className="grid-ruled" aria-label={data.view.name}>
        {visibleItems.length > 0 ? (
          visibleItems.map(({ catalogNumber, item }) => (
            <ItemEntry
              key={item.id}
              catalogNumber={catalogNumber}
              item={item}
              locale={locale}
              isPending={pendingIds.has(item.id)}
              onReserve={(id) => void handleReserve(id)}
              onUnreserve={(id) => void handleUnreserve(id)}
            />
          ))
        ) : (
          <div className="entry col-span-full text-center t-ink2 py-10 italic">
            {avail === 'mine' ? dict.emptyMine : dict.empty}
          </div>
        )}
      </section>

      <ColophonFooter locale={locale} showApprox={showApproxInColophon} />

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
