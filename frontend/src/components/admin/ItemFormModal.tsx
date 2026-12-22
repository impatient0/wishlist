import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  ApiError,
  createAdminItem,
  deleteAdminItemImage,
  updateAdminItem,
  uploadAdminItemImage,
  type AdminItemDto,
  type AdminItemGroupDto,
  type CreateItemInput,
  type UpdateItemInput,
} from '../../lib/api';
import {
  isGroupReservationConflictError,
  isUnauthorizedError,
  itemToFormValues,
  parseTagsInput,
  validateAndBuildItemPayload,
  validateImageFile,
  type ItemFieldErrorCode,
  type ItemFormErrors,
  type ItemFormValues,
} from '../../lib/adminState';
import { getDictionary, type Dictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';
import { ModalDialog } from '../ModalDialog';

interface ItemFormModalProps {
  initialItem: AdminItemDto | null;
  groups: readonly AdminItemGroupDto[];
  currencyOptions: readonly string[];
  locale: Locale;
  onClose: () => void;
  onSaved: (item: AdminItemDto, created: boolean) => void;
  onItemPersisted: (item: AdminItemDto) => void;
  onUnauthorized: () => void;
}

function mapFieldError(code: ItemFieldErrorCode | undefined, dict: Dictionary): string | null {
  switch (code) {
    case 'required':
      return dict.adminErrRequired;
    case 'tooLong':
      return dict.adminErrTooLong;
    case 'invalidUrl':
      return dict.adminErrInvalidUrl;
    case 'invalidPrice':
      return dict.adminErrInvalidPrice;
    case 'invalidCurrency':
      return dict.adminErrInvalidCurrency;
    case 'tooManyTags':
      return dict.adminErrTooManyTags;
    case 'invalidTag':
      return dict.adminErrInvalidTag;
    default:
      return null;
  }
}

// DESIGN.md §5.9 & §5.10: --paper modal slip with Oxford rule, upload/paste & URL image tabs.
export function ItemFormModal({
  initialItem,
  groups,
  currencyOptions,
  locale,
  onClose,
  onSaved,
  onItemPersisted,
  onUnauthorized,
}: ItemFormModalProps) {
  const dict = getDictionary(locale);
  const defaultCurrency = currencyOptions[0] ?? 'RUB';

  const [activeItem, setActiveItem] = useState<AdminItemDto | null>(initialItem);
  const [values, setValues] = useState<ItemFormValues>(() =>
    itemToFormValues(initialItem, defaultCurrency),
  );
  const [errors, setErrors] = useState<ItemFormErrors>({});
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedPreviewUrl, setStagedPreviewUrl] = useState<string | null>(null);
  const [removeUploadedImage, setRemoveUploadedImage] = useState(false);
  const [imageError, setImageError] = useState<string | null>(null);
  const [urlPreviewBroken, setUrlPreviewBroken] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [groupConflictError, setGroupConflictError] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const parsedTagsPreview = useMemo(() => parseTagsInput(values.tagsInput), [values.tagsInput]);

  useEffect(() => {
    if (stagedFile === null) {
      setStagedPreviewUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(stagedFile);
    setStagedPreviewUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [stagedFile]);

  const stageImageFile = useCallback(
    (file: File) => {
      const check = validateImageFile(file);
      if (check === 'tooLarge') {
        setImageError(dict.adminImageTooLarge);
        return;
      }
      if (check === 'unsupportedType') {
        setImageError(dict.adminImageUnsupported);
        return;
      }
      setImageError(null);
      setRemoveUploadedImage(false);
      setStagedFile(file);
      setValues((prev) => ({ ...prev, imageTab: 'upload' }));
    },
    [dict.adminImageTooLarge, dict.adminImageUnsupported],
  );

  // Clipboard image paste support while Upload / Paste tab is active.
  useEffect(() => {
    if (values.imageTab !== 'upload') {
      return;
    }
    const handlePaste = (event: ClipboardEvent) => {
      const items = event.clipboardData?.items;
      if (!items) {
        return;
      }
      for (const item of items) {
        if (item.kind === 'file' && item.type.startsWith('image/')) {
          const pasted = item.getAsFile();
          if (pasted !== null) {
            event.preventDefault();
            stageImageFile(pasted);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [values.imageTab, stageImageFile]);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      stageImageFile(file);
    }
  };

  const handleRemoveImage = () => {
    setImageError(null);
    if (values.imageTab === 'upload') {
      if (stagedFile !== null) {
        setStagedFile(null);
        return;
      }
      if (activeItem?.image?.kind === 'upload') {
        setRemoveUploadedImage(true);
      }
    } else {
      setValues((prev) => ({ ...prev, imageUrl: '' }));
      setUrlPreviewBroken(null);
      if (activeItem?.image?.kind === 'upload') {
        setRemoveUploadedImage(true);
      }
    }
  };

  const currentUploadPreview = useMemo(() => {
    if (stagedPreviewUrl !== null) {
      return stagedPreviewUrl;
    }
    if (!removeUploadedImage && activeItem?.image?.kind === 'upload') {
      return activeItem.image.url;
    }
    return null;
  }, [stagedPreviewUrl, removeUploadedImage, activeItem]);

  const trimmedImageUrl = values.imageUrl.trim();
  const canRemoveImage =
    values.imageTab === 'upload'
      ? currentUploadPreview !== null
      : trimmedImageUrl.length > 0 || (activeItem?.image?.kind === 'upload' && !removeUploadedImage);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const isCreate = activeItem === null;
    const validation = validateAndBuildItemPayload(values, isCreate ? 'create' : 'edit', activeItem);
    if (!validation.ok) {
      setErrors(validation.errors);
      setSubmitError(null);
      return;
    }

    setErrors({});
    setGroupConflictError(false);
    setSubmitError(null);
    setImageError(null);
    setSubmitting(true);

    let savedItem: AdminItemDto;
    try {
      if (isCreate) {
        const res = await createAdminItem(validation.payload as CreateItemInput);
        savedItem = res.item;
        setActiveItem(savedItem);
        onItemPersisted(savedItem);
      } else {
        const res = await updateAdminItem(activeItem.id, validation.payload as UpdateItemInput);
        savedItem = res.item;
      }
    } catch (err) {
      setSubmitting(false);
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      if (isGroupReservationConflictError(err)) {
        setGroupConflictError(true);
        return;
      }
      setSubmitError(err instanceof ApiError ? err.message : dict.actionFailed);
      return;
    }

    // Apply image upload or deletion after item metadata succeeds.
    try {
      if (values.imageTab === 'upload' && stagedFile !== null) {
        const uploadRes = await uploadAdminItemImage(savedItem.id, stagedFile, stagedFile.name);
        savedItem = uploadRes.item;
        setStagedFile(null);
      } else if (
        values.imageTab === 'upload' &&
        removeUploadedImage &&
        savedItem.image?.kind === 'upload'
      ) {
        const delRes = await deleteAdminItemImage(savedItem.id);
        savedItem = delRes.item;
        setRemoveUploadedImage(false);
      } else if (
        values.imageTab === 'url' &&
        trimmedImageUrl.length === 0 &&
        removeUploadedImage &&
        savedItem.image?.kind === 'upload'
      ) {
        const delRes = await deleteAdminItemImage(savedItem.id);
        savedItem = delRes.item;
        setRemoveUploadedImage(false);
      }
    } catch (err) {
      setSubmitting(false);
      onItemPersisted(savedItem);
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      if (err instanceof ApiError && err.status === 413) {
        setImageError(dict.adminImageTooLarge);
      } else if (err instanceof ApiError && err.status === 415) {
        setImageError(dict.adminImageUnsupported);
      } else {
        setImageError(dict.adminImageUploadFailedAfterSave);
      }
      return;
    }

    setSubmitting(false);
    onSaved(savedItem, isCreate);
  };

  const nameError = mapFieldError(errors.name, dict);
  const descError = mapFieldError(errors.description, dict);
  const linkError = mapFieldError(errors.link, dict);
  const priceError = mapFieldError(errors.priceAmount, dict);
  const currencyError = mapFieldError(errors.priceCurrency, dict);
  const tagsError = mapFieldError(errors.tags, dict);
  const urlError = mapFieldError(errors.imageUrl, dict);

  return (
    <ModalDialog
      titleId="item-modal-title"
      title={activeItem === null ? dict.adminNewItem.replace(/^\+\s*/, '') : dict.adminEditItem}
      maxWidthClass="max-w-[520px]"
      ruleMarginClass="mb-5"
      closeLabel={dict.close}
      dismissDisabled={submitting}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
          <div>
            <label htmlFor="item-name" className="t-label block mb-1.5">
              {dict.adminItemNameLabel}
            </label>
            <input
              id="item-name"
              type="text"
              autoFocus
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
            <label htmlFor="item-desc" className="t-label block mb-1.5">
              {dict.adminItemDescLabel}
            </label>
            <textarea
              id="item-desc"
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
            <label htmlFor="item-link" className="t-label block mb-1.5">
              {dict.adminItemLinkLabel}
            </label>
            <input
              id="item-link"
              type="url"
              className={`field ${linkError ? 'field-error' : ''}`}
              placeholder="https://"
              value={values.link}
              onChange={(event) => {
                setValues((prev) => ({ ...prev, link: event.target.value }));
                if (errors.link) {
                  setErrors((prev) => ({ ...prev, link: undefined }));
                }
              }}
            />
            {linkError ? (
              <p className="t-verm text-[13px] mt-1" role="alert">
                ☞ {linkError}
              </p>
            ) : null}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-[1fr_140px] gap-3">
            <div>
              <label htmlFor="item-price" className="t-label block mb-1.5">
                {dict.adminItemPriceLabel}
              </label>
              <input
                id="item-price"
                type="text"
                inputMode="decimal"
                className={`field t-mono ${priceError ? 'field-error' : ''}`}
                placeholder={dict.anyBudget}
                value={values.priceAmount}
                onChange={(event) => {
                  setValues((prev) => ({ ...prev, priceAmount: event.target.value }));
                  if (errors.priceAmount) {
                    setErrors((prev) => ({ ...prev, priceAmount: undefined }));
                  }
                }}
              />
              {priceError ? (
                <p className="t-verm text-[13px] mt-1" role="alert">
                  ☞ {priceError}
                </p>
              ) : null}
            </div>

            <div>
              <label htmlFor="item-currency" className="t-label block mb-1.5">
                {dict.adminItemCurrencyLabel}
              </label>
              <div className="select-wrap">
                <select
                  id="item-currency"
                  className={`field select-field t-mono ${currencyError ? 'field-error' : ''}`}
                  value={values.priceCurrency}
                  onChange={(event) => {
                    setValues((prev) => ({ ...prev, priceCurrency: event.target.value }));
                    if (errors.priceCurrency) {
                      setErrors((prev) => ({ ...prev, priceCurrency: undefined }));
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
          </div>

          <div>
            <label htmlFor="item-tags" className="t-label block mb-1.5">
              {dict.adminItemTagsLabel}
            </label>
            <input
              id="item-tags"
              type="text"
              className={`field ${tagsError ? 'field-error' : ''}`}
              value={values.tagsInput}
              onChange={(event) => {
                setValues((prev) => ({ ...prev, tagsInput: event.target.value }));
                if (errors.tags) {
                  setErrors((prev) => ({ ...prev, tags: undefined }));
                }
              }}
            />
            <p className="text-[12px] t-ink2 mt-1">{dict.adminItemTagsHint}</p>
            {parsedTagsPreview.tags.length > 0 ? (
              <p className="text-[12px] font-bold t-ink2 mt-1">
                {parsedTagsPreview.tags.map((tag) => `#${tag}`).join(' · ')}
              </p>
            ) : null}
            {tagsError ? (
              <p className="t-verm text-[13px] mt-1" role="alert">
                ☞ {tagsError}
              </p>
            ) : null}
          </div>

          <div>
            <label htmlFor="item-group" className="t-label block mb-1.5">
              {dict.adminItemGroupLabel}
            </label>
            <div className="select-wrap">
              <select
                id="item-group"
                className={`field select-field ${groupConflictError ? 'field-error' : ''}`}
                value={values.groupId}
                onChange={(event) => {
                  setGroupConflictError(false);
                  setValues((prev) => ({ ...prev, groupId: event.target.value }));
                }}
              >
                <option value="">{dict.adminGroupNone}</option>
                {groups.map((group) => (
                  <option key={group.id} value={group.id}>
                    {group.name}
                  </option>
                ))}
              </select>
              <span className="select-glyph" aria-hidden="true">
                ▾
              </span>
            </div>
            {groups.length === 0 ? (
              <p className="text-[12px] t-ink2 mt-1">{dict.adminItemGroupEmptyHint}</p>
            ) : null}
          </div>

          <div>
            <span className="t-label block mb-1.5">{dict.adminImageSectionLabel}</span>
            <div className="tabs tabs-sm mb-3" role="tablist">
              <button
                type="button"
                role="tab"
                aria-selected={values.imageTab === 'upload'}
                className={`tab ${values.imageTab === 'upload' ? 'tab-active' : ''}`}
                onClick={() => {
                  setValues((prev) => ({ ...prev, imageTab: 'upload' }));
                  setImageError(null);
                }}
              >
                {dict.adminImageTabUpload}
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={values.imageTab === 'url'}
                className={`tab ${values.imageTab === 'url' ? 'tab-active' : ''}`}
                onClick={() => {
                  setValues((prev) => ({ ...prev, imageTab: 'url' }));
                  setImageError(null);
                }}
              >
                {dict.adminImageTabUrl}
              </button>
            </div>

            {values.imageTab === 'upload' ? (
              <div>
                <input
                  ref={fileInputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp,image/gif"
                  className="hidden"
                  onChange={(event) => {
                    const file = event.target.files?.[0];
                    if (file) {
                      stageImageFile(file);
                    }
                    event.target.value = '';
                  }}
                />

                <div
                  className={`dropzone ${dragActive ? 'dropzone-active' : ''}`}
                  onDragOver={(event) => {
                    event.preventDefault();
                    setDragActive(true);
                  }}
                  onDragLeave={() => setDragActive(false)}
                  onDrop={handleDrop}
                >
                  {currentUploadPreview ? (
                    <div className="mb-3 flex flex-col items-center gap-2">
                      <div className="ledger-thumb item-preview-lg">
                        <img src={currentUploadPreview} alt={values.name || dict.adminImageSectionLabel} />
                      </div>
                      {stagedFile ? (
                        <span className="t-mono text-[12px] t-ink2 break-all">
                          {stagedFile.name} · {Math.max(1, Math.round(stagedFile.size / 1024))} KB
                        </span>
                      ) : null}
                    </div>
                  ) : null}
                  <p className="text-[13px] mb-1">{dict.adminImageDropHint}</p>
                  <p className="text-[12px] t-ink2 mb-3">{dict.adminImageDropSub}</p>
                  <div className="flex flex-wrap justify-center gap-2">
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {dict.adminImagePickFile}
                    </button>
                    {canRemoveImage ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={handleRemoveImage}
                      >
                        {dict.adminImageRemove}
                      </button>
                    ) : null}
                  </div>
                </div>
              </div>
            ) : (
              <div className="space-y-2">
                <label htmlFor="item-image-url" className="t-label t-ink2 block">
                  {dict.adminImageUrlLabel}
                </label>
                <input
                  id="item-image-url"
                  type="url"
                  className={`field ${urlError ? 'field-error' : ''}`}
                  placeholder="https://"
                  value={values.imageUrl}
                  onChange={(event) => {
                    setValues((prev) => ({ ...prev, imageUrl: event.target.value }));
                    setUrlPreviewBroken(null);
                    if (errors.imageUrl) {
                      setErrors((prev) => ({ ...prev, imageUrl: undefined }));
                    }
                  }}
                />
                {urlError ? (
                  <p className="t-verm text-[13px]" role="alert">
                    ☞ {urlError}
                  </p>
                ) : null}
                {trimmedImageUrl.length > 0 && urlPreviewBroken !== trimmedImageUrl ? (
                  <div className="flex items-center gap-3 pt-1">
                    <div className="ledger-thumb item-preview-md">
                      <img
                        src={trimmedImageUrl}
                        alt={values.name || dict.adminImageSectionLabel}
                        referrerPolicy="no-referrer"
                        onError={() => setUrlPreviewBroken(trimmedImageUrl)}
                      />
                    </div>
                    {canRemoveImage ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={handleRemoveImage}
                      >
                        {dict.adminImageRemove}
                      </button>
                    ) : null}
                  </div>
                ) : canRemoveImage ? (
                  <button
                    type="button"
                    className="btn btn-danger btn-sm"
                    onClick={handleRemoveImage}
                  >
                    {dict.adminImageRemove}
                  </button>
                ) : null}
              </div>
            )}

            {imageError ? (
              <p className="t-verm text-[13px] mt-2" role="alert">
                ☞ {imageError}
              </p>
            ) : null}
          </div>

          {groupConflictError ? (
            <div className="conflict-banner" role="alert">
              <div className="t-label t-verm mb-1">409 · GROUP_RESERVATION_CONFLICT</div>
              <div>☞ {dict.adminGroupConflictError}</div>
            </div>
          ) : null}

          {submitError ? (
            <p className="t-verm text-[14px]" role="alert">
              ☞ {submitError}
            </p>
          ) : null}

          <div className="flex flex-wrap items-center gap-3 pt-2 border-t border-ink">
            <button type="submit" className="btn btn-primary" disabled={submitting}>
              {submitting ? dict.adminSaving : dict.adminSave}
            </button>
            <button
              type="button"
              className="btn btn-secondary"
              disabled={submitting}
              onClick={onClose}
            >
              {dict.adminCancel}
            </button>
          </div>
      </form>
    </ModalDialog>
  );
}
