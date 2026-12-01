import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, it } from "node:test";
import { createCustomer, createShop, integrationConfigured, resetDatabase } from "../test/integration.js";
import { startTestApp, type TestApp } from "../test/http.js";

const enabled = integrationConfigured();
const DAY = 24 * 60 * 60 * 1000;

describe("welcome offer and coupons", { skip: !enabled }, () => {
  let t: TestApp;

  before(async () => {
    t = await startTestApp();
  });
  after(() => t.close());
  beforeEach(async () => {
    await resetDatabase(t.prisma);
    t.clearSessionCache();
    t.newClientIp();
  });

  async function shop() {
    const made = await createShop(t.prisma);
    // Real invite codes are upper case and the API upper-cases what it is given; createShop's are not.
    const inviteCode = randomUUID().replace(/-/g, "").slice(0, 8).toUpperCase();
    await t.prisma.room.update({ where: { id: made.roomId }, data: { inviteCode } });
    return { ...made, inviteCode, token: t.shopkeeperToken(made.shopkeeperId) };
  }
  async function customer() {
    const made = await createCustomer(t.prisma);
    return { id: made.customerId, token: t.customerToken(made.customerId) };
  }

  const OFFER = { enabled: true, title: "10% off your first purchase", terms: "Minimum purchase of 500 rupees.", validDays: 14 };
  const saveOffer = (token: string, body: unknown = OFFER) => t.call("PUT", "/api/shopkeeper/welcome-offer", { token, body });
  const join = (inviteCode: string, token: string) => t.call("POST", `/api/shop/join/${inviteCode}`, { token });

  describe("the shopkeeper's offer", () => {
    it("starts switched off, with a suggested wording and no coupons", async () => {
      const s = await shop();
      const res = await t.call("GET", "/api/shopkeeper/welcome-offer", { token: s.token });
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.data.offer.enabled, false);
      assert.ok(res.json.data.offer.title.length > 3);
      assert.deepEqual(res.json.data.stats, { issued: 0, redeemed: 0 });
    });

    it("saves the offer and reads it back", async () => {
      const s = await shop();
      const saved = await saveOffer(s.token);
      assert.equal(saved.status, 200, JSON.stringify(saved.json));
      const res = await t.call("GET", "/api/shopkeeper/welcome-offer", { token: s.token });
      assert.deepEqual(res.json.data.offer, OFFER);
    });

    it("turns empty small print into none", async () => {
      const s = await shop();
      await saveOffer(s.token, { ...OFFER, terms: "   " });
      const res = await t.call("GET", "/api/shopkeeper/welcome-offer", { token: s.token });
      assert.equal(res.json.data.offer.terms, null);
    });

    it("refuses a title that is too short or has line breaks, and a validity outside 1 to 90 days", async () => {
      const s = await shop();
      for (const bad of [{ title: "ab" }, { title: "line\nbreak" }, { title: "x".repeat(81) }, { validDays: 0 }, { validDays: 91 }, { validDays: 1.5 }, { enabled: "yes" }, { terms: "x".repeat(201) }]) {
        const res = await saveOffer(s.token, { ...OFFER, ...bad });
        assert.equal(res.status, 400, JSON.stringify(bad));
      }
    });

    it("needs a shopkeeper session", async () => {
      assert.equal((await t.call("GET", "/api/shopkeeper/welcome-offer")).status, 401);
      const c = await customer();
      assert.equal((await t.call("GET", "/api/shopkeeper/welcome-offer", { token: c.token })).status, 401);
      assert.equal((await t.call("PUT", "/api/shopkeeper/welcome-offer", { body: OFFER })).status, 401);
    });
  });

  describe("the invite preview", () => {
    it("promises the offer only while it is switched on", async () => {
      const s = await shop();
      assert.equal((await t.call("GET", `/api/shop/invite/${s.inviteCode}`)).json.offer, null);

      await saveOffer(s.token);
      assert.deepEqual((await t.call("GET", `/api/shop/invite/${s.inviteCode}`)).json.offer, { title: OFFER.title, validDays: 14 });

      await saveOffer(s.token, { ...OFFER, enabled: false });
      assert.equal((await t.call("GET", `/api/shop/invite/${s.inviteCode}`)).json.offer, null);
    });
  });

  describe("joining", () => {
    it("gives a new member one coupon, in the response and in their list", async () => {
      const s = await shop();
      await saveOffer(s.token);
      const c = await customer();

      const res = await join(s.inviteCode, c.token);
      assert.equal(res.status, 201, JSON.stringify(res.json));
      const coupon = res.json.coupon;
      assert.match(coupon.code, /^[A-HJ-NP-Z2-9]{4}-[A-HJ-NP-Z2-9]{4}$/);
      assert.equal(coupon.title, OFFER.title);
      assert.equal(coupon.terms, OFFER.terms);
      assert.equal(coupon.status, "active");
      assert.equal(coupon.redeemedAt, null);
      const days = (new Date(coupon.expiresAt).getTime() - Date.now()) / DAY;
      assert.ok(days > 13 && days < 15.01, `expires in ${days} days`);

      const mine = await t.call("GET", "/api/customers/me/coupons", { token: c.token });
      assert.equal(mine.status, 200);
      assert.equal(mine.json.data.length, 1);
      assert.equal(mine.json.data[0].code, coupon.code);
      assert.equal(mine.json.data[0].roomId, s.roomId);
      assert.match(mine.json.data[0].shopName, /^Shop /);
    });

    it("gives nothing while the offer is off, or was never set up", async () => {
      const s = await shop();
      const never = await customer();
      assert.equal((await join(s.inviteCode, never.token)).json.coupon, null);

      await saveOffer(s.token, { ...OFFER, enabled: false });
      const off = await customer();
      assert.equal((await join(s.inviteCode, off.token)).json.coupon, null);
      assert.equal((await t.call("GET", "/api/customers/me/coupons", { token: off.token })).json.data.length, 0);
    });

    it("does not give a second coupon when someone joins again, or leaves and rejoins", async () => {
      const s = await shop();
      await saveOffer(s.token);
      const c = await customer();
      const first = await join(s.inviteCode, c.token);
      assert.ok(first.json.coupon);

      const again = await join(s.inviteCode, c.token);
      assert.equal(again.status, 200);
      assert.equal(again.json.coupon, null);

      await t.call("DELETE", `/api/shop/room/${s.roomId}/leave`, { token: c.token });
      const back = await join(s.inviteCode, c.token);
      assert.equal(back.status, 201, JSON.stringify(back.json));
      assert.equal(back.json.coupon, null);

      const mine = await t.call("GET", "/api/customers/me/coupons", { token: c.token });
      assert.equal(mine.json.data.length, 1);
      assert.equal(mine.json.data[0].code, first.json.coupon.code);
    });

    it("keeps a coupon's wording and expiry when the offer is edited afterwards", async () => {
      const s = await shop();
      await saveOffer(s.token);
      const c = await customer();
      const { coupon } = (await join(s.inviteCode, c.token)).json;

      await saveOffer(s.token, { enabled: true, title: "Free delivery on your first order", terms: null, validDays: 3 });
      const mine = (await t.call("GET", "/api/customers/me/coupons", { token: c.token })).json.data[0];
      assert.equal(mine.title, OFFER.title);
      assert.equal(mine.expiresAt, coupon.expiresAt);
    });

    it("gives every member a different code", async () => {
      const s = await shop();
      await saveOffer(s.token);
      const codes = new Set<string>();
      for (let i = 0; i < 5; i += 1) codes.add((await join(s.inviteCode, (await customer()).token)).json.coupon.code);
      assert.equal(codes.size, 5);
    });

    it("needs a customer session to list coupons", async () => {
      assert.equal((await t.call("GET", "/api/customers/me/coupons")).status, 401);
      const s = await shop();
      assert.equal((await t.call("GET", "/api/customers/me/coupons", { token: s.token })).status, 401);
    });
  });

  describe("redeeming at the counter", () => {
    async function issued(validDays = 14) {
      const s = await shop();
      await saveOffer(s.token, { ...OFFER, validDays });
      const c = await customer();
      const { coupon } = (await join(s.inviteCode, c.token)).json;
      return { s, c, coupon: coupon as { code: string } };
    }
    const redeem = (token: string, code: string) => t.call("POST", `/api/shopkeeper/coupons/${encodeURIComponent(code)}/redeem`, { token });
    const lookup = (token: string, code: string) => t.call("GET", `/api/shopkeeper/coupons/${encodeURIComponent(code)}`, { token });

    it("shows the shopkeeper who holds the coupon and what it is worth before they redeem it", async () => {
      const { s, coupon } = await issued();
      const res = await lookup(s.token, coupon.code);
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(res.json.data.status, "active");
      assert.equal(res.json.data.title, OFFER.title);
      assert.match(res.json.data.customerName, /^Customer /);
    });

    it("reads the code however the shopkeeper types it", async () => {
      const { s, coupon } = await issued();
      for (const typed of [coupon.code.toLowerCase(), coupon.code.replace("-", ""), ` ${coupon.code.replace("-", " ")} `]) {
        assert.equal((await lookup(s.token, typed)).status, 200, typed);
      }
    });

    it("redeems once, then says it was already used", async () => {
      const { s, c, coupon } = await issued();
      const first = await redeem(s.token, coupon.code);
      assert.equal(first.status, 200, JSON.stringify(first.json));
      assert.equal(first.json.data.status, "redeemed");
      assert.ok(first.json.data.redeemedAt);

      const second = await redeem(s.token, coupon.code);
      assert.equal(second.status, 409);
      assert.equal(second.json.data.status, "redeemed");

      const mine = (await t.call("GET", "/api/customers/me/coupons", { token: c.token })).json.data[0];
      assert.equal(mine.status, "redeemed");
      const stats = (await t.call("GET", "/api/shopkeeper/welcome-offer", { token: s.token })).json.data.stats;
      assert.deepEqual(stats, { issued: 1, redeemed: 1 });
    });

    it("lets only one of two simultaneous redemptions succeed", async () => {
      const { s, coupon } = await issued();
      const results = await Promise.all([redeem(s.token, coupon.code), redeem(s.token, coupon.code)]);
      assert.deepEqual(results.map((r) => r.status).sort(), [200, 409]);
    });

    it("refuses an expired coupon and leaves it unredeemed", async () => {
      const { s, c, coupon } = await issued();
      await t.prisma.welcomeCoupon.updateMany({ where: { customerId: c.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
      const res = await redeem(s.token, coupon.code);
      assert.equal(res.status, 410);
      assert.equal(res.json.data.status, "expired");
      assert.equal((await t.prisma.welcomeCoupon.findFirstOrThrow({ where: { customerId: c.id } })).redeemedAt, null);
    });

    it("never reveals or redeems another shop's coupon", async () => {
      const { coupon, c } = await issued();
      const other = await shop();
      assert.equal((await lookup(other.token, coupon.code)).status, 404);
      assert.equal((await redeem(other.token, coupon.code)).status, 404);
      assert.equal((await t.prisma.welcomeCoupon.findFirstOrThrow({ where: { customerId: c.id } })).redeemedAt, null);
    });

    it("says not found for a code that does not exist or cannot be a code", async () => {
      const s = await shop();
      for (const code of ["ABCD-2345", "nonsense", "K7M2-9QX0", "%20"]) {
        assert.equal((await redeem(s.token, code)).status, 404, code);
      }
    });

    it("needs a shopkeeper session", async () => {
      const { c, coupon } = await issued();
      assert.equal((await t.call("POST", `/api/shopkeeper/coupons/${coupon.code}/redeem`)).status, 401);
      assert.equal((await t.call("GET", `/api/shopkeeper/coupons/${coupon.code}`, { token: c.token })).status, 401);
    });
  });

  it("removes a room's coupons and offer with the room's owner", async () => {
    const s = await shop();
    await saveOffer(s.token);
    await join(s.inviteCode, (await customer()).token);
    assert.equal(await t.prisma.welcomeCoupon.count(), 1);
    await t.prisma.shopkeeper.delete({ where: { id: s.shopkeeperId } });
    assert.equal(await t.prisma.welcomeCoupon.count(), 0);
    assert.equal(await t.prisma.welcomeOffer.count(), 0);
  });
});
