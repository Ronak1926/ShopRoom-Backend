import assert from "node:assert/strict";
import { afterEach, beforeEach, describe, it } from "node:test";
import { isValidNotificationImageSignature, signNotificationImage } from "./notificationImageToken.js";

describe("notification image signature", () => {
  const original = process.env.JWT_SECRET;
  beforeEach(() => {
    process.env.JWT_SECRET = "test-secret-for-image-signatures";
  });
  afterEach(() => {
    if (original === undefined) delete process.env.JWT_SECRET;
    else process.env.JWT_SECRET = original;
  });

  it("accepts the signature it made for the same send", () => {
    const signature = signNotificationImage("send_1");
    assert.equal(isValidNotificationImageSignature("send_1", signature), true);
  });

  it("is a URL-safe string", () => {
    assert.match(signNotificationImage("send_1"), /^[A-Za-z0-9_-]{43}$/);
  });

  it("does not let one send's signature open another send", () => {
    assert.equal(isValidNotificationImageSignature("send_2", signNotificationImage("send_1")), false);
  });

  it("rejects an empty, short, long or garbled signature without throwing", () => {
    const good = signNotificationImage("send_1");
    for (const bad of ["", "abc", `${good}A`, good.slice(1), good.replace(/.$/, good.endsWith("A") ? "B" : "A"), "!!!!"]) {
      assert.equal(isValidNotificationImageSignature("send_1", bad), false, JSON.stringify(bad));
    }
  });

  it("changes when the server secret changes", () => {
    const signature = signNotificationImage("send_1");
    process.env.JWT_SECRET = "a-different-secret";
    assert.equal(isValidNotificationImageSignature("send_1", signature), false);
  });
});
