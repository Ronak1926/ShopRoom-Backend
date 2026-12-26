import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { Redis } from "ioredis";
import { jitterTtl, cacheGet, cacheSet, cacheDel, cacheQuery, cacheDelPattern } from "./cache.js";
import { getCacheRedis, closeCacheConnection, resetCacheConfig } from "./redis.js";

const TEST_REDIS_URL = process.env.TEST_REDIS_URL || process.env.CACHE_REDIS_URL;

const skip = !TEST_REDIS_URL;
const testPrefix = `test-${Date.now()}`;

describe("cache", { skip: skip ? "no TEST_REDIS_URL or CACHE_REDIS_URL" : false }, () => {
  let redis: Redis;

  before(() => {
    process.env.CACHE_REDIS_URL = TEST_REDIS_URL;
    process.env.CACHE_KEY_PREFIX = testPrefix;
    resetCacheConfig();
    redis = getCacheRedis()!;
    assert.ok(redis, "Redis connection should exist");
  });

  after(async () => {
    let cursor = "0";
    do {
      const [next, keys] = await redis.scan(cursor, "MATCH", `${testPrefix}:*`, "COUNT", 500);
      cursor = next;
      if (keys.length > 0) await redis.del(...keys);
    } while (cursor !== "0");
    await closeCacheConnection();
    resetCacheConfig();
    delete process.env.CACHE_REDIS_URL;
    delete process.env.CACHE_KEY_PREFIX;
  });

  describe("jitterTtl", () => {
    it("adds at least 180 seconds of jitter", () => {
      for (let i = 0; i < 100; i++) {
        const result = jitterTtl(300);
        assert.ok(result >= 300 + 180, `${result} should be >= 480`);
        assert.ok(result <= 300 + 180 + Math.ceil(300 * 0.2) + 1, `${result} should not exceed upper bound`);
      }
    });

    it("produces varied values", () => {
      const values = new Set(Array.from({ length: 50 }, () => jitterTtl(300)));
      assert.ok(values.size > 1, "jitter should produce varied TTLs");
    });
  });

  describe("get/set/del", () => {
    it("returns undefined on cache miss", async () => {
      const result = await cacheGet("nonexistent-key");
      assert.strictEqual(result, undefined);
    });

    it("stores and retrieves an object", async () => {
      await cacheSet("test:obj", { name: "shop", count: 42 }, 60);
      const result = await cacheGet<{ name: string; count: number }>("test:obj");
      assert.deepStrictEqual(result, { name: "shop", count: 42 });
    });

    it("stores null as a penetration guard sentinel", async () => {
      await cacheSet("test:null", null, 60);
      const result = await cacheGet("test:null");
      assert.strictEqual(result, null);
    });

    it("deletes keys", async () => {
      await cacheSet("test:del1", "a", 60);
      await cacheSet("test:del2", "b", 60);
      await cacheDel("test:del1", "test:del2");
      assert.strictEqual(await cacheGet("test:del1"), undefined);
      assert.strictEqual(await cacheGet("test:del2"), undefined);
    });

    it("deletes by pattern", async () => {
      await cacheSet("test:pattern:1", "a", 60);
      await cacheSet("test:pattern:2", "b", 60);
      await cacheDelPattern("test:pattern:*");
      assert.strictEqual(await cacheGet("test:pattern:1"), undefined);
      assert.strictEqual(await cacheGet("test:pattern:2"), undefined);
    });
  });

  describe("cacheQuery", () => {
    it("calls queryFn on miss and caches the result", async () => {
      let called = 0;
      const result = await cacheQuery(
        "test:query:miss",
        async () => { called++; return { id: "abc" }; },
        60,
      );
      assert.deepStrictEqual(result, { id: "abc" });
      assert.strictEqual(called, 1);

      const cached = await cacheQuery(
        "test:query:miss",
        async () => { called++; return { id: "xyz" }; },
        60,
      );
      assert.deepStrictEqual(cached, { id: "abc" });
      assert.strictEqual(called, 1);
    });

    it("caches null for penetration protection", async () => {
      let called = 0;
      const result = await cacheQuery(
        "test:query:null",
        async () => { called++; return null; },
        60,
      );
      assert.strictEqual(result, null);
      assert.strictEqual(called, 1);

      const cached = await cacheQuery(
        "test:query:null",
        async () => { called++; return null; },
        60,
      );
      assert.strictEqual(cached, null);
      assert.strictEqual(called, 1);
    });

    it("stampede: only one caller queries the DB", async () => {
      let callCount = 0;
      const queryFn = async () => {
        callCount++;
        await new Promise<void>((r) => setTimeout(r, 200));
        return { winner: true };
      };

      const results = await Promise.all([
        cacheQuery("test:stampede", queryFn, 60),
        cacheQuery("test:stampede", queryFn, 60),
        cacheQuery("test:stampede", queryFn, 60),
      ]);

      assert.strictEqual(callCount, 1, "only the winner should call queryFn");
      for (const r of results) {
        assert.deepStrictEqual(r, { winner: true });
      }
    });
  });
});
