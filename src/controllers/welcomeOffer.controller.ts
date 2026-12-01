/**
 * controllers/welcomeOffer.controller.ts — The "join and get a coupon" offer: the shopkeeper sets it up and
 * redeems coupons at the counter, and a customer lists the coupons they hold. Every query is scoped to the
 * signed-in account in the service, never to an id the client sends.
 */

import type { Request, Response } from "express";
import z from "zod";
import { getWelcomeOffer, listMyCoupons, lookupCoupon, redeemCoupon, saveWelcomeOffer } from "../services/welcomeOffer.service.js";
import { handleControllerError } from "./notificationResponse.js";

/** Single-line text: control characters (including newlines) are rejected. */
const singleLine = (min: number, max: number) =>
  z
    .string()
    .trim()
    .min(min)
    .max(max)
    .regex(/^[^\u0000-\u001f\u007f]*$/);

const offerSchema = z.object({
  enabled: z.boolean(),
  title: singleLine(3, 80),
  terms: singleLine(0, 200)
    .nullable()
    .optional()
    .transform((value) => value || null),
  validDays: z.number().int().min(1).max(90),
});

const codeParam = z.string().trim().min(1).max(20);

// GET /api/shopkeeper/welcome-offer
export async function getWelcomeOfferHandler(req: Request, res: Response): Promise<void> {
  try {
    const overview = await getWelcomeOffer(req.shopkeeperId!);
    if (!overview) {
      res.status(404).json({ message: "Your room could not be found." });
      return;
    }
    res.json({ data: overview });
  } catch (err) {
    handleControllerError(res, err, "Could not load your welcome offer");
  }
}

// PUT /api/shopkeeper/welcome-offer   { enabled, title, terms, validDays }
export async function saveWelcomeOfferHandler(req: Request, res: Response): Promise<void> {
  const parsed = offerSchema.safeParse(req.body);
  if (!parsed.success) {
    res.status(400).json({ message: "Give the offer a short title (3 to 80 characters) and a validity of 1 to 90 days." });
    return;
  }
  try {
    const saved = await saveWelcomeOffer(req.shopkeeperId!, { ...parsed.data, terms: parsed.data.terms ?? null });
    if (!saved) {
      res.status(404).json({ message: "Your room could not be found." });
      return;
    }
    res.json({
      data: saved,
      message: saved.enabled ? "Saved. New members will get this coupon when they join." : "Saved. The offer is switched off, so new members will not get a coupon.",
    });
  } catch (err) {
    handleControllerError(res, err, "Could not save your welcome offer");
  }
}

// GET /api/shopkeeper/coupons/:code
export async function lookupCouponHandler(req: Request, res: Response): Promise<void> {
  const code = codeParam.safeParse(req.params.code);
  try {
    const result = code.success ? await lookupCoupon(req.shopkeeperId!, code.data) : ({ status: "not-found" } as const);
    if (result.status === "not-found") {
      res.status(404).json({ message: "There is no coupon with that code at your shop." });
      return;
    }
    res.json({ data: result.coupon });
  } catch (err) {
    handleControllerError(res, err, "Could not check that coupon");
  }
}

// POST /api/shopkeeper/coupons/:code/redeem
export async function redeemCouponHandler(req: Request, res: Response): Promise<void> {
  const code = codeParam.safeParse(req.params.code);
  try {
    const result = code.success ? await redeemCoupon(req.shopkeeperId!, code.data) : ({ status: "not-found" } as const);
    switch (result.status) {
      case "redeemed":
        res.json({ data: result.coupon, message: "Coupon redeemed." });
        return;
      case "already-redeemed":
        res.status(409).json({ data: result.coupon, message: "This coupon has already been used." });
        return;
      case "expired":
        res.status(410).json({ data: result.coupon, message: "This coupon has expired." });
        return;
      default:
        res.status(404).json({ message: "There is no coupon with that code at your shop." });
    }
  } catch (err) {
    handleControllerError(res, err, "Could not redeem that coupon");
  }
}

// GET /api/customers/me/coupons
export async function listMyCouponsHandler(req: Request, res: Response): Promise<void> {
  try {
    res.set("Cache-Control", "private, max-age=30");
    res.json({ data: await listMyCoupons(req.customerId!) });
  } catch (err) {
    handleControllerError(res, err, "Could not load your coupons");
  }
}
