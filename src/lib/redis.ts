import { Redis } from "ioredis";
import { cacheConfig, type CacheConfig } from "../config/env.js";
import { logger } from "./logger.js";

let connection: Redis | null = null;
let config: CacheConfig | null | undefined;
let lastErrorLogMs = 0;

function getConfig(): CacheConfig | null {
  if (config === undefined) config = cacheConfig();
  return config;
}

export function cacheEnabled(): boolean {
  return getConfig() !== null;
}

export function cachePrefix(): string {
  return getConfig()?.prefix ?? "cc";
}

export function getCacheRedis(): Redis | null {
  if (connection) return connection;
  const cfg = getConfig();
  if (!cfg) return null;

  connection = new Redis(cfg.url, {
    connectTimeout: 5_000,
    commandTimeout: 2_000,
    maxRetriesPerRequest: 1,
    retryStrategy(times: number) {
      if (times > 3) return null;
      return Math.min(times * 200, 2_000);
    },
    lazyConnect: false,
    enableOfflineQueue: true,
  });

  connection.on("error", (err: Error) => {
    const now = Date.now();
    if (now - lastErrorLogMs > 30_000) {
      logger.warn("Cache Redis error", undefined, err);
      lastErrorLogMs = now;
    }
  });

  connection.on("connect", () => {
    logger.info("Cache Redis connected");
  });

  return connection;
}

export async function pingCache(timeoutMs = 1500): Promise<boolean> {
  const redis = getCacheRedis();
  if (!redis) return false;
  try {
    const result = await Promise.race([
      redis.ping(),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new Error("ping timeout")), timeoutMs),
      ),
    ]);
    return result === "PONG";
  } catch {
    return false;
  }
}

export async function closeCacheConnection(): Promise<void> {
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

export function resetCacheConfig(): void {
  config = undefined;
  connection = null;
}
