"use strict";

(() => {
  const screen = document.querySelector("#stats-screen");
  const toggle = document.querySelector("#screen-toggle");
  const views = [...document.querySelectorAll("[data-view]")];
  const scroll = document.querySelector("#stats-scroll");
  const filters = document.querySelector("#stats-filters");
  const filterSummary = document.querySelector("#stats-filter-summary");
  const filterOwn = document.querySelector("#stats-own");
  const filterOpponent = document.querySelector("#stats-opponent");
  const filterTurn = document.querySelector("#stats-turn");
  const filterCoin = document.querySelector("#stats-coin");
  const filterFrom = document.querySelector("#stats-from");
  const filterTo = document.querySelector("#stats-to");
  const count = document.querySelector("#stats-count");
  const output = document.querySelector("#stats-output");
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

  function renderHistory(records) {
    const list = element("ul", "stats-history");
    const recent = [...records].reverse().sort((a, b) => b.timestamp.localeCompare(a.timestamp));
    for (const match of recent) {
      const item = element("li");
      const opponent = deckName("opponent", match.opponentDeck ?? unknown);
      const result = element("span", "stats-result", resultLabels[match.result]);
      result.dataset.result = match.result;
      const time = historyTime.format(Date.parse(match.timestamp));
      item.append(element("strong", "", deckName("own", match.ownDeck) + " vs " + opponent), result,
        element("small", "", [time, turnLabels[match.turn], "コイン" + coinLabels[match.coin]].join(" · ")));
      list.append(item);
    }
    output.append(element("h2", "", "対戦履歴"), list);
  }

  const renderers = {
    matchups: renderMatchups, overview: renderOverview, custom: renderCustom, history: renderHistory,
  };

  function renderStats() {
    setDeckFilter(filterOwn, matches, "own", "ownDeck");
    setDeckFilter(filterOpponent, matches, "opponent", "opponentDeck");
    const extra = [filterOpponent, filterTurn, filterCoin, filterFrom, filterTo].filter((input) => input.value).length;
    filterSummary.textContent = extra ? "絞り込み（" + extra + "）" : "絞り込み";
    output.replaceChildren();
    if (filterFrom.value && filterTo.value && filterFrom.value > filterTo.value) {
      count.textContent = "";
      output.append(element("p", "stats-note", "終了日は開始日以降の日付を指定してください。"));
      return;
    }
    const filtered = matches.filter((match) => {
      const day = filterDate.format(Date.parse(match.timestamp));
      return (!filterOwn.value || filterOwn.value === match.ownDeck) &&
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
    renderers[view](filtered);
  }

  function showStatsScreen(showStats) {
    screen.hidden = !showStats;
    form.hidden = showStats;
    toggle.textContent = showStats ? "記録へ戻る" : "記録確認";
    toggle.setAttribute("aria-expanded", String(showStats));
    if (showStats) renderStats();
  }

  toggle.addEventListener("click", () => showStatsScreen(screen.hidden));
  document.addEventListener("series:opened", (event) => {
    showStatsScreen(false);
    if (!event.detail.changed) return;
    filters.reset();
    filterOwn.value = "";
    filterOpponent.value = "";
    view = "matchups";
    customKey = "";
    for (const button of views) button.setAttribute("aria-pressed", String(button.dataset.view === view));
    scroll.scrollTop = 0;
  });
  for (const button of views) {
    button.addEventListener("click", () => {
      view = button.dataset.view;
      for (const candidate of views) candidate.setAttribute("aria-pressed", String(candidate === button));
      scroll.scrollTop = 0;
      renderStats();
    });
  }
  filters.addEventListener("submit", (event) => event.preventDefault());
  filters.addEventListener("change", renderStats);
  document.querySelector("#stats-reset").addEventListener("click", () => {
    for (const input of [filterOwn, filterOpponent, filterTurn, filterCoin, filterFrom, filterTo]) input.value = "";
    renderStats();
  });
})();
