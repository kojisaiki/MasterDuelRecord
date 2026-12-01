"use strict";

const initialDecks = {
  own: [
    { id: "witchcrafter", name: "ウィッチクラフト" },
    { id: "sky-striker", name: "閃刀姫" },
    { id: "swordsoul", name: "相剣" },
  ],
  opponent: [
    { id: "branded", name: "烙印" },
    { id: "labrynth", name: "ラビュリンス" },
    { id: "tenpai", name: "天盃龍" },
    { id: "tear", name: "ティアラメンツ" },
  ],
};

const initialCustomFields = {
  witchcrafter: [
    { id: "crowley", label: "クロウリーを素引きした", type: "checkbox" },
    { id: "starter", label: "初動", type: "select", options: ["シュミッタ", "ジェニー", "その他"] },
    { id: "opened", label: "手札にあった誘発", type: "multiple", options: ["うらら", "増殖するG", "無限泡影"] },
    { id: "board", label: "盤面を作れた", type: "radio", options: ["はい", "いいえ"] },
    { id: "note", label: "メモ", type: "text" },
  ],
  "sky-striker": [
    { id: "engage", label: "エンゲージを引いた", type: "checkbox" },
    { id: "note", label: "メモ", type: "text" },
  ],
};

const customTypes = {
  text: { label: "テキスト" },
  checkbox: { label: "単体チェックボックス" },
  multiple: { label: "複数チェックボックス", hasChoices: true },
  select: { label: "ドロップダウン", hasChoices: true },
  radio: { label: "ラジオボタン", hasChoices: true },
};

const form = document.querySelector("#match-form");
const scrollArea = document.querySelector("#form-scroll");
const rankField = document.querySelector("#record-rank-field");
const recordRank = document.querySelector("#record-rank");
const rankUp = document.querySelector("#rank-up");
const rankDown = document.querySelector("#rank-down");
const selects = {
  own: document.querySelector("#own-deck"),
  opponent: document.querySelector("#opponent-deck"),
};
const customSection = document.querySelector("#custom-section");
const customContainer = document.querySelector("#custom-fields");
const status = document.querySelector("#status");
const dialog = document.querySelector("#deck-dialog");
const dialogTitle = document.querySelector("#deck-dialog-title");
const deckList = document.querySelector("#deck-list");
const addForm = document.querySelector("#add-deck");
const newDeck = document.querySelector("#new-deck");
const customDialog = document.querySelector("#custom-dialog");
const customDialogDeck = document.querySelector("#custom-dialog-deck");
const customList = document.querySelector("#custom-list");
const addCustomForm = document.querySelector("#add-custom");
const newCustomName = document.querySelector("#new-custom-name");
const newCustomType = document.querySelector("#new-custom-type");
const newCustomChoices = document.querySelector("#new-custom-choices");
const customChoiceGroup = document.querySelector("#custom-choice-group");
let decks = { own: [], opponent: [] };
let customFields = {};
let matches = [];
let recordSeries;
let initialRecordRank;

let nextDeckId = 1;
let nextFieldId = 1;
let deckGroup = "own";
let activeDeck = "";
const customDrafts = new Map();

function element(tag, className, label) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (label !== undefined) node.textContent = label;
  return node;
}

function renderDecks(group, selected) {
  const placeholder = group === "own" ? "選択してください" : "不明（未選択）";
  const available = decks[group].filter((deck) => !deck.archived);
  const options = available.map((deck) => new Option(deck.name, deck.id));
  selects[group].replaceChildren(new Option(placeholder, ""), ...options);
  selects[group].value = available.some((deck) => deck.id === selected) ? selected : "";
}

function activeCustomFields() {
  return (customFields[activeDeck] ?? []).filter((field) => !field.archived);
}

function readCustomFields() {
  const values = new FormData(form);
  const answers = {};
  for (const field of activeCustomFields()) {
    answers[field.id] = readCustomAnswer(values, field, "custom-" + field.id);
  }
  return answers;
}

function readCustomAnswer(values, field, name) {
  if (field.type === "multiple") return values.getAll(name);
  if (field.type === "checkbox") return values.has(name);
  return values.get(name) || null;
}

function changeActiveDeck(selected) {
  if (selected === activeDeck) return;
  customDrafts.set(activeDeck, readCustomFields());
  activeDeck = selected;
  renderCustomFields();
}

