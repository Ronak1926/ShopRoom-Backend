import { Queue, type JobsOptions } from "bullmq";
import { getQueueRedis } from "./connection.js";

export const QUEUE_NAMES = {
  scheduler: "scheduler",
  notifications: "notifications",
  maintenance: "maintenance",
  email: "email",
  deadLetter: "dead-letter",
} as const;

export type QueueName = (typeof QUEUE_NAMES)[keyof typeof QUEUE_NAMES];

const DEFAULT_JOB_OPTIONS: Record<QueueName, JobsOptions> = {
  [QUEUE_NAMES.scheduler]: {
    attempts: 3,
    backoff: { type: "custom" },
    removeOnComplete: { count: 200 },
    removeOnFail: false,
  },
  [QUEUE_NAMES.notifications]: {
    attempts: 5,
    backoff: { type: "custom" },
    removeOnComplete: { count: 500 },
    removeOnFail: false,
  },
  [QUEUE_NAMES.maintenance]: {
    attempts: 3,
    backoff: { type: "custom" },
    removeOnComplete: { count: 50 },
    removeOnFail: false,
  },
  [QUEUE_NAMES.email]: {
    attempts: 5,
    backoff: { type: "custom" },
    removeOnComplete: { count: 1000 },
    removeOnFail: false,
  },
  [QUEUE_NAMES.deadLetter]: {
    attempts: 1,
    removeOnComplete: false,
    removeOnFail: false,
  },
};

const queues = new Map<QueueName, Queue>();

export function getQueue(name: QueueName): Queue | null {
  if (queues.has(name)) return queues.get(name)!;
  const redis = getQueueRedis();
  if (!redis) return null;

  const queue = new Queue(name, {
    connection: redis.duplicate(),
    defaultJobOptions: DEFAULT_JOB_OPTIONS[name],
  });

  queues.set(name, queue);
  return queue;
}

export async function closeAllQueues(): Promise<void> {
  const promises = Array.from(queues.values()).map((q) =>
    q.close().catch(() => {}),
  );
  await Promise.all(promises);
  queues.clear();
}
