import { randomUUID } from "node:crypto";
import { getCacheRedis, cacheEnabled, cachePrefix } from "./redis.js";
import { logger } from "./logger.js";
import { cacheHits, cacheMisses } from "./metrics.js";

// ── Sentinel for null values (penetration guard) ─────────────────────────────
// When a DB query returns null (the row genuinely doesn't exist), we store this
// sentinel so a repeated lookup doesn't hammer Postgres every time.
const NULL_SENTINEL = "__CACHE_NULL__";
const NULL_TTL_SECONDS = 60;

// ── Stampede lock ────────────────────────────────────────────────────────────
const LOCK_TTL_MS = 10_000;
const LOCK_POLL_MS = 50;
const LOCK_MAX_WAIT_MS = 5_000;

// Lua: release lock only if we still own it (compare-and-delete).
const RELEASE_LUA = `if redis.call("get",KEYS[1])==ARGV[1] then return redis.call("del",KEYS[1]) else return 0 end`;

// ── Key helpers ──────────────────────────────────────────────────────────────

function pk(key: string): string {
  return `${cachePrefix()}:c:${key}`;
}

function modelFromKey(key: string): string {
  const first = key.indexOf(":");
  return first > 0 ? key.slice(0, first) : "unknown";
}

// ── Jitter TTL ───────────────────────────────────────────────────────────────
// base + uniform[180 s, 180 s + 20% of base] — minimum 3 min of jitter so a
// batch of keys set at the same moment fans out over at least 3 minutes.

export function jitterTtl(baseSec: number): number {
  const minJitter = 180;
  const maxJitter = minJitter + Math.ceil(baseSec * 0.2);
  return baseSec + minJitter + Math.floor(Math.random() * (maxJitter - minJitter + 1));
}

// ── Primitives ───────────────────────────────────────────────────────────────

export async function cacheGet<T>(key: string): Promise<T | null | undefined> {
  const redis = getCacheRedis();
  if (!redis) return undefined;
  try {
    const raw = await redis.get(pk(key));
    if (raw === null) return undefined;
    if (raw === NULL_SENTINEL) return null;
    return JSON.parse(raw) as T;
  } catch (err) {
    logger.warn("cache get failed", { key }, err);
    return undefined;
  }
}

export async function cacheSet(key: string, value: unknown, baseTtlSec: number): Promise<void> {
  const redis = getCacheRedis();
  if (!redis) return;
  try {
    if (value === null || value === undefined) {
      const ttl = NULL_TTL_SECONDS + Math.floor(Math.random() * 30);
      await redis.set(pk(key), NULL_SENTINEL, "EX", ttl);
    } else {
      await redis.set(pk(key), JSON.stringify(value), "EX", jitterTtl(baseTtlSec));
    }
  } catch (err) {
    logger.warn("cache set failed", { key }, err);
  }
}

export async function cacheDel(...keys: string[]): Promise<void> {
  const redis = getCacheRedis();
  if (!redis || keys.length === 0) return;
  try {
    await redis.del(...keys.map(pk));
  } catch (err) {
    logger.warn("cache del failed", { count: keys.length }, err);
  }
}

export async function cacheDelPattern(pattern: string): Promise<void> {
  const redis = getCacheRedis();
  if (!redis) return;
  try {
    const full = pk(pattern);
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", full, "COUNT", 200);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
  } catch (err) {
    logger.warn("cache pattern del failed", { pattern }, err);
  }
}

// ── Cache-aside with stampede lock + penetration guard ───────────────────────

export async function cacheQuery<T>(
  key: string,
  queryFn: () => Promise<T>,
  baseTtlSec: number,
): Promise<T> {
  if (!cacheEnabled()) return queryFn();

  const cached = await cacheGet<T>(key);
  if (cached !== undefined) {
    cacheHits.inc({ model: modelFromKey(key) });
    return cached as T;
  }
  cacheMisses.inc({ model: modelFromKey(key) });

  const redis = getCacheRedis();
  if (!redis) return queryFn();

  const lockKey = pk(`${key}:lock`);
  const lockVal = randomUUID();

  let acquired = false;
  try {
    acquired = (await redis.set(lockKey, lockVal, "PX", LOCK_TTL_MS, "NX")) === "OK";
  } catch {
    return queryFn();
  }

  if (acquired) {
    try {
      const result = await queryFn();
      await cacheSet(key, result, baseTtlSec);
      return result;
    } finally {
      try {
        await redis.eval(RELEASE_LUA, 1, lockKey, lockVal);
      } catch { /* best effort */ }
    }
  }

  // Loser: wait for the winner to populate the cache.
  const deadline = Date.now() + LOCK_MAX_WAIT_MS;
  while (Date.now() < deadline) {
    await new Promise<void>((r) => setTimeout(r, LOCK_POLL_MS));
    const result = await cacheGet<T>(key);
    if (result !== undefined) {
      cacheHits.inc({ model: modelFromKey(key) });
      return result as T;
    }
  }
  return queryFn();
}
