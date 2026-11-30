/**
 * services/customerPreferences.service.ts — What a customer chooses about the pushes they get, and the devices
 * that receive them: quiet hours, a distance limit for location based offers, a mute per shop, and the list
 * of signed-in devices with a way to remove one.
 */

import { prisma } from "../database/prisma.js";
import { describeUserAgent } from "../utils/describeUserAgent.js";

export interface CustomerPreferences {
  quietHours: { enabled: boolean; startMin: number; endMin: number };
  /** Null means offers from any distance. */
  maxOfferRadiusKm: number | null;
}

/** Shown when quiet hours are off, so turning them on starts from a sensible night. */
const DEFAULT_QUIET = { startMin: 22 * 60, endMin: 7 * 60 };

export const OFFER_RADIUS_CHOICES_KM = [1, 2, 5, 10, 25, 50] as const;

export async function getPreferences(customerId: string): Promise<CustomerPreferences | null> {
  const c = await prisma.customer.findUnique({
    where: { id: customerId },
    select: { quietStartMin: true, quietEndMin: true, maxOfferRadiusKm: true },
  });
  if (!c) return null;
  const enabled = c.quietStartMin !== null && c.quietEndMin !== null;
  return {
    quietHours: {
      enabled,
      startMin: c.quietStartMin ?? DEFAULT_QUIET.startMin,
      endMin: c.quietEndMin ?? DEFAULT_QUIET.endMin,
    },
    maxOfferRadiusKm: c.maxOfferRadiusKm,
  };
}

export interface PreferencesUpdate {
  quietHours?: { enabled: boolean; startMin: number; endMin: number };
  maxOfferRadiusKm?: number | null;
  /** The device's current offset from UTC in minutes, so quiet hours are read in the customer's own time. */
  utcOffsetMin?: number;
}

export async function updatePreferences(customerId: string, update: PreferencesUpdate): Promise<CustomerPreferences | null> {
  const data: {
    quietStartMin?: number | null;
    quietEndMin?: number | null;
    maxOfferRadiusKm?: number | null;
    utcOffsetMin?: number;
  } = {};
  if (update.quietHours) {
    data.quietStartMin = update.quietHours.enabled ? update.quietHours.startMin : null;
    data.quietEndMin = update.quietHours.enabled ? update.quietHours.endMin : null;
  }
  if (update.maxOfferRadiusKm !== undefined) data.maxOfferRadiusKm = update.maxOfferRadiusKm;
  if (update.utcOffsetMin !== undefined) data.utcOffsetMin = update.utcOffsetMin;

  const result = await prisma.customer.updateMany({ where: { id: customerId }, data });
  if (result.count !== 1) return null;
  return getPreferences(customerId);
}

/** Mutes or unmutes one shop. Scoped to the customer, so it can only ever change their own membership. */
export async function setRoomNotifications(customerId: string, roomId: string, enabled: boolean): Promise<boolean> {
  const result = await prisma.membership.updateMany({ where: { customerId, roomId }, data: { notificationsEnabled: enabled } });
  return result.count === 1;
}

export interface DeviceSummary {
  id: string;
  platform: string;
  device: string;
  lastSeenAt: string;
  addedAt: string;
}

/** The customer's push devices, most recently seen first. The push token itself is never returned. */
export async function listDevices(customerId: string): Promise<DeviceSummary[]> {
  const rows = await prisma.customerDevice.findMany({
    where: { customerId },
    orderBy: { lastSeenAt: "desc" },
    take: 50,
    select: { id: true, platform: true, userAgent: true, lastSeenAt: true, createdAt: true },
  });
  return rows.map((d) => ({
    id: d.id,
    platform: d.platform,
    device: describeUserAgent(d.userAgent),
    lastSeenAt: d.lastSeenAt.toISOString(),
    addedAt: d.createdAt.toISOString(),
  }));
}

export async function removeDevice(customerId: string, deviceId: string): Promise<boolean> {
  const result = await prisma.customerDevice.deleteMany({ where: { id: deviceId, customerId } });
  return result.count === 1;
}
