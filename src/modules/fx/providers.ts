import { ISO_CURRENCY_PATTERN } from '../../lib/money.js';

export const FX_BASE_CURRENCY = 'USD';
export const FX_REQUEST_TIMEOUT_MS = 8_000;
export const OPEN_ER_API_URL = 'https://open.er-api.com/v6/latest/USD';
export const CBR_DAILY_JSON_URL = 'https://www.cbr-xml-daily.ru/daily_json.js';

export type FxFetch = (input: string | URL | Request, init?: RequestInit) => Promise<Response>;

export interface FxProviderResult {
  provider: string;
  rates: Record<string, number>;
}

export interface FxProvider {
  readonly name: string;
  fetchRates(): Promise<FxProviderResult>;
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isPositiveFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

async function fetchJson(fetchFn: FxFetch, url: string, providerName: string): Promise<unknown> {
  // ADR 0003: 8-second timeout per upstream FX request.
  const response = await fetchFn(url, {
    signal: AbortSignal.timeout(FX_REQUEST_TIMEOUT_MS),
    headers: { accept: 'application/json' },
  });
  if (!response.ok) {
    throw new Error(`${providerName} returned HTTP ${response.status}`);
  }
  return response.json();
}

// Primary FX provider adapter (ADR 0003: open.er-api.com; Frankfurter/ECB is excluded).
export function createOpenErApiProvider(fetchFn: FxFetch): FxProvider {
  const name = 'open.er-api.com';

  return {
    name,
    async fetchRates(): Promise<FxProviderResult> {
      const payload = await fetchJson(fetchFn, OPEN_ER_API_URL, name);
      if (!isPlainObject(payload)) {
        throw new Error(`${name} returned a non-object JSON payload`);
      }
      if (payload['result'] !== 'success') {
        throw new Error(`${name} returned unsuccessful result`);
      }
      if (payload['base_code'] !== FX_BASE_CURRENCY) {
        throw new Error(`${name} returned unexpected base currency`);
      }
      const rawRates = payload['rates'];
      if (!isPlainObject(rawRates)) {
        throw new Error(`${name} response is missing rates map`);
      }
      if (rawRates['USD'] !== undefined && !isPositiveFiniteNumber(rawRates['USD'])) {
        throw new Error(`${name} returned invalid USD rate`);
      }

      const rates: Record<string, number> = { USD: 1 };
      for (const [code, value] of Object.entries(rawRates)) {
        if (code === 'USD' || !ISO_CURRENCY_PATTERN.test(code)) {
          continue;
        }
        if (isPositiveFiniteNumber(value)) {
          rates[code] = value;
        }
      }

      if (Object.keys(rates).length < 2) {
        throw new Error(`${name} returned no usable conversion rates`);
      }

      return { provider: name, rates };
    },
  };
}

// Fallback FX provider adapter deriving USD cross rates via RUB (ADR 0003: cbr-xml-daily.ru).
export function createCbrProvider(fetchFn: FxFetch): FxProvider {
  const name = 'cbr-xml-daily.ru';

  return {
    name,
    async fetchRates(): Promise<FxProviderResult> {
      const payload = await fetchJson(fetchFn, CBR_DAILY_JSON_URL, name);
      if (!isPlainObject(payload)) {
        throw new Error(`${name} returned a non-object JSON payload`);
      }
      const valute = payload['Valute'];
      if (!isPlainObject(valute)) {
        throw new Error(`${name} response is missing Valute map`);
      }
      const usdEntry = valute['USD'];
      if (
        !isPlainObject(usdEntry) ||
        !isPositiveFiniteNumber(usdEntry['Value']) ||
        !isPositiveFiniteNumber(usdEntry['Nominal'])
      ) {
        throw new Error(`${name} response is missing a valid USD rate`);
      }

      const rubPerUsd = usdEntry['Value'] / usdEntry['Nominal'];
      if (!isPositiveFiniteNumber(rubPerUsd)) {
        throw new Error(`${name} computed invalid RUB/USD rate`);
      }

      const rates: Record<string, number> = {
        USD: 1,
        RUB: rubPerUsd,
      };
      for (const [code, entry] of Object.entries(valute)) {
        if (code === 'USD' || code === 'RUB' || !ISO_CURRENCY_PATTERN.test(code)) {
          continue;
        }
        if (
          !isPlainObject(entry) ||
          !isPositiveFiniteNumber(entry['Value']) ||
          !isPositiveFiniteNumber(entry['Nominal'])
        ) {
          continue;
        }
        const rubPerUnit = entry['Value'] / entry['Nominal'];
        const rateFromUsd = rubPerUsd / rubPerUnit;
        if (isPositiveFiniteNumber(rateFromUsd)) {
          rates[code] = rateFromUsd;
        }
      }

      return { provider: name, rates };
    },
  };
}
