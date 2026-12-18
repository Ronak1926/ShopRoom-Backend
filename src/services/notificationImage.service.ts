/**
 * services/notificationImage.service.ts — The picture of a whole notification for the OS tray.
 *
 * A push shown by the operating system can only carry one flat image, so the animated design cannot play
 * there. The web app draws the design's final frame as a picture at an address of its own; this service
 * makes that address (signed, see utils/notificationImageToken.ts), hands the web app the design to draw,
 * and checks the picture really renders before a push advertises it.
 */

import { prisma } from "../database/prisma.js";
import { logger } from "../lib/logger.js";
import { NotificationError } from "../utils/notificationError.js";
import { isValidNotificationImageSignature, signNotificationImage } from "../utils/notificationImageToken.js";

/** Drawing a picture can involve downloading fonts and photos, so a cold first request needs room. */
const RENDER_TIMEOUT_MS = 10_000;

/** The signed address of a send's picture on the web app, or null when no web app address is configured. */
export function notificationImageUrl(sendId: string, env: Record<string, string | undefined> = process.env): string | null {
  const base = env.FRONTEND_BASE_URL?.trim();
  if (!base) return null;
  return `${base.replace(/\/+$/, "")}/notification-image/${encodeURIComponent(sendId)}?s=${signNotificationImage(sendId)}`;
}

/**
 * The address to put in a push, once the web app has proven it can draw that picture. Asking for it also
 * makes the web app's cache hold the picture, so the many devices that fetch it a moment later get it at
 * once. Null (and the push falls back to the design's own photo) when drawing is off, slow or failing.
 */
export async function renderedNotificationImageUrl(sendId: string, fetchImage: typeof fetch = fetch): Promise<string | null> {
  const url = notificationImageUrl(sendId);
  if (!url) return null;
  try {
    const response = await fetchImage(url, { signal: AbortSignal.timeout(RENDER_TIMEOUT_MS), headers: { Accept: "image/png" } });
    const isImage = response.ok && (response.headers.get("content-type") ?? "").startsWith("image/");
    // Read to the end so the connection is released and the picture is fully cached.
    await response.arrayBuffer();
    if (isImage) return url;
    logger.warn("Notification picture not available, using the design's photo", { sendId, status: response.status });
  } catch (err) {
    logger.warn("Notification picture could not be drawn, using the design's photo", { sendId, reason: (err as Error)?.message });
  }
  return null;
}

/** What the web app needs to draw a send's picture. A wrong signature and an unknown send look the same. */
export async function getNotificationImageSource(sendId: string, signature: string) {
  if (!isValidNotificationImageSignature(sendId, signature)) throw NotificationError.notFound("Not found");
  const send = await prisma.notificationSend.findUnique({
    where: { id: sendId },
    select: {
      designVersion: { select: { designJson: true } },
      room: { select: { shop: { select: { shopName: true } } } },
    },
  });
  if (!send) throw NotificationError.notFound("Not found");
  return {
    designJson: send.designVersion.designJson,
    context: { shop: { name: send.room.shop.shopName } },
  };
}
