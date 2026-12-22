// Thin typed fetch wrapper over the frozen ADR 0006 REST contract (ADR 0007).
export interface MoneyDto {
  amount: number;
  currency: string;
}

export interface ImageContentBoxDto {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

export interface ItemImageDto {
  kind: 'upload' | 'url';
  url: string;
  width: number | null;
  height: number | null;
  bgColor: string | null;
  contentBox: ImageContentBoxDto | null;
}

export type ReservationStatus =
  | 'available'
  | 'reserved_by_me'
  | 'reserved_by_other'
  | 'reserved_by_me_sibling';

export interface PublicItemDto {
  id: string;
  name: string;
  description: string;
  link: string | null;
  price: MoneyDto | null;
  convertedPrice: MoneyDto | null;
  tags: string[];
  image: ItemImageDto | null;
  groupId: string | null;
  reservationStatus: ReservationStatus;
}

export interface PublicItemGroupDto {
  id: string;
  name: string;
  description: string;
  coverItemId: string | null;
  coverImage: ItemImageDto | null;
}

export interface PublicViewSummaryDto {
  slug: string;
  name: string;
  description: string;
  filterCurrency: string | null;
  maxPrice: number | null;
  minPrice: number | null;
}

export interface PublicViewResponse {
  view: PublicViewSummaryDto;
  items: PublicItemDto[];
  groups: PublicItemGroupDto[];
  displayCurrency: string | null;
  fxUpdatedAt: string | null;
  hasVisitorSession: boolean;
}

export interface ReserveItemResponse {
  itemId: string;
  reservationStatus: 'reserved_by_me';
  recoveryCode?: string;
  switchedFromItemId?: string;
}

export interface UnreserveItemResponse {
  itemId: string;
  reservationStatus: 'available';
}

export interface RotateRecoveryCodeResponse {
  recoveryCode: string;
}

export interface RecoverVisitorResponse {
  recovered: true;
  reservedCount: number;
}

export type AuthMethod = 'cookie' | 'bearer' | null;

export interface AdminSessionResponse {
  authenticated: boolean;
  authMethod: AuthMethod;
}

export interface AdminLoginResponse {
  authenticated: true;
}

export interface AdminLogoutResponse {
  authenticated: false;
}

// AdminItem wire DTO — NEVER includes reservation status or visitor data (ADR 0004).
export interface AdminItemDto {
  id: string;
  name: string;
  description: string;
  link: string | null;
  price: MoneyDto | null;
  tags: string[];
  image: ItemImageDto | null;
  groupId: string | null;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

// AdminItemGroup wire DTO — NEVER includes reservation status or visitor data (ADR 0004 & ADR 0009).
export interface AdminItemGroupDto {
  id: string;
  name: string;
  description: string;
  coverItemId: string | null;
  coverImage: ItemImageDto | null;
  itemIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateGroupInput {
  name: string;
  description?: string;
  itemIds?: string[];
  coverItemId?: string | null;
  coverImageUrl?: string | null;
}

export interface UpdateGroupInput {
  name?: string;
  description?: string;
  itemIds?: string[];
  coverItemId?: string | null;
  coverImageUrl?: string | null;
}

export interface AdminGroupsResponse {
  groups: AdminItemGroupDto[];
}

export interface AdminGroupResponse {
  group: AdminItemGroupDto;
}

export interface ListAdminItemsParams {
  includeArchived?: boolean;
  tag?: string;
  search?: string;
}

export interface CreateItemInput {
  name: string;
  description?: string;
  link?: string | null;
  price?: MoneyDto | null;
  tags?: string[];
  imageUrl?: string | null;
  groupId?: string | null;
}

export interface UpdateItemInput {
  name?: string;
  description?: string;
  link?: string | null;
  price?: MoneyDto | null;
  tags?: string[];
  imageUrl?: string | null;
  groupId?: string | null;
}

export interface AdminItemsResponse {
  items: AdminItemDto[];
}

export interface AdminItemResponse {
  item: AdminItemDto;
}

export interface DeleteEntityResponse {
  deleted: true;
  id: string;
}

export type ViewSelectionMode = 'dynamic' | 'manual';

export interface ViewConfigDto {
  id: string;
  slug: string;
  shareUrl: string;
  name: string;
  description: string;
  selectionMode: ViewSelectionMode;
  filterCurrency: string | null;
  minPrice: number | null;
  maxPrice: number | null;
  filterTags: string[];
  includedItemIds: string[];
  excludedItemIds: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateViewInput {
  name: string;
  description?: string;
  selectionMode: ViewSelectionMode;
  filterCurrency?: string | null;
  minPrice?: number | null;
  maxPrice?: number | null;
  filterTags?: string[];
  includedItemIds?: string[];
  excludedItemIds?: string[];
}

export type UpdateViewInput = Partial<CreateViewInput>;

export interface AdminViewsResponse {
  views: ViewConfigDto[];
}

export interface AdminViewResponse {
  view: ViewConfigDto;
}

// Preview items omit reservation status and visitor data (ADR 0004).
export interface PreviewItemDto extends AdminItemDto {
  convertedPrice: MoneyDto | null;
}

export interface ViewPreviewResponse {
  view: ViewConfigDto;
  items: PreviewItemDto[];
  fxUpdatedAt: string | null;
}

export interface AdminCurrenciesResponse {
  base: 'USD';
  provider: string | null;
  updatedAt: string | null;
  currencies: string[];
  rates: Record<string, number>;
}

export interface RefreshCurrenciesResponse {
  provider: string;
  updatedAt: string;
  count: number;
}

interface ErrorEnvelope {
  error?: {
    code?: string;
    message?: string;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

async function requestJson<T>(url: string, init: RequestInit = {}): Promise<T> {
  const response = await fetch(url, {
    ...init,
    credentials: 'same-origin',
  });

  if (!response.ok) {
    let code = 'HTTP_ERROR';
    let message = response.statusText || 'Request failed';
    try {
      const body = (await response.json()) as ErrorEnvelope;
      if (body.error?.code) {
        code = body.error.code;
      }
      if (body.error?.message) {
        message = body.error.message;
      }
    } catch {
      // Preserve fallback error code/message when response body is not JSON.
    }
    throw new ApiError(response.status, code, message);
  }

  return (await response.json()) as T;
}

export function fetchPublicView(
  slug: string,
  currency: string | null,
): Promise<PublicViewResponse> {
  const query = currency ? `?currency=${encodeURIComponent(currency)}` : '';
  return requestJson<PublicViewResponse>(`/api/public/views/${encodeURIComponent(slug)}${query}`, {
    method: 'GET',
  });
}

export function reservePublicItem(slug: string, itemId: string): Promise<ReserveItemResponse> {
  return requestJson<ReserveItemResponse>(
    `/api/public/views/${encodeURIComponent(slug)}/items/${encodeURIComponent(itemId)}/reserve`,
    { method: 'POST' },
  );
}

export function unreservePublicItem(slug: string, itemId: string): Promise<UnreserveItemResponse> {
  return requestJson<UnreserveItemResponse>(
    `/api/public/views/${encodeURIComponent(slug)}/items/${encodeURIComponent(itemId)}/reserve`,
    { method: 'DELETE' },
  );
}

export function rotateVisitorRecoveryCode(): Promise<RotateRecoveryCodeResponse> {
  return requestJson<RotateRecoveryCodeResponse>('/api/public/visitor/recovery-code', {
    method: 'POST',
  });
}

export function recoverVisitorSession(recoveryCode: string): Promise<RecoverVisitorResponse> {
  return requestJson<RecoverVisitorResponse>('/api/public/visitor/recover', {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ recoveryCode }),
  });
}

function jsonRequest(method: 'POST' | 'PATCH', body: unknown): RequestInit {
  return {
    method,
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  };
}

export function fetchAdminSession(signal: AbortSignal): Promise<AdminSessionResponse> {
  return requestJson<AdminSessionResponse>('/api/admin/session', { method: 'GET', signal });
}

export function loginAdmin(password: string): Promise<AdminLoginResponse> {
  return requestJson<AdminLoginResponse>('/api/admin/session', jsonRequest('POST', { password }));
}

export function logoutAdmin(): Promise<AdminLogoutResponse> {
  return requestJson<AdminLogoutResponse>('/api/admin/session', { method: 'DELETE' });
}

// `signal` is omitted by non-abortable refresh/retry calls in AdminPage.tsx.
export function fetchAdminItems(
  params: ListAdminItemsParams,
  signal?: AbortSignal,
): Promise<AdminItemsResponse> {
  const qs = new URLSearchParams();
  if (params.includeArchived !== undefined) {
    qs.set('includeArchived', params.includeArchived ? 'true' : 'false');
  }
  if (params.tag !== undefined && params.tag.trim().length > 0) {
    qs.set('tag', params.tag.trim());
  }
  if (params.search !== undefined && params.search.trim().length > 0) {
    qs.set('search', params.search.trim());
  }
  const suffix = qs.toString();
  return requestJson<AdminItemsResponse>(`/api/admin/items${suffix ? `?${suffix}` : ''}`, {
    method: 'GET',
    signal,
  });
}

export function createAdminItem(input: CreateItemInput): Promise<AdminItemResponse> {
  return requestJson<AdminItemResponse>('/api/admin/items', jsonRequest('POST', input));
}

export function updateAdminItem(id: string, input: UpdateItemInput): Promise<AdminItemResponse> {
  return requestJson<AdminItemResponse>(
    `/api/admin/items/${encodeURIComponent(id)}`,
    jsonRequest('PATCH', input),
  );
}

export function archiveAdminItem(id: string): Promise<AdminItemResponse> {
  return requestJson<AdminItemResponse>(`/api/admin/items/${encodeURIComponent(id)}/archive`, {
    method: 'POST',
  });
}

export function restoreAdminItem(id: string): Promise<AdminItemResponse> {
  return requestJson<AdminItemResponse>(`/api/admin/items/${encodeURIComponent(id)}/restore`, {
    method: 'POST',
  });
}

export function deleteAdminItem(id: string, force: boolean): Promise<DeleteEntityResponse> {
  const query = force ? '?force=true' : '';
  return requestJson<DeleteEntityResponse>(
    `/api/admin/items/${encodeURIComponent(id)}${query}`,
    { method: 'DELETE' },
  );
}

export function uploadAdminItemImage(
  id: string,
  file: Blob,
  filename: string,
): Promise<AdminItemResponse> {
  const formData = new FormData();
  formData.append('file', file, filename);
  return requestJson<AdminItemResponse>(`/api/admin/items/${encodeURIComponent(id)}/image`, {
    method: 'POST',
    body: formData,
  });
}

export function deleteAdminItemImage(id: string): Promise<AdminItemResponse> {
  return requestJson<AdminItemResponse>(`/api/admin/items/${encodeURIComponent(id)}/image`, {
    method: 'DELETE',
  });
}

// ADR 0009: admin group CRUD & cover endpoints (same-origin CSRF guard matches existing admin mutations).
export function listAdminGroups(signal?: AbortSignal): Promise<AdminGroupsResponse> {
  return requestJson<AdminGroupsResponse>('/api/admin/groups', { method: 'GET', signal });
}

export function createAdminGroup(input: CreateGroupInput): Promise<AdminGroupResponse> {
  return requestJson<AdminGroupResponse>('/api/admin/groups', jsonRequest('POST', input));
}

export function updateAdminGroup(
  id: string,
  input: UpdateGroupInput,
): Promise<AdminGroupResponse> {
  return requestJson<AdminGroupResponse>(
    `/api/admin/groups/${encodeURIComponent(id)}`,
    jsonRequest('PATCH', input),
  );
}

export function deleteAdminGroup(id: string): Promise<DeleteEntityResponse> {
  return requestJson<DeleteEntityResponse>(`/api/admin/groups/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function uploadGroupCover(id: string, file: File): Promise<AdminGroupResponse> {
  const formData = new FormData();
  formData.append('file', file, file.name);
  return requestJson<AdminGroupResponse>(`/api/admin/groups/${encodeURIComponent(id)}/cover`, {
    method: 'POST',
    body: formData,
  });
}

export function deleteGroupCover(id: string): Promise<AdminGroupResponse> {
  return requestJson<AdminGroupResponse>(`/api/admin/groups/${encodeURIComponent(id)}/cover`, {
    method: 'DELETE',
  });
}

export function fetchAdminViews(signal?: AbortSignal): Promise<AdminViewsResponse> {
  return requestJson<AdminViewsResponse>('/api/admin/views', { method: 'GET', signal });
}

export function createAdminView(input: CreateViewInput): Promise<AdminViewResponse> {
  return requestJson<AdminViewResponse>('/api/admin/views', jsonRequest('POST', input));
}

export function updateAdminView(id: string, input: UpdateViewInput): Promise<AdminViewResponse> {
  return requestJson<AdminViewResponse>(
    `/api/admin/views/${encodeURIComponent(id)}`,
    jsonRequest('PATCH', input),
  );
}

export function deleteAdminView(id: string): Promise<DeleteEntityResponse> {
  return requestJson<DeleteEntityResponse>(`/api/admin/views/${encodeURIComponent(id)}`, {
    method: 'DELETE',
  });
}

export function fetchAdminViewPreview(
  id: string,
  currency: string | null,
  signal: AbortSignal,
): Promise<ViewPreviewResponse> {
  const query = currency ? `?currency=${encodeURIComponent(currency)}` : '';
  return requestJson<ViewPreviewResponse>(
    `/api/admin/views/${encodeURIComponent(id)}/preview${query}`,
    { method: 'GET', signal },
  );
}

export function fetchAdminCurrencies(signal?: AbortSignal): Promise<AdminCurrenciesResponse> {
  return requestJson<AdminCurrenciesResponse>('/api/admin/currencies', { method: 'GET', signal });
}

export function refreshAdminCurrencies(): Promise<RefreshCurrenciesResponse> {
  return requestJson<RefreshCurrenciesResponse>('/api/admin/currencies/refresh', {
    method: 'POST',
  });
}
