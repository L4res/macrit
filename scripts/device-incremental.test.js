const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const DeviceIncremental = require("../frontend/device-incremental.js");

const profileId = "default";

function macro(id, name = `Macro ${id}`, overrides = {}) {
  return {
    id,
    profileId,
    name,
    macroType: "once",
    actions: [{ kind: "key", id: "KeyA", down: true }],
    ...overrides,
  };
}

function binding(device, buttonId, macroId, overrides = {}) {
  return { profileId, device, buttonId, macroId, disabled: false, ...overrides };
}

function snapshot(overrides = {}) {
  return {
    device: "keyboard",
    profileId,
    macros: [macro("m1", "Macro Um"), macro("m2", "Macro Dois"), macro("m3", "Macro Três")],
    bindings: [],
    enginePaused: false,
    search: "",
    ...overrides,
  };
}

test("binding keys and fingerprints are scoped by profile, device and button", () => {
  assert.equal(DeviceIncremental.bindingKey("keyboard", "KeyQ"), "keyboard:KeyQ");
  assert.equal(DeviceIncremental.bindingKey("mouse", "M4"), "mouse:M4");

  const macros = [macro("m1", "Um"), macro("m2", "Dois")];
  const bindings = [
    binding("keyboard", "KeyQ", "m1"),
    binding("keyboard", "KeyE", "m2", { disabled: true }),
    binding("keyboard", "KeyR", "m1", { profileId: "other" }),
  ];

  assert.equal(
    DeviceIncremental.bindingFingerprint("keyboard", "KeyQ", bindings, macros, profileId),
    "macro:m1:Um",
  );
  assert.equal(
    DeviceIncremental.bindingFingerprint("keyboard", "KeyE", bindings, macros, profileId),
    "disabled",
  );
  assert.equal(
    DeviceIncremental.bindingFingerprint("keyboard", "KeyT", bindings, macros, profileId),
    "default",
  );
  assert.equal(
    DeviceIncremental.bindingFingerprint("keyboard", "KeyR", bindings, macros, profileId),
    "default",
  );
  assert.equal(
    DeviceIncremental.bindingFingerprint("keyboard", "KeyR", bindings, macros, "other"),
    "macro:m1:Um",
  );

  // Renaming the macro changes the fingerprint so the button label updates,
  // while an unrelated macro change does not.
  assert.equal(
    DeviceIncremental.bindingFingerprint(
      "keyboard",
      "KeyQ",
      bindings,
      [macro("m1", "Renomeada"), macros[1]],
      profileId,
    ),
    "macro:m1:Renomeada",
  );
});

test("active bindings and badges follow the first active binding per device", () => {
  const bindings = [
    binding("mouse", "M4", "m1"),
    binding("keyboard", "KeyE", "m1", { disabled: true }),
    binding("keyboard", "KeyQ", "m1"),
    binding("keyboard", "KeyW", "m1"),
    binding("mouse", "M5", "m1"),
    binding("keyboard", "KeyR", "m2", { profileId: "other" }),
  ];
  assert.deepEqual(DeviceIncremental.macroActiveBindings("m1", bindings, profileId), [
    "mouse:M4",
    "keyboard:KeyQ",
  ]);
  assert.deepEqual(DeviceIncremental.macroActiveBindings("m2", bindings, profileId), []);
  assert.equal(DeviceIncremental.activeBindingCount(bindings, "keyboard", profileId), 2);
  assert.equal(DeviceIncremental.activeBindingCount(bindings, "mouse", profileId), 2);
  assert.equal(DeviceIncremental.activeBindingCount(bindings, "keyboard", "other"), 1);
});

test("macro item signatures change only for visible information of that macro", () => {
  const bindings = [binding("keyboard", "KeyQ", "m1")];
  const base = DeviceIncremental.macroItemSignature(macro("m1", "Um", { actions: [1, 2] }), bindings, profileId, false);
  assert.equal(
    base,
    DeviceIncremental.macroItemSignature(macro("m1", "Um", { actions: [1, 2] }), bindings, profileId, false),
  );
  assert.notEqual(
    base,
    DeviceIncremental.macroItemSignature(macro("m1", "Outro", { actions: [1, 2] }), bindings, profileId, false),
  );
  assert.notEqual(
    base,
    DeviceIncremental.macroItemSignature(macro("m1", "Um", { actions: [1, 2, 3] }), bindings, profileId, false),
  );
  assert.notEqual(
    base,
    DeviceIncremental.macroItemSignature(macro("m1", "Um", { actions: [1, 2] }), bindings, profileId, true),
  );
  assert.notEqual(
    base,
    DeviceIncremental.macroItemSignature(
      macro("m1", "Um", { actions: [1, 2] }),
      [binding("keyboard", "KeyQ", "m1", { disabled: true })],
      profileId,
      false,
    ),
  );
  assert.notEqual(
    base,
    DeviceIncremental.macroItemSignature(
      macro("m1", "Um", { actions: [1, 2] }),
      [binding("mouse", "M4", "m1")],
      profileId,
      false,
    ),
  );
  assert.equal(
    base,
    DeviceIncremental.macroItemSignature(
      macro("m1", "Um", { actions: [1, 2] }),
      [binding("keyboard", "KeyQ", "m1"), binding("mouse", "M4", "m2")],
      profileId,
      false,
    ),
  );
});

