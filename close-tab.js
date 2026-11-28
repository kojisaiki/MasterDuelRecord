"use strict";

const closeTab = document.querySelector("#close-tab");
const closeHint = document.querySelector("#close-tab-hint");

closeTab.addEventListener("click", () => {
  window.close();
  closeHint.hidden = false;
});
closeTab.hidden = false;
