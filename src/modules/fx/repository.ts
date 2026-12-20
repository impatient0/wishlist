import type Database from 'better-sqlite3';

export interface FxRate {
  currency: string;
  rateFromUsd: number;
  updatedAt: string;
}

export interface FxMetadata {
  provider: string;
  fetchedAt: string;
  baseCurrency: string;
}

export interface FxSnapshot {
  metadata: FxMetadata | null;
  rates: FxRate[];
}

interface FxRateRow {
  currency: string;
  rate_from_usd: number;
  updated_at: string;
}

interface FxMetadataRow {
  provider: string;
  fetched_at: string;
  base_currency: string;
}

function mapRateRow(row: FxRateRow): FxRate {
  return {
    currency: row.currency,
    rateFromUsd: row.rate_from_usd,
    updatedAt: row.updated_at,
  };
}

function mapMetadataRow(row: FxMetadataRow): FxMetadata {
  return {
    provider: row.provider,
    fetchedAt: row.fetched_at,
    baseCurrency: row.base_currency,
  };
}

// Parameterized SQL repository for fx_rates and fx_metadata (ADRs 0002 & 0003).
export class FxRepository {
  private readonly replaceSnapshotTx: Database.Transaction<
    (
      provider: string,
      fetchedAt: string,
      baseCurrency: string,
      entries: Array<[string, number]>,
    ) => number
  >;

  constructor(private readonly db: Database.Database) {
    this.replaceSnapshotTx = this.db.transaction(
      (
        provider: string,
        fetchedAt: string,
        baseCurrency: string,
        entries: Array<[string, number]>,
      ) => {
        // Replace full snapshot atomically so stale rates from prior providers cannot mix epochs.
        this.db.prepare(`DELETE FROM fx_rates`).run();
        const insertRate = this.db.prepare(
          `INSERT INTO fx_rates (currency, rate_from_usd, updated_at)
           VALUES (?, ?, ?)`,
        );
        for (const [currency, rateFromUsd] of entries) {
          insertRate.run(currency, rateFromUsd, fetchedAt);
        }
        this.db
          .prepare(
            `INSERT INTO fx_metadata (id, provider, fetched_at, base_currency)
             VALUES (1, ?, ?, ?)
             ON CONFLICT(id) DO UPDATE SET
               provider = excluded.provider,
               fetched_at = excluded.fetched_at,
               base_currency = excluded.base_currency`,
          )
          .run(provider, fetchedAt, baseCurrency);
        return entries.length;
      },
    );
  }

  replaceSnapshot(
    provider: string,
    fetchedAt: string,
    baseCurrency: string,
    rates: Record<string, number>,
  ): number {
    const entries = Object.entries(rates).sort(([a], [b]) => a.localeCompare(b));
    return this.replaceSnapshotTx.immediate(provider, fetchedAt, baseCurrency, entries);
  }

  getMetadata(): FxMetadata | null {
    const row = this.db
      .prepare(
        `SELECT provider, fetched_at, base_currency
         FROM fx_metadata
         WHERE id = 1`,
      )
      .get() as FxMetadataRow | undefined;

    return row !== undefined ? mapMetadataRow(row) : null;
  }

  getRate(currency: string): FxRate | null {
    const row = this.db
      .prepare(
        `SELECT currency, rate_from_usd, updated_at
         FROM fx_rates
         WHERE currency = ?`,
      )
      .get(currency) as FxRateRow | undefined;

    return row !== undefined ? mapRateRow(row) : null;
  }

  getSnapshot(): FxSnapshot {
    const metadata = this.getMetadata();
    const rows = this.db
      .prepare(
        `SELECT currency, rate_from_usd, updated_at
         FROM fx_rates
         ORDER BY currency ASC`,
      )
      .all() as FxRateRow[];

    return {
      metadata,
      rates: rows.map(mapRateRow),
    };
  }
}
