import { type Job } from "bullmq";
import { getQueue, QUEUE_NAMES, type QueueName } from "./queues.js";
import { logger } from "../lib/logger.js";
import { queueJobsDeadLettered } from "./metrics.js";

export interface DeadLetterPayload {
  originalQueue: string;
  originalJobId: string;
  originalJobName: string;
  data: unknown;
  failedReason: string;
  attemptsMade: number;
  timestamp: number;
}

export async function moveToDeadLetter(job: Job, error: Error): Promise<void> {
  const dlq = getQueue(QUEUE_NAMES.deadLetter);
  if (!dlq) {
    logger.error("Dead letter queue unavailable; job lost", error, {
      queue: job.queueName,
      jobId: job.id,
      jobName: job.name,
    });
    return;
  }

  const payload: DeadLetterPayload = {
    originalQueue: job.queueName,
    originalJobId: job.id ?? "unknown",
    originalJobName: job.name,
    data: job.data,
    failedReason: error.message,
    attemptsMade: job.attemptsMade,
    timestamp: Date.now(),
  };

  await dlq.add("dead-letter", payload, {
    jobId: `dlq-${job.queueName}-${job.id ?? Date.now()}`,
  });

  queueJobsDeadLettered.inc({ queue: job.queueName, job: job.name });

  logger.warn("Job moved to dead letter queue", {
    queue: job.queueName,
    jobId: job.id,
    jobName: job.name,
    attempts: job.attemptsMade,
    reason: error.message,
  });
}

export async function replayDeadLetterJob(dlJobId: string): Promise<boolean> {
  const dlq = getQueue(QUEUE_NAMES.deadLetter);
  if (!dlq) return false;

  const job = await dlq.getJob(dlJobId);
  if (!job) return false;

  const payload = job.data as DeadLetterPayload;
  const targetQueue = getQueue(payload.originalQueue as QueueName);
  if (!targetQueue) return false;

  await targetQueue.add(payload.originalJobName, payload.data);
  await job.remove();
  return true;
}

export async function listDeadLetterJobs(start = 0, end = 50): Promise<{ jobs: DeadLetterPayload[]; total: number }> {
  const dlq = getQueue(QUEUE_NAMES.deadLetter);
  if (!dlq) return { jobs: [], total: 0 };

  const [jobs, counts] = await Promise.all([
    dlq.getJobs(["completed", "waiting", "delayed", "failed"], start, end),
    dlq.getJobCounts(),
  ]);

  const total = Object.values(counts).reduce((s, n) => s + n, 0);
  return {
    jobs: jobs.map((j) => j.data as DeadLetterPayload),
    total,
  };
}

export async function discardDeadLetterJob(dlJobId: string): Promise<boolean> {
  const dlq = getQueue(QUEUE_NAMES.deadLetter);
  if (!dlq) return false;

  const job = await dlq.getJob(dlJobId);
  if (!job) return false;

  await job.remove();
  return true;
}
