import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { couponExpiry, couponStatus, formatCouponCode, generateCouponCode, normalizeCouponCode } from "./couponCode.js";

describe("coupon codes", () => {
  it("are eight characters from an alphabet with no 0, O, I or 1", () => {
    for (let i = 0; i < 500; i += 1) assert.match(generateCouponCode(), /^[A-HJ-NP-Z2-9]{8}$/);
  });

  it("do not repeat across a large batch", () => {
    const seen = new Set(Array.from({ length: 5000 }, generateCouponCode));
    assert.equal(seen.size, 5000);
  });

  it("are shown as two groups of four", () => {
    assert.equal(formatCouponCode("K7M29QXP"), "K7M2-9QXP");
  });

  it("are read back from whatever a person types: any case, spaces, a dash", () => {
    for (const typed of ["K7M29QXP", "k7m2-9qxp", " K7M2 9QXP ", "k7m2 - 9qxp"]) assert.equal(normalizeCouponCode(typed), "K7M29QXP", typed);
  });

  it("are refused when they could not be a code", () => {
    for (const typed of ["", "K7M2", "K7M29QXPZ", "K7M2-9QX0", "K7M2-9QXI", "K7M2_9QXP", "<script>"]) assert.equal(normalizeCouponCode(typed), null, typed);
  });
});

describe("couponStatus", () => {
  const now = new Date("2026-12-01T10:00:00Z");
  const later = new Date("2026-12-05T00:00:00Z");
  const earlier = new Date("2026-11-20T00:00:00Z");

  it("is active until it is redeemed or runs out", () => {
    assert.equal(couponStatus({ expiresAt: later, redeemedAt: null }, now), "active");
    assert.equal(couponStatus({ expiresAt: earlier, redeemedAt: null }, now), "expired");
  });

  it("is redeemed once used, even after the expiry date has passed", () => {
    assert.equal(couponStatus({ expiresAt: later, redeemedAt: now }, now), "redeemed");
    assert.equal(couponStatus({ expiresAt: earlier, redeemedAt: earlier }, now), "redeemed");
  });

  it("stops working at the expiry moment", () => {
    assert.equal(couponStatus({ expiresAt: now, redeemedAt: null }, now), "expired");
  });
});

describe("couponExpiry", () => {
  // 1 Dec 2026, 10:00 UTC = 15:30 in India.
  const now = new Date("2026-12-01T10:00:00Z");

  it("runs to the end of the day, in India, that many days from today", () => {
    // 14 days on is 15 Dec; the end of 15 Dec in India is 18:29:59.999 UTC.
    assert.equal(couponExpiry(14, now).toISOString(), "2026-12-15T18:29:59.999Z");
  });

  it("uses India's calendar day, not UTC's, around midnight", () => {
    // 23:00 UTC on 1 Dec is already 4:30 on 2 Dec in India.
    assert.equal(couponExpiry(1, new Date("2026-12-01T23:00:00Z")).toISOString(), "2026-12-03T18:29:59.999Z");
  });

  it("is always in the future for at least one valid day", () => {
    assert.ok(couponExpiry(1, now).getTime() > now.getTime() + 24 * 60 * 60 * 1000 - 1);
  });
});
