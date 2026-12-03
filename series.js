"use strict";

const hasSeriesInFolder = (() => {
  const major = mockMode ? 2 : 1;
  const title = document.querySelector("#screen-title");
  const seriesScreen = document.querySelector("#series-screen");
  const statsScreen = document.querySelector("#stats-screen");
  const actions = document.querySelector("#screen-actions");
  const list = document.querySelector("#series-list");
  const create = document.querySelector("#series-create");
  const nameInput = document.querySelector("#series-name");
  const typeSelect = document.querySelector("#series-type");
  const typeNote = document.querySelector("#series-type-note");
  const sourceGroup = document.querySelector("#series-source");
  const sourceSelect = document.querySelector("#series-source-select");
  const sourceSummary = document.querySelector("#series-source-summary");
  const locationPath = document.querySelector("#series-drive-path");
  const emptyList = document.querySelector("#series-empty");
  const inheritOption = create.querySelector("[value=inherit]");
  const notice = document.querySelector("#series-notice");
  const noticeText = document.querySelector("#series-status");
  const reload = document.querySelector("#series-reload");
  const submit = create.querySelector("button[type=submit]");
  const october = {
    decks: { own: initialDecks.own.slice(0, 2), opponent: initialDecks.opponent.slice(0, 3) },
    customFields: initialCustomFields,
  };
  const november = { decks: initialDecks, customFields: initialCustomFields };
  const seriesByFolder = new Map();
  if (mockMode) {
    const sample = newSeries("11月 ランクマ", november, { type: "ranked" });
    const rows = [
      ["platinum-2", "witchcrafter", "first", "win"], ["platinum-1", "sky-striker", "second", "loss"],
      ["diamond-5", "witchcrafter", "second", "win"], ["diamond-5", "sky-striker", "first", "loss"],
      ["diamond-4", "witchcrafter", "first", "draw"], ["diamond-4", "sky-striker", "second", "win"],
      ["master-5", "witchcrafter", "first", "win"], ["master-5", "sky-striker", "second", "disconnect"],
    ];
    sample.matches = rows.map(([rank, ownDeck, turn, result], index) => ({
      id: "example-" + index, timestamp: new Date(Date.now() - (rows.length - index) * 3600000).toISOString(),
      ownDeck, coin: index % 2 ? "tails" : "heads", turn, result, opponentDeck: "branded", custom: {}, rank,
    }));
    seriesByFolder.set("my-drive-records", [sample, newSeries("10月 ランクマ", october, { formatMajor: 1 })]);
  }
  let series = [];
  let folderId = null;
  let folderAccount = null;
  let active = null;
  let busy = false;
  let listFailed = false;

  function setNotice(message, canReload = false) {
    notice.hidden = !message;
    noticeText.textContent = message;
    reload.hidden = !canReload;
  }

  async function task(message, operation, onError = (error) => setNotice(error.message)) {
    if (busy) return;
    busy = true;
    submit.disabled = true;
    document.querySelector("#drive-settings").disabled = true;
    setNotice(message);
    noticeText.setAttribute("data-loading", "");
    try {
      await operation();
      if (noticeText.textContent === message) setNotice("");
    } catch (error) {
      onError(error);
    } finally {
      noticeText.removeAttribute("data-loading");
      busy = false;
      submit.disabled = listFailed;
      document.querySelector("#drive-settings").disabled = false;
    }
  }

  async function refreshList() {
    await task("シリーズ一覧を読み込んでいます。", async () => {
      if (mockMode) {
        await waitForMockIO();
        series = seriesByFolder.get(folderId);
      } else {
        const previous = new Map(series.map((entry) => [entry.id, entry]));
        series = (await googleSeries.list(folderId)).map((entry) => {
          const cached = previous.get(entry.id);
          return cached?.major === entry.major ? Object.assign(cached, { name: entry.name }) : entry;
        });
      }
      listFailed = false;
      renderList();
    }, (error) => {
      listFailed = true;
      setNotice(error.message, true);
    });
  }

  async function load(entry) {
    if (mockMode) return waitForMockIO();
    entry.loading ??= googleSeries.read(entry.id, major)
      .then((data) => { Object.assign(entry, data); })
      .finally(() => { entry.loading = null; });
    return entry.loading;
  }

  function settingsFrom(source) {
    const own = source.decks.own.filter((deck) => !deck.archived);
    const opponent = source.decks.opponent.filter((deck) => !deck.archived);
    const fields = own
      .filter((deck) => source.customFields[deck.id])
      .map((deck) => [deck.id, source.customFields[deck.id].filter((field) => !field.archived)]);
    return { decks: { own, opponent }, customFields: Object.fromEntries(fields) };
  }

  function newSeries(name, source, { formatMajor = major, type = "none" } = {}) {
    const settings = source
      ? structuredClone(settingsFrom(source))
      : { decks: { own: [], opponent: [] }, customFields: {} };
    return { name, major: formatMajor, type, ...settings, matches: [], draft: null };
  }

  function open(entry, updated = false) {
    const changed = active !== entry;
    active = entry;
    title.textContent = entry.name;
    seriesScreen.hidden = true;
    actions.hidden = false;
    document.dispatchEvent(new CustomEvent("series:opened", { detail: { changed, ranked: isRankedSeries(entry) } }));
    openSeriesRecord(entry);
    recordDelivery.open(entry);
    if (updated) showStatus("データ形式を " + formatDataVersion(entry.major) + " に更新しました", true);
    title.focus({ preventScroll: true });
  }

  function renderList() {
    emptyList.hidden = series.length > 0 || (!mockMode && listFailed);
    const sources = series.filter((entry) => mockMode || entry.major === major);
    inheritOption.disabled = sources.length === 0;
    if (inheritOption.disabled) create.elements.namedItem("series-start").value = "empty";
    list.replaceChildren(...series.map((entry) => {
      const row = element("li");
      const button = element("button");
      button.type = "button";
      const format = element("span", "series-format");
      const current = entry.major === major;
      format.dataset.format = current ? "current" : (entry.major < major ? "old" : "future");
      format.append(element("span", "series-format-label", "Data Format: "),
        element("strong", "", current ? "最新" : (Number.isInteger(entry.major) ? formatDataVersion(entry.major) : "不明")));
      const type = element("span", "series-format");
      type.dataset.type = normalizeSeriesType(entry.type);
      type.append(element("span", "", "Type: "), element("strong", "", seriesTypes.get(type.dataset.type)));
      const labels = element("span", "series-labels");
      labels.append(format, type);
      button.append(element("strong", "", entry.name), labels);
      if (entry === active) button.setAttribute("aria-current", "true");
      button.addEventListener("click", () => {
        if (busy || listFailed) return;
        if (mockMode && entry.major < major) {
          showSeriesMigration(entry, major, () => open(entry, true));
        } else if (!mockMode && entry.major === major && entry.matches) {
          open(entry);
        } else if (entry.major === major) {
          task("シリーズを読み込んでいます。", async () => {
            await load(entry);
            open(entry);
          });
        } else {
          setNotice("このデータ形式に対応したアプリのバージョンで開いてください。");
        }
      });
      row.append(button);
      return row;
    }));
    const previous = sourceSelect.value;
    sourceSelect.replaceChildren(...sources.map((entry) => new Option(entry.name, entry.id ?? entry.name)));
    if (sources.some((entry) => (entry.id ?? entry.name) === previous)) sourceSelect.value = previous;
    updateSource();
  }

  async function updateSource() {
    const inherit = create.elements.namedItem("series-start").value === "inherit";
    sourceGroup.hidden = !inherit;
    sourceSelect.disabled = !inherit;
    sourceSelect.required = inherit;
    if (!inherit) return;
    const selected = sourceSelect.value;
    const source = series.find((entry) => (entry.id ?? entry.name) === selected);
    if (!source) return;
    if (mockMode || !source.decks) {
      sourceSummary.setAttribute("data-loading", "");
      sourceSummary.textContent = "設定を読み込んでいます。";
      try {
        await load(source);
      } catch (error) {
        if (sourceSelect.value === selected) {
          sourceSummary.removeAttribute("data-loading");
          sourceSummary.textContent = error.message;
        }
        return;
      }
      if (sourceSelect.value !== selected) return;
    }
    const { decks, customFields } = settingsFrom(source);
    const count = Object.values(customFields).reduce((total, fields) => total + fields.length, 0);
    sourceSummary.removeAttribute("data-loading");
    sourceSummary.textContent = "使用デッキ " + decks.own.length + "件 ・ 相手デッキ " +
      decks.opponent.length + "件 ・ カスタム項目 " + count + "件";
  }

  function showChooser() {
    recordDelivery.open(null);
    form.hidden = true;
    statsScreen.hidden = true;
    actions.hidden = true;
    title.textContent = "シリーズ";
    seriesScreen.hidden = false;
    renderList();
    title.focus({ preventScroll: true });
  }

  function updateTypeNote() {
    typeNote.textContent = (typeSelect.value === "ranked" ? "対戦ごとにランクを記録します。" : "通常の対戦項目を記録します。") +
      "タイプは作成時に確定します。";
  }

  typeSelect.replaceChildren(...[...seriesTypes].map(([type, label]) => new Option(label, type)));
  typeSelect.addEventListener("change", updateTypeNote);
  updateTypeNote();

  document.querySelector("#series-toggle").addEventListener("click", () => {
    active.draft = captureRecordDraft();
    showChooser();
  });
  document.addEventListener("drive:ready", (event) => {
    const { id, path, account } = event.detail;
    if (id !== folderId || account !== folderAccount) {
      folderId = id;
      folderAccount = account;
      if (mockMode && !seriesByFolder.has(id)) seriesByFolder.set(id, []);
      series = [];
      active = null;
      listFailed = false;
      create.reset();
      updateTypeNote();
      nameInput.setCustomValidity("");
      sourceSelect.value = "";
    }
    locationPath.textContent = path;
    showChooser();
    emptyList.hidden = true;
    refreshList();
  });
  reload.addEventListener("click", refreshList);
  create.addEventListener("change", (event) => {
    if (event.target.name === "series-start" || event.target === sourceSelect) updateSource();
  });
  nameInput.addEventListener("input", () => nameInput.setCustomValidity(""));
  create.addEventListener("submit", (event) => {
    event.preventDefault();
    if (busy || listFailed) return;
    const name = nameInput.value.trim();
    if (!name || series.some((entry) => entry.name === name)) {
      nameInput.setCustomValidity(name ? "同じ名前のシリーズがあります。" : "シリーズ名を入力してください。");
      nameInput.reportValidity();
      return;
    }
    const source = sourceSelect.disabled ? null : series.find((entry) => (entry.id ?? entry.name) === sourceSelect.value);
    const type = normalizeSeriesType(typeSelect.value);
    const complete = (entry) => {
      series.unshift(entry);
      create.reset();
      updateTypeNote();
      sourceSelect.value = "";
      open(entry);
    };
    task("シリーズを作成しています。", async () => {
      if (source && !source.decks) await load(source);
      const entry = newSeries(name, source, { type });
      if (!mockMode) {
        entry.id = await googleSeries.create(folderId, entry);
      }
      await load(entry);
      complete(entry);
    });
  });

  return (id) => (seriesByFolder.get(id)?.length ?? 0) > 0;
})();
