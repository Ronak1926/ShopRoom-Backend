import { getQueue, QUEUE_NAMES, type QueueName } from "./queues.js";
import { queueEnabled } from "./connection.js";
import { logger } from "../lib/logger.js";

export type SchedulerJobData = { type: "tick" };
export type NotificationJobData = {
  type: "run-schedule";
  scheduleId: string;
  occurrence: string;
};
export type MaintenanceJobData =
  | { type: "expired-drafts" }
  | { type: "retention-purge" }
  | { type: "stale-sends" };
export type EmailJobData = {
  type: "payment-receipt";
  paymentId: string;
  shopkeeperId: string;
};

function enqueue(queueName: QueueName, jobName: string, data: unknown, opts?: { jobId?: string; delay?: number; priority?: number }): boolean {
  if (!queueEnabled()) return false;
  const queue = getQueue(queueName);
  if (!queue) return false;

  queue.add(jobName, data, {
    jobId: opts?.jobId,
    delay: opts?.delay,
    priority: opts?.priority,
  }).catch((err) => {
    logger.warn("Failed to enqueue job", { queue: queueName, job: jobName }, err);
  });

  return true;
}

export function enqueueSchedulerTick(): boolean {
  return enqueue(QUEUE_NAMES.scheduler, "tick", { type: "tick" } satisfies SchedulerJobData, {
    jobId: "scheduler-tick",
  });
}

export function enqueueRunSchedule(scheduleId: string, occurrence: Date): boolean {
  const data: NotificationJobData = {
    type: "run-schedule",
    scheduleId,
    occurrence: occurrence.toISOString(),
  };
  return enqueue(QUEUE_NAMES.notifications, "run-schedule", data, {
    jobId: `run-${scheduleId}-${occurrence.getTime()}`,
  });
}

export function enqueueExpiredDrafts(): boolean {
  return enqueue(QUEUE_NAMES.maintenance, "expired-drafts", { type: "expired-drafts" } satisfies MaintenanceJobData, {
    jobId: "expired-drafts",
  });
}

export function enqueueRetentionPurge(): boolean {
  return enqueue(QUEUE_NAMES.maintenance, "retention-purge", { type: "retention-purge" } satisfies MaintenanceJobData, {
    jobId: "retention-purge",
  });
}

export function enqueueStaleSends(): boolean {
  return enqueue(QUEUE_NAMES.maintenance, "stale-sends", { type: "stale-sends" } satisfies MaintenanceJobData, {
    jobId: "stale-sends",
  });
}

export function enqueuePaymentReceipt(paymentId: string, shopkeeperId: string): boolean {
  const data: EmailJobData = {
    type: "payment-receipt",
    paymentId,
    shopkeeperId,
  };
  return enqueue(QUEUE_NAMES.email, "payment-receipt", data, {
    jobId: `receipt-${paymentId}`,
    priority: 2,
  });
}
