"use strict";

(() => {
  const screen = document.querySelector("#stats-screen");
  const toggle = document.querySelector("#screen-toggle");
  const views = [...document.querySelectorAll("[data-view]")];
  const scroll = document.querySelector("#stats-scroll");
  const filters = document.querySelector("#stats-filters");
  const filterSummary = document.querySelector("#stats-filter-summary");
  const filterOwn = document.querySelector("#stats-own");
  const filterRank = document.querySelector("#stats-rank");
  const rankFilterField = document.querySelector("#stats-rank-field");
  const rankControls = document.querySelector("#stats-rank-controls");
  const rankMode = document.querySelector("#stats-rank-mode");
  const rankView = views.find((button) => button.dataset.view === "rank");
  const filterOpponent = document.querySelector("#stats-opponent");
  const filterTurn = document.querySelector("#stats-turn");
  const filterCoin = document.querySelector("#stats-coin");
  const filterFrom = document.querySelector("#stats-from");
  const filterTo = document.querySelector("#stats-to");
  const count = document.querySelector("#stats-count");
  const output = document.querySelector("#stats-output");
  const historyStatus = document.querySelector("#history-status");
  const historyDialog = document.querySelector("#history-dialog");
  const historyTitle = document.querySelector("#history-dialog-title");
  const historySummary = document.querySelector("#history-summary");
  const historyDetail = document.querySelector("#history-detail");
  const historyEditor = document.querySelector("#history-edit");
  const historyDelete = document.querySelector("#history-delete");
  const historyMessage = document.querySelector("#history-message");
  const historyClose = document.querySelector("#history-close");
  const historyEditButton = document.querySelector("#history-open-edit");
  const historyDeleteButton = document.querySelector("#history-ask-delete");
  const historyCancelDelete = document.querySelector("#history-cancel-delete");
  const editOpponent = document.querySelector("#history-opponent");
  const editRank = document.querySelector("#history-rank");
  const editRankField = document.querySelector("#history-rank-field");
  const editCustom = document.querySelector("#history-custom-controls");
  const editableKeys = ["coin", "turn", "result"];
  const editPrefix = "history-custom-";
  const unknown = "unknown";
  const resultLabels = { win: "勝", loss: "負", draw: "引き分け", disconnect: "通信切断" };
  const turnLabels = { first: "先攻", second: "後攻" };
  const coinLabels = { heads: "表", tails: "裏" };
  const historyTime = new Intl.DateTimeFormat("ja-JP", {
    month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const filterDate = new Intl.DateTimeFormat("sv-SE", { year: "numeric", month: "2-digit", day: "2-digit" });
  let view = "matchups";
  let customKey = "";
  let selectedMatch;
  let savingHistory = false;

  filterRank.append(...rankOptions());

  document.querySelector("#history-edit-choices").append(
    ...Array.from(form.querySelectorAll(".binary"), (group) => {
      const copy = group.cloneNode(true);
      copy.prepend(element("legend", "", group.getAttribute("aria-label")));
      copy.removeAttribute("aria-label");
      return copy;
    }),
  );

  function deckName(group, id) {
    if (group === "opponent" && id === unknown) return "不明";
    return decks[group].find((deck) => deck.id === id)?.name ?? "名称未登録";
  }

  function setDeckFilter(select, records, group, key) {
    const selected = select.value;
    const ids = [...new Set(records.map((match) => match[key] ?? unknown))];
    const options = ids.map((id) => new Option(deckName(group, id), id));
    select.replaceChildren(new Option("すべて", ""), ...options);
    select.value = ids.includes(selected) ? selected : "";
  }

  function summary(records) {
    const totals = { win: 0, loss: 0, draw: 0, disconnect: 0 };
    for (const { result } of records) totals[result] += 1;
    return totals;
  }

  function percent(numerator, denominator) {
    return denominator ? Math.round(numerator * 100 / denominator) + "%" : "—";
  }

  function stat(value, detail) {
    const block = element("div");
    block.append(element("span", "stat-value", value));
    if (detail) block.append(element("span", "stat-detail", detail));
    return block;
  }

  function winRate(records) {
    const { win, loss, draw, disconnect } = summary(records);
    const decided = win + loss;
    const block = stat(percent(win, decided), decided ? win + "勝 / " + decided + "戦" : "");
    const other = [];
    if (draw) other.push(draw + "分");
    if (disconnect) other.push(disconnect + "切断");
    if (other.length) block.append(element("span", "stat-detail", other.join("・")));
    return block;
  }

  function table(caption, columns, rows) {
    const grid = element("table", "stats-table");
    if (caption) grid.createCaption().textContent = caption;
    const header = grid.createTHead().insertRow();
    for (const label of columns) {
      const cell = element("th", "", label);
      cell.scope = "col";
      header.append(cell);
    }
    const body = grid.createTBody();
    for (const [label, ...values] of rows) {
      const row = body.insertRow();
      const heading = element("th", "", label);
      heading.scope = "row";
      row.append(heading);
      for (const value of values) {
        const cell = row.insertCell();
        if (typeof value === "string") cell.textContent = value;
        else cell.append(value);
      }
    }
    return grid;
  }

  function groupBy(records, key) {
    const groups = new Map();
    for (const record of records) {
      const id = record[key] ?? unknown;
      if (!groups.has(id)) groups.set(id, []);
      groups.get(id).push(record);
    }
    return groups;
  }

  function renderMatchups(records) {
    output.append(element("h2", "", "先攻・後攻の勝率"),
      element("p", "stats-note", "勝率 ＝ 勝数 ÷（勝数＋負数）"));
    const matchups = element("div", "stats-matchups");
    for (const [own, ownMatches] of groupBy(records, "ownDeck")) {
      const opponents = [...groupBy(ownMatches, "opponentDeck")];
      opponents.sort(([a, aMatches], [b, bMatches]) =>
        Number(a === unknown) - Number(b === unknown) || bMatches.length - aMatches.length);
      const rows = opponents.map(([opponent, versus]) => [
        deckName("opponent", opponent),
        winRate(versus.filter((match) => match.turn === "first")),
        winRate(versus.filter((match) => match.turn === "second")),
      ]);
      matchups.append(table(deckName("own", own), ["相手デッキ", "先攻", "後攻"], rows));
    }
    output.append(matchups);
  }

  function renderOverview(records) {
    const { win, loss, draw, disconnect } = summary(records);
    const first = records.filter((match) => match.turn === "first");
    const second = records.filter((match) => match.turn === "second");
    const heads = records.filter((match) => match.coin === "heads");
    output.append(element("h2", "", "全体成績"),
      element("p", "stats-note", win + "勝 · " + loss + "負 · " + draw + "分 · " + disconnect + "切断"),
      table("", ["指標", "結果"], [
        ["勝率", winRate(records)],
        ["先攻時の勝率", winRate(first)],
        ["後攻時の勝率", winRate(second)],
        ["先攻率", stat(percent(first.length, records.length), first.length + " / " + records.length + "戦")],
        ["コイン表率", stat(percent(heads.length, records.length), heads.length + " / " + records.length + "戦")],
      ]));
  }

  function answerLabels(field, answer) {
    if (answer == null || answer === "") return ["未回答"];
    if (field.type === "text") return ["入力あり"];
    if (field.type === "checkbox") return [answer ? "はい" : "いいえ"];
    if (field.type === "multiple") return answer.length ? answer : ["選択なし"];
    return [answer];
  }

  function renderCustom(records) {
    output.append(element("h2", "", "カスタム項目別の勝率"));
    const ownGroups = groupBy(records, "ownDeck");
    const fields = new Map();
    for (const [deck, entries] of ownGroups) {
      for (const field of customFields[deck] ?? []) {
        if (!field.archived || entries.some((match) => Object.hasOwn(match.custom, field.id))) {
          fields.set(deck + "/" + field.id, { deck, field });
        }
      }
    }
    if (fields.size === 0) {
      output.append(element("p", "stats-note", "集計できるカスタム項目はありません。"));
      return;
    }
    const picker = element("div", "stats-custom-picker");
    const label = element("label", "", "集計する項目");
    const select = element("select");
    label.htmlFor = select.id = "stats-custom-field";
    for (const [key, { deck, field }] of fields) {
      const prefix = ownGroups.size > 1 ? deckName("own", deck) + " / " : "";
      select.append(new Option(prefix + field.label, key));
    }
    if (fields.has(customKey)) select.value = customKey;
    select.addEventListener("change", () => {
      customKey = select.value;
      renderCustomResults(fields.get(customKey), ownGroups, results);
    });
    const results = element("div");
    picker.append(label, select);
    output.append(picker, results);
    renderCustomResults(fields.get(select.value), ownGroups, results);
  }

  function renderCustomResults({ deck, field }, ownGroups, container) {
    const answers = new Map();
    for (const match of ownGroups.get(deck)) {
      for (const label of answerLabels(field, match.custom[field.id])) {
        if (!answers.has(label)) answers.set(label, []);
        answers.get(label).push(match);
      }
    }
    const rows = [...answers].map(([label, group]) => [label, group.length + "戦", winRate(group)]);
    const note = field.type === "multiple"
      ? "複数の選択肢を選んだ対戦は、選択肢ごとに集計します。"
      : "勝率 ＝ 勝数 ÷（勝数＋負数）";
    container.replaceChildren(element("p", "stats-note", note), table("", ["回答", "対戦数", "勝率"], rows));
  }

  function rankTable(records, byBand, caption) {
    const order = byBand ? [...rankBands] : seriesRanks.map(({ id, label }) => [id, label]);
    const key = (match) => {
      const rank = ranksById.get(match.rank);
      return byBand ? rank?.band : rank?.id;
    };
    const rows = [];
    for (const [id, label] of [...order, [undefined, "未記録"]]) {
      const group = records.filter((match) => key(match) === id);
      if (!group.length) continue;
      rows.push([label, group.length + "戦", winRate(group),
        winRate(group.filter((match) => match.turn === "first")),
        winRate(group.filter((match) => match.turn === "second"))]);
    }
    const grid = table(caption, [byBand ? "ランク帯" : "ランク", "対戦数", "勝率", "先攻", "後攻"], rows);
    grid.classList.add("stats-rank-table");
    return grid;
  }

  function renderRank(records) {
    output.append(element("p", "stats-note", "対戦数は引き分け・通信切断を含みます。勝率 ＝ 勝数 ÷（勝数＋負数）"));
    if (rankMode.value === "decks") {
      const tables = element("div", "stats-matchups");
      for (const [deck, entries] of groupBy(records, "ownDeck")) {
        tables.append(rankTable(entries, true, deckName("own", deck)));
      }
      output.append(tables);
    } else {
      output.append(rankTable(records, rankMode.value === "band"));
    }
  }

  function matchRankLabel(match) {
    return isRankedSeries(recordSeries) ? ranksById.get(match.rank)?.label ?? "ランク未記録" : "";
  }

  function historyResult(match) {
    const result = element("span", "stats-result", resultLabels[match.result]);
    result.dataset.result = match.result;
    return result;
  }

  function matchupLabel(match) {
    return deckName("own", match.ownDeck) + " vs " + deckName("opponent", match.opponentDeck ?? unknown);
  }

  function historyFields(match) {
    return (customFields[match.ownDeck] ?? []).filter((field) =>
      !field.archived || Object.hasOwn(match.custom, field.id));
  }

  function showHistoryPanel(panel) {
    historyTitle.textContent = {
      detail: "対戦の詳細", edit: "対戦記録を編集", delete: "対戦記録を削除しますか？",
    }[panel];
    const time = element("time", "", historyTime.format(Date.parse(selectedMatch.timestamp)));
    time.dateTime = selectedMatch.timestamp;
    const title = panel === "edit" ? "使用デッキ " + deckName("own", selectedMatch.ownDeck) : matchupLabel(selectedMatch);
    historySummary.replaceChildren(time, element("strong", "", title));
    if (panel !== "edit") {
      const details = element("p");
      details.append(historyResult(selectedMatch),
        [matchRankLabel(selectedMatch), turnLabels[selectedMatch.turn], "コイン" + coinLabels[selectedMatch.coin]].filter(Boolean).join(" · "));
      historySummary.append(details);
    }
    if (panel === "detail") {
      const fields = historyFields(selectedMatch);
      document.querySelector("#history-custom-detail").hidden = fields.length === 0;
      const answers = document.querySelector("#history-custom-answers");
      answers.replaceChildren();
      for (const field of fields) {
        const answer = selectedMatch.custom[field.id];
        const label = field.type === "text" && answer ? answer : answerLabels(field, answer).join("、");
        answers.append(element("dt", "", field.label), element("dd", "", label));
      }
    }
    historyDetail.hidden = panel !== "detail";
    historyEditor.hidden = panel !== "edit";
    historyDelete.hidden = panel !== "delete";
    historyMessage.textContent = "";
    historyDialog.scrollTop = 0;
  }

  function renderHistory(records, focusMatch) {
    const list = element("ul", "stats-history");
    const recent = [...records].reverse().sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    let target;
    for (const match of recent) {
      const item = element("li");
      const button = element("button");
      button.type = "button";
      button.setAttribute("aria-haspopup", "dialog");
      const time = historyTime.format(Date.parse(match.timestamp));
      const arrow = element("span", "history-arrow", "›");
      arrow.setAttribute("aria-hidden", "true");
      button.append(element("strong", "", matchupLabel(match)), historyResult(match), arrow,
        element("small", "", [time, matchRankLabel(match), turnLabels[match.turn], "コイン" + coinLabels[match.coin]].filter(Boolean).join(" · ")));
      button.addEventListener("click", () => {
        selectedMatch = match;
        historyStatus.textContent = "";
        showHistoryPanel("detail");
        historyDialog.showModal();
        historyTitle.focus();
      });
      if (match === focusMatch) target = button;
      item.append(button);
      list.append(item);
    }
    output.append(element("h2", "", "対戦履歴"), list);
    return target;
  }

  async function saveHistory(replacement) {
    if (savingHistory) return;
    const entry = recordSeries;
    const original = selectedMatch;
    const index = entry.matches.indexOf(original);
    if (index === -1) {
      historyMessage.textContent = "対象の対戦を確認できません。履歴を開き直してください。";
      return;
    }
    const trigger = document.activeElement;
    savingHistory = true;
    historyClose.disabled = true;
    historyEditor.inert = true;
    historyDelete.inert = true;
    historyMessage.textContent = replacement ? "対戦記録を保存しています。" : "対戦記録を削除しています。";
    historyMessage.focus();
    try {
      if (!mockMode) {
        const account = googleDrive.account;
        await recordDelivery.write(entry, account, async () => {
          if (replacement) await saveRecordSettings(entry, account);
          await googleSeries.changeMatch(entry, original, replacement, account);
        });
      }
      entry.matches.splice(index, 1, ...(replacement ? [replacement] : []));
      historyDialog.close();
      if (entry === recordSeries) {
        const target = renderStats(replacement ?? entry.matches[index] ?? entry.matches[index - 1]);
        (target ?? views.find((button) => button.dataset.view === "history")).focus();
        historyStatus.textContent = replacement ? "対戦記録を更新しました。" : "対戦記録を削除しました。";
      }
    } catch (error) {
      historyMessage.textContent = error.status === 401
        ? "画面を閉じて Google Drive に再接続してください。" : error.message;
    } finally {
      savingHistory = false;
      historyClose.disabled = false;
      historyEditor.inert = false;
      historyDelete.inert = false;
      if (historyDialog.open) trigger?.focus();
    }
  }

  historyDialog.addEventListener("cancel", (event) => {
    if (savingHistory) event.preventDefault();
  });
  historyClose.addEventListener("click", () => historyDialog.close());
  historyEditButton.addEventListener("click", () => {
    for (const key of editableKeys) historyEditor.elements.namedItem(key).value = selectedMatch[key];
    const ranked = isRankedSeries(recordSeries);
    editRankField.hidden = !ranked;
    editRank.disabled = !ranked;
    editRank.required = ranked;
    if (ranked) {
      const rank = ranksById.has(selectedMatch.rank) ? selectedMatch.rank : "";
      const options = rankOptions();
      if (!rank) {
        const prompt = new Option("ランクを選択", "");
        prompt.disabled = true;
        options.unshift(prompt);
      }
      editRank.replaceChildren(...options);
      editRank.value = rank;
    }
    const opponent = selectedMatch.opponentDeck;
    const options = decks.opponent.filter((deck) => !deck.archived || deck.id === opponent)
      .map((deck) => new Option(deck.name, deck.id));
    if (opponent && !options.some((option) => option.value === opponent)) {
      options.push(new Option(deckName("opponent", opponent), opponent));
    }
    editOpponent.replaceChildren(new Option("不明（未選択）", ""), ...options);
    editOpponent.value = opponent ?? "";
    const fields = historyFields(selectedMatch);
    document.querySelector("#history-custom-edit").hidden = fields.length === 0;
    editCustom.replaceChildren(...fields.map((field) => customControl(field, selectedMatch.custom[field.id], {
      prefix: editPrefix, allowUnanswered: true,
    })));
    showHistoryPanel("edit");
    historyTitle.focus();
  });
  document.querySelector("#history-cancel-edit").addEventListener("click", () => {
    showHistoryPanel("detail");
    historyEditButton.focus();
  });
  historyEditor.addEventListener("submit", (event) => {
    event.preventDefault();
    const values = new FormData(historyEditor);
    const custom = { ...selectedMatch.custom };
    for (const field of historyFields(selectedMatch)) {
      const name = editPrefix + field.id;
      if (field.type === "checkbox" && historyEditor.elements.namedItem(name).indeterminate) continue;
      const answer = readCustomAnswer(values, field, name);
      const empty = answer === null || (field.type === "multiple" && answer.length === 0);
      if (!empty || Object.hasOwn(custom, field.id)) custom[field.id] = answer;
    }
    const replacement = { ...selectedMatch,
      coin: values.get("coin"), turn: values.get("turn"), result: values.get("result"),
      opponentDeck: values.get("opponent") || null, custom, ...(!editRank.disabled ? { rank: values.get("rank") } : {}) };
    saveHistory(replacement);
  });
  historyDeleteButton.addEventListener("click", () => {
    showHistoryPanel("delete");
    historyCancelDelete.focus();
  });
  historyCancelDelete.addEventListener("click", () => {
    showHistoryPanel("detail");
    historyDeleteButton.focus();
  });
  document.querySelector("#history-confirm-delete").addEventListener("click", () => saveHistory(null));

  const renderers = {
    matchups: renderMatchups, overview: renderOverview, rank: renderRank, custom: renderCustom, history: renderHistory,
  };

  function renderStats(focusMatch) {
    setDeckFilter(filterOwn, matches, "own", "ownDeck");
    setDeckFilter(filterOpponent, matches, "opponent", "opponentDeck");
    const extra = [filterOpponent, filterTurn, filterCoin, filterFrom, filterTo].filter((input) => input.value).length;
    filterSummary.textContent = extra ? "絞り込み（" + extra + "）" : "絞り込み";
    rankControls.hidden = view !== "rank";
    output.replaceChildren();
    if (filterFrom.value && filterTo.value && filterFrom.value > filterTo.value) {
      count.textContent = "";
      output.append(element("p", "stats-note", "終了日は開始日以降の日付を指定してください。"));
      return;
    }
    const filtered = matches.filter((match) => {
      const day = filterDate.format(Date.parse(match.timestamp));
      return (!filterOwn.value || filterOwn.value === match.ownDeck) &&
        (!filterRank.value || filterRank.value === match.rank) &&
        (!filterOpponent.value || filterOpponent.value === (match.opponentDeck ?? unknown)) &&
        (!filterTurn.value || filterTurn.value === match.turn) &&
        (!filterCoin.value || filterCoin.value === match.coin) &&
        (!filterFrom.value || day >= filterFrom.value) &&
        (!filterTo.value || day <= filterTo.value);
    });
    count.textContent = filtered.length + "戦";
    if (filtered.length === 0) {
      output.append(element("p", "stats-note", matches.length ? "条件に合う対戦がありません。" : "このシリーズにはまだ対戦記録がありません。"));
      return;
    }
    return renderers[view](filtered, focusMatch);
  }

  function showStatsScreen(showStats) {
    historyStatus.textContent = "";
    screen.hidden = !showStats;
    form.hidden = showStats;
    toggle.textContent = showStats ? "記録へ戻る" : "記録確認";
    toggle.setAttribute("aria-expanded", String(showStats));
    if (showStats) renderStats();
  }

  toggle.addEventListener("click", () => showStatsScreen(screen.hidden));
  document.addEventListener("record:saved", () => {
    if (!screen.hidden) renderStats();
  });
  document.addEventListener("series:opened", (event) => {
    showStatsScreen(false);
    const { changed, ranked } = event.detail;
    rankView.hidden = !ranked;
    rankView.parentElement.classList.toggle("has-rank", ranked);
    rankFilterField.hidden = !ranked;
    if (!changed) return;
    filters.reset();
    filterOwn.value = "";
    filterOpponent.value = "";
    rankMode.value = "rank";
    view = ranked ? "rank" : "matchups";
    customKey = "";
    for (const button of views) button.setAttribute("aria-pressed", String(button.dataset.view === view));
    scroll.scrollTop = 0;
  });
  for (const button of views) {
    button.addEventListener("click", () => {
      historyStatus.textContent = "";
      view = button.dataset.view;
      for (const candidate of views) candidate.setAttribute("aria-pressed", String(candidate === button));
      scroll.scrollTop = 0;
      renderStats();
    });
  }
  filters.addEventListener("submit", (event) => event.preventDefault());
  filters.addEventListener("change", () => renderStats());
  rankMode.addEventListener("change", () => renderStats());
  document.querySelector("#stats-reset").addEventListener("click", () => {
    for (const input of [filterOwn, filterRank, filterOpponent, filterTurn, filterCoin, filterFrom, filterTo]) input.value = "";
    renderStats();
  });
})();