function customControl(field, answer, { prefix = "custom-", allowUnanswered = false } = {}) {
  const name = prefix + field.id;
  if (field.type === "multiple" || field.type === "radio") {
    const group = element("fieldset", "custom-entry");
    const options = element("div", "custom-options");
    const choices = allowUnanswered && field.type === "radio" ? ["", ...field.options] : field.options;
    for (const option of choices) {
      const label = element("label", "check-option");
      const input = element("input");
      input.type = field.type === "radio" ? "radio" : "checkbox";
      input.name = name;
      input.value = option;
      input.checked = field.type === "radio" ? (answer ?? "") === option : Boolean(answer?.includes(option));
      label.append(input, option || "未回答");
      options.append(label);
    }
    group.append(element("legend", "", field.label), options);
    return group;
  }

  const entry = element("div", "custom-entry");
  const label = element("label", "", field.label);
  const input = element(field.type === "select" ? "select" : "input");
  input.id = name;
  input.name = name;
  label.htmlFor = name;

  if (field.type === "checkbox") {
    input.type = "checkbox";
    input.checked = Boolean(answer);
    input.indeterminate = allowUnanswered && answer == null;
    const option = element("label", "check-option");
    option.append(input, field.label);
    entry.append(option);
    return entry;
  }
  if (field.type === "select") {
    input.append(new Option("未選択", ""), ...field.options.map((option) => new Option(option, option)));
  } else {
    input.type = "text";
    input.maxLength = 160;
  }
  input.value = answer ?? "";
  entry.append(label, input);
  return entry;
}

function renderCustomFields() {
  const fields = activeCustomFields();
  const draft = customDrafts.get(activeDeck) ?? {};
  customSection.hidden = !activeDeck;
  customContainer.replaceChildren(...fields.map((field) => customControl(field, draft[field.id])));
}

function showStatus(message, saved = false) {
  status.textContent = message;
  status.toggleAttribute("data-saved", saved);
}

function updateRankSteps() {
  rankUp.disabled = recordRank.disabled || recordRank.selectedIndex === 0;
  rankDown.disabled = recordRank.disabled || recordRank.selectedIndex === recordRank.options.length - 1;
}

recordRank.replaceChildren(...rankOptions());
recordRank.addEventListener("change", updateRankSteps);
rankUp.addEventListener("click", () => {
  recordRank.selectedIndex -= 1;
  updateRankSteps();
});
rankDown.addEventListener("click", () => {
  recordRank.selectedIndex += 1;
  updateRankSteps();
});

function resetMatch(keptDeck) {
  form.reset();
  initialRecordRank = recordRank.disabled ? null : latestRank(matches);
  if (initialRecordRank) recordRank.value = initialRecordRank;
  updateRankSteps();
  selects.own.value = keptDeck;
  selects.opponent.value = "";
  activeDeck = keptDeck;
  customDrafts.clear();
  renderCustomFields();
  scrollArea.scrollTop = 0;
}

function captureRecordDraft() {
  const data = new FormData(form);
  const drafts = new Map(customDrafts);
  drafts.set(activeDeck, readCustomFields());
  return {
    own: selects.own.value,
    opponent: selects.opponent.value,
    rank: !recordRank.disabled && recordRank.value !== initialRecordRank ? recordRank.value : null,
    radios: ["coin", "turn", "result"].map((name) => [name, data.get(name)]),
    custom: drafts,
    scrollTop: scrollArea.scrollTop,
    message: status.textContent,
    saved: status.hasAttribute("data-saved"),
  };
}

function openSeriesRecord(series) {
  recordSeries = series;
  decks = series.decks;
  customFields = series.customFields;
  matches = series.matches;
  const ranked = isRankedSeries(series);
  rankField.hidden = !ranked;
  recordRank.disabled = !ranked;
  recordRank.required = ranked;
  const draft = series.draft;
  const own = draft ? draft.own : decks.own.find((deck) => !deck.archived)?.id ?? "";
  renderDecks("own", own);
  renderDecks("opponent", "");
  resetMatch(selects.own.value);
  if (draft) {
    selects.opponent.value = draft.opponent;
    if (ranked && ranksById.has(draft.rank)) {
      recordRank.value = draft.rank;
      updateRankSteps();
    }
    for (const [name, value] of draft.radios) {
      if (value) form.elements.namedItem(name).value = value;
    }
    for (const [deck, answers] of draft.custom) customDrafts.set(deck, answers);
    renderCustomFields();
    scrollArea.scrollTop = draft.scrollTop;
  }
  const hint = own ? (mockMode ? "この画面で入力をお試しいただけます" : "Google Drive に保存します") :
    "使用デッキの ＋ から候補を追加してください";
  showStatus(draft?.message ?? hint, draft?.saved);
}

