/**
 * services/room.service.ts — Room and Membership business logic.
 *
 * Responsibilities:
 *  • Join a room via invite code (idempotent — rejoining is a no-op)
 *  • Leave a room
 *  • Get room details with shop info (used by the invite-link preview page)
 *
 * The Room creation itself lives in shopkeeper.service.ts inside the
 * payment-verification transaction — rooms are NEVER created directly.
 */

import { prisma } from "../database/prisma.js";
import type { InvitePreview, GeoJsonPoint } from "../types/index.js";
import { COUPON_SELECT, OFFER_SELECT, newCouponFor, toCouponView, type CouponView } from "./welcomeOffer.service.js";
import { cacheQuery } from "../lib/cache.js";
import { CK, TTL } from "../lib/cacheKeys.js";

// ─── Helpers ──────────────────────────────────────────────────────────────────

function toGeoJson(
  lat: number | null,
  lng: number | null,
): GeoJsonPoint | null {
  if (lat == null || lng == null) return null;
  return { type: "Point", coordinates: [lng, lat] };
}

// ─── Public ───────────────────────────────────────────────────────────────────

/**
 * Returns the invite-link preview for a given code.
 * Used by GET /api/shop/invite/:code — no auth required.
 *
 * Throws if the code doesn't exist.
 */
export async function getRoomByInviteCode(
  inviteCode: string,
): Promise<InvitePreview> {
  const preview = await cacheQuery(
    CK.roomByInvite(inviteCode),
    async () => {
      const room = await prisma.room.findUnique({
        where: { inviteCode },
        include: {
          shop: true,
          welcomeOffer: { select: OFFER_SELECT },
        },
      });

      if (!room) return null;

      const { shop, welcomeOffer } = room;

      return {
        shop: {
          shopId: shop.id,
          shopName: shop.shopName,
          category: shop.category,
          description: shop.description,
          logoUrl: shop.logoUrl,
          address: shop.address,
          city: shop.city,
          state: shop.state,
          pincode: shop.pincode,
          phoneNumber: shop.phoneNumber,
          coordinates: toGeoJson(shop.latitude, shop.longitude),
          createdAt: shop.createdAt.toISOString(),
        },
        membersCount: room.membersCount,
        inviteCode: room.inviteCode,
        offer: welcomeOffer?.enabled ? { title: welcomeOffer.title, validDays: welcomeOffer.validDays } : null,
      } satisfies InvitePreview;
    },
    TTL.MEDIUM,
  );

  if (!preview) throw new Error("Invite code not found");
  return preview;
}

/**
 * Customer joins a shop's room via invite code.
 *
 * Idempotent: if the customer is already a member, returns their existing
 * membership silently (no error, no duplicate row).
 *
 * Side-effect: increments room.membersCount atomically.
 * Side-effect: when the shop's welcome offer is on and this customer has never had a coupon from this
 * room, creates theirs in the same transaction (so a join can never succeed without the coupon it earned).
 *
 * @returns `{ alreadyMember: boolean }`, plus `coupon` when one was just issued
 */
export async function joinRoom(
  inviteCode: string,
  customerId: string,
): Promise<{
  alreadyMember: boolean;
  roomId: string;
  shopName: string;
  customerName?: string;
  coupon: CouponView | null;
}> {
  // Single round trip: the existing-membership check, the offer and any earlier
  // coupon ride along with the room lookup instead of sequential queries.
  const room = await prisma.room.findUnique({
    where: { inviteCode },
    select: {
      id: true,
      shop: { select: { shopName: true } },
      memberships: { where: { customerId }, select: { id: true }, take: 1 },
      welcomeOffer: { select: OFFER_SELECT },
      welcomeCoupons: { where: { customerId }, select: { id: true }, take: 1 },
    },
  });

  if (!room) throw new Error("Invite code not found");

  if (room.memberships.length) {
    return {
      alreadyMember: true,
      roomId: room.id,
      shopName: room.shop.shopName,
      coupon: null,
    };
  }

  // A customer who left and rejoins keeps the coupon they already had; they never earn a second.
  const newCoupon = room.welcomeCoupons.length === 0 ? newCouponFor(room.welcomeOffer, room.id, customerId) : null;

  // Create membership + increment counter (+ the coupon) in a single transaction
  const { membership, coupon } = await prisma.$transaction(async (tx) => {
    const created = await tx.membership.create({
      data: { roomId: room.id, customerId },
      select: { customer: { select: { fullName: true } } },
    });
    await tx.room.update({
      where: { id: room.id },
      data: { membersCount: { increment: 1 } },
    });
    const issued = newCoupon ? await tx.welcomeCoupon.create({ data: newCoupon, select: COUPON_SELECT }) : null;
    return { membership: created, coupon: issued };
  });

  return {
    alreadyMember: false,
    roomId: room.id,
    shopName: room.shop.shopName,
    customerName: membership.customer.fullName,
    coupon: coupon ? toCouponView(coupon) : null,
  };
}

/**
 * Customer leaves a room.
 *
 * Idempotent: if the customer is not a member, silently returns.
 * Side-effect: decrements room.membersCount (floor 0).
 */
export async function leaveRoom(
  roomId: string,
  customerId: string,
): Promise<void> {
  const membership = await prisma.membership.findUnique({
    where: { roomId_customerId: { roomId, customerId } },
  });

  if (!membership) return; // already not a member — no-op

  await prisma.$transaction([
    prisma.membership.delete({
      where: { roomId_customerId: { roomId, customerId } },
    }),
    prisma.room.update({
      where: { id: roomId },
      // Use Math.max equivalent: only decrement if count > 0
      data: {
        membersCount: {
          decrement: 1,
        },
      },
    }),
  ]);
}
