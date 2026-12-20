// Thin typed fetch wrapper over the frozen ADR 0006 REST contract (ADR 0007).
export interface MoneyDto {
  amount: number;
  currency: string;
}

export interface ItemImageDto {
  kind: 'upload' | 'url';
  url: string;
}

export type ReservationStatus = 'available' | 'reserved_by_me' | 'reserved_by_other';

export interface PublicItemDto {
  id: string;
  name: string;
  description: string;
  link: string | null;
  price: MoneyDto | null;
  convertedPrice: MoneyDto | null;
  tags: string[];
  image: ItemImageDto | null;
  reservationStatus: ReservationStatus;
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
  displayCurrency: string | null;
  fxUpdatedAt: string | null;
  hasVisitorSession: boolean;
}

export interface ReserveItemResponse {
  itemId: string;
  reservationStatus: 'reserved_by_me';
  recoveryCode?: string;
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
  currency?: string | null,
  signal?: AbortSignal,
): Promise<PublicViewResponse> {
  const query = currency ? `?currency=${encodeURIComponent(currency)}` : '';
  return requestJson<PublicViewResponse>(`/api/public/views/${encodeURIComponent(slug)}${query}`, {
    method: 'GET',
    signal,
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
