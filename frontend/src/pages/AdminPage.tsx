import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ColophonFooter } from '../components/ColophonFooter';
import { LangToggle, ModeToggle } from '../components/LangModeToggles';
import { AdminLoginView } from '../components/admin/AdminLoginView';
import { DeleteGuardModal } from '../components/admin/DeleteGuardModal';
import { FxStatusStrip } from '../components/admin/FxStatusStrip';
import { GroupDeleteModal } from '../components/admin/GroupDeleteModal';
import { GroupFormModal } from '../components/admin/GroupFormModal';
import { ItemFormModal } from '../components/admin/ItemFormModal';
import { ItemsLedger } from '../components/admin/ItemsLedger';
import { ViewBuilder } from '../components/admin/ViewBuilder';
import { ViewDeleteModal } from '../components/admin/ViewDeleteModal';
import { ViewsLedger } from '../components/admin/ViewsLedger';
import {
  ApiError,
  archiveAdminItem,
  deleteAdminGroup,
  deleteAdminItem,
  deleteAdminView,
  fetchAdminCurrencies,
  fetchAdminItems,
  fetchAdminSession,
  fetchAdminViews,
  listAdminGroups,
  loginAdmin,
  logoutAdmin,
  refreshAdminCurrencies,
  restoreAdminItem,
  type AdminCurrenciesResponse,
  type AdminItemDto,
  type AdminItemGroupDto,
  type ViewConfigDto,
} from '../lib/api';
import {
  buildCurrencyOptions,
  collectAdminTags,
  filterLedgerItemsByStatus,
  isItemReservedError,
  isUnauthorizedError,
  type LedgerStatusTab,
} from '../lib/adminState';
import { copyToClipboard } from '../lib/clipboard';
import { formatLongDate } from '../lib/format';
import { getDictionary } from '../lib/i18n';
import type { ColorMode, Locale } from '../lib/prefs';
import { ALL_TAG } from '../lib/viewState';

interface AdminPageProps {
  locale: Locale;
  mode: ColorMode;
  onToggleLocale: () => void;
  onToggleMode: () => void;
  onToast: (message: string) => void;
}

type AuthState = 'checking' | 'error' | 'unauthenticated' | 'authenticated';
type AdminSectionTab = 'items' | 'views';

