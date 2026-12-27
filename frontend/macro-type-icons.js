(() => {
  "use strict";

  const SPRITE_ID = "macro-type-sprite";

  // Single definition for every macro type icon. The artwork inside each symbol
  // keeps the exact paths, transforms and stroke widths supplied for the icons.
  const ICONS = {
    once: `<g fill="currentColor"><g transform="translate(-6.5 -6)">
      <path d="M12.4 13V35.6C12.4 37.9 14.7 39.2 16.6 38.1L23.6 34A9.45 9.45 0 0 1 36.7 25.3C37 23.9 36.5 22.4 35 21.5L16.6 10.6C14.7 9.5 12.4 10.8 12.4 13Z"/>
      <path fill-rule="evenodd" d="M33 26.3A7.7 7.7 0 1 0 33 41.7A7.7 7.7 0 1 0 33 26.3ZM32.7 29.9H34.3V38.2H32.2V32.5L30.4 33.6V31.5Z"/>
    </g></g>`,
    whilePressed: `<g fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(-5.5 -4.4)">
      <path d="M13.2 6.4V8.2C13.2 10.2 11 11.4 11 15.5V20.8C11 22.4 12.2 23.3 14.6 23.2C15.2 24.5 16.8 25 18.5 24.6C19.3 25.7 20.5 26 22.4 25.6"/>
      <path d="M14.7 20.3V23.2M18.6 21.2V24.6"/>
      <path d="M25 6.4V7.7C25 8.8 25.5 9.4 26.2 10.2C28.4 12.8 29.8 15.6 32.4 17.8C34 19.2 32.6 20.9 30.7 20.6C28.6 20.2 28 18.6 26.6 17.4V30.6A2.1 2.1 0 0 1 22.4 30.6V21.6"/>
      <path d="M33.8 24.4L32.8 27M39 26.2L36 28.8M40 32H37.2"/>
      <path d="M13.9 35.82A12.3 4.3 0 1 0 35.1 35.82"/>
      <path fill="currentColor" stroke="none" d="M19.8 29.97A8.7 3.6 0 0 0 15.8 33V35.6A8.7 3.6 0 0 0 33.2 35.6V33A8.7 3.6 0 0 0 29.2 29.97V30.6A4.7 4.7 0 0 1 19.8 30.6Z"/>
    </g></g>`,
    toggle: `<g fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round"><g transform="translate(-4.8 -6)">
      <path d="M20.2 33.8H15.7A9.8 9.8 0 0 1 15.7 14.2H31.3A9.8 9.8 0 0 1 41.1 24V25.8"/>
      <circle cx="15.9" cy="24" r="6.5" fill="currentColor" stroke="none"/>
      <path d="M31.8 31.2C30.8 30.2 29.8 29.7 28.5 29.7A4.2 4.2 0 0 0 28.5 38.1C31.1 38.1 32.4 36.2 34 33.9S36.9 29.7 39.5 29.7A4.2 4.2 0 0 1 39.5 38.1C38.2 38.1 37.2 37.6 36.2 36.6"/>
    </g></g>`,
  };

  function ensureSprite() {
    if (typeof document === "undefined" || !document.body) return null;
    const existing = document.getElementById(SPRITE_ID);
    if (existing) return existing;
    const ns = "http://www.w3.org/2000/svg";
    const sprite = document.createElementNS(ns, "svg");
    sprite.setAttribute("id", SPRITE_ID);
    sprite.setAttribute("width", "0");
    sprite.setAttribute("height", "0");
    sprite.setAttribute("aria-hidden", "true");
    sprite.setAttribute("focusable", "false");
    sprite.style.position = "absolute";
    sprite.style.width = "0";
    sprite.style.height = "0";
    sprite.style.overflow = "hidden";
    sprite.style.pointerEvents = "none";
    for (const [key, content] of Object.entries(ICONS)) {
      const symbol = document.createElementNS(ns, "symbol");
      symbol.setAttribute("id", `macro-type-${key}`);
      symbol.setAttribute("viewBox", "0 0 40 40");
      symbol.innerHTML = content;
      sprite.appendChild(symbol);
    }
    document.body.appendChild(sprite);
    return sprite;
  }

  if (typeof document !== "undefined") {
    if (document.body) ensureSprite();
    else document.addEventListener("DOMContentLoaded", ensureSprite, { once: true });
  }

  function normalizeType(type) {
    return Object.prototype.hasOwnProperty.call(ICONS, type) ? type : "once";
  }

  function markup(type, cls = "") {
    const key = normalizeType(type);
    const className = cls ? `macro-type-svg ${cls}` : "macro-type-svg";
    return `<svg class="${className}" data-macro-type="${key}" viewBox="0 0 40 40" aria-hidden="true" focusable="false"><use href="#macro-type-${key}"></use></svg>`;
  }

  const api = {
    types: Object.keys(ICONS),
    normalizeType,
    markup,
    ensureSprite,
  };

  if (typeof window !== "undefined") window.MacritMacroTypeIcons = api;
  if (typeof module !== "undefined" && module.exports) module.exports = api;
})();
