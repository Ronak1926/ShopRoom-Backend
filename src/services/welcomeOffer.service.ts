/**
 * services/welcomeOffer.service.ts — "Join and get a coupon".
 *
 * A shopkeeper switches on a welcome offer for their room (what the member gets, how long it lasts). While it
 * is on, every customer who joins receives one coupon with a code of their own. At the counter the shopkeeper
 * types the code in and marks it redeemed. A customer gets at most one coupon per room, ever: leaving and
 * rejoining does not earn another. A coupon keeps the wording and expiry it was issued with, so editing the
 * offer never changes what someone already holds.
 *
 * Everything a shopkeeper can do is scoped to the room they own, so one shop can never see or redeem another's.
 */

import type { Prisma } from "../generated/client.js";
import { prisma } from "../database/prisma.js";
import { couponExpiry, couponStatus, formatCouponCode, generateCouponCode, normalizeCouponCode, type CouponStatus } from "../utils/couponCode.js";

export interface WelcomeOfferSettings {
  enabled: boolean;
  title: string;
  terms: string | null;
  validDays: number;
}

/** What the shopkeeper sees before they have saved an offer. The title is a suggestion, not a promise. */
export const OFFER_DEFAULTS: WelcomeOfferSettings = { enabled: false, title: "10% off your first purchase", terms: null, validDays: 14 };

interface CouponRow {
  code: string;
  title: string;
  terms: string | null;
  expiresAt: Date;
  redeemedAt: Date | null;
}

export interface CouponView {
  /** Shown as "K7M2-9QXP". */
  code: string;
  title: string;
  terms: string | null;
  expiresAt: string;
  redeemedAt: string | null;
  status: CouponStatus;
}

export interface MyCouponView extends CouponView {
  roomId: string;
  shopName: string;
}

export interface ShopCouponView extends CouponView {
  customerName: string;
  issuedAt: string;
}

const COUPON_SELECT = { code: true, title: true, terms: true, expiresAt: true, redeemedAt: true } as const;

export function toCouponView(row: CouponRow, now = new Date()): CouponView {
  return {
    code: formatCouponCode(row.code),
    title: row.title,
    terms: row.terms,
    expiresAt: row.expiresAt.toISOString(),
    redeemedAt: row.redeemedAt?.toISOString() ?? null,
    status: couponStatus(row, now),
  };
}

/** The coupon to create when someone joins a room whose offer is on; null when it is off. Pure, so joining can create it in its own transaction. */
export function newCouponFor(
  offer: { enabled: boolean; title: string; terms: string | null; validDays: number } | null | undefined,
  roomId: string,
  customerId: string,
  now = new Date(),
): Prisma.WelcomeCouponUncheckedCreateInput | null {
  if (!offer?.enabled) return null;
  return { roomId, customerId, code: generateCouponCode(), title: offer.title, terms: offer.terms, expiresAt: couponExpiry(offer.validDays, now) };
}

export const OFFER_SELECT = { enabled: true, title: true, terms: true, validDays: true } as const;
export { COUPON_SELECT };

// ─── The shopkeeper's offer ───────────────────────────────────────────────────

async function ownRoom(shopkeeperId: string) {
  return prisma.room.findFirst({ where: { shop: { ownerId: shopkeeperId } }, select: { id: true, welcomeOffer: { select: OFFER_SELECT } } });
}

export interface OfferOverview {
  offer: WelcomeOfferSettings;
  stats: { issued: number; redeemed: number };
}

/** The shop's offer (or the defaults) and how many coupons have been issued and redeemed. Null when the shopkeeper has no room. */
export async function getWelcomeOffer(shopkeeperId: string): Promise<OfferOverview | null> {
  const room = await ownRoom(shopkeeperId);
  if (!room) return null;
  const [issued, redeemed] = await Promise.all([
    prisma.welcomeCoupon.count({ where: { roomId: room.id } }),
    prisma.welcomeCoupon.count({ where: { roomId: room.id, redeemedAt: { not: null } } }),
  ]);
  return { offer: room.welcomeOffer ?? OFFER_DEFAULTS, stats: { issued, redeemed } };
}

