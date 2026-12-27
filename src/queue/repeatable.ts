import { getQueue, QUEUE_NAMES } from "./queues.js";
import { queueEnabled } from "./connection.js";
import { logger } from "../lib/logger.js";

export async function registerRepeatableJobs(): Promise<void> {
  if (!queueEnabled()) return;

  const scheduler = getQueue(QUEUE_NAMES.scheduler);
  if (scheduler) {
    await scheduler.upsertJobScheduler(
      "scheduler-tick",
      { every: 30_000 },
      { name: "tick", data: { type: "tick" } },
    );
    logger.info("Registered repeatable: scheduler tick (30s)");
  }

  const maintenance = getQueue(QUEUE_NAMES.maintenance);
  if (maintenance) {
    await maintenance.upsertJobScheduler(
      "expired-drafts",
      { every: 60 * 60_000 },
      { name: "expired-drafts", data: { type: "expired-drafts" } },
    );
    logger.info("Registered repeatable: expired-drafts (1h)");

    await maintenance.upsertJobScheduler(
      "retention-purge",
      { pattern: "30 3 * * *" },
      { name: "retention-purge", data: { type: "retention-purge" } },
    );
    logger.info("Registered repeatable: retention-purge (03:30 daily)");

    await maintenance.upsertJobScheduler(
      "stale-sends",
      { every: 30 * 60_000 },
      { name: "stale-sends", data: { type: "stale-sends" } },
    );
    logger.info("Registered repeatable: stale-sends (30m)");
  }
}
