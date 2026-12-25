/* Teclas especiais (F13–F24): grade do diálogo e construção das etapas.
 * Compartilhado entre o editor (global do navegador) e os testes no Node. */
(function (root, factory) {
  const api = factory();
  if (typeof module === "object" && module.exports) {
    module.exports = api;
  }
  if (root) {
    root.MacritSpecialKeys = api;
  }
})(typeof globalThis !== "undefined" ? globalThis : this, function () {
  const COLUMNS = 4;
  const ROWS = 3;
  const DEFAULT_DELAY_MS = 50;
  const DEFAULT_DELAY_UNIT = "ms";
  const KEYS = Array.from({ length: COLUMNS * ROWS }, (_, index) => `F${index + 13}`);

  function isSpecialKey(id) {
    return typeof id === "string" && KEYS.includes(id);
  }

  function grid() {
    const rows = [];
    for (let row = 0; row < ROWS; row += 1) {
      rows.push(KEYS.slice(row * COLUMNS, (row + 1) * COLUMNS));
    }
    return rows;
  }

  function buildSteps(id, delayMs = DEFAULT_DELAY_MS, unit = DEFAULT_DELAY_UNIT) {
    if (!isSpecialKey(id)) return [];
    return [
      { kind: "key", id, label: id, down: true },
      { kind: "delay", ms: delayMs, unit },
      { kind: "key", id, label: id, down: false },
    ];
  }

  function replaceKey(actions, index, id) {
    if (!isSpecialKey(id) || !Array.isArray(actions)) return false;
    const action = actions[index];
    if (!action || action.kind !== "key") return false;
    action.id = id;
    action.label = id;
    return true;
  }

  return {
    COLUMNS,
    ROWS,
    DEFAULT_DELAY_MS,
    DEFAULT_DELAY_UNIT,
    KEYS,
    isSpecialKey,
    grid,
    buildSteps,
    replaceKey,
  };
});
