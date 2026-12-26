/**
 * controllers/shop.controller.ts — HTTP handlers for shop + room endpoints.
 *
 * All handlers follow the pattern: validate → service call → respond.
 * Business logic lives exclusively in the service layer.
 */

import type { Request, Response } from "express";
import z from "zod";
import { prisma } from "../database/prisma.js";
import {
  getRoomByInviteCode,
  joinRoom,
  leaveRoom,
} from "../services/room.service.js";
import { getIO, removeViewerFromRoom } from "../realtime/socket.js";
import { imageDataUriSchema } from "../schemas/imageUpload.schema.js";
import { listShopMembers } from "../services/shopMembers.service.js";
import { buildInviteLink } from "../utils/inviteCode.js";
import { uploadImageToCloudinary } from "../lib/cloudinary.js";
import { parseBody } from "../utils/validate.js";
import type { GeoJsonPoint } from "../types/index.js";
import { logger } from "../lib/logger.js";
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

// ─── GET /api/shop/dashboard ──────────────────────────────────────────────────
// Returns all real-time dashboard data for the authenticated shopkeeper.
// Auth: requireShopkeeperAuth

export async function getShopDashboard(
  req: Request,
  res: Response,
): Promise<void> {
  const shopkeeperId = req.shopkeeperId!;

  // Single query: shop + room + last 5 memberships for recent activity
  const shop = await prisma.shop.findUnique({
    where: { ownerId: shopkeeperId },
    select: {
      id: true,
      shopName: true,
      category: true,
      logoUrl: true,
      createdAt: true,
      room: {
        select: {
          id: true,
          inviteCode: true,
          membersCount: true,
          createdAt: true,
          memberships: {
            orderBy: { joinedAt: "desc" },
            take: 5,
            select: {
              id: true,
              joinedAt: true,
              customer: {
                select: { id: true, fullName: true },
              },
            },
          },
        },
      },
    },
  });

  if (!shop) {
    res.status(404).json({ message: "Shop not found" });
    return;
  }

  const room = shop.room;

  const recentJoins = room
    ? room.memberships.map((m) => ({
        id: m.id,
        customerName: m.customer.fullName,
        joinedAt: m.joinedAt.toISOString(),
      }))
    : [];

  res.json({
    shop: {
      shopName: shop.shopName,
      category: shop.category,
      logoUrl: shop.logoUrl ?? null,
      createdAt: shop.createdAt.toISOString(),
    },
    room: room
      ? {
          roomId: room.id,
          inviteCode: room.inviteCode,
          inviteLink: buildInviteLink(room.inviteCode),
          membersCount: room.membersCount,
          createdAt: room.createdAt.toISOString(),
        }
      : null,
    recentJoins,
  });
}

// ─── GET /api/shop/members ────────────────────────────────────────────────────
// Returns a paginated list of room members for the authenticated shopkeeper.
// Query params: page (0-based, default 0), limit (default 10, max 100)
// Auth: requireShopkeeperAuth

const membersQuerySchema = z.object({
  page: z.coerce.number().int().min(0).max(100_000).default(0),
  limit: z.coerce.number().int().min(1).max(100).default(10),
  q: z.string().trim().max(100).optional(),
  notifications: z.enum(["on", "off"]).optional(),
});

export async function getShopMembers(
  req: Request,
  res: Response,
): Promise<void> {
  const parsed = membersQuerySchema.safeParse(req.query);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid input" });
    return;
  }
  try {
    res.set("Cache-Control", "private, no-cache");
    res.json(await listShopMembers(req.shopkeeperId!, { ...parsed.data, q: parsed.data.q || undefined }));
  } catch (err) {
    logger.error("List members", err);
    res.status(500).json({ message: "Failed to load members" });
  }
}

// ─── GET /api/shop/me ─────────────────────────────────────────────────────────
// Returns the authenticated shopkeeper's shop + room details.
// Auth: requireShopkeeperAuth (sets req.shopkeeperId)

export async function getMyShop(req: Request, res: Response): Promise<void> {
  const shopkeeperId = req.shopkeeperId!;

  const shop = await cacheQuery(
    CK.shopByOwner(shopkeeperId),
    () =>
      prisma.shop.findUnique({
        where: { ownerId: shopkeeperId },
        include: {
          room: {
            select: {
              id: true,
              inviteCode: true,
              membersCount: true,
              coverUrl: true,
              createdAt: true,
            },
          },
        },
      }),
    TTL.MEDIUM,
  );

  if (!shop) {
    res.status(404).json({ message: "Shop not found" });
    return;
  }

  res.json({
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
    room: shop.room
      ? {
          roomId: shop.room.id,
          inviteCode: shop.room.inviteCode,
          inviteLink: buildInviteLink(shop.room.inviteCode),
          membersCount: shop.room.membersCount,
          coverUrl: shop.room.coverUrl ?? null,
          createdAt: shop.room.createdAt.toISOString(),
        }
      : null,
    createdAt: shop.createdAt.toISOString(),
  });
}

// ─── GET /api/shop/profile ──────────────────────────────────────────────────
// Returns full profile data for the authenticated shopkeeper:
// shopkeeper account fields + shop details + plan + room quick-stats.
// Auth: requireShopkeeperAuth

