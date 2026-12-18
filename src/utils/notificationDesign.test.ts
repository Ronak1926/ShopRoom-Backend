import assert from "node:assert/strict";
import { describe, it } from "node:test";
import type { NotificationDesign } from "../schemas/notification.schema.js";
import { buildBlankDesign, designHasContent } from "./notificationDesign.js";

type Node = NotificationDesign["elements"][number];

const FRAME = { x: 0, y: 0, width: 100, height: 40, rotation: 0, scaleX: 1, scaleY: 1, zIndex: 0 };

function node(overrides: Partial<Node> = {}): Node {
  return { id: "n1", type: "TEXT", frame: FRAME, visible: true, locked: false, ...overrides };
}

function design(elements: Node[], background?: NotificationDesign["canvas"]["background"]): NotificationDesign {
  const blank = buildBlankDesign({ id: "d1", name: "Test", category: "OFFER" });
  return { ...blank, elements, canvas: { ...blank.canvas, ...(background ? { background } : {}) } };
}

describe("designHasContent", () => {
  it("is false for a blank canvas, which would reach customers as an empty banner", () => {
    assert.equal(designHasContent(buildBlankDesign({ id: "d1", name: "Blank", category: "CUSTOM" })), false);
  });

  it("is true once the design has a visible element", () => {
    assert.equal(designHasContent(design([node()])), true);
  });

  it("is false when every element is hidden", () => {
    assert.equal(designHasContent(design([node({ visible: false }), node({ id: "n2", visible: false })])), false);
  });

  it("looks inside containers: a container of hidden things shows nothing, one with a visible child does", () => {
    const hiddenChild = node({ id: "box", type: "CONTAINER", children: [node({ id: "c1", visible: false })] });
    const visibleChild = node({ id: "box", type: "CONTAINER", children: [node({ id: "c1" })] });
    assert.equal(designHasContent(design([hiddenChild])), false);
    assert.equal(designHasContent(design([visibleChild])), true);
  });

  it("counts a gradient, picture or pattern background as content, but not a plain colour", () => {
    assert.equal(designHasContent(design([], { type: "GRADIENT" })), true);
    assert.equal(designHasContent(design([], { type: "IMAGE" })), true);
    assert.equal(designHasContent(design([], { type: "PATTERN" })), true);
    assert.equal(designHasContent(design([], { type: "SOLID", color: "#FF0000" })), false);
  });
});
