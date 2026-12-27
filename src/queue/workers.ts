import { Worker, type Job } from "bullmq";
import { getQueueRedis } from "./connection.js";
import { QUEUE_NAMES, type QueueName } from "./queues.js";
import { moveToDeadLetter } from "./deadLetter.js";
import { queueJobsProcessed, queueJobDuration } from "./metrics.js";
import { runDueSchedules, failStalePendingSends } from "../services/notificationScheduler.service.js";
import { cleanupExpiredDrafts } from "../services/shopkeeper.service.js";
import { purgeExpiredData } from "../services/dataRetention.service.js";
import { retryUnsentReceipts } from "../services/paymentReceipt.service.js";
import { retryPendingRefunds } from "../services/paymentSettlement.service.js";
import { withNewRequestId } from "../lib/requestContext.js";
import { logger } from "../lib/logger.js";
import type { SchedulerJobData, NotificationJobData, MaintenanceJobData, EmailJobData } from "./producers.js";
import { enqueueRunSchedule } from "./producers.js";

interface WorkerBinding {
  queue: QueueName;
  concurrency: number;
  limiter?: { max: number; duration: number };
  processor: (job: Job) => Promise<void>;
}

const bindings: WorkerBinding[] = [
  {
    queue: QUEUE_NAMES.scheduler,
    concurrency: 1,
    async processor(job: Job) {
      const data = job.data as SchedulerJobData;
      if (data.type !== "tick") return;
      await withNewRequestId("job-tick", async () => {
        const stale = await failStalePendingSends();
        if (stale > 0) logger.warn("Failed stale pending sends", { count: stale });
        const claimed = await runDueSchedules();
        logger.info("Scheduler tick", { claimed });
      });
    },
  },
  {
    queue: QUEUE_NAMES.notifications,
    concurrency: 5,
    limiter: { max: 20, duration: 60_000 },
    async processor(job: Job) {
      const data = job.data as NotificationJobData;
      if (data.type !== "run-schedule") return;
      await withNewRequestId("job-schedule", async () => {
        const { runScheduleById } = await import("../services/notificationScheduler.service.js");
        await runScheduleById(data.scheduleId);
      });
    },
  },
  {
    queue: QUEUE_NAMES.maintenance,
    concurrency: 2,
    async processor(job: Job) {
      const data = job.data as MaintenanceJobData;
      await withNewRequestId(`job-${data.type}`, async () => {
        switch (data.type) {
          case "expired-drafts":
            await cleanupExpiredDrafts();
            break;
          case "retention-purge": {
            const result = await purgeExpiredData();
            const total = Object.values(result).reduce((s, n) => s + n, 0);
            if (total > 0) logger.info("Retention purge", { ...result });
            const refunded = await retryPendingRefunds();
            if (refunded > 0) logger.info("Pending refunds completed", { refunded });
            const sent = await retryUnsentReceipts();
            if (sent > 0) logger.info("Late receipts sent", { sent });
            break;
          }
          case "stale-sends": {
            const count = await failStalePendingSends();
            if (count > 0) logger.warn("Failed stale sends", { count });
            break;
          }
        }
      });
    },
  },
  {
    queue: QUEUE_NAMES.email,
    concurrency: 3,
    limiter: { max: 10, duration: 60_000 },
    async processor(job: Job) {
      const data = job.data as EmailJobData;
      if (data.type !== "payment-receipt") return;
      await withNewRequestId("job-email", async () => {
        const { sendReceiptForOrder } = await import("../services/paymentReceipt.service.js");
        await sendReceiptForOrder(data.paymentId);
      });
    },
  },
];

const activeWorkers: Worker[] = [];

export function startWorkers(): void {
  const redis = getQueueRedis();
  if (!redis) {
    logger.warn("Queue Redis not configured; workers not started");
    return;
  }

  for (const binding of bindings) {
    const worker = new Worker(
      binding.queue,
      async (job: Job) => {
        const start = Date.now();
        try {
          await binding.processor(job);
          queueJobsProcessed.inc({ queue: binding.queue, job: job.name, status: "completed" });
        } catch (err) {
          queueJobsProcessed.inc({ queue: binding.queue, job: job.name, status: "failed" });
          throw err;
        } finally {
          queueJobDuration.observe(
            (Date.now() - start) / 1000,
            { queue: binding.queue, job: job.name },
          );
        }
      },
      {
        connection: redis.duplicate(),
        concurrency: binding.concurrency,
        limiter: binding.limiter,
        settings: {
          backoffStrategy: (attemptsMade: number) => {
            const minMs = 30_000 * attemptsMade;
            const maxMs = 60_000 * attemptsMade;
            return minMs + Math.floor(Math.random() * (maxMs - minMs + 1));
          },
        },
      },
    );

    worker.on("failed", (job: Job | undefined, err: Error) => {
      if (!job) return;
      if (job.attemptsMade >= (job.opts?.attempts ?? 3)) {
        moveToDeadLetter(job, err).catch((dlErr) => {
          logger.error("Failed to move job to DLQ", dlErr, {
            queue: binding.queue,
            jobId: job.id,
          });
        });
      } else {
        logger.warn("Job failed, will retry", {
          queue: binding.queue,
          jobId: job.id,
          jobName: job.name,
          attempt: job.attemptsMade,
          error: err.message,
        });
      }
    });

    worker.on("error", (err: Error) => {
      logger.error("Worker error", err, { queue: binding.queue });
    });

    activeWorkers.push(worker);
    logger.info("Worker started", {
      queue: binding.queue,
      concurrency: binding.concurrency,
    });
  }
}

export async function closeAllWorkers(): Promise<void> {
  await Promise.all(
    activeWorkers.map((w) =>
      w.close().catch((err) => {
        logger.warn("Worker close error", undefined, err);
      }),
    ),
  );
  activeWorkers.length = 0;
}