export async function getShopProfile(
  req: Request,
  res: Response,
): Promise<void> {
  const shopkeeperId = req.shopkeeperId!;

  const [shopkeeper, shop] = await Promise.all([
    cacheQuery(
      CK.shopkeeper(shopkeeperId),
      () =>
        prisma.shopkeeper.findUnique({
          where: { id: shopkeeperId },
          select: {
            id: true,
            email: true,
            ownerName: true,
            planType: true,
            planExpiresAt: true,
            createdAt: true,
          },
        }),
      TTL.MEDIUM,
    ),
    cacheQuery(
      CK.shopProfile(shopkeeperId),
      () =>
        prisma.shop.findUnique({
          where: { ownerId: shopkeeperId },
          select: {
            shopName: true,
            category: true,
            description: true,
            logoUrl: true,
            address: true,
            city: true,
            state: true,
            pincode: true,
            phoneNumber: true,
            latitude: true,
            longitude: true,
            createdAt: true,
            room: {
              select: {
                inviteCode: true,
                coverUrl: true,
                membersCount: true,
                createdAt: true,
              },
            },
          },
        }),
      TTL.MEDIUM,
    ),
  ]);

  if (!shopkeeper || !shop) {
    res.status(404).json({ message: "Shop not found" });
    return;
  }

  res.set("Cache-Control", "private, max-age=30");
  res.json({
    shopkeeper: {
      id: shopkeeper.id,
      email: shopkeeper.email,
      ownerName: shopkeeper.ownerName ?? null,
      createdAt: shopkeeper.createdAt.toISOString(),
    },
    shop: {
      shopName: shop.shopName,
      category: shop.category,
      description: shop.description ?? null,
      logoUrl: shop.logoUrl ?? null,
      address: shop.address,
      city: shop.city,
      state: shop.state,
      pincode: shop.pincode,
      phoneNumber: shop.phoneNumber,
      latitude: shop.latitude ?? null,
      longitude: shop.longitude ?? null,
      createdAt: shop.createdAt.toISOString(),
    },
    plan: {
      planType: shopkeeper.planType,
      planExpiresAt: shopkeeper.planExpiresAt.toISOString(),
    },
    room: shop.room
      ? {
          inviteCode: shop.room.inviteCode,
          coverUrl: shop.room.coverUrl ?? null,
          membersCount: shop.room.membersCount,
          createdAt: shop.room.createdAt.toISOString(),
        }
      : null,
  });
}

const updateShopProfileSchema = z.object({
  shopName: z.string().trim().min(2).max(120).optional(),
  category: z.string().trim().min(2).max(60).optional(),
  description: z.string().trim().max(1000).optional(),
  address: z.string().trim().min(2).max(200).optional(),
  city: z.string().trim().min(2).max(100).optional(),
  state: z.string().trim().min(2).max(100).optional(),
  pincode: z.string().trim().min(3).max(12).optional(),
  phoneNumber: z.string().trim().min(7).max(20).optional(),
  ownerName: z.string().trim().min(2).max(120).optional(),
});

type UpdateShopProfileDto = z.infer<typeof updateShopProfileSchema>;

// ─── PATCH /api/shop/profile ───────────────────────────────────────────────────
// Body: shop fields + ownerName, all optional. Auth: requireShopkeeperAuth.
// Shop and Shopkeeper live in separate tables — updated together in one
// transaction so a partial write never leaves them inconsistent.

export async function updateShopProfile(
  req: Request,
  res: Response,
): Promise<void> {
  const shopkeeperId = req.shopkeeperId!;
  const parsed = parseBody<UpdateShopProfileDto>(req, updateShopProfileSchema);
  if (!parsed.ok) {
    res.status(400).json({
      message: "Validation error",
      issues: parsed.error.issues.map((i) => ({ path: i.path, message: i.message })),
    });
    return;
  }

  const { ownerName, ...shopFields } = parsed.data;

  try {
    // An empty `data: {}` is a valid no-op update, so both calls can run
    // unconditionally in one transaction regardless of which fields were sent.
    const [shop, shopkeeper] = await prisma.$transaction([
      prisma.shop.update({ where: { ownerId: shopkeeperId }, data: shopFields }),
      prisma.shopkeeper.update({
        where: { id: shopkeeperId },
        data: ownerName !== undefined ? { ownerName } : {},
      }),
    ]);

    res.json({
      message: "Profile updated",
      shop: {
        shopName: shop.shopName,
        category: shop.category,
        description: shop.description ?? null,
        address: shop.address,
        city: shop.city,
        state: shop.state,
        pincode: shop.pincode,
        phoneNumber: shop.phoneNumber,
      },
      ownerName: shopkeeper.ownerName ?? null,
    });
  } catch (err: unknown) {
    const e = err as Error;
    logger.error("[shop] updateShopProfile", err);
    res.status(500).json({ message: "Failed to update profile" });
  }
}

// ─── GET /api/shop/invite/:code ───────────────────────────────────────────────
// Public — returns shop preview for the invite link page.

