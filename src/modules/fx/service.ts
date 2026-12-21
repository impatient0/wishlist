import type { Clock } from '../../lib/clock.js';
import { FxUnavailableError, ValidationError } from '../../lib/errors.js';
import { ISO_CURRENCY_PATTERN } from '../../lib/money.js';
import {
  FX_BASE_CURRENCY,
  type FxProvider,
  type FxProviderResult,
} from './providers.js';
import type { FxRepository } from './repository.js';

export interface PublicCurrenciesResponse {
  base: typeof FX_BASE_CURRENCY;
  updatedAt: string | null;
  currencies: string[];
  rates: Record<string, number>;
}

export interface AdminCurrenciesResponse {
  base: typeof FX_BASE_CURRENCY;
  provider: string | null;
  updatedAt: string | null;
  currencies: string[];
  rates: Record<string, number>;
}

export interface FxRefreshResult {
  provider: string;
  updatedAt: string;
  count: number;
}

export interface FxRefreshLogger {
  warn(obj: Record<string, unknown>, msg: string): void;
}

export interface FxServiceOptions {
  repository: FxRepository;
  providers: readonly FxProvider[];
  clock: Clock;
}

export function normalizeCurrencyCode(raw: string): string {
  const normalized = raw.trim().toUpperCase();
  if (!ISO_CURRENCY_PATTERN.test(normalized)) {
    throw new ValidationError(
      `Invalid currency code "${raw}": expected a 3-letter ISO 4217 code`,
    );
  }
  return normalized;
}

// Multi-currency FX cache, conversion, and refresh scheduler governed by ADR 0003.
export class FxService {
  private readonly repository: FxRepository;
  private readonly providers: readonly FxProvider[];
  private readonly clock: Clock;
  private inFlightRefresh: Promise<FxRefreshResult> | null = null;

  constructor(options: FxServiceOptions) {
    this.repository = options.repository;
    this.providers = options.providers;
    this.clock = options.clock;
  }

  private readSnapshotPayload() {
    const snapshot = this.repository.getSnapshot();
    const currencies: string[] = [];
    const rates: Record<string, number> = {};
    for (const row of snapshot.rates) {
      currencies.push(row.currency);
      rates[row.currency] = row.rateFromUsd;
    }
    return {
      metadata: snapshot.metadata,
      currencies,
      rates,
    };
  }

  getUpdatedAt(): string | null {
    return this.repository.getMetadata()?.fetchedAt ?? null;
  }

  getPublicCurrencies(): PublicCurrenciesResponse {
    const { metadata, currencies, rates } = this.readSnapshotPayload();
    return {
      base: FX_BASE_CURRENCY,
      updatedAt: metadata?.fetchedAt ?? null,
      currencies,
      rates,
    };
  }

  getAdminCurrencies(): AdminCurrenciesResponse {
    const { metadata, currencies, rates } = this.readSnapshotPayload();
    return {
      base: FX_BASE_CURRENCY,
      provider: metadata?.provider ?? null,
      updatedAt: metadata?.fetchedAt ?? null,
      currencies,
      rates,
    };
  }

  // ADR 0003: uniform x100 integer minor units, same-currency bypass without FX lookup.
  convertMinor(amountMinor: number, sourceCurrency: string, targetCurrency: string): number {
    if (!Number.isSafeInteger(amountMinor) || amountMinor < 0) {
      throw new ValidationError('Amount in minor units must be a non-negative integer');
    }

    const source = normalizeCurrencyCode(sourceCurrency);
    const target = normalizeCurrencyCode(targetCurrency);
    if (source === target) {
      return amountMinor;
    }

    const sourceRate = this.repository.getRate(source);
    if (sourceRate === null) {
      throw new FxUnavailableError(`Exchange rate unavailable for ${source}`);
    }

    const targetRate = this.repository.getRate(target);
    if (targetRate === null) {
      throw new FxUnavailableError(`Exchange rate unavailable for ${target}`);
    }

    return Math.round(amountMinor * (targetRate.rateFromUsd / sourceRate.rateFromUsd));
  }

  isStale(maxAgeMs: number): boolean {
    const metadata = this.repository.getMetadata();
    if (metadata === null) {
      return true;
    }
    const fetchedAtMs = Date.parse(metadata.fetchedAt);
    if (!Number.isFinite(fetchedAtMs)) {
      return true;
    }
    return this.clock().getTime() - fetchedAtMs >= maxAgeMs;
  }

  refresh(): Promise<FxRefreshResult> {
    if (this.inFlightRefresh !== null) {
      return this.inFlightRefresh;
    }
    const promise = this.performRefresh().finally(() => {
      this.inFlightRefresh = null;
    });
    this.inFlightRefresh = promise;
    return promise;
  }

  private async performRefresh(): Promise<FxRefreshResult> {
    let fetched: FxProviderResult | null = null;
    const errors: string[] = [];
    for (const provider of this.providers) {
      try {
        fetched = await provider.fetchRates();
        break;
      } catch (err) {
        const detail = err instanceof Error ? err.message : String(err);
        errors.push(`${provider.name}: ${detail}`);
      }
    }

    if (fetched === null) {
      // ADR 0003: preserve previously cached rates when all upstream providers fail.
      throw new FxUnavailableError(`All FX providers failed (${errors.join('; ')})`);
    }

    // Persist outside provider fallback try/catch so SQLite errors propagate as 500 INTERNAL_ERROR.
    const fetchedAt = this.clock().toISOString();
    const count = this.repository.replaceSnapshot(
      fetched.provider,
      fetchedAt,
      FX_BASE_CURRENCY,
      fetched.rates,
    );
    return {
      provider: fetched.provider,
      updatedAt: fetchedAt,
      count,
    };
  }

  // ADR 0003: non-blocking startup refresh when missing/stale and .unref() periodic timer.
  startPeriodicRefresh(intervalMs: number, logger: FxRefreshLogger): () => void {
    if (intervalMs <= 0) {
      return () => {};
    }

    const runBackgroundRefresh = async (): Promise<void> => {
      try {
        await this.refresh();
      } catch (err) {
        logger.warn({ err }, 'FX rate refresh failed; continuing with cached rates');
      }
    };

    if (this.isStale(intervalMs)) {
      void runBackgroundRefresh();
    }

    const timer = setInterval(() => {
      void runBackgroundRefresh();
    }, intervalMs);
    timer.unref();

    return () => {
      clearInterval(timer);
    };
  }
}
