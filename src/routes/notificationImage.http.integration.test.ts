import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createDesign, createShop, integrationConfigured, resetDatabase, sampleDesign } from "../test/integration.js";
import { startTestApp, type TestApp } from "../test/http.js";
import { signNotificationImage } from "../utils/notificationImageToken.js";

const enabled = integrationConfigured();

describe("GET /api/public/notification-images/:sendId", { skip: !enabled }, () => {
  let t: TestApp;

  before(async () => {
    t = await startTestApp();
  });
  after(() => t.close());
  beforeEach(async () => {
    await resetDatabase(t.prisma);
    t.newClientIp();
  });

  async function aSend() {
    const shop = await createShop(t.prisma);
    const designId = await createDesign(t.prisma, shop.shopkeeperId);
    const version = await t.prisma.notificationDesignVersion.create({
      data: { designId, version: 1, designJson: sampleDesign(), createdBy: shop.shopkeeperId },
      select: { id: true },
    });
    const send = await t.prisma.notificationSend.create({
      data: { shopkeeperId: shop.shopkeeperId, roomId: shop.roomId, designVersionId: version.id },
      select: { id: true },
    });
    const shopName = (await t.prisma.shop.findUniqueOrThrow({ where: { id: shop.shopId }, select: { shopName: true } })).shopName;
    return { sendId: send.id, shopName };
  }

  const url = (sendId: string, signature: string | null) =>
    `/api/public/notification-images/${sendId}${signature === null ? "" : `?s=${signature}`}`;

  it("gives the design and the shop's name to anyone holding the signed address, with no sign-in", async () => {
    const { sendId, shopName } = await aSend();
    const res = await t.call("GET", url(sendId, signNotificationImage(sendId)));
    assert.equal(res.status, 200);
    assert.equal(res.json.data.designJson.canvas.width, 400);
    assert.equal(res.json.data.designJson.elements[0].content.text, "Big sale");
    assert.deepEqual(res.json.data.context, { shop: { name: shopName } });
    assert.match(res.headers.get("cache-control") ?? "", /public, max-age=86400, immutable/);
  });

  it("answers 404, and never the design, for a missing, wrong, or another send's signature", async () => {
    const first = await aSend();
    const second = await aSend();
    const attempts = [
      url(first.sendId, null),
      url(first.sendId, "A".repeat(43)),
      url(first.sendId, "short"),
      url(first.sendId, signNotificationImage(second.sendId)),
    ];
    for (const attempt of attempts) {
      const res = await t.call("GET", attempt);
      assert.equal(res.status, 404, attempt);
      assert.equal(JSON.stringify(res.json).includes("Big sale"), false, attempt);
    }
  });

  it("answers an unknown send exactly like a wrong signature, so ids cannot be probed", async () => {
    const { sendId } = await aSend();
    const unknown = "cm0000000000000000000000x";
    const wrong = await t.call("GET", url(sendId, "A".repeat(43)));
    const missing = await t.call("GET", url(unknown, signNotificationImage(unknown)));
    assert.equal(missing.status, 404);
    assert.deepEqual(missing.json, wrong.json);
  });

  it("rejects an id that could not be one of ours without touching the database", async () => {
    const res = await t.call("GET", `/api/public/notification-images/${encodeURIComponent("x' OR '1'='1")}?s=${"A".repeat(43)}`);
    assert.equal(res.status, 404);
  });
});
