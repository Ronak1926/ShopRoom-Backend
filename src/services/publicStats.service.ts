/**
 * services/publicStats.service.ts — The headline numbers the public landing page may show.
 *
 * Plain counts, nothing estimated or rounded up: what is printed on the website has to be what is in
 * the database. Customers are counted once they have confirmed their email (an unconfirmed sign-up is
 * not a customer yet), and messages deleted for everyone are not counted.
 */

import { prisma } from "../database/prisma.js";

export interface PublicStats {
  shops: number;
  customers: number;
  messages: number;
}

export async function getPublicStats(): Promise<PublicStats> {
  const [shops, customers, messages] = await Promise.all([
    prisma.shopkeeper.count(),
    prisma.customer.count({ where: { emailVerified: true } }),
    prisma.message.count({ where: { deletedForEveryone: false } }),
  ]);
  return { shops, customers, messages };
}
