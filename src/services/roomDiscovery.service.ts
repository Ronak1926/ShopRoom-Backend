/**
 * services/roomDiscovery.service.ts — Room discovery, map pins and member lists.
 *
 * Filtering, ordering and paging happen in the database. These used to load
 * every room (or every shop, or every member) into memory per request and sort
 * there, which is fine for a demo and a latency and memory problem at scale.
 */

import { Prisma } from "../generated/client.js";
import { prisma } from "../database/prisma.js";
import { haversineKm } from "../utils/geo.js";

export const DISCOVER_MAX_LIMIT = 30;
export const MAP_PIN_LIMIT = 500;
export const ROOM_MEMBERS_DEFAULT_LIMIT = 200;
export const ROOM_MEMBERS_MAX_LIMIT = 500;

export interface Position {
  latitude: number;
  longitude: number;
}

/** The customer's position, only when they have allowed location use. */
async function consentedPosition(customerId: string): Promise<Position | null> {
  const customer = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { allowLocationAccess: true, latitude: true, longitude: true },
  });
  if (!customer?.allowLocationAccess || customer.latitude === null || customer.longitude === null) {
    return null;
  }
  return { latitude: customer.latitude, longitude: customer.longitude };
}

const roundKm = (km: number) => Math.round(km * 10) / 10;

const ACTIVE_WINDOW_MS = 24 * 3_600_000;

// ── Discover ──────────────────────────────────────────────────────────────────

export interface DiscoverQuery {
  category?: string;
  sort: "nearest" | "popular";
  page: number;
  limit: number;
}

/**
 * Everything a room card shows, in one read. "Joined" and "active today" come from the room's own relations
 * (at most one row each), so they are part of the same SQL statement rather than two more round trips.
 */
function roomCardSelectFor(customerId: string, activeSince: Date) {
  return {
    id: true,
    coverUrl: true,
    membersCount: true,
    inviteCode: true,
    shop: {
      select: { shopName: true, category: true, logoUrl: true, city: true, latitude: true, longitude: true },
    },
    memberships: { where: { customerId }, select: { id: true }, take: 1 },
    messages: { where: { createdAt: { gte: activeSince }, deletedForEveryone: false }, select: { id: true }, take: 1 },
    notificationSends: { where: { createdAt: { gte: activeSince }, status: "SENT" as const }, select: { id: true }, take: 1 },
  } satisfies Prisma.RoomSelect;
}

type RoomRow = Prisma.RoomGetPayload<{ select: ReturnType<typeof roomCardSelectFor> }>;

/**
 * SQL for the great-circle distance in km from the customer `c` to a shop row `s`. It is NULL when either has no
 * position or the customer has not allowed location use, so the ranking needs no separate look-up of the customer.
 */
const DISTANCE_SQL = Prisma.sql`CASE WHEN c."allowLocationAccess" AND c."latitude" IS NOT NULL AND c."longitude" IS NOT NULL
      AND s."latitude" IS NOT NULL AND s."longitude" IS NOT NULL THEN
    12742 * asin(sqrt(least(1,
      power(sin(radians(s."latitude" - c."latitude") / 2), 2) +
      cos(radians(c."latitude")) * cos(radians(s."latitude")) *
      power(sin(radians(s."longitude" - c."longitude") / 2), 2)))) ELSE NULL END`;

export async function discoverRooms(customerId: string, query: DiscoverQuery) {
  const categoryFilter =
    query.category && query.category !== "All"
      ? { shop: { category: { equals: query.category, mode: "insensitive" as const } } }
      : {};
  const offset = query.page * query.limit;
  const select = roomCardSelectFor(customerId, new Date(Date.now() - ACTIVE_WINDOW_MS));

  // The page of rooms and the numbers around it need nothing from each other, so they are asked for together:
  // the database is reached once (popular) or twice (nearest, which ranks first and then loads the winners).
  const loadPage = async (): Promise<{ rows: RoomRow[]; position: Position | null; distances: Map<string, number | null> }> => {
    if (query.sort === "popular") {
      const [position, rows] = await Promise.all([
        consentedPosition(customerId),
        prisma.room.findMany({
          where: categoryFilter,
          orderBy: [{ membersCount: "desc" }, { id: "asc" }],
          skip: offset,
          take: query.limit,
          select,
        }),
      ]);
      return { rows, position, distances: new Map() };
    }
    const categorySql =
      query.category && query.category !== "All"
        ? Prisma.sql`WHERE lower(s."category") = lower(${query.category})`
        : Prisma.empty;
    const ranked = await prisma.$queryRaw<{ id: string; distance: number | null }[]>(Prisma.sql`
      SELECT r."id", ${DISTANCE_SQL} AS "distance"
      FROM "Room" r
      JOIN "Shop" s ON s."id" = r."shopId"
      LEFT JOIN "Customer" c ON c."id" = ${customerId}
      ${categorySql}
      ORDER BY "distance" ASC NULLS LAST, r."id" ASC
      LIMIT ${query.limit} OFFSET ${offset}
    `);
    const found = ranked.length
      ? await prisma.room.findMany({ where: { id: { in: ranked.map((r) => r.id) } }, select })
      : [];
    const byId = new Map(found.map((room) => [room.id, room]));
    return {
      rows: ranked.flatMap((r) => byId.get(r.id) ?? []),
      position: null,
      distances: new Map(ranked.map((r) => [r.id, r.distance])),
    };
  };

  const [{ rows, position, distances }, total, trendingRows, categoryRows] = await Promise.all([
    loadPage(),
    prisma.room.count({ where: categoryFilter }),
    prisma.room.findMany({
      orderBy: [{ membersCount: "desc" }, { id: "asc" }],
      take: 5,
      select: { id: true, membersCount: true, shop: { select: { shopName: true, category: true, logoUrl: true } } },
    }),
    prisma.shop.groupBy({ by: ["category"], orderBy: { category: "asc" } }),
  ]);

  const rooms = rows.map((room) => {
    const km =
      query.sort === "nearest"
        ? (distances.get(room.id) ?? null)
        : position && room.shop.latitude !== null && room.shop.longitude !== null
          ? haversineKm(position, { latitude: room.shop.latitude, longitude: room.shop.longitude })
          : null;
    return {
      roomId: room.id,
      shopName: room.shop.shopName,
      category: room.shop.category,
      logoUrl: room.shop.logoUrl,
      coverUrl: room.coverUrl,
      membersCount: room.membersCount,
      inviteCode: room.inviteCode,
      city: room.shop.city,
      distanceKm: km === null ? null : roundKm(km),
      activeToday: room.messages.length > 0 || room.notificationSends.length > 0,
      isJoined: room.memberships.length > 0,
    };
  });

  return {
    total,
    page: query.page,
    limit: query.limit,
    totalPages: Math.ceil(total / query.limit),
    rooms,
    trending: trendingRows.map((room) => ({
      roomId: room.id,
      shopName: room.shop.shopName,
      category: room.shop.category,
      logoUrl: room.shop.logoUrl,
      membersCount: room.membersCount,
    })),
    categories: categoryRows.map((row) => row.category),
  };
}

