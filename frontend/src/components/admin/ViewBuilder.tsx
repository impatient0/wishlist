import { useEffect, useMemo, useState, type FormEvent } from 'react';
import {
  ApiError,
  createAdminView,
  fetchAdminViewPreview,
  updateAdminView,
  type AdminItemDto,
  type AdminItemGroupDto,
  type PreviewItemDto,
  type ViewConfigDto,
} from '../../lib/api';
import {
  collectAdminTags,
  evaluateViewPreviewDraft,
  isUnauthorizedError,
  isViewDraftRuleDirty,
  parseTagsInput,
  resolveViewPreviewMode,
  switchViewSelectionMode,
  toggleExcludedItem,
  toggleFilterTagToken,
  toggleIncludedItem,
  validateAndBuildViewPayload,
  viewToFormValues,
  type ViewFieldErrorCode,
  type ViewFormErrors,
  type ViewFormValues,
} from '../../lib/adminState';
import { formatItemNumber, formatMoney } from '../../lib/format';
import { getDictionary, type Dictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';
import { DISPLAY_CURRENCIES, type DisplayCurrency } from '../../lib/viewState';
import { AdminThumbnail } from './AdminThumbnail';

interface ViewBuilderProps {
  initialView: ViewConfigDto | null;
  activeCatalog: readonly AdminItemDto[];
  groups: readonly AdminItemGroupDto[];
  fxRates: Record<string, number>;
  currencyOptions: readonly string[];
  locale: Locale;
  onBack: () => void;
  onSaved: (view: ViewConfigDto, created: boolean) => void;
  onCopyLink: (shareUrl: string) => void;
  onUnauthorized: () => void;
}

function mapViewFieldError(code: ViewFieldErrorCode | undefined, dict: Dictionary): string | null {
  switch (code) {
    case 'required':
      return dict.adminErrRequired;
    case 'tooLong':
      return dict.adminErrTooLong;
    case 'invalidPrice':
      return dict.adminErrInvalidPrice;
    case 'invalidCurrency':
      return dict.adminErrInvalidCurrency;
    case 'minGreaterThanMax':
      return dict.adminErrMinGreaterThanMax;
    case 'invalidTag':
      return dict.adminErrInvalidTag;
    default:
      return null;
  }
}

// DESIGN.md §4, ADR 0003 & ADR 0004: interactive dynamic/manual view builder with spoiler-free live preview.
export function ViewBuilder({
  initialView,
  activeCatalog,
  groups,
  fxRates,
  currencyOptions,
  locale,
  onBack,
  onSaved,
  onCopyLink,
  onUnauthorized,
}: ViewBuilderProps) {
  const dict = getDictionary(locale);
  const defaultCurrency = currencyOptions[0] ?? 'RUB';
  const groupNameById = useMemo(
    () => new Map(groups.map((group) => [group.id, group.name])),
    [groups],
  );

  const [savedView, setSavedView] = useState<ViewConfigDto | null>(initialView);
  const [values, setValues] = useState<ViewFormValues>(() =>
    viewToFormValues(initialView, defaultCurrency),
  );
  const [errors, setErrors] = useState<ViewFormErrors>({});
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const [overrideFilter, setOverrideFilter] = useState('');
  const [previewCurrency, setPreviewCurrency] = useState<DisplayCurrency>('ORIG');
  const [serverPreviewItems, setServerPreviewItems] = useState<PreviewItemDto[] | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [previewRefreshSeq, setPreviewRefreshSeq] = useState(0);

  const catalogTags = useMemo(() => collectAdminTags(activeCatalog), [activeCatalog]);
  const selectedFilterTags = useMemo(
    () => new Set(parseTagsInput(values.filterTagsInput).tags),
    [values.filterTagsInput],
  );
  const isDirty = useMemo(() => isViewDraftRuleDirty(values, savedView), [values, savedView]);
  const displayCurrencyParam = previewCurrency === 'ORIG' ? null : previewCurrency;

  // Fetch authoritative server preview for saved views whenever not dirty or currency changes.
  useEffect(() => {
    if (savedView === null || isDirty) {
      setPreviewError(null);
      setPreviewLoading(false);
      return;
    }

    const controller = new AbortController();
    setPreviewLoading(true);
    setPreviewError(null);

    void (async () => {
      try {
        const res = await fetchAdminViewPreview(
          savedView.id,
          displayCurrencyParam,
          controller.signal,
        );
        if (!controller.signal.aborted) {
          setServerPreviewItems(res.items);
          setPreviewLoading(false);
        }
      } catch (err) {
        if (controller.signal.aborted) {
          return;
        }
        setServerPreviewItems(null);
        setPreviewLoading(false);
        if (isUnauthorizedError(err)) {
          onUnauthorized();
          return;
        }
        if (err instanceof ApiError && err.status === 503) {
          setPreviewError(dict.fxUnavailable);
        } else {
          setPreviewError(dict.actionFailed);
        }
      }
    })();

    return () => controller.abort();
  }, [
    savedView,
    isDirty,
    displayCurrencyParam,
    previewRefreshSeq,
    onUnauthorized,
    dict.fxUnavailable,
    dict.actionFailed,
  ]);

  const draftPreview = useMemo(
    () => evaluateViewPreviewDraft(activeCatalog, values, fxRates, displayCurrencyParam),
    [activeCatalog, values, fxRates, displayCurrencyParam],
  );

  const previewMode = resolveViewPreviewMode({
    hasSavedView: savedView !== null,
    isDirty,
    previewLoading,
    previewError,
    hasServerItems: serverPreviewItems !== null,
  });
  const previewItems =
    previewMode === 'saved'
      ? (serverPreviewItems ?? [])
      : previewMode === 'draft'
        ? draftPreview.items
        : [];

  const filteredCatalog = useMemo(() => {
    const q = overrideFilter.trim().toLowerCase();
    if (q.length === 0) {
      return activeCatalog;
    }
    return activeCatalog.filter((item) => {
      const groupName = item.groupId !== null ? (groupNameById.get(item.groupId) ?? '') : '';
      return (
        item.name.toLowerCase().includes(q) ||
        item.tags.some((tag) => tag.toLowerCase().includes(q)) ||
        groupName.toLowerCase().includes(q)
      );
    });
  }, [activeCatalog, overrideFilter, groupNameById]);

  const includedSet = useMemo(() => new Set(values.includedItemIds), [values.includedItemIds]);
  const excludedSet = useMemo(() => new Set(values.excludedItemIds), [values.excludedItemIds]);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const validation = validateAndBuildViewPayload(values);
    if (!validation.ok) {
      setErrors(validation.errors);
      setSubmitError(null);
      return;
    }

    setErrors({});
    setSubmitError(null);
    setSubmitting(true);

    try {
      const isCreate = savedView === null;
      const res = isCreate
        ? await createAdminView(validation.payload)
        : await updateAdminView(savedView.id, validation.payload);
      setSavedView(res.view);
      setValues(viewToFormValues(res.view, defaultCurrency));
      setPreviewRefreshSeq((seq) => seq + 1);
      onSaved(res.view, isCreate);
    } catch (err) {
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setSubmitError(err instanceof ApiError ? err.message : dict.actionFailed);
    } finally {
      setSubmitting(false);
    }
  };

  const nameError = mapViewFieldError(errors.name, dict);
  const descError = mapViewFieldError(errors.description, dict);
  const currencyError = mapViewFieldError(errors.filterCurrency, dict);
  const minPriceError = mapViewFieldError(errors.minPrice, dict);
  const maxPriceError = mapViewFieldError(errors.maxPrice, dict);
  const tagsError = mapViewFieldError(errors.filterTags, dict);

  return (
    <section className="pt-4">
      <div className="flex flex-wrap items-center justify-between gap-3 pb-4">
        <button type="button" className="link link-plain t-label" onClick={onBack}>
          {dict.adminBackToViews}
        </button>
        <h2 className="t-display text-[24px]">
          {savedView === null ? dict.adminNewView.replace(/^\+\s*/, '') : dict.adminEditView}
        </h2>
      </div>

      {savedView !== null ? (
        <div className="sticker px-4 py-3 mb-6 flex flex-wrap items-center justify-between gap-3">
          <div className="min-w-0">
            <p className="t-label t-ink2 mb-1">{dict.adminViewShareLabel}</p>
            <a
              href={savedView.shareUrl}
              target="_blank"
              rel="noreferrer noopener"
              className="link link-plain t-mono text-[13px] break-all"
            >
              {savedView.shareUrl} ↗
            </a>
          </div>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onCopyLink(savedView.shareUrl)}
          >
            {dict.copyLink}
          </button>
        </div>
      ) : null}

      <div className="builder-layout">
        <form onSubmit={handleSubmit} noValidate className="space-y-5">
          <div>
            <label htmlFor="view-name" className="t-label block mb-1.5">
              {dict.adminViewNameLabel}
            </label>
            <input
              id="view-name"
              type="text"
              className={`field ${nameError ? 'field-error' : ''}`}
              value={values.name}
              onChange={(event) => {
                setValues((prev) => ({ ...prev, name: event.target.value }));
                if (errors.name) {
                  setErrors((prev) => ({ ...prev, name: undefined }));
                }
              }}
            />
            {nameError ? (
              <p className="t-verm text-[13px] mt-1" role="alert">
                ☞ {nameError}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="view-desc" className="t-label block mb-1.5">
              {dict.adminViewDescLabel}
            </label>
            <textarea
              id="view-desc"
              className={`field field-textarea ${descError ? 'field-error' : ''}`}
              value={values.description}
              onChange={(event) => {
                setValues((prev) => ({ ...prev, description: event.target.value }));
                if (errors.description) {
                  setErrors((prev) => ({ ...prev, description: undefined }));
                }
              }}
            />
            {descError ? (
              <p className="t-verm text-[13px] mt-1" role="alert">
                ☞ {descError}
              </p>
            ) : null}
          </div>

          <div>
            <span className="t-label block mb-1.5">{dict.adminViewModeLabel}</span>
            <div className="tabs tabs-sm" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={values.selectionMode === 'dynamic'}
                className={`tab ${values.selectionMode === 'dynamic' ? 'tab-active' : ''}`}
                onClick={() => setValues((prev) => switchViewSelectionMode(prev, 'dynamic'))}
              >
                {dict.adminViewModeDynamic}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={values.selectionMode === 'manual'}
                className={`tab ${values.selectionMode === 'manual' ? 'tab-active' : ''}`}
                onClick={() => setValues((prev) => switchViewSelectionMode(prev, 'manual'))}
              >
                {dict.adminViewModeManual}
              </button>
            </div>
            <p className="text-[13px] t-ink2 mt-2">
              {values.selectionMode === 'dynamic'
                ? dict.adminViewModeDynamicHint
                : dict.adminViewModeManualHint}
            </p>
          </div>

          {values.selectionMode === 'dynamic' ? (
            <div className="space-y-4 pt-2 border-t border-ink">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label htmlFor="view-currency" className="t-label block mb-1.5">
                    {dict.adminViewCurrencyLabel}
                  </label>
                  <div className="select-wrap">
                    <select
                      id="view-currency"
                      className={`field select-field t-mono ${currencyError ? 'field-error' : ''}`}
                      value={values.filterCurrency}
                      onChange={(event) => {
                        setValues((prev) => ({ ...prev, filterCurrency: event.target.value }));
                        if (errors.filterCurrency) {
                          setErrors((prev) => ({ ...prev, filterCurrency: undefined }));
                        }
                      }}
                    >
                      {currencyOptions.map((code) => (
                        <option key={code} value={code}>
                          {code}
                        </option>
                      ))}
                    </select>
                    <span className="select-glyph" aria-hidden="true">
                      ▾
                    </span>
                  </div>
                  {currencyError ? (
                    <p className="t-verm text-[13px] mt-1" role="alert">
                      ☞ {currencyError}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="view-min" className="t-label block mb-1.5">
                    {dict.adminViewMinPriceLabel}
                  </label>
                  <input
                    id="view-min"
                    type="text"
                    inputMode="decimal"
                    className={`field t-mono ${minPriceError ? 'field-error' : ''}`}
                    placeholder="—"
                    value={values.minPrice}
                    onChange={(event) => {
                      setValues((prev) => ({ ...prev, minPrice: event.target.value }));
                      if (errors.minPrice) {
                        setErrors((prev) => ({ ...prev, minPrice: undefined }));
                      }
                    }}
                  />
                  {minPriceError ? (
                    <p className="t-verm text-[13px] mt-1" role="alert">
                      ☞ {minPriceError}
                    </p>
                  ) : null}
                </div>

                <div>
                  <label htmlFor="view-max" className="t-label block mb-1.5">
                    {dict.adminViewMaxPriceLabel}
                  </label>
                  <input
                    id="view-max"
                    type="text"
                    inputMode="decimal"
                    className={`field t-mono ${maxPriceError ? 'field-error' : ''}`}
                    placeholder="—"
                    value={values.maxPrice}
                    onChange={(event) => {
                      setValues((prev) => ({ ...prev, maxPrice: event.target.value }));
                      if (errors.maxPrice) {
                        setErrors((prev) => ({ ...prev, maxPrice: undefined }));
                      }
                    }}
                  />
                  {maxPriceError ? (
                    <p className="t-verm text-[13px] mt-1" role="alert">
                      ☞ {maxPriceError}
                    </p>
                  ) : null}
                </div>
              </div>

              <div>
                <label htmlFor="view-tags" className="t-label block mb-1.5">
                  {dict.adminViewTagsLabel}
                </label>
                <input
                  id="view-tags"
                  type="text"
                  className={`field ${tagsError ? 'field-error' : ''}`}
                  value={values.filterTagsInput}
                  onChange={(event) => {
                    setValues((prev) => ({ ...prev, filterTagsInput: event.target.value }));
                    if (errors.filterTags) {
                      setErrors((prev) => ({ ...prev, filterTags: undefined }));
                    }
                  }}
                />
                <p className="text-[12px] t-ink2 mt-1">{dict.adminViewTagsHint}</p>
                {catalogTags.length > 0 ? (
                  <div className="flex flex-wrap gap-1.5 mt-2">
                    {catalogTags.map((tag) => {
                      const active = selectedFilterTags.has(tag);
                      return (
                        <button
                          key={tag}
                          type="button"
                          aria-pressed={active}
                          className={`rubric-btn ${active ? 'rubric-on' : ''}`}
                          onClick={() =>
                            setValues((prev) => ({
                              ...prev,
                              filterTagsInput: toggleFilterTagToken(prev.filterTagsInput, tag),
                            }))
                          }
                        >
                          #{tag}
                        </button>
                      );
                    })}
                  </div>
                ) : null}
                {tagsError ? (
                  <p className="t-verm text-[13px] mt-1" role="alert">
                    ☞ {tagsError}
                  </p>
                ) : null}
              </div>
            </div>
          ) : null}

          <div className="pt-2 border-t border-ink">
            <div className="flex flex-wrap items-baseline justify-between gap-2 mb-2">
              <span className="t-label">{dict.adminViewOverridesLabel}</span>
              <span className="t-mono text-[12px] t-ink2">
                {dict.adminViewPinnedCount(values.includedItemIds.length)}
                {values.selectionMode === 'dynamic'
                  ? ` · ${dict.adminViewExcludedCount(values.excludedItemIds.length)}`
                  : null}
              </span>
            </div>

            {activeCatalog.length > 4 ? (
              <input
                type="search"
                className="field mb-2"
                placeholder={dict.adminViewOverridesFilter}
                aria-label={dict.adminViewOverridesFilter}
                value={overrideFilter}
                onChange={(event) => setOverrideFilter(event.target.value)}
              />
            ) : null}

            {filteredCatalog.length === 0 ? (
              <p className="italic text-[14px] t-ink2 py-4">{dict.adminViewOverridesEmpty}</p>
            ) : (
              <div className="override-list">
                {filteredCatalog.map((item) => {
                  const pinned = includedSet.has(item.id);
                  const excluded = excludedSet.has(item.id);
                  const groupName =
                    item.groupId !== null ? (groupNameById.get(item.groupId) ?? null) : null;

                  return (
                    <div key={item.id} className="override-row">
                      <div className="min-w-0 flex-1">
                        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5">
                          <span className="text-[15px] font-bold break-words">{item.name}</span>
                          {groupName !== null ? (
                            <span className="group-badge">§ {groupName}</span>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap items-baseline gap-x-2 text-[12px] t-ink2">
                          {item.price !== null ? (
                            <span className="t-mono">
                              {formatMoney(item.price.amount, item.price.currency, locale)}
                            </span>
                          ) : (
                            <span>{dict.anyBudget}</span>
                          )}
                          {item.tags.length > 0 ? (
                            <span>{item.tags.map((t) => `#${t}`).join(' · ')}</span>
                          ) : null}
                        </div>
                      </div>

                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          aria-pressed={pinned}
                          className={`btn btn-sm ${pinned ? 'btn-primary' : 'btn-secondary'}`}
                          onClick={() =>
                            setValues((prev) => toggleIncludedItem(prev, item.id))
                          }
                        >
                          {pinned ? dict.adminViewPinned : dict.adminViewPin}
                        </button>
                        {values.selectionMode === 'dynamic' ? (
                          <button
                            type="button"
                            aria-pressed={excluded}
                            className={`btn btn-sm ${excluded ? 'btn-danger' : 'btn-secondary'}`}
                            onClick={() =>
                              setValues((prev) => toggleExcludedItem(prev, item.id))
                            }
                          >
                            {excluded ? dict.adminViewExcluded : dict.adminViewExclude}
                          </button>
                        ) : null}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>

          {submitError ? (
            <p className="t-verm text-[14px]" role="alert">
              ☞ {submitError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-ink">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? dict.adminSaving : dict.adminSave}
            </button>
            <button type="button" className="btn btn-secondary" onClick={onBack}>
              {dict.adminCancel}
            </button>
          </div>
        </form>

        <aside className="builder-preview-panel" aria-label={dict.adminViewPreviewHead}>
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h3 className="t-display text-[22px]">{dict.adminViewPreviewHead}</h3>
            <span className={`t-label ${isDirty ? 't-verm' : 't-ink2'}`}>
              {isDirty ? dict.adminViewPreviewDraft : dict.adminViewPreviewSaved}
            </span>
          </div>
          <div className="oxford mt-2 mb-3" />

          <div className="flex flex-wrap items-center justify-between gap-2 pb-3">
            <span className="t-mono text-[13px] t-ink2">
              {previewMode === 'saved' || previewMode === 'draft'
                ? dict.itemsCount(previewItems.length)
                : '—'}
            </span>

            <div className="cur-strip" role="group" aria-label={dict.curLabel}>
              {DISPLAY_CURRENCIES.map((entry) => (
                <button
                  key={entry.code}
                  type="button"
                  aria-pressed={previewCurrency === entry.code}
                  className={`cur-cell ${previewCurrency === entry.code ? 'cur-on' : ''}`}
                  onClick={() => setPreviewCurrency(entry.code)}
                >
                  {entry.glyph ?? dict.orig}
                </button>
              ))}
            </div>
          </div>

          {previewMode === 'draft' && draftPreview.missingFxCurrencies.length > 0 ? (
            <p className="t-verm text-[13px] mb-2" role="alert">
              ☞ {dict.adminViewPreviewMissingFx(draftPreview.missingFxCurrencies.join(', '))}
            </p>
          ) : null}

          {previewMode === 'error' ? (
            <div className="py-4 space-y-3" role="alert">
              <p className="t-verm text-[13px]">☞ {previewError}</p>
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => setPreviewRefreshSeq((seq) => seq + 1)}
                >
                  {dict.retry}
                </button>
                {previewCurrency !== 'ORIG' ? (
                  <button
                    type="button"
                    className="btn btn-secondary btn-sm"
                    onClick={() => setPreviewCurrency('ORIG')}
                  >
                    {dict.orig}
                  </button>
                ) : null}
              </div>
            </div>
          ) : previewMode === 'loading' ? (
            <p className="italic t-ink2 py-6 text-center">{dict.loading}</p>
          ) : previewItems.length === 0 ? (
            <p className="italic t-ink2 py-6">{dict.adminViewPreviewEmpty}</p>
          ) : (
            <div className="preview-list">
              {previewItems.map((item, idx) => {
                const groupName =
                  item.groupId !== null ? (groupNameById.get(item.groupId) ?? null) : null;

                return (
                <div key={item.id} className="preview-row">
                  <span className="preview-num t-mono text-[12px] t-ink2">
                    {formatItemNumber(idx + 1)}
                  </span>
                  <div className="preview-thumb">
                    <AdminThumbnail
                      imageUrl={item.image?.url ?? null}
                      alt={item.name}
                      catalogNumber={idx + 1}
                    />
                  </div>
                  <div className="preview-body">
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <span className="t-display text-[20px] leading-snug break-words">
                        {item.name}
                      </span>
                      {groupName !== null ? (
                        <span className="group-badge">§ {groupName}</span>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 mt-0.5">
                      {item.price === null ? (
                        <span className="t-label t-ink2">{dict.anyBudget}</span>
                      ) : item.convertedPrice !== null &&
                        item.convertedPrice.currency !== item.price.currency ? (
                        <>
                          <span className="t-mono font-bold text-[13px]">
                            ≈ {formatMoney(item.convertedPrice.amount, item.convertedPrice.currency, locale)}
                          </span>
                          <span className="t-mono text-[12px] t-ink2">
                            · {formatMoney(item.price.amount, item.price.currency, locale)}
                          </span>
                        </>
                      ) : (
                        <span className="t-mono font-bold text-[13px]">
                          {formatMoney(item.price.amount, item.price.currency, locale)}
                        </span>
                      )}
                      {item.tags.length > 0 ? (
                        <span className="text-[12px] t-ink2">
                          {item.tags.map((tag) => `#${tag}`).join(' · ')}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
                );
              })}
            </div>
          )}
        </aside>
      </div>
    </section>
  );
}
