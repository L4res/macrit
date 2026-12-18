const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const vm = require("node:vm");
const Notices = require("../frontend/notices.js");

const rootDir = path.join(__dirname, "..");

function memoryStorage(initial = {}) {
  const data = new Map(Object.entries(initial));
  return {
    getItem(key) {
      return data.has(key) ? data.get(key) : null;
    },
    setItem(key, value) {
      data.set(key, value);
    },
    dump() {
      return Object.fromEntries(data);
    },
  };
}

const VERSION = "1.0.6";
const TIP_KEY = "macrit.notice.profilesTip";
const HINT_KEY = "macrit.notice.dragHint";

test("uses the documented storage keys", () => {
  assert.equal(Notices.NOTICE_KEYS.profilesTip, TIP_KEY);
  assert.equal(Notices.NOTICE_KEYS.dragHint, HINT_KEY);
});

test("shows the notice when nothing is stored", () => {
  assert.equal(Notices.isNoticeDismissed("profilesTip", VERSION, memoryStorage()), false);
  assert.equal(Notices.isNoticeDismissed("dragHint", VERSION, memoryStorage()), false);
});

test("hides the notice dismissed on the current version", () => {
  const storage = memoryStorage({ [TIP_KEY]: VERSION });
  assert.equal(Notices.isNoticeDismissed("profilesTip", VERSION, storage), true);
});

test("shows the notice dismissed on an older version", () => {
  const storage = memoryStorage({ [TIP_KEY]: "1.0.5" });
  assert.equal(Notices.isNoticeDismissed("profilesTip", VERSION, storage), false);
});

test("one dismissed notice does not affect the other", () => {
  const storage = memoryStorage();
  assert.equal(Notices.dismissNotice("profilesTip", VERSION, storage), true);
  assert.equal(Notices.isNoticeDismissed("profilesTip", VERSION, storage), true);
  assert.equal(Notices.isNoticeDismissed("dragHint", VERSION, storage), false);

  const other = memoryStorage();
  assert.equal(Notices.dismissNotice("dragHint", VERSION, other), true);
  assert.equal(Notices.isNoticeDismissed("dragHint", VERSION, other), true);
  assert.equal(Notices.isNoticeDismissed("profilesTip", VERSION, other), false);
});

test("empty or corrupted stored values count as not dismissed", () => {
  for (const value of [null, "", 0, 42, {}, [], true]) {
    const storage = { getItem: () => value, setItem: () => {} };
    assert.equal(Notices.isNoticeDismissed("profilesTip", VERSION, storage), false);
  }
});

test("storage read failures show the notice and never throw", () => {
  const storage = {
    getItem() {
      throw new Error("read failed");
    },
    setItem() {},
  };
  assert.doesNotThrow(() =>
    assert.equal(Notices.isNoticeDismissed("profilesTip", VERSION, storage), false),
  );
});

test("storage write failures hide only for the current screen and never throw", () => {
  const storage = {
    getItem: () => null,
    setItem() {
      throw new Error("write failed");
    },
  };
  assert.doesNotThrow(() =>
    assert.equal(Notices.dismissNotice("profilesTip", VERSION, storage), false),
  );
  assert.equal(Notices.isNoticeDismissed("profilesTip", VERSION, storage), false);
});

test("missing storage counts as not dismissed", () => {
  assert.equal(Notices.isNoticeDismissed("profilesTip", VERSION, null), false);
  assert.equal(Notices.dismissNotice("profilesTip", VERSION, null), false);
});

test("version comparison is exact text, not normalized", () => {
  const storage = memoryStorage({ [TIP_KEY]: "v1.0.6" });
  assert.equal(Notices.isNoticeDismissed("profilesTip", "1.0.6", storage), false);
  assert.equal(Notices.isNoticeDismissed("profilesTip", "v1.0.6", storage), true);

  const trailing = memoryStorage({ [TIP_KEY]: "1.0.6 " });
  assert.equal(Notices.isNoticeDismissed("profilesTip", "1.0.6", trailing), false);
});

test("invalid ids and versions are ignored", () => {
  const storage = memoryStorage();
  assert.equal(Notices.isNoticeDismissed("unknown", VERSION, storage), false);
  assert.equal(Notices.dismissNotice("unknown", VERSION, storage), false);
  assert.equal(Notices.isNoticeDismissed("profilesTip", "", storage), false);
  assert.equal(Notices.dismissNotice("profilesTip", 106, storage), false);
  assert.deepEqual(storage.dump(), {});
});

function loadTranslations(fileName) {
  const file = path.join(rootDir, "frontend/i18n", fileName);
  const sandbox = { window: {} };
  vm.runInNewContext(fs.readFileSync(file, "utf8"), sandbox, { filename: file });
  return sandbox.window.MacritI18n;
}

test("has the dismiss translation in all three languages", () => {
  assert.equal(loadTranslations("pt-BR.js")["pt-BR"]["notice.dismiss"], "Fechar aviso");
  assert.equal(loadTranslations("es.js").es["notice.dismiss"], "Cerrar aviso");
  assert.equal(loadTranslations("en.js").en["notice.dismiss"], "Dismiss notice");
});