test("macro list plans keep existing nodes, create only new ones and remove only removed ones", () => {
  assert.deepEqual(DeviceIncremental.macroListPlan(["a", "b", "c"], ["a", "b", "c"]), {
    keep: ["a", "b", "c"],
    create: [],
    remove: [],
    reordered: false,
  });
  assert.deepEqual(DeviceIncremental.macroListPlan(["a", "b"], ["b", "a"]), {
    keep: ["b", "a"],
    create: [],
    remove: [],
    reordered: true,
  });
  assert.deepEqual(DeviceIncremental.macroListPlan(["a", "b", "c"], ["c", "a", "d"]), {
    keep: ["c", "a"],
    create: ["d"],
    remove: ["b"],
    reordered: true,
  });
});

test("diff after binding a key reports only the touched button, macro and counter", () => {
  const prev = snapshot({ bindings: [] });
  const next = snapshot({ bindings: [binding("keyboard", "KeyE", "m2")] });
  const diff = DeviceIncremental.diffDeviceState(prev, next);

  assert.deepEqual(diff.changedButtons, [{ device: "keyboard", buttonId: "KeyE" }]);
  assert.deepEqual(diff.changedMacros, ["m2"]);
  assert.deepEqual(diff.addedMacros, []);
  assert.deepEqual(diff.removedMacros, []);
  assert.equal(diff.listChanged, false);
  assert.equal(diff.macroOrderChanged, false);
  assert.deepEqual(diff.countChanges, { keyboard: { before: 0, after: 1 } });
  assert.deepEqual(diff.hintsChanged, ["keyboard"]);
  assert.equal(diff.profileChanged, false);
  assert.equal(diff.enginePausedChanged, false);
  assert.equal(diff.searchChanged, false);
});

test("diff after replacing a binding on one key reports both macros but keeps the count", () => {
  const prev = snapshot({ bindings: [binding("keyboard", "KeyQ", "m1")] });
  const next = snapshot({ bindings: [binding("keyboard", "KeyQ", "m3")] });
  const diff = DeviceIncremental.diffDeviceState(prev, next);

  assert.deepEqual(diff.changedButtons, [{ device: "keyboard", buttonId: "KeyQ" }]);
  assert.deepEqual(diff.changedMacros.sort(), ["m1", "m3"]);
  assert.equal(diff.listChanged, false);
  assert.deepEqual(diff.countChanges, {});
  // The hint text on the device still belongs to the affected button.
  assert.deepEqual(diff.hintsChanged, ["keyboard"]);
});

test("diff after reset, disable and unbind touches only the affected device/macros", () => {
  const bindings = [
    binding("keyboard", "KeyE", "m2"),
    binding("keyboard", "KeyQ", "m1"),
    binding("mouse", "M4", "m1"),
  ];
  const prev = snapshot({ bindings, device: "keyboard" });

  const reset = DeviceIncremental.diffDeviceState(
    prev,
    snapshot({ bindings: bindings.filter((b) => b.buttonId !== "KeyQ"), device: "keyboard" }),
  );
  assert.deepEqual(reset.changedButtons, [{ device: "keyboard", buttonId: "KeyQ" }]);
  assert.deepEqual(reset.changedMacros, ["m1"]);
  assert.deepEqual(reset.countChanges, { keyboard: { before: 2, after: 1 } });
  assert.deepEqual(reset.hintsChanged, ["keyboard"]);

  const disabledBindings = bindings.map((b) =>
    b.device === "keyboard" && b.buttonId === "KeyE" ? { ...b, disabled: true } : b,
  );
  const disabled = DeviceIncremental.diffDeviceState(
    prev,
    snapshot({ bindings: disabledBindings, device: "keyboard" }),
  );
  assert.deepEqual(disabled.changedButtons, [{ device: "keyboard", buttonId: "KeyE" }]);
  assert.deepEqual(disabled.changedMacros, ["m2"]);
  assert.deepEqual(disabled.countChanges, { keyboard: { before: 2, after: 1 } });
  assert.deepEqual(disabled.hintsChanged, ["keyboard"]);

  // Unbinding a macro from the list can clear one binding on each device.
  const unbound = DeviceIncremental.diffDeviceState(
    prev,
    snapshot({ bindings: bindings.filter((b) => b.macroId !== "m1"), device: "keyboard" }),
  );
  assert.deepEqual(
    unbound.changedButtons.sort((a, b) => a.device.localeCompare(b.device)),
    [
      { device: "keyboard", buttonId: "KeyQ" },
      { device: "mouse", buttonId: "M4" },
    ],
  );
  assert.deepEqual(unbound.changedMacros, ["m1"]);
  assert.deepEqual(unbound.countChanges, {
    keyboard: { before: 2, after: 1 },
    mouse: { before: 1, after: 0 },
  });
  assert.deepEqual(unbound.hintsChanged.sort(), ["keyboard", "mouse"]);
});

