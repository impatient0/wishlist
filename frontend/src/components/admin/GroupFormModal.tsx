import { useCallback, useEffect, useMemo, useRef, useState, type DragEvent, type FormEvent } from 'react';
import {
  ApiError,
  createAdminGroup,
  deleteAdminGroup,
  deleteGroupCover,
  updateAdminGroup,
  uploadGroupCover,
  type AdminItemDto,
  type AdminItemGroupDto,
  type CreateGroupInput,
  type UpdateGroupInput,
} from '../../lib/api';
import {
  findAutoCoverItem,
  groupToFormValues,
  isGroupReservationConflictError,
  isUnauthorizedError,
  MAX_GROUP_NAME_LENGTH,
  toggleGroupMemberItem,
  validateAndBuildGroupPayload,
  validateImageFile,
  type GroupCoverMode,
  type GroupFieldErrorCode,
  type GroupFormErrors,
  type GroupFormValues,
} from '../../lib/adminState';
import { formatMoney } from '../../lib/format';
import { getDictionary, type Dictionary } from '../../lib/i18n';
import type { Locale } from '../../lib/prefs';
import { ModalDialog } from '../ModalDialog';

interface GroupFormModalProps {
  initialGroup: AdminItemGroupDto | null;
  catalogItems: readonly AdminItemDto[];
  allGroups: readonly AdminItemGroupDto[];
  locale: Locale;
  onClose: () => void;
  onSaved: (group: AdminItemGroupDto, created: boolean) => void;
  onGroupPersisted: (group: AdminItemGroupDto) => void;
  onDeleted: (groupId: string) => void;
  onUnauthorized: () => void;
}

function mapGroupFieldError(code: GroupFieldErrorCode | undefined, dict: Dictionary): string | null {
  switch (code) {
    case 'required':
      return dict.adminErrRequired;
    case 'tooLong':
      return dict.adminErrTooLong;
    case 'invalidUrl':
      return dict.adminErrInvalidUrl;
    default:
      return null;
  }
}

