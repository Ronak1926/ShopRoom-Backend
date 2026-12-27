import { Counter, Gauge, Histogram } from "../lib/metrics.js";

export const queueJobsProcessed = new Counter(
  "queue_jobs_processed_total",
  "Total jobs processed by queue and outcome",
);

export const queueJobsDeadLettered = new Counter(
  "queue_jobs_dead_lettered_total",
  "Jobs moved to dead letter queue",
);

export const queueJobDuration = new Histogram(
  "queue_job_duration_seconds",
  "Job processing duration in seconds",
  [0.05, 0.1, 0.5, 1, 5, 10, 30, 60],
);

export const queueJobsWaiting = new Gauge(
  "queue_jobs_waiting",
  "Jobs waiting to be processed",
);

export const queueJobsActive = new Gauge(
  "queue_jobs_active",
  "Jobs currently being processed",
);

export const queueJobsFailed = new Gauge(
  "queue_jobs_failed",
  "Jobs in failed state",
);
