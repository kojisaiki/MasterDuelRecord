'use strict';

const googleConfig = window.masterDuelGoogleConfig ?? {};

const appQuery = new URLSearchParams(location.search);
const mockMode = appQuery.get("mode") === "mock" || appQuery.get("migration") === "fail";
if (!mockMode) {
  for (const footer of document.querySelectorAll(".stats-footer, .footer-meta span")) {
    footer.textContent = "v1.3";
    footer.removeAttribute("title");
  }
}