// ── Map pins ──────────────────────────────────────────────────────────────────

export interface Bounds {
  swLat: number;
  swLng: number;
  neLat: number;
  neLng: number;
}

export async function mapPinsFor(customerId: string, bounds: Bounds | null) {
  // One more than the cap tells us whether the result was cut off. The position is looked up alongside, not before.
  const [position, shops] = await Promise.all([consentedPosition(customerId), prisma.shop.findMany({
    where: {
      room: { isNot: null },
      ...(bounds
        ? {
            latitude: { gte: bounds.swLat, lte: bounds.neLat },
            longitude: { gte: bounds.swLng, lte: bounds.neLng },
          }
        : { latitude: { not: null }, longitude: { not: null } }),
    },
    orderBy: [{ room: { membersCount: "desc" } }, { id: "asc" }],
    take: MAP_PIN_LIMIT + 1,
    select: {
      id: true,
      shopName: true,
      category: true,
      logoUrl: true,
      latitude: true,
      longitude: true,
      city: true,
      room: { select: { id: true, membersCount: true, coverUrl: true, inviteCode: true } },
    },
  })]);

  const truncated = shops.length > MAP_PIN_LIMIT;
  const pins = shops.slice(0, MAP_PIN_LIMIT).flatMap((s) => {
    if (!s.room || s.latitude === null || s.longitude === null) return [];
    const km = position ? haversineKm(position, { latitude: s.latitude, longitude: s.longitude }) : null;
    return [
      {
        shopId: s.id,
        roomId: s.room.id,
        shopName: s.shopName,
        category: s.category,
        logoUrl: s.logoUrl,
        coverUrl: s.room.coverUrl,
        inviteCode: s.room.inviteCode,
        membersCount: s.room.membersCount,
        lat: s.latitude,
        lng: s.longitude,
        city: s.city,
        distanceKm: km === null ? null : roundKm(km),
      },
    ];
  });
  return { pins, truncated };
}

// ── Room members ──────────────────────────────────────────────────────────────

const MEMBER_ROW_SELECT = {
  joinedAt: true,
  customer: { select: { id: true, fullName: true, allowLocationAccess: true, latitude: true, longitude: true } },
} satisfies Prisma.MembershipSelect;

type ShopPosition = { lat: number | null; lng: number | null };

/** One page of members, newest first, with each one's distance from the shop when they have shared a position. */
async function membersPage(where: Prisma.MembershipWhereInput, shopPosition: Promise<ShopPosition>, page: number, limit: number) {
  const [memberships, total, shop] = await Promise.all([
    prisma.membership.findMany({
      where,
      orderBy: [{ joinedAt: "desc" }, { id: "asc" }],
      skip: page * limit,
      take: limit,
      select: MEMBER_ROW_SELECT,
    }),
    prisma.membership.count({ where }),
    shopPosition,
  ]);

  const members = memberships.map((m) => {
    const hasPosition =
      shop.lat !== null &&
      shop.lng !== null &&
      m.customer.allowLocationAccess &&
      m.customer.latitude !== null &&
      m.customer.longitude !== null;
    return {
      customerId: m.customer.id,
      customerName: m.customer.fullName,
      joinedAt: m.joinedAt.toISOString(),
      distanceKm: hasPosition
        ? roundKm(
            haversineKm(
              { latitude: shop.lat!, longitude: shop.lng! },
              { latitude: m.customer.latitude!, longitude: m.customer.longitude! },
            ),
          )
        : null,
    };
  });
  return { members, total, page, limit, hasMore: (page + 1) * limit < total };
}

export function listRoomMembers(roomId: string, shopPosition: ShopPosition, page: number, limit: number) {
  return membersPage({ roomId }, Promise.resolve(shopPosition), page, limit);
}

/**
 * The signed-in shopkeeper's own room, found through their shop inside the query itself, so asking for it takes one
 * database round trip and cannot reach anyone else's room. A shopkeeper without a room gets an empty list.
 */
export function listOwnRoomMembers(shopkeeperId: string, page: number, limit: number) {
  const position = prisma.shop
    .findUnique({ where: { ownerId: shopkeeperId }, select: { latitude: true, longitude: true } })
    .then((shop) => ({ lat: shop?.latitude ?? null, lng: shop?.longitude ?? null }));
  return membersPage({ room: { shop: { ownerId: shopkeeperId } } }, position, page, limit);
}
