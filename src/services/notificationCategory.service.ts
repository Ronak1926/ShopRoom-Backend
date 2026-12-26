/**
 * services/notificationCategory.service.ts — Semantic notification type catalog.
 */

import { prisma } from "../database/prisma.js";
import { cacheQuery } from "../lib/cache.js";
import { CK, TTL } from "../lib/cacheKeys.js";

export function listCategories() {
  return cacheQuery(
    CK.categoriesAll(),
    () =>
      prisma.notificationCategory.findMany({
        where: { isActive: true },
        orderBy: { sortOrder: "asc" },
        select: { id: true, slug: true, name: true, icon: true },
      }),
    TTL.LONG,
  );
}