export async function getInvitePreview(
  req: Request,
  res: Response,
): Promise<void> {
  const { code } = req.params as { code: string };

  try {
    const preview = await getRoomByInviteCode(code.toUpperCase());
    res.json(preview);
  } catch (err: unknown) {
    const e = err as Error;
    if (e.message === "Invite code not found") {
      res.status(404).json({ message: "Invalid or expired invite link" });
      return;
    }
    logger.error("[shop] getInvitePreview", err);
    res.status(500).json({ message: "Something went wrong" });
  }
}

// ─── POST /api/shop/join/:code ────────────────────────────────────────────────
// Customer joins a shop's room via invite code.
// Auth: requireCustomerAuth (sets req.customerId)

export async function joinShopRoom(req: Request, res: Response): Promise<void> {
  const { code } = req.params as { code: string };
  const customerId = req.customerId!;

  try {
    const result = await joinRoom(code.toUpperCase(), customerId);

    if (!result.alreadyMember && result.customerName) {
      // Lets an already-open shopkeeper room view add the new member to its
      // list live, instead of only appearing after a manual page refresh.
      try {
        getIO().to(result.roomId).emit("member:joined", {
          roomId: result.roomId,
          customerId,
          customerName: result.customerName,
        });
      } catch {
        // Socket.IO server not initialized (e.g. in a test harness) — fine to skip.
      }
    }

    res.status(result.alreadyMember ? 200 : 201).json({
      message: result.alreadyMember
        ? `You are already a member of ${result.shopName}`
        : `Joined ${result.shopName} successfully`,
      roomId: result.roomId,
      alreadyMember: result.alreadyMember,
      // The coupon the customer just earned by joining, or null (offer off, already a member, or had one before).
      coupon: result.coupon,
    });
  } catch (err: unknown) {
    const e = err as Error;
    if (e.message === "Invite code not found") {
      res.status(404).json({ message: "Invalid or expired invite link" });
      return;
    }
    logger.error("[shop] joinShopRoom", err);
    res.status(500).json({ message: "Something went wrong" });
  }
}

// ─── DELETE /api/shop/room/:roomId/leave ─────────────────────────────────────
// Customer leaves a room.
// Auth: requireCustomerAuth (sets req.customerId)

export async function leaveShopRoom(
  req: Request,
  res: Response,
): Promise<void> {
  const { roomId } = req.params as { roomId: string };
  const customerId = req.customerId!;

  try {
    await leaveRoom(roomId, customerId);
    // Their open sockets must stop receiving the room's live traffic too.
    removeViewerFromRoom(customerId, roomId);
    res.json({ message: "Left the room" });
  } catch (err: unknown) {
    const e = err as Error;
    logger.error("[shop] leaveShopRoom", err);
    res.status(500).json({ message: "Something went wrong" });
  }
}

// ─── PATCH /api/shop/room/images ───────────────────────────────────────────────
// Shopkeeper updates their shop logo and/or room cover image.
// Both fields are optional; at least one must be supplied.
// Body: { logoBase64?: string; coverBase64?: string }
// Auth: requireShopkeeperAuth

const updateRoomImagesSchema = z
  .object({
    logoBase64: imageDataUriSchema.optional(),
    coverBase64: imageDataUriSchema.optional(),
  })
  .refine((v) => v.logoBase64 || v.coverBase64);

export async function updateRoomImages(
  req: Request,
  res: Response,
): Promise<void> {
  const shopkeeperId = req.shopkeeperId!;
  const parsed = parseBody(req, updateRoomImagesSchema);
  if (!parsed.ok) {
    res.status(400).json({ message: "Provide a JPEG, PNG or WebP logoBase64 and/or coverBase64" });
    return;
  }
  const { logoBase64, coverBase64 } = parsed.data;

  const shop = await prisma.shop.findUnique({
    where: { ownerId: shopkeeperId },
    include: { room: { select: { id: true } } },
  });

  if (!shop) {
    res.status(404).json({ message: "Shop not found" });
    return;
  }

  try {
    let logoUrl: string | undefined;
    let coverUrl: string | undefined;

    // Upload both in parallel if both provided
    const [resolvedLogo, resolvedCover] = await Promise.all([
      logoBase64
        ? uploadImageToCloudinary(logoBase64, "shoproom/logos")
        : Promise.resolve(undefined),
      coverBase64
        ? uploadImageToCloudinary(coverBase64, "shoproom/covers")
        : Promise.resolve(undefined),
    ]);

    logoUrl = resolvedLogo;
    coverUrl = resolvedCover;

    if (logoUrl) {
      await prisma.shop.update({
        where: { id: shop.id },
        data: { logoUrl },
      });
    }

    if (coverUrl && shop.room) {
      await prisma.room.update({
        where: { id: shop.room.id },
        data: { coverUrl },
      });
    }

    res.json({
      message: "Images updated successfully",
      logoUrl: logoUrl ?? null,
      coverUrl: coverUrl ?? null,
    });
  } catch (err: unknown) {
    const e = err as Error;
    logger.error("[shop] updateRoomImages", err);
    res.status(500).json({ message: "Failed to upload images" });
  }
}
