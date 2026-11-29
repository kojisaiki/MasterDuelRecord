"use strict";

(() => {
  const viewport = window.visualViewport;
  if (!viewport || !window.matchMedia("(display-mode: standalone)").matches) return;

  function updateHeight() {
    // Pinch zoom should magnify the current layout without shrinking it.
    if (viewport.scale !== 1 || viewport.height <= 0) return;
    document.documentElement.style.setProperty("--standalone-viewport-height", `${Math.floor(viewport.height)}px`);
  }

  viewport.addEventListener("resize", updateHeight);
  window.addEventListener("pageshow", updateHeight);
  updateHeight();
})();
