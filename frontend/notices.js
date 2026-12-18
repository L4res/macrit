/* Dismissible interface notices: shared between the UI (browser global) and the
 * Node tests. The dismissal stores the app version in the interface's
 * localStorage; a notice returns only when the stored version differs from the
 * current app version. Storage failures never hide the notice or throw. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MacritNotices = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const NOTICE_KEYS = Object.freeze({
    profilesTip: "macrit.notice.profilesTip",
    dragHint: "macrit.notice.dragHint",
  });

  function isValidVersion(version) {
    return typeof version === "string" && version.length > 0;
  }

  function resolveStorage(storage) {
    if (storage !== undefined) return storage;
    try {
      return typeof localStorage !== "undefined" ? localStorage : null;
    } catch {
      return null;
    }
  }

  // Unknown notice ids, missing versions, empty/unexpected stored values and
  // storage errors all mean "not dismissed" (show the notice).
  function isNoticeDismissed(id, version, storage) {
    const key = NOTICE_KEYS[id];
    if (!key || !isValidVersion(version)) return false;
    try {
      const store = resolveStorage(storage);
      if (!store) return false;
      const stored = store.getItem(key);
      if (typeof stored !== "string" || stored.length === 0) return false;
      return stored === version;
    } catch {
      return false;
    }
  }

  // Returns true only when the version was persisted. On failure the caller
  // still hides the notice for the current screen, without an error message.
  function dismissNotice(id, version, storage) {
    const key = NOTICE_KEYS[id];
    if (!key || !isValidVersion(version)) return false;
    try {
      const store = resolveStorage(storage);
      if (!store) return false;
      store.setItem(key, version);
      return true;
    } catch {
      return false;
    }
  }

  return { NOTICE_KEYS, isNoticeDismissed, dismissNotice };
});
