/* Single source of truth for the mouse diagram (device screen, Mouse tab).
 * Shared between the UI (browser global) and the Node tests. All coordinates
 * are in the SVG viewBox of the diagram; the overlay with callout boxes,
 * lines, dots and hit areas is placed in the same coordinate system, and the
 * whole diagram scales as one unit to fit the available canvas.
 *
 * Rule A1: for every button the anchor point (dot / lock centre), the callout
 * line axis, the centre of the legend box and the centre of the physical
 * button region are the same point (within 0.5 px), by construction. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MacritMouseLayout = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const VIEW = { width: 660, height: 418 };

  const CONSTANTS = {
    // Fixed pixel sizes: they do not grow when the mouse drawing is enlarged.
    boxPaddingX: 10,
    boxPaddingY: 6,
    boxWidth: 200,
    boxHeight: 46,
    titleLineHeight: 17,
    subtitleLineHeight: 15,
    labelGap: 2,
    lineThickness: 1.5,
    dotDiameterRatio: 0.55,
    dotMinDiameter: 4,
    dotMaxDiameter: 12,
    lockRadius: 18,
    lineLength: 56, // horizontal gap between box edge and dot edge (M4/M5/M2)
    minGapToDot: 10,
    minBoxGap: 12,
    hitSize: 24,
    viewMarginTop: 14,
    viewMarginSide: 18.5,
  };

  // Mouse geometry, drawn 25% larger than the previous 200x340 CSS drawing
  // (old body 136x264 px -> new 170x330 px).
  const MOUSE = {
    centerX: 346,
    body: { x: 261, y: 70, width: 170, height: 330, rx: 77 },
    splitY: 207,
    m1Path: "M 261 207 L 261 146.3 Q 261 89.3 304 76.8 L 346 70 L 346 207 Z",
    m2Path: "M 346 70 L 388 76.8 Q 431 89.3 431 146.3 L 431 207 L 346 207 Z",
    wheel: { x: 330, y: 116, width: 32, height: 64, rx: 8 },
    sideM5: { x: 252, y: 193, width: 9, height: 38, rx: 2.5 },
    sideM4: { x: 252, y: 253, width: 9, height: 38, rx: 2.5 },
  };

  function rectCenter(rect) {
    return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 };
  }

  // Anchor dot diameter is derived from the physical button's shortest side
  // (55%), clamped so small side buttons stay legible and large buttons keep
  // the established 12 px dot (M2/M3 unchanged).
  function dotRadiusFor(region) {
    const shortest = Math.min(region.width, region.height);
    const diameter = Math.min(
      CONSTANTS.dotMaxDiameter,
      Math.max(CONSTANTS.dotMinDiameter, shortest * CONSTANTS.dotDiameterRatio),
    );
    return diameter / 2;
  }

  function boxFor(side, anchor, width, height, topY) {
    if (side === "left") {
      return {
        x: CONSTANTS.viewMarginSide,
        y: anchor.y - height / 2,
        width,
        height,
      };
    }
    if (side === "right") {
      return {
        x: VIEW.width - CONSTANTS.viewMarginSide - width,
        y: anchor.y - height / 2,
        width,
        height,
      };
    }
    return {
      x: anchor.x - width / 2,
      y: topY,
      width,
      height,
    };
  }

  function lineFor(side, anchor, box, anchorRadius) {
    if (side === "left") {
      return {
        x1: box.x + box.width,
        y1: anchor.y,
        x2: anchor.x - anchorRadius,
        y2: anchor.y,
      };
    }
    if (side === "right") {
      return {
        x1: anchor.x + anchorRadius,
        y1: anchor.y,
        x2: box.x,
        y2: anchor.y,
      };
    }
    return {
      x1: anchor.x,
      y1: box.y + box.height,
      x2: anchor.x,
      y2: anchor.y - anchorRadius,
    };
  }

  function makeButton(id, options) {
    const {
      side,
      region,
      anchor,
      anchorRadius = dotRadiusFor(region),
      boxY = null,
      svg,
      locked = false,
    } = options;
    const box = boxFor(
      side,
      anchor,
      CONSTANTS.boxWidth,
      CONSTANTS.boxHeight,
      boxY === null ? CONSTANTS.viewMarginTop : boxY,
    );
    const line = lineFor(side, anchor, box, anchorRadius);
    const axis = side === "top" ? "vertical" : "horizontal";
    const hitSize = locked
      ? anchorRadius * 2
      : Math.max(CONSTANTS.hitSize, anchorRadius * 2);
    return {
      id,
      side,
      axis,
      locked,
      region,
      center: rectCenter(region),
      anchor,
      anchorRadius,
      box,
      line,
      hitBox: {
        x: anchor.x - hitSize / 2,
        y: anchor.y - hitSize / 2,
        width: hitSize,
        height: hitSize,
      },
      physicalHit: options.physicalHit || region,
      svg,
    };
  }

  const M1_REGION = {
    x: MOUSE.body.x,
    y: MOUSE.body.y,
    width: MOUSE.body.width / 2,
    height: MOUSE.splitY - MOUSE.body.y,
  };
  const M2_REGION = {
    x: MOUSE.centerX,
    y: MOUSE.body.y,
    width: MOUSE.body.width / 2,
    height: MOUSE.splitY - MOUSE.body.y,
  };
  const M3_REGION = { ...MOUSE.wheel };
  const M4_REGION = { ...MOUSE.sideM4 };
  const M5_REGION = { ...MOUSE.sideM5 };
  const sideAnchorX = MOUSE.sideM4.x + MOUSE.sideM4.width / 2;

  // DOM order is the Tab order: M1, M2, M3, M4, M5.
  const BUTTONS = [
    makeButton("M1", {
      side: "left",
      region: M1_REGION,
      anchor: rectCenter(M1_REGION),
      anchorRadius: CONSTANTS.lockRadius,
      locked: true,
      svg: { tag: "path", d: MOUSE.m1Path },
      physicalHit: M1_REGION,
    }),
    makeButton("M2", {
      side: "right",
      region: M2_REGION,
      anchor: rectCenter(M2_REGION),
      svg: { tag: "path", d: MOUSE.m2Path },
    }),
    makeButton("M3", {
      side: "top",
      region: M3_REGION,
      anchor: rectCenter(M3_REGION),
      boxY: CONSTANTS.viewMarginTop,
      svg: { tag: "rect", ...MOUSE.wheel },
    }),
    makeButton("M4", {
      side: "left",
      region: M4_REGION,
      anchor: { x: sideAnchorX, y: rectCenter(M4_REGION).y },
      svg: { tag: "rect", ...MOUSE.sideM4 },
      physicalHit: {
        x: sideAnchorX - CONSTANTS.hitSize / 2,
        y: M4_REGION.y,
        width: CONSTANTS.hitSize,
        height: M4_REGION.height,
      },
    }),
    makeButton("M5", {
      side: "left",
      region: M5_REGION,
      anchor: { x: sideAnchorX, y: rectCenter(M5_REGION).y },
      svg: { tag: "rect", ...MOUSE.sideM5 },
      physicalHit: {
        x: sideAnchorX - CONSTANTS.hitSize / 2,
        y: M5_REGION.y,
        width: CONSTANTS.hitSize,
        height: M5_REGION.height,
      },
    }),
  ];

  const BY_ID = {};
  for (const button of BUTTONS) BY_ID[button.id] = button;

  // Nearest scale that fits the whole diagram in the available area, never
  // enlarging past 1:1 (the base drawing is already 25% larger).
  function fitScale(availableWidth, availableHeight) {
    if (!(availableWidth > 0) || !(availableHeight > 0)) return 1;
    return Math.min(1, availableWidth / VIEW.width, availableHeight / VIEW.height);
  }

  function boxCenter(box) {
    return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
  }

  return {
    VIEW,
    CONSTANTS,
    MOUSE,
    BUTTONS,
    BY_ID,
    fitScale,
    boxCenter,
    dotRadiusFor,
  };
});