// DESIGN.md §5.9–§5.10 & ADR 0009: mutually exclusive choice group modal with 3-mode cover picker and inline delete confirmation.
export function GroupFormModal({
  initialGroup,
  catalogItems,
  allGroups,
  locale,
  onClose,
  onSaved,
  onGroupPersisted,
  onDeleted,
  onUnauthorized,
}: GroupFormModalProps) {
  const dict = getDictionary(locale);

  const [activeGroup, setActiveGroup] = useState<AdminItemGroupDto | null>(initialGroup);
  const [values, setValues] = useState<GroupFormValues>(() => groupToFormValues(initialGroup));
  const [errors, setErrors] = useState<GroupFormErrors>({});
  const [memberFilter, setMemberFilter] = useState('');
  const [stagedFile, setStagedFile] = useState<File | null>(null);
  const [stagedPreviewUrl, setStagedPreviewUrl] = useState<string | null>(null);
  const [removeUploadedCover, setRemoveUploadedCover] = useState(false);
  const [coverError, setCoverError] = useState<string | null>(null);
  const [urlPreviewBroken, setUrlPreviewBroken] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [conflictError, setConflictError] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [confirmingDelete, setConfirmingDelete] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const busy = submitting || deleting;

  const groupNameById = useMemo(
    () => new Map(allGroups.map((group) => [group.id, group.name])),
    [allGroups],
  );

  const selectedIdSet = useMemo(() => new Set(values.itemIds), [values.itemIds]);

  const selectedMemberItems = useMemo(
    () => catalogItems.filter((item) => selectedIdSet.has(item.id)),
    [catalogItems, selectedIdSet],
  );

  const autoCoverItem = useMemo(
    () => findAutoCoverItem(selectedMemberItems),
    [selectedMemberItems],
  );

  const filteredCatalog = useMemo(() => {
    const query = memberFilter.trim().toLowerCase();
    if (query.length === 0) {
      return catalogItems;
    }
    return catalogItems.filter(
      (item) =>
        item.name.toLowerCase().includes(query) ||
        item.tags.some((tag) => tag.toLowerCase().includes(query)),
    );
  }, [catalogItems, memberFilter]);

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

  const stageCoverFile = useCallback(
    (file: File) => {
      const check = validateImageFile(file);
      if (check === 'tooLarge') {
        setCoverError(dict.adminImageTooLarge);
        return;
      }
      if (check === 'unsupportedType') {
        setCoverError(dict.adminImageUnsupported);
        return;
      }
      setCoverError(null);
      setRemoveUploadedCover(false);
      setStagedFile(file);
      setValues((prev) => ({ ...prev, coverMode: 'custom', coverImageTab: 'upload' }));
    },
    [dict.adminImageTooLarge, dict.adminImageUnsupported],
  );

  // Clipboard image paste support while Custom -> Upload / Paste tab is active.
  useEffect(() => {
    if (values.coverMode !== 'custom' || values.coverImageTab !== 'upload') {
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
            stageCoverFile(pasted);
            return;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [values.coverMode, values.coverImageTab, stageCoverFile]);

  const handleDrop = (event: DragEvent<HTMLDivElement>) => {
    event.preventDefault();
    setDragActive(false);
    const file = event.dataTransfer.files[0];
    if (file) {
      stageCoverFile(file);
    }
  };

  const handleRemoveCover = () => {
    setCoverError(null);
    if (values.coverImageTab === 'upload') {
      if (stagedFile !== null) {
        setStagedFile(null);
        return;
      }
      if (activeGroup?.coverImage !== null && activeGroup?.coverImage !== undefined) {
        setRemoveUploadedCover(true);
      }
    } else {
      setValues((prev) => ({ ...prev, coverImageUrl: '' }));
      setUrlPreviewBroken(null);
      if (activeGroup?.coverImage?.kind === 'upload') {
        setRemoveUploadedCover(true);
      }
    }
  };

  const currentUploadPreview = useMemo(() => {
    if (stagedPreviewUrl !== null) {
      return stagedPreviewUrl;
    }
    if (!removeUploadedCover && activeGroup?.coverImage?.kind === 'upload') {
      return activeGroup.coverImage.url;
    }
    return null;
  }, [stagedPreviewUrl, removeUploadedCover, activeGroup]);

  const trimmedCoverUrl = values.coverImageUrl.trim();
  const canRemoveCover =
    values.coverImageTab === 'upload'
      ? currentUploadPreview !== null ||
        (!removeUploadedCover && activeGroup?.coverImage?.kind === 'url')
      : trimmedCoverUrl.length > 0 ||
        (activeGroup?.coverImage?.kind === 'upload' && !removeUploadedCover);

  const handleCoverModeChange = (nextMode: GroupCoverMode) => {
    setCoverError(null);
    setValues((prev) => ({ ...prev, coverMode: nextMode }));
  };

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const isCreate = activeGroup === null;
    const validation = validateAndBuildGroupPayload(values, isCreate ? 'create' : 'edit', activeGroup);
    if (!validation.ok) {
      setErrors(validation.errors);
      setConflictError(false);
      setSubmitError(null);
      return;
    }

    setErrors({});
    setConflictError(false);
    setSubmitError(null);
    setCoverError(null);
    setSubmitting(true);

    let savedGroup: AdminItemGroupDto;
    try {
      if (isCreate) {
        const res = await createAdminGroup(validation.payload as CreateGroupInput);
        savedGroup = res.group;
        setActiveGroup(savedGroup);
        onGroupPersisted(savedGroup);
      } else {
        const res = await updateAdminGroup(activeGroup.id, validation.payload as UpdateGroupInput);
        savedGroup = res.group;
      }
    } catch (err) {
      setSubmitting(false);
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      if (isGroupReservationConflictError(err)) {
        setConflictError(true);
        return;
      }
      setSubmitError(err instanceof ApiError ? err.message : dict.actionFailed);
      return;
    }

    // Apply cover upload or deletion only after metadata and conflict checks succeed (ADR 0009).
    const shouldUpload =
      values.coverMode === 'custom' && values.coverImageTab === 'upload' && stagedFile !== null;
    const shouldDeleteCover =
      values.coverMode === 'custom' &&
      removeUploadedCover &&
      savedGroup.coverImage !== null &&
      (values.coverImageTab === 'upload' || trimmedCoverUrl.length === 0);

    try {
      if (shouldUpload && stagedFile !== null) {
        const uploadRes = await uploadGroupCover(savedGroup.id, stagedFile);
        savedGroup = uploadRes.group;
        setStagedFile(null);
        setRemoveUploadedCover(false);
      } else if (shouldDeleteCover) {
        const delRes = await deleteGroupCover(savedGroup.id);
        savedGroup = delRes.group;
        setRemoveUploadedCover(false);
      }
    } catch (err) {
      setSubmitting(false);
      onGroupPersisted(savedGroup);
      setActiveGroup(savedGroup);
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      if (shouldDeleteCover) {
        setCoverError(dict.adminGroupCoverClearFailedAfterSave);
      } else if (err instanceof ApiError && err.status === 413) {
        setCoverError(dict.adminImageTooLarge);
      } else if (err instanceof ApiError && err.status === 415) {
        setCoverError(dict.adminImageUnsupported);
      } else {
        setCoverError(dict.adminGroupCoverUploadFailedAfterSave);
      }
      return;
    }

    setSubmitting(false);
    onSaved(savedGroup, isCreate);
  };

  const handleConfirmDelete = async () => {
    if (activeGroup === null) {
      return;
    }
    setDeleting(true);
    setConflictError(false);
    setSubmitError(null);
    try {
      await deleteAdminGroup(activeGroup.id);
      onDeleted(activeGroup.id);
    } catch (err) {
      setDeleting(false);
      if (isUnauthorizedError(err)) {
        onUnauthorized();
        return;
      }
      setSubmitError(err instanceof ApiError ? err.message : dict.actionFailed);
    }
  };

  const nameError = mapGroupFieldError(errors.name, dict);
  const descError = mapGroupFieldError(errors.description, dict);
  const coverUrlError = mapGroupFieldError(errors.coverImageUrl, dict);

  return (
    <ModalDialog
      titleId="group-modal-title"
      title={activeGroup === null ? dict.adminCreateGroupTitle : dict.adminEditGroup}
      kicker={dict.adminGroupTag}
      maxWidthClass="max-w-[520px]"
      ruleMarginClass="mb-5"
      closeLabel={dict.close}
      dismissDisabled={busy}
      onClose={onClose}
    >
      <form onSubmit={handleSubmit} noValidate className="space-y-4">
        <div>
          <label htmlFor="group-name" className="t-label block mb-1.5">
            {dict.adminGroupNameLabel}
          </label>
          <input
            id="group-name"
            type="text"
            autoFocus
            maxLength={MAX_GROUP_NAME_LENGTH}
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
          <label htmlFor="group-desc" className="t-label block mb-1.5">
            {dict.adminGroupDescLabel}
          </label>
          <textarea
            id="group-desc"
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
          <div className="flex flex-wrap items-baseline justify-between gap-2 mb-1.5">
            <span className="t-label">{dict.adminGroupMembersLabel}</span>
            <span className="t-mono text-[12px] t-ink2">{dict.optionsCount(values.itemIds.length)}</span>
          </div>

          {catalogItems.length > 4 ? (
            <input
              type="search"
              className="field mb-2"
              placeholder={dict.adminGroupMembersFilter}
              aria-label={dict.adminGroupMembersFilter}
              value={memberFilter}
              onChange={(event) => setMemberFilter(event.target.value)}
            />
          ) : null}

          {filteredCatalog.length === 0 ? (
            <p className="italic text-[13px] t-ink2 py-3">{dict.adminGroupMembersEmpty}</p>
          ) : (
            <div className="group-member-list" role="group" aria-label={dict.adminGroupMembersLabel}>
              {filteredCatalog.map((item) => {
                const checked = selectedIdSet.has(item.id);
                const otherGroupName =
                  item.groupId !== null && item.groupId !== activeGroup?.id
                    ? (groupNameById.get(item.groupId) ?? null)
                    : null;

                return (
                  <label
                    key={item.id}
                    className={`group-member-row ${checked ? 'group-member-row-selected' : ''}`}
                  >
                    <input
                      type="checkbox"
                      className="group-member-check"
                      checked={checked}
                      onChange={() => {
                        setConflictError(false);
                        setValues((prev) => toggleGroupMemberItem(prev, item.id));
                      }}
                    />
                    <span className="min-w-0 flex-1">
                      <span
                        className={`block text-[14px] font-bold break-words ${
                          item.archivedAt !== null ? 'ledger-title-archived' : ''
                        }`}
                      >
                        {item.name}
                      </span>
                      <span className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-[12px] t-ink2">
                        {item.price !== null ? (
                          <span className="t-mono">
                            {formatMoney(item.price.amount, item.price.currency, locale)}
                          </span>
                        ) : (
                          <span>{dict.anyBudget}</span>
                        )}
                        {item.archivedAt !== null ? (
                          <span className="t-label t-verm">{dict.adminArchivedBadge}</span>
                        ) : null}
                        {otherGroupName !== null ? (
                          <span className="italic">{dict.adminGroupInOther(otherGroupName)}</span>
                        ) : null}
                      </span>
                    </span>
                  </label>
                );
              })}
            </div>
          )}
        </div>

        <div>
          <span className="t-label block mb-1.5">{dict.adminGroupCoverLabel}</span>
          <div className="tabs tabs-sm mb-3" role="tablist">
            {(
              [
                { mode: 'auto', label: dict.adminGroupCoverModeAuto },
                { mode: 'item', label: dict.adminGroupCoverModeItem },
                { mode: 'custom', label: dict.adminGroupCoverModeCustom },
              ] as const
            ).map((entry) => (
              <button
                key={entry.mode}
                type="button"
                role="tab"
                aria-selected={values.coverMode === entry.mode}
                className={`tab ${values.coverMode === entry.mode ? 'tab-active' : ''}`}
                onClick={() => handleCoverModeChange(entry.mode)}
              >
                {entry.label}
              </button>
            ))}
          </div>

          {values.coverMode === 'auto' ? (
            <p className="text-[13px] t-ink2">
              {autoCoverItem !== null
                ? dict.adminGroupCoverAutoHint(autoCoverItem.name)
                : dict.adminGroupCoverAutoNoPhoto}
            </p>
          ) : values.coverMode === 'item' ? (
            selectedMemberItems.length === 0 ? (
              <p className="text-[13px] italic t-ink2">{dict.adminGroupCoverItemEmpty}</p>
            ) : (
              <div className="cover-choice-grid" role="radiogroup" aria-label={dict.adminGroupCoverModeItem}>
                {selectedMemberItems.map((member) => {
                  const selected = values.coverItemId === member.id;
                  return (
                    <button
                      key={member.id}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      className={`cover-choice-btn ${selected ? 'cover-choice-btn-selected' : ''}`}
                      onClick={() =>
                        setValues((prev) => ({
                          ...prev,
                          coverItemId: member.id,
                        }))
                      }
                    >
                      <div className="cover-choice-thumb">
                        {member.image !== null ? (
                          <img
                            src={member.image.url}
                            alt={member.name}
                            referrerPolicy="no-referrer"
                          />
                        ) : (
                          <div className="w-full h-full flex items-center justify-center t-mono t-ink2">
                            §
                          </div>
                        )}
                      </div>
                      <div className="text-[12px] font-bold leading-snug break-words">
                        {member.name}
                      </div>
                    </button>
                  );
                })}
              </div>
            )
          ) : (
            <div>
              <div className="tabs tabs-sm mb-3" role="tablist">
                <button
                  type="button"
                  role="tab"
                  aria-selected={values.coverImageTab === 'upload'}
                  className={`tab ${values.coverImageTab === 'upload' ? 'tab-active' : ''}`}
                  onClick={() => {
                    setValues((prev) => ({ ...prev, coverImageTab: 'upload' }));
                    setCoverError(null);
                  }}
                >
                  {dict.adminImageTabUpload}
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={values.coverImageTab === 'url'}
                  className={`tab ${values.coverImageTab === 'url' ? 'tab-active' : ''}`}
                  onClick={() => {
                    setValues((prev) => ({ ...prev, coverImageTab: 'url' }));
                    setCoverError(null);
                  }}
                >
                  {dict.adminImageTabUrl}
                </button>
              </div>

              {values.coverImageTab === 'upload' ? (
                <div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/gif"
                    className="hidden"
                    onChange={(event) => {
                      const file = event.target.files?.[0];
                      if (file) {
                        stageCoverFile(file);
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
                          <img
                            src={currentUploadPreview}
                            alt={values.name || dict.adminGroupCoverLabel}
                          />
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
                      {canRemoveCover ? (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={handleRemoveCover}
                        >
                          {dict.adminGroupCoverRemove}
                        </button>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="space-y-2">
                  <label htmlFor="group-cover-url" className="t-label t-ink2 block">
                    {dict.adminImageUrlLabel}
                  </label>
                  <input
                    id="group-cover-url"
                    type="url"
                    className={`field ${coverUrlError ? 'field-error' : ''}`}
                    placeholder="https://"
                    value={values.coverImageUrl}
                    onChange={(event) => {
                      setValues((prev) => ({ ...prev, coverImageUrl: event.target.value }));
                      setUrlPreviewBroken(null);
                      if (errors.coverImageUrl) {
                        setErrors((prev) => ({ ...prev, coverImageUrl: undefined }));
                      }
                    }}
                  />
                  {coverUrlError ? (
                    <p className="t-verm text-[13px]" role="alert">
                      ☞ {coverUrlError}
                    </p>
                  ) : null}
                  {trimmedCoverUrl.length > 0 && urlPreviewBroken !== trimmedCoverUrl ? (
                    <div className="flex items-center gap-3 pt-1">
                      <div className="ledger-thumb item-preview-md">
                        <img
                          src={trimmedCoverUrl}
                          alt={values.name || dict.adminGroupCoverLabel}
                          referrerPolicy="no-referrer"
                          onError={() => setUrlPreviewBroken(trimmedCoverUrl)}
                        />
                      </div>
                      {canRemoveCover ? (
                        <button
                          type="button"
                          className="btn btn-danger btn-sm"
                          onClick={handleRemoveCover}
                        >
                          {dict.adminGroupCoverRemove}
                        </button>
                      ) : null}
                    </div>
                  ) : canRemoveCover ? (
                    <button
                      type="button"
                      className="btn btn-danger btn-sm"
                      onClick={handleRemoveCover}
                    >
                      {dict.adminGroupCoverRemove}
                    </button>
                  ) : null}
                </div>
              )}
            </div>
          )}

          {coverError ? (
            <p className="t-verm text-[13px] mt-2" role="alert">
              ☞ {coverError}
            </p>
          ) : null}
        </div>

        {conflictError ? (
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

        {confirmingDelete && activeGroup !== null ? (
          <div className="conflict-banner space-y-3" role="alert">
            <p className="text-[14px] leading-snug">{dict.adminGroupDeleteBody(activeGroup.name)}</p>
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                className="btn btn-danger btn-sm"
                disabled={busy}
                onClick={handleConfirmDelete}
              >
                {dict.adminGroupDeleteConfirm}
              </button>
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                disabled={busy}
                onClick={() => setConfirmingDelete(false)}
              >
                {dict.adminCancel}
              </button>
            </div>
          </div>
        ) : null}

        <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-ink">
          <div className="flex flex-wrap items-center gap-3">
            <button type="submit" className="btn btn-primary" disabled={busy}>
              {submitting ? dict.adminSaving : dict.adminSave}
            </button>
            <button type="button" className="btn btn-secondary" disabled={busy} onClick={onClose}>
              {dict.adminCancel}
            </button>
          </div>
          {activeGroup !== null && !confirmingDelete ? (
            <button
              type="button"
              className="btn btn-danger btn-sm"
              disabled={busy}
              onClick={() => setConfirmingDelete(true)}
            >
              {dict.adminDelete}
            </button>
          ) : null}
        </div>
      </form>
    </ModalDialog>
  );
}
