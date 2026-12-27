import { Redis } from "ioredis";
import { logger } from "../lib/logger.js";

let connection: Redis | null = null;

export function queueRedisUrl(): string | null {
  const url = (process.env.QUEUE_REDIS_URL || process.env.REDIS_URL || "").trim();
  if (!url || !/^rediss?:\/\//.test(url)) return null;
  return url;
}

export function queueEnabled(): boolean {
  return queueRedisUrl() !== null;
}

export function getQueueRedis(): Redis | null {
  if (connection) return connection;
  const url = queueRedisUrl();
  if (!url) return null;

  connection = new Redis(url, {
    maxRetriesPerRequest: null,
    enableReadyCheck: false,
    connectTimeout: 5_000,
    retryStrategy(times: number) {
      return Math.min(times * 500, 30_000);
    },
  });

  connection.on("error", (err: Error) => {
    logger.warn("Queue Redis error", undefined, err);
  });

  connection.on("connect", () => {
    logger.info("Queue Redis connected");
  });

  return connection;
}

export async function closeQueueConnection(): Promise<void> {
  if (!connection) return;
  const c = connection;
  connection = null;
  try {
    await Promise.race([
      c.quit(),
      new Promise<void>((resolve) => setTimeout(resolve, 3_000)),
    ]);
  } catch {
    c.disconnect();
  }
}
