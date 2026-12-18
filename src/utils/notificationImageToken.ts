/**
 * utils/notificationImageToken.ts — The signature in a notification picture's address.
 *
 * The picture of a sent notification is drawn by the web app and fetched by the customer's device with no
 * sign-in, so the address itself has to prove it was made by us. It is an HMAC of the send's id: ids are not
 * secret and not random enough to guess safely on their own, but nobody can mint a valid signature for an id
 * without the server's secret, and nothing needs to be stored to check one. A send's design is pinned, so the
 * address never expires.
 */

import { createHmac, timingSafeEqual } from "node:crypto";

const PURPOSE = "notification-image-v1";

function sign(sendId: string): Buffer {
  const secret = process.env.JWT_SECRET;
  if (!secret) throw new Error("JWT_SECRET is not defined");
  return createHmac("sha256", secret).update(`${PURPOSE}\0${sendId}`).digest();
}

export function signNotificationImage(sendId: string): string {
  return sign(sendId).toString("base64url");
}

export function isValidNotificationImageSignature(sendId: string, signature: string): boolean {
  const expected = sign(sendId);
  const given = Buffer.from(signature, "base64url");
  return given.length === expected.length && timingSafeEqual(given, expected);
}
