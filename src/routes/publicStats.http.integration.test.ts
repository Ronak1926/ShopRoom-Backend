import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createCustomer, createShop, integrationConfigured, resetDatabase } from "../test/integration.js";
import { startTestApp, type TestApp } from "../test/http.js";
import { encryptText } from "../utils/crypto.js";

const enabled = integrationConfigured();

describe("GET /api/public/stats", { skip: !enabled }, () => {
  let t: TestApp;

  before(async () => {
    t = await startTestApp();
  });
  after(async () => {
    await t.close();
  });
  beforeEach(async () => {
    await resetDatabase(t.prisma);
    t.newClientIp();
  });

  it("reports zeros on an empty site, without signing in", async () => {
    const res = await t.call("GET", "/api/public/stats");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(res.json.data, { shops: 0, customers: 0, messages: 0 });
  });

  it("counts shops, customers who confirmed their email, and messages not deleted for everyone", async () => {
    const shop = await createShop(t.prisma);
    await createShop(t.prisma);
    await createCustomer(t.prisma);
    await createCustomer(t.prisma, { member: { roomId: shop.roomId } });
    await createCustomer(t.prisma, { emailVerified: false });
    const message = (deletedForEveryone = false) =>
      t.prisma.message.create({ data: { roomId: shop.roomId, senderType: "SHOPKEEPER", shopkeeperId: shop.shopkeeperId, text: encryptText("Fresh stock today"), deletedForEveryone } });
    await message();
    await message();
    await message(true);

    const res = await t.call("GET", "/api/public/stats");
    assert.equal(res.status, 200, JSON.stringify(res.json));
    assert.deepEqual(res.json.data, { shops: 2, customers: 2, messages: 2 });
  });

  it("can be cached by browsers and the site's CDN, and exposes nothing but the three counts", async () => {
    const res = await t.call("GET", "/api/public/stats");
    assert.match(res.headers.get("cache-control") ?? "", /public, max-age=\d+/);
    assert.deepEqual(Object.keys(res.json.data).sort(), ["customers", "messages", "shops"]);
  });

  it("is rate limited per client", async () => {
    let last = 200;
    for (let i = 0; i < 61; i += 1) last = (await t.call("GET", "/api/public/stats")).status;
    assert.equal(last, 429);
  });
});
