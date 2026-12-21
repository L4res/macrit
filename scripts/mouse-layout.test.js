const test = require("node:test");
const assert = require("node:assert/strict");
const MouseLayout = require("../frontend/mouse-layout.js");

const { VIEW, CONSTANTS, BUTTONS, BY_ID } = MouseLayout;
const EPS = 0.5;
const near = (a, b) => Math.abs(a - b) <= EPS;

function rectsOverlap(a, b, gap = 0) {
  return (
    a.x < b.x + b.width + gap &&
    a.x + a.width + gap > b.x &&
    a.y < b.y + b.height + gap &&
    a.y + a.height + gap > b.y
  );
}

function rectDistance(a, b) {
  const dx = Math.max(a.x - (b.x + b.width), b.x - (a.x + a.width), 0);
  const dy = Math.max(a.y - (b.y + b.height), b.y - (a.y + a.height), 0);
  return Math.hypot(dx, dy);
}

function segmentIntersectsRect(seg, rect) {
  const minX = Math.min(seg.x1, seg.x2);
  const maxX = Math.max(seg.x1, seg.x2);
  const minY = Math.min(seg.y1, seg.y2);
  const maxY = Math.max(seg.y1, seg.y2);
  return (
    maxX > rect.x &&
    minX < rect.x + rect.width &&
    maxY > rect.y &&
    minY < rect.y + rect.height
  );
}

test("mouse layout table has M1..M5 in logical order with unique ids", () => {
  assert.deepEqual(BUTTONS.map((button) => button.id), ["M1", "M2", "M3", "M4", "M5"]);
  assert.equal(new Set(BUTTONS.map((button) => button.id)).size, 5);
  assert.equal(BY_ID.M1.locked, true);
  for (const button of BUTTONS) {
    assert.ok(["left", "right", "top"].includes(button.side));
    assert.ok(["horizontal", "vertical"].includes(button.axis));
    assert.ok(button.box.width >= 100);
    assert.ok(button.box.height >= 40);
  }
});

test("anchor point, line axis, legend box and physical button share the same axis", () => {
  for (const button of BUTTONS) {
    const boxCenter = MouseLayout.boxCenter(button.box);
    const region = button.region;
    const regionCenter = {
      x: region.x + region.width / 2,
      y: region.y + region.height / 2,
    };
    const anchor = button.axis === "horizontal" ? button.anchor.y : button.anchor.x;
    const lineAxis =
      button.axis === "horizontal"
        ? { a: button.line.y1, b: button.line.y2 }
        : { a: button.line.x1, b: button.line.x2 };
    const boxAxis = button.axis === "horizontal" ? boxCenter.y : boxCenter.x;

    assert.ok(
      near(anchor, lineAxis.a) && near(anchor, lineAxis.b),
      `${button.id}: line must sit on the anchor axis`,
    );
    assert.ok(near(anchor, boxAxis), `${button.id}: legend box must be centred on the axis`);
    assert.ok(
      near(anchor, button.axis === "horizontal" ? regionCenter.y : regionCenter.x),
      `${button.id}: axis must pass through the physical button centre`,
    );
    // The anchor is the centre of the physical button, both coordinates.
    assert.ok(near(button.anchor.x, regionCenter.x), `${button.id}: anchor x at button centre`);
    assert.ok(near(button.anchor.y, regionCenter.y), `${button.id}: anchor y at button centre`);
  }
});

test("callout boxes stay clear of the anchor dot, physical button, other boxes and edges", () => {
  // ViewBox bounds.
  for (const button of BUTTONS) {
    const box = button.box;
    assert.ok(box.x >= 0, `${button.id}: box left outside viewBox`);
    assert.ok(box.y >= 0, `${button.id}: box top outside viewBox`);
    assert.ok(box.x + box.width <= VIEW.width, `${button.id}: box right outside viewBox`);
    assert.ok(box.y + box.height <= VIEW.height, `${button.id}: box bottom outside viewBox`);
    assert.ok(box.x + box.width <= VIEW.width - 0.01);
  }

  for (const button of BUTTONS) {
    const r = button.anchorRadius;
    const dotRect = {
      x: button.anchor.x - r,
      y: button.anchor.y - r,
      width: r * 2,
      height: r * 2,
    };
    assert.ok(!rectsOverlap(button.box, dotRect), `${button.id}: box overlaps anchor marker`);
    assert.ok(
      !rectsOverlap(button.box, button.region),
      `${button.id}: box overlaps physical button`,
    );
    assert.ok(
      rectDistance(button.box, dotRect) >= CONSTANTS.minGapToDot - 0.001,
      `${button.id}: box must leave at least ${CONSTANTS.minGapToDot}px before the point`,
    );
    // No line crosses its own box, and no other box.
    assert.ok(!segmentIntersectsRect(button.line, button.box), `${button.id}: line inside own box`);
    for (const other of BUTTONS) {
      if (other.id === button.id) continue;
      assert.ok(
        !segmentIntersectsRect(button.line, other.box),
        `${button.id}: line crosses ${other.id} legend`,
      );
    }
  }

  // Minimum distance between any two boxes (M5/M4 included).
  for (let i = 0; i < BUTTONS.length; i += 1) {
    for (let j = i + 1; j < BUTTONS.length; j += 1) {
      const a = BUTTONS[i];
      const b = BUTTONS[j];
      assert.ok(
        !rectsOverlap(a.box, b.box, CONSTANTS.minBoxGap - 0.001),
        `${a.id}/${b.id}: boxes closer than ${CONSTANTS.minBoxGap}px`,
      );
      assert.ok(
        rectDistance(a.box, b.box) >= CONSTANTS.minBoxGap - 0.001,
        `${a.id}/${b.id}: box distance below ${CONSTANTS.minBoxGap}px`,
      );
    }
  }
  // Explicitly the M4/M5 pair requested in the task.
  assert.ok(
    rectDistance(BY_ID.M5.box, BY_ID.M4.box) >= CONSTANTS.minBoxGap - 0.001,
    "M5/M4 boxes must keep at least 12px",
  );
});