function settingsChanged() {
  if (!mockMode) recordSeries.settingsRevision = (recordSeries.settingsRevision ?? 0) + 1;
}

async function saveRecordSettings(entry) {
  if (entry.settingsSave) await entry.settingsSave;
  const revision = entry.settingsRevision;
  if (revision === entry.savedSettingsRevision) return;
  const job = googleSeries.saveSettings(entry).then(() => { entry.savedSettingsRevision = revision; });
  entry.settingsSave = job;
  try {
    await job;
  } finally {
    if (entry.settingsSave === job) entry.settingsSave = null;
  }
  if (revision !== entry.settingsRevision) await saveRecordSettings(entry);
}

function saveEditedSettings() {
  const entry = recordSeries;
  if (mockMode || entry.settingsRevision === entry.savedSettingsRevision) return;
  const saving = "設定を保存しています。";
  showStatus(saving);
  saveRecordSettings(entry).then(() => {
    if (entry === recordSeries && status.textContent === saving) showStatus("設定を保存しました", true);
  }).catch((error) => {
    if (entry === recordSeries && status.textContent === saving) showStatus(error.message);
  });
}

function actionButton(label, accessibleName, handler) {
  const button = element("button", "", label);
  button.type = "button";
  button.setAttribute("aria-label", accessibleName);
  button.addEventListener("click", handler);
  return button;
}

function editableNameRow(name, { nameLabel, description, onRename, onRemove }) {
  const row = element("li");
  const input = element("input");
  input.value = name;
  input.maxLength = 48;
  input.setAttribute("aria-label", name + "の名前");
  const save = actionButton("変更", name + "の名前を変更", () => {
    const updatedName = input.value.trim();
    if (!updatedName) {
      input.setCustomValidity(nameLabel + "を入力してください。");
      input.reportValidity();
      return;
    }
    onRename(updatedName);
    input.value = updatedName;
    input.setAttribute("aria-label", updatedName + "の名前");
    save.setAttribute("aria-label", updatedName + "の名前を変更");
    remove.setAttribute("aria-label", updatedName + "を削除");
  });
  input.addEventListener("input", () => input.setCustomValidity(""));
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.isComposing) save.click();
  });
  const remove = actionButton("削除", name + "を削除", () => {
    row.remove();
    onRemove();
  });
  if (description) {
    const field = element("div", "custom-list-name");
    field.append(input, element("small", "", description));
    row.append(field, save, remove);
  } else {
    row.append(input, save, remove);
  }
  return row;
}

function renderDeckList() {
  const available = decks[deckGroup].filter((deck) => !deck.archived);
  const rows = available.map((deck) => editableNameRow(deck.name, {
    nameLabel: "デッキ名",
    onRename(name) {
      deck.name = name;
      settingsChanged();
      renderDecks(deckGroup, selects[deckGroup].value);
    },
    onRemove() {
      deck.archived = true;
      settingsChanged();
      renderDecks(deckGroup, selects[deckGroup].value);
      if (deckGroup === "own") changeActiveDeck(selects.own.value);
      newDeck.focus();
    },
  }));
  deckList.replaceChildren(...rows);
}

function renderCustomList() {
  const rows = activeCustomFields().map((field) => editableNameRow(field.label, {
    nameLabel: "項目名",
    description: customTypes[field.type].label,
    onRename(name) {
      customDrafts.set(activeDeck, readCustomFields());
      field.label = name;
      settingsChanged();
      renderCustomFields();
    },
    onRemove() {
      customDrafts.set(activeDeck, readCustomFields());
      field.archived = true;
      settingsChanged();
      renderCustomFields();
      newCustomName.focus();
    },
  }));
  customList.replaceChildren(...rows);
}

function updateChoiceInput() {
  const hasChoices = Boolean(customTypes[newCustomType.value].hasChoices);
  customChoiceGroup.hidden = !hasChoices;
  newCustomChoices.disabled = !hasChoices;
  newCustomChoices.required = hasChoices;
  newCustomChoices.setCustomValidity("");
}

selects.own.addEventListener("change", () => changeActiveDeck(selects.own.value));
document.querySelectorAll("[data-decks]").forEach((button) => {
  button.addEventListener("click", () => {
    deckGroup = button.dataset.decks;
    dialogTitle.textContent = deckGroup === "own" ? "使用デッキの候補" : "相手デッキの候補";
    newDeck.value = "";
    newDeck.setCustomValidity("");
    renderDeckList();
    dialog.showModal();
    newDeck.focus();
  });
});
document.querySelector("#close-dialog").addEventListener("click", () => dialog.close());
dialog.addEventListener("close", saveEditedSettings);
newDeck.addEventListener("input", () => newDeck.setCustomValidity(""));

addForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const name = newDeck.value.trim();
  if (!name) {
    newDeck.setCustomValidity("デッキ名を入力してください。");
    newDeck.reportValidity();
    return;
  }
  const deck = { id: mockMode ? "mock-" + nextDeckId : crypto.randomUUID(), name };
  nextDeckId += 1;
  decks[deckGroup].push(deck);
  settingsChanged();
  renderDecks(deckGroup, deck.id);
  if (deckGroup === "own") changeActiveDeck(deck.id);
  renderDeckList();
  newDeck.value = "";
  newDeck.focus();
});

newCustomType.replaceChildren(...Object.entries(customTypes).map(([type, definition]) =>
  new Option(definition.label, type)
));

document.querySelector("#edit-custom").addEventListener("click", () => {
  const deck = decks.own.find((candidate) => candidate.id === activeDeck);
  if (!deck) return;
  customDialogDeck.textContent = deck.name;
  addCustomForm.reset();
  newCustomName.setCustomValidity("");
  updateChoiceInput();
  renderCustomList();
  customDialog.showModal();
  newCustomName.focus();
});
document.querySelector("#close-custom-dialog").addEventListener("click", () => customDialog.close());
customDialog.addEventListener("close", saveEditedSettings);
document.addEventListener("drive:authorized", () => {
  if (recordSeries && !form.hidden && !form.inert) saveEditedSettings();
});
newCustomType.addEventListener("change", updateChoiceInput);
newCustomName.addEventListener("input", () => newCustomName.setCustomValidity(""));
newCustomChoices.addEventListener("input", () => newCustomChoices.setCustomValidity(""));

addCustomForm.addEventListener("submit", (event) => {
  event.preventDefault();
  const label = newCustomName.value.trim();
  if (!label) {
    newCustomName.setCustomValidity("項目名を入力してください。");
    newCustomName.reportValidity();
    return;
  }

  const type = newCustomType.value;
  const field = { id: mockMode ? "field-" + nextFieldId : crypto.randomUUID(), label, type };
  if (customTypes[type].hasChoices) {
    const options = newCustomChoices.value.split(/\r?\n/).map((choice) => choice.trim()).filter(Boolean);
    if (options.length === 0 || new Set(options).size !== options.length) {
      newCustomChoices.setCustomValidity("重複のない選択肢を1つ以上入力してください。");
      newCustomChoices.reportValidity();
      return;
    }
    field.options = options;
  }

  customDrafts.set(activeDeck, readCustomFields());
  const fields = customFields[activeDeck] ?? [];
  fields.push(field);
  customFields[activeDeck] = fields;
  settingsChanged();
  nextFieldId += 1;
  renderCustomFields();
  renderCustomList();
  addCustomForm.reset();
  updateChoiceInput();
  newCustomName.focus();
});

document.querySelector("#clear").addEventListener("click", () => {
  resetMatch(selects.own.value);
  showStatus("入力をクリアしました");
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (form.inert) return;
  const data = new FormData(form);
  const values = {
    ownDeck: data.get("own-deck"),
    coin: data.get("coin"),
    turn: data.get("turn"),
    result: data.get("result"),
    opponentDeck: data.get("opponent-deck") || null,
    custom: readCustomFields(),
    ...(!recordRank.disabled ? { rank: data.get("rank") } : {}),
  };
  let match = { ...values, timestamp: new Date().toISOString() };
  if (!mockMode) {
    const entry = recordSeries;
    const fingerprint = JSON.stringify(values);
    const previous = entry.pendingMatch;
    const retry = previous?.fingerprint === fingerprint;
    match = retry ? previous.match : { ...match, id: crypto.randomUUID() };
    entry.pendingMatch = { fingerprint, match };
    const navigation = [...document.querySelectorAll("#screen-actions button")];
    form.inert = true;
    for (const button of navigation) button.disabled = true;
    showStatus("対戦記録を保存しています。");
    try {
      await saveRecordSettings(entry);
      await googleSeries.saveMatch(entry, match, retry);
      entry.pendingMatch = null;
    } catch (error) {
      showStatus(error.message);
      return;
    } finally {
      form.inert = false;
      for (const button of navigation) button.disabled = false;
    }
  }
  matches.push(match);
  const time = new Intl.DateTimeFormat("ja-JP", { hour: "2-digit", minute: "2-digit", hourCycle: "h23" });
  resetMatch(selects.own.value);
  showStatus(time.format(Date.parse(match.timestamp)) + " に登録 · " + matches.length + " 戦", true);
});