test("diff after deleting, reordering and searching macros keeps the containers untouched", () => {
  const prev = snapshot({ device: "keyboard", bindings: [binding("keyboard", "KeyQ", "m3")] });

  const deleted = DeviceIncremental.diffDeviceState(
    prev,
    snapshot({
      device: "keyboard",
      macros: prev.macros.filter((m) => m.id !== "m3"),
      bindings: [],
    }),
  );
  assert.deepEqual(deleted.removedMacros, ["m3"]);
  assert.deepEqual(deleted.changedMacros.sort(), ["m3"]);
  assert.deepEqual(deleted.changedButtons, [{ device: "keyboard", buttonId: "KeyQ" }]);
  assert.equal(deleted.listChanged, true);
  assert.equal(deleted.macroOrderChanged, true);
  assert.deepEqual(deleted.countChanges, { keyboard: { before: 1, after: 0 } });

  const reordered = DeviceIncremental.diffDeviceState(
    prev,
    snapshot({ device: "keyboard", bindings: prev.bindings, macros: [...prev.macros].reverse() }),
  );
  assert.deepEqual(reordered.changedButtons, []);
  assert.deepEqual(reordered.changedMacros, []);
  assert.equal(reordered.listChanged, true);
  assert.equal(reordered.macroOrderChanged, true);
  assert.deepEqual(reordered.countChanges, {});

  const searched = DeviceIncremental.diffDeviceState(
    prev,
    snapshot({ device: "keyboard", bindings: prev.bindings, search: "dois" }),
  );
  assert.deepEqual(searched.changedButtons, []);
  assert.equal(searched.listChanged, true);
  assert.equal(searched.searchChanged, true);
  assert.equal(searched.macroOrderChanged, false);
});

test("diff after pause and profile changes only flags what the device screen shows", () => {
  const prev = snapshot({ bindings: [binding("keyboard", "KeyQ", "m1")] });
  const paused = DeviceIncremental.diffDeviceState(prev, { ...prev, enginePaused: true });
  assert.equal(paused.enginePausedChanged, true);
  assert.deepEqual(paused.changedButtons, []);
  assert.equal(paused.profileChanged, false);

  const next = snapshot({
    profileId: "work",
    bindings: [{ ...binding("keyboard", "KeyW", "m2"), profileId: "work" }],
  });
  const switched = DeviceIncremental.diffDeviceState(prev, next);
  assert.equal(switched.profileChanged, true);
  assert.deepEqual(
    switched.changedButtons.sort((a, b) => a.buttonId.localeCompare(b.buttonId)),
    [
      { device: "keyboard", buttonId: "KeyQ" },
      { device: "keyboard", buttonId: "KeyW" },
    ],
  );
});

test("tab switch plan keeps the shell, sidebar, search and macro list", () => {
  const plan = DeviceIncremental.tabSwitchPlan("keyboard", "mouse");
  assert.equal(plan.sameDevice, false);
  assert.equal(plan.reuseShell, true);
  assert.equal(plan.replaceSidebar, false);
  assert.equal(plan.replaceCanvas, true);
  assert.equal(plan.clearSearch, false);
  assert.equal(plan.transition, true);
  assert.equal(plan.durationMs, DeviceIncremental.TAB_TRANSITION_MS);
  assert.ok(plan.durationMs >= 150 && plan.durationMs <= 200);
  assert.equal(plan.distancePx, DeviceIncremental.TAB_TRANSITION_DISTANCE_PX);

  const same = DeviceIncremental.tabSwitchPlan("mouse", "mouse");
  assert.equal(same.sameDevice, true);
  assert.equal(same.reuseShell, true);
  assert.equal(same.replaceSidebar, false);
  assert.equal(same.replaceCanvas, false);
  assert.equal(same.clearSearch, false);
  assert.equal(same.transition, false);

  const reverse = DeviceIncremental.tabSwitchPlan("mouse", "keyboard");
  assert.equal(reverse.reuseShell, true);
  assert.equal(reverse.replaceSidebar, false);
  assert.equal(reverse.replaceCanvas, true);
  assert.equal(reverse.clearSearch, false);
});

test("theme transition styles avoid generic transition: all and respect reduced motion", () => {
  const styles = fs.readFileSync(path.join(__dirname, "..", "frontend", "styles.css"), "utf8");
  assert.equal(/transition\s*:\s*all\b/.test(styles), false);
  assert.match(styles, /\.canvas-view\s*\{[^}]*transition:\s*opacity 180ms/);
  assert.match(styles, /\.canvas-view-overlay\s*\{[^}]*background:\s*var\(--surface-lowest\)/);
  assert.match(styles, /\.canvas-view-leaving\s*\{[^}]*opacity:\s*0/);
  assert.match(styles, /@media \(prefers-reduced-motion: reduce\)\s*\{\s*\.canvas-view\s*\{\s*transition:\s*none;/);
});