test("point and physical button hit areas are at least 24x24 and do not cover neighbouring boxes", () => {
  for (const button of BUTTONS) {
    assert.ok(button.hitBox.width >= CONSTANTS.hitSize - 0.001, `${button.id}: dot hit width`);
    assert.ok(button.hitBox.height >= CONSTANTS.hitSize - 0.001, `${button.id}: dot hit height`);
    assert.ok(
      button.physicalHit.width >= CONSTANTS.hitSize - 0.001,
      `${button.id}: physical hit width`,
    );
    assert.ok(
      button.physicalHit.height >= CONSTANTS.hitSize - 0.001,
      `${button.id}: physical hit height`,
    );
    for (const other of BUTTONS) {
      if (other.id === button.id) continue;
      assert.ok(
        !rectsOverlap(button.hitBox, other.box),
        `${button.id}: dot hit area overlaps ${other.id} box`,
      );
      assert.ok(
        !rectsOverlap(button.physicalHit, other.box),
        `${button.id}: physical hit area overlaps ${other.id} box`,
      );
      assert.ok(
        !rectsOverlap(button.hitBox, other.hitBox),
        `${button.id}: dot hit area overlaps ${other.id} dot hit area`,
      );
    }
  }
});

test("M4 and M5 are symmetric around the pair axis and inside the mouse body height", () => {
  const m4 = BY_ID.M4;
  const m5 = BY_ID.M5;
  const pairCenter = (m4.anchor.y + m5.anchor.y) / 2;
  const body = MouseLayout.MOUSE.body;
  assert.ok(m4.anchor.y > m5.anchor.y, "M4 is below M5");
  assert.ok(near(pairCenter - m5.anchor.y, m4.anchor.y - pairCenter), "symmetric M4/M5");
  assert.ok(m5.region.y >= body.y, "M5 inside body side");
  assert.ok(m4.region.y + m4.region.height <= body.y + body.height, "M4 inside body side");
  assert.equal(m5.side, "left");
  assert.equal(m4.side, "left");
});

test("anchor dot size is derived from the button and fits inside it at 100%, 125% and 150%", () => {
  const scales = [1, 1.25, 1.5];
  const dotButtons = BUTTONS.filter((button) => !button.locked);

  for (const button of dotButtons) {
    const diameter = button.anchorRadius * 2;
    if (button.id === "M2" || button.id === "M3") {
      assert.ok(near(diameter, 12), `${button.id}: dot diameter must stay at 12px`);
    }
    if (button.id === "M4" || button.id === "M5") {
      assert.ok(
        diameter <= button.region.width * CONSTANTS.dotDiameterRatio + 1e-9,
        `${button.id}: dot diameter ${diameter} must be at most 55% of button width ${button.region.width}`,
      );
      assert.ok(diameter >= CONSTANTS.dotMinDiameter - 1e-9, `${button.id}: dot too small`);
      assert.ok(diameter <= CONSTANTS.dotMaxDiameter + 1e-9, `${button.id}: dot too large`);
    }
  }

  for (const scale of scales) {
    for (const button of dotButtons) {
      const r = button.anchorRadius;
      const region = button.region;
      const scaledRegion = {
        x: region.x * scale,
        y: region.y * scale,
        width: region.width * scale,
        height: region.height * scale,
      };
      const dot = {
        x: (button.anchor.x - r) * scale,
        y: (button.anchor.y - r) * scale,
        width: r * 2 * scale,
        height: r * 2 * scale,
      };
      assert.ok(
        dot.x > scaledRegion.x &&
          dot.y > scaledRegion.y &&
          dot.x + dot.width < scaledRegion.x + scaledRegion.width &&
          dot.y + dot.height < scaledRegion.y + scaledRegion.height,
        `${button.id} at ${scale * 100}%: dot must stay strictly inside the button without touching its edges`,
      );
      const dotCenter = { x: dot.x + dot.width / 2, y: dot.y + dot.height / 2 };
      const regionCenter = {
        x: scaledRegion.x + scaledRegion.width / 2,
        y: scaledRegion.y + scaledRegion.height / 2,
      };
      assert.ok(
        near(dotCenter.x, regionCenter.x) && near(dotCenter.y, regionCenter.y),
        `${button.id} at ${scale * 100}%: dot must be centered on the button`,
      );
    }
  }

  assert.equal(MouseLayout.dotRadiusFor({ width: 7, height: 20 }), 2);
  assert.equal(MouseLayout.dotRadiusFor({ width: 100, height: 100 }), 6);
});

test("fitScale never enlarges and fits both dimensions", () => {
  assert.equal(MouseLayout.fitScale(1000, 800), 1);
  const scale = MouseLayout.fitScale(VIEW.width / 2, 800);
  assert.equal(scale, 0.5);
  assert.ok(VIEW.width * scale <= VIEW.width / 2 + 1e-6);
  assert.ok(VIEW.height * scale <= 800);
  const heightScale = MouseLayout.fitScale(1000, 209);
  assert.equal(heightScale, 0.5);
});
