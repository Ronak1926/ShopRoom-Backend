import assert from "node:assert/strict";
import { after, before, beforeEach, describe, it } from "node:test";
import { createCustomer, createShop, integrationConfigured, resetDatabase } from "../test/integration.js";
import { startTestApp, type TestApp } from "../test/http.js";
import { encryptText } from "../utils/crypto.js";

const enabled = integrationConfigured();

describe("customer preferences, shop mutes, devices and the joined-rooms list", { skip: !enabled }, () => {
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

  async function setup() {
    const shop = await createShop(t.prisma);
    const me = await createCustomer(t.prisma, { member: { roomId: shop.roomId }, devices: 2 });
    const other = await createCustomer(t.prisma, { member: { roomId: shop.roomId }, devices: 1 });
    return { shop, me, other, token: t.customerToken(me.customerId), otherToken: t.customerToken(other.customerId) };
  }
  const rooms = async (token: string) => (await t.call("GET", "/api/customers/me/rooms", { token })).json.rooms as Array<Record<string, unknown>>;

  describe("joined rooms", () => {
    it("says whether the shop is muted and has no preview or unread count in an empty room", async () => {
      const { token } = await setup();
      const [room] = await rooms(token);
      assert.equal(room.notificationsEnabled, true);
      assert.equal(room.lastMessage, null);
      assert.equal(room.unreadCount, 0);
    });

    it("shows the newest visible message and counts what others wrote since the room was last read", async () => {
      const { shop, me, other, token } = await setup();
      const t0 = Date.now();
      const at = (minutesAgo: number) => new Date(t0 - minutesAgo * 60_000);
      await t.prisma.message.createMany({
        data: [
          // Stored the way the chat service stores them: encrypted.
          { roomId: shop.roomId, senderType: "SHOPKEEPER", shopkeeperId: shop.shopkeeperId, text: encryptText("Sale starts today"), createdAt: at(50) },
          { roomId: shop.roomId, senderType: "CUSTOMER", customerId: other.customerId, text: encryptText("Nice!"), createdAt: at(40) },
          { roomId: shop.roomId, senderType: "CUSTOMER", customerId: me.customerId, text: encryptText("My own message"), createdAt: at(30) },
          { roomId: shop.roomId, senderType: "SHOPKEEPER", shopkeeperId: shop.shopkeeperId, text: encryptText("Deleted one"), createdAt: at(20), deletedForEveryone: true },
          { roomId: shop.roomId, senderType: "SHOPKEEPER", shopkeeperId: shop.shopkeeperId, text: encryptText("Last call for the sale"), createdAt: at(10) },
        ],
      });
      const [room] = await rooms(token);
      assert.deepEqual(room.lastMessage && { text: (room.lastMessage as { text: string }).text, fromShop: (room.lastMessage as { fromShop: boolean }).fromShop }, { text: "Last call for the sale", fromShop: true });
      assert.equal(room.unreadCount, 3, "two shop messages and one from the other customer; not my own, not the deleted one");

      await t.prisma.roomViewerState.create({ data: { roomId: shop.roomId, viewerKey: me.customerId, customerId: me.customerId, lastReadAt: at(35) } });
      assert.equal((await rooms(token))[0].unreadCount, 1, "only the message after the read point");

      await t.prisma.roomViewerState.update({ where: { roomId_viewerKey: { roomId: shop.roomId, viewerKey: me.customerId } }, data: { lastReadAt: new Date() } });
      assert.equal((await rooms(token))[0].unreadCount, 0, "all read");
    });

    it("shows readable text, never the stored ciphertext, and still reads messages saved before encryption existed", async () => {
      const { shop, token } = await setup();
      const message = "Fresh mangoes just arrived, come early!";
      await t.prisma.message.create({ data: { roomId: shop.roomId, senderType: "SHOPKEEPER", shopkeeperId: shop.shopkeeperId, text: encryptText(message) } });
      const [room] = await rooms(token);
      assert.equal((room.lastMessage as { text: string }).text, message);
      assert.notEqual((await t.prisma.message.findFirstOrThrow({ where: { roomId: shop.roomId } })).text, message, "the stored value is ciphertext");

      await t.prisma.message.create({ data: { roomId: shop.roomId, senderType: "SHOPKEEPER", shopkeeperId: shop.shopkeeperId, text: "An old plain text message", createdAt: new Date(Date.now() + 1000) } });
      assert.equal(((await rooms(token))[0].lastMessage as { text: string }).text, "An old plain text message");
    });

    it("leaves out messages the customer cleared or hid", async () => {
      const { shop, me, token } = await setup();
      const old = await t.prisma.message.create({ data: { roomId: shop.roomId, senderType: "SHOPKEEPER", shopkeeperId: shop.shopkeeperId, text: "Old news", createdAt: new Date(Date.now() - 3_600_000) } });
      const hidden = await t.prisma.message.create({ data: { roomId: shop.roomId, senderType: "SHOPKEEPER", shopkeeperId: shop.shopkeeperId, text: "Hidden for me" } });
      await t.prisma.messageHiddenFor.create({ data: { messageId: hidden.id, viewerKey: me.customerId } });
      await t.prisma.roomViewerState.create({ data: { roomId: shop.roomId, viewerKey: me.customerId, customerId: me.customerId, clearedAt: new Date(Date.now() - 60_000) } });
      const [room] = await rooms(token);
      assert.equal(room.lastMessage, null, `${old.id} is before the clear and the other is hidden`);
      assert.equal(room.unreadCount, 0);
    });

    it("caps the unread count so a busy room stays cheap to count", async () => {
      const { shop, token } = await setup();
      await t.prisma.message.createMany({
        data: Array.from({ length: 120 }, (_, i) => ({ roomId: shop.roomId, senderType: "SHOPKEEPER" as const, shopkeeperId: shop.shopkeeperId, text: `m${i}`, createdAt: new Date(Date.now() - (120 - i) * 1000) })),
      });
      assert.equal((await rooms(token))[0].unreadCount, 99);
    });
  });

  describe("muting a shop", () => {
    it("mutes and unmutes only the caller's own membership", async () => {
      const { shop, me, other, token } = await setup();
      const res = await t.call("PATCH", `/api/customers/me/rooms/${shop.roomId}`, { token, body: { notificationsEnabled: false } });
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal((await rooms(token))[0].notificationsEnabled, false);
      const theirs = await t.prisma.membership.findFirstOrThrow({ where: { customerId: other.customerId } });
      assert.equal(theirs.notificationsEnabled, true, "someone else's membership is untouched");
      assert.equal((await t.prisma.membership.findFirstOrThrow({ where: { customerId: me.customerId } })).notificationsEnabled, false);

      await t.call("PATCH", `/api/customers/me/rooms/${shop.roomId}`, { token, body: { notificationsEnabled: true } });
      assert.equal((await rooms(token))[0].notificationsEnabled, true);
    });

    it("refuses a room the customer has not joined, a bad body, and no session", async () => {
      const { shop, token } = await setup();
      const stranger = await createCustomer(t.prisma);
      const strangerToken = t.customerToken(stranger.customerId);
      assert.equal((await t.call("PATCH", `/api/customers/me/rooms/${shop.roomId}`, { token: strangerToken, body: { notificationsEnabled: false } })).status, 404);
      assert.equal((await t.call("PATCH", `/api/customers/me/rooms/${shop.roomId}`, { token, body: { notificationsEnabled: "no" } })).status, 400);
      assert.equal((await t.call("PATCH", `/api/customers/me/rooms/${shop.roomId}`, { token, body: {} })).status, 400);
      assert.equal((await t.call("PATCH", `/api/customers/me/rooms/${shop.roomId}`, { body: { notificationsEnabled: false } })).status, 401);
    });
  });

  describe("preferences", () => {
    const get = (token: string) => t.call("GET", "/api/customers/me/preferences", { token });
    const patch = (token: string, body: unknown) => t.call("PATCH", "/api/customers/me/preferences", { token, body });

    it("starts with quiet hours off, no distance limit, and the choices on offer", async () => {
      const { token } = await setup();
      const res = await get(token);
      assert.equal(res.status, 200);
      assert.equal(res.json.data.quietHours.enabled, false);
      assert.equal(res.json.data.maxOfferRadiusKm, null);
      assert.deepEqual(res.json.data.radiusChoicesKm, [1, 2, 5, 10, 25, 50]);
    });

    it("saves quiet hours, the distance limit and the UTC offset, and reads them back", async () => {
      const { me, token } = await setup();
      const res = await patch(token, { quietHours: { enabled: true, startMin: 22 * 60, endMin: 7 * 60 }, maxOfferRadiusKm: 5, utcOffsetMin: 330 });
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.deepEqual(res.json.data.quietHours, { enabled: true, startMin: 1320, endMin: 420 });
      assert.equal(res.json.data.maxOfferRadiusKm, 5);
      const row = await t.prisma.customer.findUniqueOrThrow({ where: { id: me.customerId } });
      assert.deepEqual([row.quietStartMin, row.quietEndMin, row.utcOffsetMin, row.maxOfferRadiusKm], [1320, 420, 330, 5]);

      const off = await patch(token, { quietHours: { enabled: false, startMin: 1320, endMin: 420 }, maxOfferRadiusKm: null });
      assert.equal(off.json.data.quietHours.enabled, false);
      assert.equal(off.json.data.maxOfferRadiusKm, null);
      const cleared = await t.prisma.customer.findUniqueOrThrow({ where: { id: me.customerId } });
      assert.deepEqual([cleared.quietStartMin, cleared.quietEndMin, cleared.maxOfferRadiusKm], [null, null, null]);
    });

    it("changes only what was sent", async () => {
      const { token } = await setup();
      await patch(token, { maxOfferRadiusKm: 10 });
      await patch(token, { utcOffsetMin: -300 });
      assert.equal((await get(token)).json.data.maxOfferRadiusKm, 10);
    });

    it("rejects values that make no sense", async () => {
      const { token } = await setup();
      for (const body of [
        {},
        { quietHours: { enabled: true, startMin: 600, endMin: 600 } },
        { quietHours: { enabled: true, startMin: -1, endMin: 60 } },
        { quietHours: { enabled: true, startMin: 60, endMin: 1440 } },
        { maxOfferRadiusKm: 3 },
        { maxOfferRadiusKm: "5" },
        { utcOffsetMin: 9999 },
        { utcOffsetMin: 1.5 },
      ]) {
        assert.equal((await patch(token, body)).status, 400, JSON.stringify(body));
      }
      assert.equal((await t.call("GET", "/api/customers/me/preferences")).status, 401);
    });

    it("never changes another customer's preferences", async () => {
      const { other, token } = await setup();
      await patch(token, { maxOfferRadiusKm: 1 });
      assert.equal((await t.prisma.customer.findUniqueOrThrow({ where: { id: other.customerId } })).maxOfferRadiusKm, null);
    });
  });

  describe("devices", () => {
    it("lists the caller's devices without their push tokens", async () => {
      const { token } = await setup();
      const res = await t.call("GET", "/api/customers/me/devices", { token });
      assert.equal(res.status, 200);
      assert.equal(res.json.data.devices.length, 2);
      assert.ok(!JSON.stringify(res.json).includes("token-"), "the push token is never returned");
      for (const d of res.json.data.devices) assert.deepEqual(Object.keys(d).sort(), ["addedAt", "device", "id", "lastSeenAt", "platform"]);
    });

    it("removes one of the caller's devices and nothing else", async () => {
      const { me, other, token } = await setup();
      const mine = await t.prisma.customerDevice.findMany({ where: { customerId: me.customerId } });
      const res = await t.call("DELETE", `/api/customers/me/devices/${mine[0].id}`, { token });
      assert.equal(res.status, 200, JSON.stringify(res.json));
      assert.equal(await t.prisma.customerDevice.count({ where: { customerId: me.customerId } }), 1);
      assert.equal(await t.prisma.customerDevice.count({ where: { customerId: other.customerId } }), 1, "the other customer's device stays");
    });

    it("refuses someone else's device, an unknown one, and no session", async () => {
      const { other, token } = await setup();
      const theirs = await t.prisma.customerDevice.findFirstOrThrow({ where: { customerId: other.customerId } });
      assert.equal((await t.call("DELETE", `/api/customers/me/devices/${theirs.id}`, { token })).status, 404);
      assert.equal(await t.prisma.customerDevice.count({ where: { id: theirs.id } }), 1);
      assert.equal((await t.call("DELETE", "/api/customers/me/devices/not-a-device", { token })).status, 404);
      assert.equal((await t.call("DELETE", `/api/customers/me/devices/${theirs.id}`)).status, 401);
    });
  });
});
