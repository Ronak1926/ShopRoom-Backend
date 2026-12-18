/**
 * controllers/notificationImage.controller.ts — What the web app needs to draw a notification's picture.
 * Reachable without signing in (the customer's device fetches the picture on its own), so the signature in
 * the address is the credential and anything that does not match is a plain 404.
 */

import type { Request, Response } from "express";
import z from "zod";
import { getNotificationImageSource } from "../services/notificationImage.service.js";
import { handleControllerError } from "./notificationResponse.js";

const paramsSchema = z.object({ sendId: z.string().regex(/^[A-Za-z0-9]{8,40}$/) });
const querySchema = z.object({ s: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });

// GET /api/public/notification-images/:sendId?s=<signature>
export async function getNotificationImageSourceHandler(req: Request, res: Response): Promise<void> {
  const params = paramsSchema.safeParse(req.params);
  const query = querySchema.safeParse(req.query);
  if (!params.success || !query.success) {
    res.status(404).json({ message: "Not found" });
    return;
  }
  try {
    const source = await getNotificationImageSource(params.data.sendId, query.data.s);
    // A send's design is pinned to one version, so what is drawn for it never changes.
    res.set("Cache-Control", "public, max-age=86400, immutable");
    res.json({ data: source });
  } catch (err) {
    handleControllerError(res, err, "Failed to load notification picture");
  }
}