/** Saves the shop's offer. Coupons already issued are not touched. Null when the shopkeeper has no room. */
export async function saveWelcomeOffer(shopkeeperId: string, settings: WelcomeOfferSettings): Promise<WelcomeOfferSettings | null> {
  const room = await ownRoom(shopkeeperId);
  if (!room) return null;
  return prisma.welcomeOffer.upsert({
    where: { roomId: room.id },
    create: { roomId: room.id, ...settings },
    update: settings,
    select: OFFER_SELECT,
  });
}

// ─── The customer's coupons ───────────────────────────────────────────────────

/** Every coupon the customer has received, newest first. */
export async function listMyCoupons(customerId: string, now = new Date()): Promise<MyCouponView[]> {
  const rows = await prisma.welcomeCoupon.findMany({
    where: { customerId },
    orderBy: { createdAt: "desc" },
    take: 50,
    select: { ...COUPON_SELECT, roomId: true, room: { select: { shop: { select: { shopName: true } } } } },
  });
  return rows.map((row) => ({ ...toCouponView(row, now), roomId: row.roomId, shopName: row.room.shop.shopName }));
}

// ─── Redeeming at the counter ─────────────────────────────────────────────────

const SHOP_COUPON_SELECT = { id: true, ...COUPON_SELECT, createdAt: true, customer: { select: { fullName: true } } } as const;

async function findOwnedCoupon(shopkeeperId: string, rawCode: string) {
  const code = normalizeCouponCode(rawCode);
  if (!code) return null;
  return prisma.welcomeCoupon.findFirst({ where: { code, room: { shop: { ownerId: shopkeeperId } } }, select: SHOP_COUPON_SELECT });
}

type OwnedCoupon = NonNullable<Awaited<ReturnType<typeof findOwnedCoupon>>>;

function toShopView(row: OwnedCoupon, now: Date): ShopCouponView {
  return { ...toCouponView(row, now), customerName: row.customer.fullName, issuedAt: row.createdAt.toISOString() };
}

export type LookupResult = { status: "ok"; coupon: ShopCouponView } | { status: "not-found" };

/** A coupon at this shop, as it stands now, so the shopkeeper can check it before redeeming. */
export async function lookupCoupon(shopkeeperId: string, rawCode: string, now = new Date()): Promise<LookupResult> {
  const row = await findOwnedCoupon(shopkeeperId, rawCode);
  return row ? { status: "ok", coupon: toShopView(row, now) } : { status: "not-found" };
}

export type RedeemResult =
  | { status: "redeemed"; coupon: ShopCouponView }
  | { status: "already-redeemed"; coupon: ShopCouponView }
  | { status: "expired"; coupon: ShopCouponView }
  | { status: "not-found" };

/**
 * Marks a coupon used. The update itself only succeeds for a coupon that is still unredeemed and unexpired, so
 * two shopkeepers' staff pressing the button at once cannot both succeed: the loser is told what happened.
 */
export async function redeemCoupon(shopkeeperId: string, rawCode: string, now = new Date()): Promise<RedeemResult> {
  const row = await findOwnedCoupon(shopkeeperId, rawCode);
  if (!row) return { status: "not-found" };

  const before = couponStatus(row, now);
  if (before === "redeemed") return { status: "already-redeemed", coupon: toShopView(row, now) };
  if (before === "expired") return { status: "expired", coupon: toShopView(row, now) };

  const { count } = await prisma.welcomeCoupon.updateMany({ where: { id: row.id, redeemedAt: null, expiresAt: { gt: now } }, data: { redeemedAt: now } });
  if (count === 1) return { status: "redeemed", coupon: toShopView({ ...row, redeemedAt: now }, now) };

  // Lost a race (or it lapsed this instant): report what is true now.
  const fresh = await findOwnedCoupon(shopkeeperId, rawCode);
  if (!fresh) return { status: "not-found" };
  return { status: couponStatus(fresh, now) === "redeemed" ? "already-redeemed" : "expired", coupon: toShopView(fresh, now) };
}
