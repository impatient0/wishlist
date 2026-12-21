import path from 'node:path';
import { loadConfig } from './config.js';
import { openDatabase } from './db/database.js';
import { runMigrations } from './db/migrate.js';
import { systemClock } from './lib/clock.js';
import {
  backfillUploadImageAnalysis,
  backfillUploadImageDimensions,
} from './modules/items/service.js';
import { buildServer } from './server.js';

async function main(): Promise<void> {
  const config = loadConfig();
  const db = openDatabase(config.dbPath);

  try {
    runMigrations(db, { clock: systemClock });
    const app = await buildServer({ config, db, clock: systemClock });
    const uploadsDir = path.join(config.dataDir, 'uploads');
    // ADR 0003: idempotently backfill image_width/image_height and framing/background analysis for legacy local uploads after migrations.
    await backfillUploadImageDimensions({
      db,
      uploadsDir,
      logger: app.log,
    });
    await backfillUploadImageAnalysis({
      db,
      uploadsDir,
      clock: systemClock,
      logger: app.log,
    });

    let stopFxRefresh: () => void = () => {};
    let closing = false;
    const shutdown = async (signal: NodeJS.Signals): Promise<void> => {
      if (closing) {
        return;
      }
      closing = true;
      stopFxRefresh();
      app.log.info({ signal }, 'Shutting down gracefully');
      try {
        await app.close();
        db.close();
        process.exit(0);
      } catch (err) {
        app.log.error({ err }, 'Error during graceful shutdown');
        try {
          db.close();
        } catch {
          // Database may already be closed.
        }
        process.exit(1);
      }
    };

    process.once('SIGINT', () => {
      void shutdown('SIGINT');
    });
    process.once('SIGTERM', () => {
      void shutdown('SIGTERM');
    });

    await app.listen({ port: config.port, host: config.host });
    // ADR 0003: start non-blocking FX refresh/timer after binding; skipped when interval is 0.
    stopFxRefresh = app.fxService.startPeriodicRefresh(config.fxRefreshIntervalMs, app.log);
  } catch (err) {
    try {
      db.close();
    } catch {
      // Ignore close error on startup failure.
    }
    throw err;
  }
}

main().catch((err: unknown) => {
  console.error(err);
  process.exit(1);
});
