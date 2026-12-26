import { cacheDel, cacheDelPattern } from "./cache.js";
import { logger } from "./logger.js";

// ── Key builders ─────────────────────────────────────────────────────────────
// Services pass these to cacheQuery(). The first segment doubles as the metric
// label (see modelFromKey in cache.ts), so keep it a bare model name.

export const CK = {
  shopByOwner: (ownerId: string) => `shop:owner:${ownerId}`,
  shopById: (id: string) => `shop:id:${id}`,
  shopProfile: (ownerId: string) => `shopProfile:${ownerId}`,
  shopkeeper: (id: string) => `shopkeeper:${id}`,
  customer: (id: string) => `customer:${id}`,
  roomByInvite: (code: string) => `room:invite:${code}`,
  roomById: (id: string) => `room:id:${id}`,
  categoriesAll: () => `categories:all`,
  templatesByCat: (catId: string) => `templates:cat:${catId}`,
  animationsAll: () => `animations:all`,
  notifPref: (skId: string) => `notifPref:${skId}`,
} as const;

// Base TTLs in seconds (jitter is added on top).
export const TTL = {
  SHORT: 120,
  MEDIUM: 300,
  LONG: 1800,
  REFERENCE: 3600,
} as const;

// ── Write → invalidation map ─────────────────────────────────────────────────
// Called by the Prisma extension after every successful write operation.
// Each model maps to a function that returns the cache keys to delete.
// For batch writes (updateMany, deleteMany) where specific IDs are unknown,
// pattern-based invalidation is used.

type Args = Record<string, unknown>;

function str(v: unknown): string | null {
  return typeof v === "string" && v.length > 0 ? v : null;
}

function where(args: Args): Args {
  return (args.where ?? {}) as Args;
}

type InvalidationFn = (op: string, args: Args, result: unknown) => { keys: string[]; patterns: string[] };

const RULES: Record<string, InvalidationFn> = {
  Shop: (op, args, result) => {
    const keys: string[] = [];
    const w = where(args);
    const r = result as Args | null;
    const ownerId = str(w.ownerId) ?? str(r?.ownerId);
    const id = str(w.id) ?? str(r?.id);
    if (ownerId) {
      keys.push(CK.shopByOwner(ownerId), CK.shopProfile(ownerId));
    }
    if (id) keys.push(CK.shopById(id));
    return { keys, patterns: op.includes("Many") ? ["shop:*", "shopProfile:*"] : [] };
  },

  Shopkeeper: (op, args, result) => {
    const keys: string[] = [];
    const w = where(args);
    const r = result as Args | null;
    const id = str(w.id) ?? str(r?.id);
    if (id) {
      keys.push(CK.shopkeeper(id), CK.shopProfile(id));
    }
    return { keys, patterns: op.includes("Many") ? ["shopkeeper:*", "shopProfile:*"] : [] };
  },

  Customer: (op, args, result) => {
    const keys: string[] = [];
    const w = where(args);
    const r = result as Args | null;
    const id = str(w.id) ?? str(r?.id);
    if (id) keys.push(CK.customer(id));
    return { keys, patterns: op.includes("Many") ? ["customer:*"] : [] };
  },

  Room: (op, args, result) => {
    const keys: string[] = [];
    const w = where(args);
    const r = result as Args | null;
    const inviteCode = str(w.inviteCode) ?? str(r?.inviteCode);
    const id = str(w.id) ?? str(r?.id);
    if (inviteCode) keys.push(CK.roomByInvite(inviteCode));
    if (id) keys.push(CK.roomById(id));
    return { keys, patterns: op.includes("Many") ? ["room:*"] : [] };
  },

  WelcomeOffer: (op, args) => {
    const w = where(args);
    const roomId = str(w.roomId) ?? str((args.create as Args | undefined)?.roomId);
    return {
      keys: roomId ? [CK.roomById(roomId)] : [],
      patterns: ["room:invite:*"],
    };
  },

  NotificationCategory: () => ({
    keys: [CK.categoriesAll()],
    patterns: [],
  }),

  NotificationTemplate: (op, args, result) => {
    const keys: string[] = [];
    const r = result as Args | null;
    const catId = str((args.data as Args)?.categoryId) ?? str(r?.categoryId);
    if (catId) keys.push(CK.templatesByCat(catId));
    return { keys, patterns: op.includes("Many") ? ["templates:*"] : [] };
  },

  NotificationAnimation: () => ({
    keys: [CK.animationsAll()],
    patterns: [],
  }),

  NotificationPreference: (op, args, result) => {
    const keys: string[] = [];
    const w = where(args);
    const r = result as Args | null;
    const skId = str(w.shopkeeperId) ?? str(r?.shopkeeperId);
    if (skId) keys.push(CK.notifPref(skId));
    return { keys, patterns: op.includes("Many") ? ["notifPref:*"] : [] };
  },
};

const WRITE_OPS = new Set([
  "create", "createMany", "createManyAndReturn",
  "update", "updateMany", "updateManyAndReturn",
  "delete", "deleteMany",
  "upsert",
]);

export function isWriteOperation(op: string): boolean {
  return WRITE_OPS.has(op);
}

export function invalidateForModel(model: string, op: string, args: unknown, result: unknown): void {
  const rule = RULES[model];
  if (!rule) return;

  const { keys, patterns } = rule(op, (args ?? {}) as Args, result);

  if (keys.length > 0) {
    cacheDel(...keys).catch((err) =>
      logger.warn("cache invalidation failed", { model, op }, err),
    );
  }
  for (const p of patterns) {
    cacheDelPattern(p).catch((err) =>
      logger.warn("cache pattern invalidation failed", { model, op, pattern: p }, err),
    );
  }
}