// DESIGN.md §1, §4, §5.3–§5.10 & ADRs 0003/0004/0006/0007: spoiler-free owner admin ledger SPA.
export function AdminPage({
  locale,
  mode,
  onToggleLocale,
  onToggleMode,
  onToast,
}: AdminPageProps) {
  const dict = getDictionary(locale);
  const dictRef = useRef(dict);
  dictRef.current = dict;
  const today = useMemo(() => new Date(), []);

  const [authState, setAuthState] = useState<AuthState>('checking');
  const [sessionCheckSeq, setSessionCheckSeq] = useState(0);
  const [signingOut, setSigningOut] = useState(false);
  const [sessionNotice, setSessionNotice] = useState<string | null>(null);
  const [sectionTab, setSectionTab] = useState<AdminSectionTab>('items');

  // Ledger query & data state.
  const [statusTab, setStatusTab] = useState<LedgerStatusTab>('active');
  const [selectedTag, setSelectedTag] = useState<string>(ALL_TAG);
  const [searchInput, setSearchInput] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [ledgerItems, setLedgerItems] = useState<AdminItemDto[]>([]);
  const [ledgerLoading, setLedgerLoading] = useState(false);
  const [ledgerError, setLedgerError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [ledgerRefreshSeq, setLedgerRefreshSeq] = useState(0);

  // Full active catalog (unfiltered) for View Builder overrides, live preview, and tag rubrics.
  const [catalogTagsSource, setCatalogTagsSource] = useState<AdminItemDto[]>([]);
  const activeCatalog = useMemo(
    () => catalogTagsSource.filter((item) => item.archivedAt === null),
    [catalogTagsSource],
  );
  const [groups, setGroups] = useState<AdminItemGroupDto[]>([]);
  const [views, setViews] = useState<ViewConfigDto[]>([]);
  const [viewsLoading, setViewsLoading] = useState(false);
  const [currencies, setCurrencies] = useState<AdminCurrenciesResponse | null>(null);
  const [fxRefreshing, setFxRefreshing] = useState(false);
  const [fxError, setFxError] = useState<string | null>(null);

  // Item/group/view modals & builder state.
  const [pendingItemIds, setPendingItemIds] = useState<ReadonlySet<string>>(() => new Set());
  const [itemModalOpen, setItemModalOpen] = useState(false);
  const [editingItem, setEditingItem] = useState<AdminItemDto | null>(null);
  const [groupModalOpen, setGroupModalOpen] = useState(false);
  const [editingGroup, setEditingGroup] = useState<AdminItemGroupDto | null>(null);
  const [deletingGroup, setDeletingGroup] = useState<AdminItemGroupDto | null>(null);
  const [deleteGroupPending, setDeleteGroupPending] = useState(false);
  const [deleteGroupError, setDeleteGroupError] = useState<string | null>(null);
  const [guardItem, setGuardItem] = useState<AdminItemDto | null>(null);
  const [guardPending, setGuardPending] = useState(false);
  const [guardError, setGuardError] = useState<string | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [builderKey, setBuilderKey] = useState('new');
  const [editingView, setEditingView] = useState<ViewConfigDto | null>(null);
  const [deletingView, setDeletingView] = useState<ViewConfigDto | null>(null);
  const [deleteViewPending, setDeleteViewPending] = useState(false);
  const [deleteViewError, setDeleteViewError] = useState<string | null>(null);

  useEffect(() => {
    document.title = `${dict.adminTitle} — ${dict.adminLedger}`;
  }, [dict.adminTitle, dict.adminLedger]);

  // Debounce search query before querying GET /api/admin/items?search=...
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setDebouncedSearch(searchInput.trim());
    }, 250);
    return () => window.clearTimeout(timer);
  }, [searchInput]);

  const clearAdminData = useCallback(() => {
    setLedgerItems([]);
    setCatalogTagsSource([]);
    setGroups([]);
    setViews([]);
    setCurrencies(null);
    setFxError(null);
    setLedgerError(null);
    setCatalogError(null);
    setSigningOut(false);
    setItemModalOpen(false);
    setEditingItem(null);
    setGroupModalOpen(false);
    setEditingGroup(null);
    setDeletingGroup(null);
    setDeleteGroupPending(false);
    setDeleteGroupError(null);
    setGuardItem(null);
    setGuardError(null);
    setBuilderOpen(false);
    setEditingView(null);
    setDeletingView(null);
    setDeleteViewError(null);
    setPendingItemIds(new Set());
  }, []);

  const handleUnauthorized = useCallback(() => {
    clearAdminData();
    setSessionNotice(dictRef.current.adminSessionExpired);
    setAuthState('unauthenticated');
  }, [clearAdminData]);

  // Initial session probe on /admin mount (retries when sessionCheckSeq increments).
  useEffect(() => {
    const controller = new AbortController();
    setAuthState('checking');
    void (async () => {
      try {
        const res = await fetchAdminSession(controller.signal);
        if (!controller.signal.aborted) {
          setAuthState(res.authenticated ? 'authenticated' : 'unauthenticated');
        }
      } catch {
        if (!controller.signal.aborted) {
          setAuthState('error');
        }
      }
    })();
    return () => controller.abort();
  }, [sessionCheckSeq]);

  const loadBootstrapData = useCallback(
    async (signal?: AbortSignal) => {
      setViewsLoading(true);
      try {
        const [allItemsRes, groupsRes, viewsRes, fxRes] = await Promise.all([
          fetchAdminItems({ includeArchived: true }, signal),
          listAdminGroups(signal),
          fetchAdminViews(signal),
          fetchAdminCurrencies(signal),
        ]);
        if (signal?.aborted) {
          return;
        }
        setCatalogTagsSource(allItemsRes.items);
        setGroups(groupsRes.groups);
        setViews(viewsRes.views);
        setCurrencies(fxRes);
        setFxError(null);
        setCatalogError(null);
      } catch (err) {
        if (signal?.aborted) {
          return;
        }
        if (isUnauthorizedError(err)) {
          handleUnauthorized();
          return;
        }
        setCatalogError(dictRef.current.adminRefreshFailed);
      } finally {
        if (!signal?.aborted) {
          setViewsLoading(false);
        }
      }
    },
    [handleUnauthorized],
  );

  const refreshCatalogAndViews = useCallback(async () => {
    try {
      const [allItemsRes, groupsRes, viewsRes] = await Promise.all([
        fetchAdminItems({ includeArchived: true }),
        listAdminGroups(),
        fetchAdminViews(),
      ]);
      setCatalogTagsSource(allItemsRes.items);
      setGroups(groupsRes.groups);
      setViews(viewsRes.views);
      setCatalogError(null);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setCatalogError(dictRef.current.adminRefreshFailed);
      onToast(dictRef.current.adminRefreshFailed.toUpperCase());
    }
  }, [handleUnauthorized, onToast]);

  // Load views, full active catalog, and FX status when authenticated.
  useEffect(() => {
    if (authState !== 'authenticated') {
      return;
    }
    const controller = new AbortController();
    void loadBootstrapData(controller.signal);
    return () => controller.abort();
  }, [authState, loadBootstrapData]);

  // Load filtered ledger items from GET /api/admin/items whenever filters change.
  useEffect(() => {
    if (authState !== 'authenticated') {
      return;
    }
    const controller = new AbortController();
    setLedgerLoading(true);
    setLedgerError(null);

    void (async () => {
      try {
        const res = await fetchAdminItems(
          {
            includeArchived: statusTab !== 'active',
            tag: selectedTag === ALL_TAG ? undefined : selectedTag,
            search: debouncedSearch.length > 0 ? debouncedSearch : undefined,
          },
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setLedgerItems(filterLedgerItemsByStatus(res.items, statusTab));
          setLedgerLoading(false);
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        setLedgerItems([]);
        setLedgerLoading(false);
        if (isUnauthorizedError(err)) {
          handleUnauthorized();
          return;
        }
        setLedgerError(dictRef.current.actionFailed);
      }
    })();

    return () => controller.abort();
  }, [authState, statusTab, selectedTag, debouncedSearch, ledgerRefreshSeq, handleUnauthorized]);

  const setItemPending = useCallback((id: string, pending: boolean) => {
    setPendingItemIds((prev) => {
      const next = new Set(prev);
      if (pending) {
        next.add(id);
      } else {
        next.delete(id);
      }
      return next;
    });
  }, []);

  const handleLogin = useCallback(async (password: string) => {
    await loginAdmin(password);
    setSessionNotice(null);
    setAuthState('authenticated');
  }, []);

  const handleSignOut = useCallback(async () => {
    setSigningOut(true);
    try {
      await logoutAdmin();
    } catch (err) {
      setSigningOut(false);
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      onToast(dictRef.current.adminSignOutFailed);
      return;
    }
    clearAdminData();
    setSessionNotice(null);
    setAuthState('unauthenticated');
    onToast(dictRef.current.adminSignedOutToast);
  }, [clearAdminData, handleUnauthorized, onToast]);

  const handleRefreshFx = useCallback(async () => {
    setFxRefreshing(true);
    setFxError(null);
    try {
      const refreshRes = await refreshAdminCurrencies();
      const updatedCurrencies = await fetchAdminCurrencies();
      setCurrencies(updatedCurrencies);
      onToast(dictRef.current.adminFxRefreshedToast(refreshRes.count));
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      if (err instanceof ApiError && err.status === 503) {
        setFxError(dictRef.current.adminFxUnavailable);
      } else {
        setFxError(dictRef.current.actionFailed);
      }
    } finally {
      setFxRefreshing(false);
    }
  }, [handleUnauthorized, onToast]);

  const handleCopyLink = useCallback(
    async (shareUrl: string) => {
      const ok = await copyToClipboard(shareUrl);
      onToast(ok ? dictRef.current.copiedLink : dictRef.current.copyFailed);
    },
    [onToast],
  );

  const handleArchiveToggle = useCallback(
    async (item: AdminItemDto) => {
      const archiving = item.archivedAt === null;
      setItemPending(item.id, true);
      try {
        if (archiving) {
          await archiveAdminItem(item.id);
          onToast(dictRef.current.adminItemArchivedToast);
        } else {
          await restoreAdminItem(item.id);
          onToast(dictRef.current.adminItemRestoredToast);
        }
        setLedgerRefreshSeq((seq) => seq + 1);
        void refreshCatalogAndViews();
      } catch (err) {
        if (isUnauthorizedError(err)) {
          handleUnauthorized();
          return;
        }
        onToast(dictRef.current.actionFailed);
      } finally {
        setItemPending(item.id, false);
      }
    },
    [handleUnauthorized, onToast, refreshCatalogAndViews, setItemPending],
  );

  // ADR 0004: default DELETE sends force=false; open guard modal on 409 ITEM_RESERVED.
  const handleDeleteItem = useCallback(
    async (item: AdminItemDto) => {
      setItemPending(item.id, true);
      try {
        await deleteAdminItem(item.id, false);
        onToast(dictRef.current.adminItemDeletedToast);
        setLedgerRefreshSeq((seq) => seq + 1);
        void refreshCatalogAndViews();
      } catch (err) {
        if (isUnauthorizedError(err)) {
          handleUnauthorized();
          return;
        }
        if (isItemReservedError(err)) {
          setGuardError(null);
          setGuardItem(item);
          return;
        }
        onToast(dictRef.current.actionFailed);
      } finally {
        setItemPending(item.id, false);
      }
    },
    [handleUnauthorized, onToast, refreshCatalogAndViews, setItemPending],
  );

  const handleGuardArchive = useCallback(async () => {
    if (guardItem === null) {
      return;
    }
    setGuardPending(true);
    setGuardError(null);
    try {
      await archiveAdminItem(guardItem.id);
      setGuardItem(null);
      onToast(dictRef.current.adminItemArchivedToast);
      setLedgerRefreshSeq((seq) => seq + 1);
      void refreshCatalogAndViews();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setGuardError(dictRef.current.actionFailed);
    } finally {
      setGuardPending(false);
    }
  }, [guardItem, handleUnauthorized, onToast, refreshCatalogAndViews]);

  const handleGuardForceDelete = useCallback(async () => {
    if (guardItem === null) {
      return;
    }
    setGuardPending(true);
    setGuardError(null);
    try {
      await deleteAdminItem(guardItem.id, true);
      setGuardItem(null);
      onToast(dictRef.current.adminItemDeletedToast);
      setLedgerRefreshSeq((seq) => seq + 1);
      void refreshCatalogAndViews();
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setGuardError(dictRef.current.actionFailed);
    } finally {
      setGuardPending(false);
    }
  }, [guardItem, handleUnauthorized, onToast, refreshCatalogAndViews]);

  const handleItemPersisted = useCallback(() => {
    setLedgerRefreshSeq((seq) => seq + 1);
    void refreshCatalogAndViews();
  }, [refreshCatalogAndViews]);

  const handleItemSaved = useCallback(
    (_item: AdminItemDto, created: boolean) => {
      setItemModalOpen(false);
      setEditingItem(null);
      onToast(created ? dictRef.current.adminItemCreatedToast : dictRef.current.adminItemSavedToast);
      setLedgerRefreshSeq((seq) => seq + 1);
      void refreshCatalogAndViews();
    },
    [onToast, refreshCatalogAndViews],
  );

  const handleGroupPersisted = useCallback(() => {
    setLedgerRefreshSeq((seq) => seq + 1);
    void refreshCatalogAndViews();
  }, [refreshCatalogAndViews]);

  const handleGroupSaved = useCallback(
    (_group: AdminItemGroupDto, created: boolean) => {
      setGroupModalOpen(false);
      setEditingGroup(null);
      onToast(created ? dictRef.current.adminGroupCreatedToast : dictRef.current.adminGroupSavedToast);
      setLedgerRefreshSeq((seq) => seq + 1);
      void refreshCatalogAndViews();
    },
    [onToast, refreshCatalogAndViews],
  );

  const handleGroupDeleted = useCallback(
    (groupId: string) => {
      setGroupModalOpen(false);
      setEditingGroup(null);
      setDeletingGroup(null);
      setDeleteGroupError(null);
      setGroups((prev) => prev.filter((group) => group.id !== groupId));
      onToast(dictRef.current.adminGroupDeletedToast);
      setLedgerRefreshSeq((seq) => seq + 1);
      void refreshCatalogAndViews();
    },
    [onToast, refreshCatalogAndViews],
  );

  const handleConfirmDeleteGroup = useCallback(async () => {
    if (deletingGroup === null) {
      return;
    }
    setDeleteGroupPending(true);
    setDeleteGroupError(null);
    try {
      await deleteAdminGroup(deletingGroup.id);
      handleGroupDeleted(deletingGroup.id);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setDeleteGroupError(dictRef.current.actionFailed);
    } finally {
      setDeleteGroupPending(false);
    }
  }, [deletingGroup, handleGroupDeleted, handleUnauthorized]);

  const handleViewSaved = useCallback(
    (view: ViewConfigDto, created: boolean) => {
      setViews((prev) => {
        const exists = prev.some((v) => v.id === view.id);
        return exists ? prev.map((v) => (v.id === view.id ? view : v)) : [view, ...prev];
      });
      setEditingView(view);
      onToast(created ? dictRef.current.adminViewCreatedToast : dictRef.current.adminViewSavedToast);
    },
    [onToast],
  );

  const handleConfirmDeleteView = useCallback(async () => {
    if (deletingView === null) {
      return;
    }
    setDeleteViewPending(true);
    setDeleteViewError(null);
    try {
      await deleteAdminView(deletingView.id);
      setViews((prev) => prev.filter((v) => v.id !== deletingView.id));
      if (editingView?.id === deletingView.id) {
        setBuilderOpen(false);
        setEditingView(null);
      }
      setDeletingView(null);
      onToast(dictRef.current.adminViewDeletedToast);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        handleUnauthorized();
        return;
      }
      setDeleteViewError(dictRef.current.actionFailed);
    } finally {
      setDeleteViewPending(false);
    }
  }, [deletingView, editingView, handleUnauthorized, onToast]);

  const currencyOptions = useMemo(
    () => buildCurrencyOptions(currencies?.currencies ?? []),
    [currencies],
  );

  const allTags = useMemo(() => {
    const source = statusTab === 'active' ? activeCatalog : catalogTagsSource;
    return collectAdminTags(source);
  }, [statusTab, activeCatalog, catalogTagsSource]);

  if (authState === 'checking') {
    return (
      <main className="page-shell">
        <div className="oxford mt-12" />
        <p className="italic t-ink2 py-12 text-center">{dict.adminCheckingSession}</p>
        <div className="oxford" />
      </main>
    );
  }

  if (authState === 'error') {
    return (
      <main className="page-shell">
        <div className="admin-folio t-label t-ink2">
          <span>{formatLongDate(today, locale)}</span>
          <span>{dict.adminLedger}</span>
          <span className="inline-flex items-center gap-3">
            <LangToggle locale={locale} onToggle={onToggleLocale} />
            <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
          </span>
        </div>
        <div className="oxford" />
        <h1 className="t-display-900 masthead-title">{dict.adminTitle}</h1>
        <div className="oxford" />
        <section className="admin-login-box text-center">
          <p className="t-verm text-[15px] mb-5" role="alert">
            ☞ {dict.adminSessionCheckError}
          </p>
          <button
            type="button"
            className="btn btn-primary"
            onClick={() => setSessionCheckSeq((seq) => seq + 1)}
          >
            {dict.retry}
          </button>
        </section>
        <ColophonFooter locale={locale} showApprox={false} leftText={dict.adminLedger} />
      </main>
    );
  }

  if (authState === 'unauthenticated') {
    return (
      <AdminLoginView
        locale={locale}
        mode={mode}
        sessionNotice={sessionNotice}
        onToggleLocale={onToggleLocale}
        onToggleMode={onToggleMode}
        onLogin={handleLogin}
      />
    );
  }

  return (
    <main className="page-shell">
      <div className="admin-folio t-label t-ink2">
        <span>{formatLongDate(today, locale)}</span>
        <span>{dict.adminLedger}</span>
        <button
          type="button"
          className="link link-plain t-label"
          disabled={signingOut}
          onClick={handleSignOut}
        >
          {dict.adminSignOut}
        </button>
      </div>
      <div className="oxford" />
      <h1 className="t-display-900 masthead-title">{dict.adminTitle}</h1>
      <div className="oxford" />

      <div className="admin-sub-bar">
        <div className="sub-lang">
          <LangToggle locale={locale} onToggle={onToggleLocale} />
        </div>
        <div className="sub-counter t-mono text-[13px] t-ink2">
          {dict.adminSummary(activeCatalog.length, views.length)}
        </div>
        <div className="sub-mode">
          <ModeToggle locale={locale} mode={mode} onToggle={onToggleMode} />
        </div>
      </div>

      <FxStatusStrip
        locale={locale}
        currencies={currencies}
        refreshing={fxRefreshing}
        error={fxError}
        onRefresh={handleRefreshFx}
      />

      <div className="tabs mt-4" role="tablist">
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'items'}
          className={`tab ${sectionTab === 'items' ? 'tab-active' : ''}`}
          onClick={() => {
            setSectionTab('items');
            setBuilderOpen(false);
          }}
        >
          {dict.adminTabItems}
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={sectionTab === 'views'}
          className={`tab ${sectionTab === 'views' ? 'tab-active' : ''}`}
          onClick={() => setSectionTab('views')}
        >
          {dict.adminTabViews}
        </button>
      </div>

      {catalogError ? (
        <div
          className="flex flex-wrap items-center justify-between gap-2 pt-3"
          role="alert"
        >
          <p className="t-verm text-[14px]">☞ {catalogError}</p>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => {
              if (currencies === null) {
                void loadBootstrapData();
              } else {
                void refreshCatalogAndViews();
              }
            }}
          >
            {dict.retry}
          </button>
        </div>
      ) : null}

      {sectionTab === 'items' ? (
        <ItemsLedger
          locale={locale}
          items={ledgerItems}
          catalogItems={catalogTagsSource}
          groups={groups}
          allTags={allTags}
          loading={ledgerLoading}
          error={ledgerError}
          statusTab={statusTab}
          selectedTag={selectedTag}
          searchQuery={searchInput}
          pendingItemIds={pendingItemIds}
          onRetry={() => setLedgerRefreshSeq((seq) => seq + 1)}
          onStatusTabChange={(tab) => {
            setStatusTab(tab);
            setSelectedTag(ALL_TAG);
          }}
          onTagChange={setSelectedTag}
          onSearchChange={setSearchInput}
          onNewItem={() => {
            setEditingItem(null);
            setItemModalOpen(true);
          }}
          onNewGroup={() => {
            setEditingGroup(null);
            setGroupModalOpen(true);
          }}
          onEditItem={(item) => {
            setEditingItem(item);
            setItemModalOpen(true);
          }}
          onEditGroup={(group) => {
            setEditingGroup(group);
            setGroupModalOpen(true);
          }}
          onDeleteGroup={(group) => {
            setDeleteGroupError(null);
            setDeletingGroup(group);
          }}
          onArchiveToggle={handleArchiveToggle}
          onDeleteItem={handleDeleteItem}
        />
      ) : builderOpen ? (
        <ViewBuilder
          key={builderKey}
          initialView={editingView}
          activeCatalog={activeCatalog}
          groups={groups}
          fxRates={currencies?.rates ?? {}}
          currencyOptions={currencyOptions}
          locale={locale}
          onBack={() => {
            setBuilderOpen(false);
            setEditingView(null);
          }}
          onSaved={handleViewSaved}
          onCopyLink={handleCopyLink}
          onUnauthorized={handleUnauthorized}
        />
      ) : (
        <ViewsLedger
          locale={locale}
          views={views}
          loading={viewsLoading}
          onNewView={() => {
            setBuilderKey('new');
            setEditingView(null);
            setBuilderOpen(true);
          }}
          onEditView={(view) => {
            setBuilderKey(view.id);
            setEditingView(view);
            setBuilderOpen(true);
          }}
          onDeleteView={(view) => {
            setDeleteViewError(null);
            setDeletingView(view);
          }}
          onCopyLink={handleCopyLink}
        />
      )}

      {itemModalOpen ? (
        <ItemFormModal
          initialItem={editingItem}
          groups={groups}
          currencyOptions={currencyOptions}
          locale={locale}
          onClose={() => {
            setItemModalOpen(false);
            setEditingItem(null);
          }}
          onSaved={handleItemSaved}
          onItemPersisted={handleItemPersisted}
          onUnauthorized={handleUnauthorized}
        />
      ) : null}

      {groupModalOpen ? (
        <GroupFormModal
          initialGroup={editingGroup}
          catalogItems={catalogTagsSource}
          allGroups={groups}
          locale={locale}
          onClose={() => {
            setGroupModalOpen(false);
            setEditingGroup(null);
          }}
          onSaved={handleGroupSaved}
          onGroupPersisted={handleGroupPersisted}
          onDeleted={handleGroupDeleted}
          onUnauthorized={handleUnauthorized}
        />
      ) : null}

      {deletingGroup !== null ? (
        <GroupDeleteModal
          group={deletingGroup}
          locale={locale}
          pending={deleteGroupPending}
          error={deleteGroupError}
          onClose={() => {
            setDeletingGroup(null);
            setDeleteGroupError(null);
          }}
          onConfirm={handleConfirmDeleteGroup}
        />
      ) : null}

      {guardItem !== null ? (
        <DeleteGuardModal
          item={guardItem}
          locale={locale}
          pending={guardPending}
          error={guardError}
          onClose={() => {
            setGuardItem(null);
            setGuardError(null);
          }}
          onArchive={handleGuardArchive}
          onForceDelete={handleGuardForceDelete}
        />
      ) : null}

      {deletingView !== null ? (
        <ViewDeleteModal
          view={deletingView}
          locale={locale}
          pending={deleteViewPending}
          error={deleteViewError}
          onClose={() => {
            setDeletingView(null);
            setDeleteViewError(null);
          }}
          onConfirm={handleConfirmDeleteView}
        />
      ) : null}

      <ColophonFooter locale={locale} showApprox={false} leftText={dict.adminLedger} />
    </main>
  );
}
