'use strict';

const googleConfig = window.masterDuelGoogleConfig ?? {};

const appQuery = new URLSearchParams(location.search);
const mockMode = appQuery.get("mode") === "mock" || appQuery.get("migration") === "fail";
const waitForMockIO = () => new Promise((resolve) => setTimeout(resolve, 1000));
if (!mockMode) {
  for (const footer of document.querySelectorAll(".stats-footer, .footer-meta span")) {
    footer.textContent = "v1.4";
    footer.removeAttribute("title");
  }
}
