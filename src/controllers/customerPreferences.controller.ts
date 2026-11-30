import type { Request, Response } from "express";
import { z } from "zod";
import {
  OFFER_RADIUS_CHOICES_KM,
  getPreferences,
  listDevices,
  removeDevice,
  setRoomNotifications,
  updatePreferences,
} from "../services/customerPreferences.service.js";

const minuteOfDay = z.number().int().min(0).max(1439);

const preferencesSchema = z
  .object({
    quietHours: z
      .object({ enabled: z.boolean(), startMin: minuteOfDay, endMin: minuteOfDay })
      .refine((q) => !q.enabled || q.startMin !== q.endMin, { message: "Quiet hours need a start that differs from the end" })
      .optional(),
    maxOfferRadiusKm: z
      .union([z.null(), z.number().refine((n) => (OFFER_RADIUS_CHOICES_KM as readonly number[]).includes(n), { message: "Unsupported distance" })])
      .optional(),
    utcOffsetMin: z.number().int().min(-840).max(840).optional(),
  })
  .refine((v) => v.quietHours !== undefined || v.maxOfferRadiusKm !== undefined || v.utcOffsetMin !== undefined, { message: "Nothing to change" });

const idParam = z.string().trim().min(1).max(64);
const muteSchema = z.object({ notificationsEnabled: z.boolean() });

// GET /api/customers/me/preferences
export async function getPreferencesHandler(req: Request, res: Response): Promise<void> {
  const preferences = await getPreferences(req.customerId!);
  if (!preferences) {
    res.status(404).json({ message: "Account not found" });
    return;
  }
  res.json({ data: { ...preferences, radiusChoicesKm: OFFER_RADIUS_CHOICES_KM } });
}

// PATCH /api/customers/me/preferences
export async function updatePreferencesHandler(req: Request, res: Response): Promise<void> {
  const parsed = preferencesSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Invalid preferences" });
    return;
  }
  const preferences = await updatePreferences(req.customerId!, parsed.data);
  if (!preferences) {
    res.status(404).json({ message: "Account not found" });
    return;
  }
  res.json({ data: { ...preferences, radiusChoicesKm: OFFER_RADIUS_CHOICES_KM }, message: "Preferences saved" });
}

// PATCH /api/customers/me/rooms/:roomId
export async function muteRoomHandler(req: Request, res: Response): Promise<void> {
  const roomId = idParam.safeParse(req.params.roomId);
  const body = muteSchema.safeParse(req.body);
  if (!roomId.success || !body.success) {
    res.status(400).json({ message: "Invalid request" });
    return;
  }
  const changed = await setRoomNotifications(req.customerId!, roomId.data, body.data.notificationsEnabled);
  if (!changed) {
    res.status(404).json({ message: "You haven't joined this room" });
    return;
  }
  res.json({ data: { roomId: roomId.data, notificationsEnabled: body.data.notificationsEnabled } });
}

// GET /api/customers/me/devices
export async function listDevicesHandler(req: Request, res: Response): Promise<void> {
  res.json({ data: { devices: await listDevices(req.customerId!) } });
}

// DELETE /api/customers/me/devices/:deviceId
export async function removeDeviceHandler(req: Request, res: Response): Promise<void> {
  const deviceId = idParam.safeParse(req.params.deviceId);
  if (!deviceId.success) {
    res.status(400).json({ message: "Invalid request" });
    return;
  }
  const removed = await removeDevice(req.customerId!, deviceId.data);
  if (!removed) {
    res.status(404).json({ message: "Device not found" });
    return;
  }
  res.json({ message: "Device removed" });
}
