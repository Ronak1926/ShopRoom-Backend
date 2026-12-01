/**
 * utils/couponCode.ts — Welcome-coupon codes, their status and their expiry, as pure functions.
 *
 * A code is what a shopkeeper types in at the counter, so it uses the same unambiguous alphabet as invite
 * codes (no 0, O, I or 1) and is shown as two groups of four. It also comes from the operating system's
 * CSPRNG: a code is a bearer token for someone's discount, so it must not be guessable.
 */

import { randomInt } from "node:crypto";

const CHARS = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const CODE_LENGTH = 8;
const SHAPE = /^[A-HJ-NP-Z2-9]{8}$/;
const DAY_MS = 24 * 60 * 60 * 1000;
const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

export function generateCouponCode(): string {
  return Array.from({ length: CODE_LENGTH }, () => CHARS[randomInt(CHARS.length)]).join("");
}

/** The stored form of what a person typed (any case, spaces or a dash allowed), or null when it cannot be a code. */
export function normalizeCouponCode(input: string): string | null {
  const compact = input.toUpperCase().replace(/[\s-]/g, "");
  return SHAPE.test(compact) ? compact : null;
}

/** "K7M2-9QXP": how a code is shown to customers and printed for shopkeepers. */
export function formatCouponCode(code: string): string {
  return `${code.slice(0, 4)}-${code.slice(4)}`;
}

export type CouponStatus = "active" | "redeemed" | "expired";

export function couponStatus(coupon: { expiresAt: Date; redeemedAt: Date | null }, now = new Date()): CouponStatus {
  if (coupon.redeemedAt) return "redeemed";
  return coupon.expiresAt.getTime() > now.getTime() ? "active" : "expired";
}

/**
 * When a coupon issued now stops working: the end of the calendar day, in India, `validDays` days from today.
 * "Valid for 14 days" means through the 14th day, not until the same clock time (a coupon that quietly lapses
 * at 3:41 pm would only start arguments at the counter).
 */
export function couponExpiry(validDays: number, now = new Date()): Date {
  const ist = new Date(now.getTime() + IST_OFFSET_MS + validDays * DAY_MS);
  const endOfDayIst = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), ist.getUTCDate(), 23, 59, 59, 999);
  return new Date(endOfDayIst - IST_OFFSET_MS);
}
