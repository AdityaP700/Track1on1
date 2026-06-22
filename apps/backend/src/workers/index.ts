import 'dotenv/config';
import { prisma } from 'track1on1-db';
import config from '../config.js';

/**
 * Standalone worker process.
 *
 * Importing `../queues.js` instantiates every BullMQ Worker as a side effect, so
 * this entry only needs to: pull in that module, register the recurring jobs,
 * keep the process alive, and shut the workers down cleanly on a signal.
 *
 * Deploy options:
 *   - Combined: run `npm start` (the API process already runs these workers
 *     in-process — fine for a single-node launch).
 *   - Scaled out: run the API with this worker process alongside it. BullMQ
 *     distributes jobs across all connected workers, so multiple consumers are
 *     safe and additive.
 */
import { closeWorkers, scheduleRetentionSweep, scheduleZernioAnalyticsSync } from '../queues.js';

let shuttingDown = false;

async function shutdown(signal: string) {
  if (shuttingDown) return;
  shuttingDown = true;
  console.log(`\n🛑 Worker received ${signal}, shutting down...`);
  try {
    await closeWorkers();
    await prisma.$disconnect();
  } catch (error) {
    console.error('Error during worker shutdown:', error);
  } finally {
    process.exit(0);
  }
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('unhandledRejection', (reason) => {
  console.error('⚠ Worker unhandledRejection:', reason);
});

async function start() {
  console.log(`✓ Track 1ON1 worker starting (env: ${config.NODE_ENV})`);

  try {
    await scheduleRetentionSweep();
    console.log('✓ Data-retention sweep scheduled');
  } catch (error) {
    console.error('⚠ Failed to schedule retention sweep:', error);
  }

  try {
    if (await scheduleZernioAnalyticsSync()) {
      console.log('✓ Social analytics sync scheduled');
    }
  } catch (error) {
    console.error('⚠ Failed to schedule social analytics sync:', error);
  }

  console.log('✓ Workers online — processing events, DMs, attribution, scoring, buyer-detection, comment-sync, retention, social analytics');

  // Heartbeat so orchestrators see a live process in the logs.
  setInterval(() => {
    console.log(`· worker heartbeat ${new Date().toISOString()}`);
  }, 60_000);
}

start().catch((error) => {
  console.error('❌ Worker failed to start:', error);
  process.exit(1);
});
