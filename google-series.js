"use strict";

const googleSeries = (() => {
  const headers = {
    Meta: ["key", "value"],
    Decks: ["group", "id", "name", "archived"],
    CustomFields: ["deckId", "id", "label", "type", "options", "archived"],
    Matches: ["id", "timestamp", "ownDeck", "coin", "turn", "result", "opponentDeck", "custom"],
  };
  const names = Object.keys(headers);
  const sheetId = { Decks: 100, CustomFields: 200, Matches: 300 };
  const apiPath = (id) => "spreadsheets/" + encodeURIComponent(id);
  const valuesPath = (id, range) => apiPath(id) + "/values/" + encodeURIComponent(range);
  const tabDetails = async (id) => {
    const result = await googleDrive.sheets(apiPath(id), { query: { fields: "sheets(properties(sheetId,title))" } });
    return result.sheets.map((sheet) => sheet.properties);
  };
  const findFiles = (folder) => googleDrive.children(folder, googleDrive.sheetsMime,
    googleDrive.appProperty("mdrKind", "series"));
  const update = (id, requests) => googleDrive.sheets(apiPath(id) + ":batchUpdate", {
    method: "POST", body: { requests },
  });

  function toRow(row) {
    return {
      values: row.map((value) => ({
        userEnteredValue: typeof value === "boolean" ? { boolValue: value } :
          typeof value === "number" ? { numberValue: value } : { stringValue: value ?? "" },
      })),
    };
  }

  function matchFromRow([id, timestamp, ownDeck, coin, turn, result, opponentDeck, custom]) {
    return { id, timestamp, ownDeck, coin, turn, result, opponentDeck: opponentDeck || null,
      custom: JSON.parse(custom ?? "{}") };
  }

  function matchAnswers(match) {
    return [match.coin, match.turn, match.result, match.opponentDeck || "", JSON.stringify(match.custom)];
  }

  function replaceRows(id, rows) {
    return {
      updateCells: {
        range: { sheetId: id, startRowIndex: 0, startColumnIndex: 0, endColumnIndex: rows[0].length },
        rows: rows.map(toRow), fields: "userEnteredValue",
      },
    };
  }

  function settingsRequests(series) {
    const decks = [headers.Decks];
    for (const [group, entries] of Object.entries(series.decks)) {
      for (const { id, name, archived } of entries) decks.push([group, id, name, Boolean(archived)]);
    }
    const fields = [headers.CustomFields];
    for (const [deckId, entries] of Object.entries(series.customFields)) {
      for (const { id, label, type, options, archived } of entries) {
        fields.push([deckId, id, label, type, JSON.stringify(options ?? []), Boolean(archived)]);
      }
    }
    return [replaceRows(sheetId.Decks, decks), replaceRows(sheetId.CustomFields, fields)];
  }

  async function list(folder) {
    return (await findFiles(folder))
      .filter((file) => file.appProperties?.mdrReady === "yes")
      .map((file) => ({ id: file.id, name: file.name, major: Number(file.appProperties.mdrMajor), draft: null }));
  }

  async function initialize(id, entry) {
    const sheets = await tabDetails(id);
    if (names.every((name) => sheets.some((sheet) => sheet.title === name))) return;
    if (sheets.length !== 1) throw new Error("シリーズの初期化状態を確認できません。");
    const original = sheets[0].sheetId;
    if (Object.values(sheetId).includes(original)) throw new Error("シリーズの初期タブを確認できません。");
    await update(id, [
      { updateSheetProperties: { properties: { sheetId: original, title: "Meta" }, fields: "title" } },
      ...Object.entries(sheetId).map(([title, id]) => ({
        addSheet: { properties: { title, sheetId: id, gridProperties: { frozenRowCount: 1 } } },
      })),
      replaceRows(original, [headers.Meta, ["formatMajor", entry.major]]),
      ...settingsRequests(entry),
      replaceRows(sheetId.Matches, [headers.Matches]),
    ]);
  }

  async function create(folder, entry) {
    const existing = (await findFiles(folder)).find((file) => file.name === entry.name);
    if (existing?.appProperties.mdrReady === "yes") return existing.id;
    const file = existing ?? await googleDrive.createFile(folder, googleDrive.sheetsMime, entry.name, {
      mdrKind: "series", mdrMajor: String(entry.major), mdrReady: "no",
    });
    await initialize(file.id, entry);
    await googleDrive.drive("files/" + encodeURIComponent(file.id), {
      method: "PATCH", query: { supportsAllDrives: true, fields: "id" },
      body: { appProperties: { mdrKind: "series", mdrMajor: String(entry.major), mdrReady: "yes" } },
    });
    return file.id;
  }

  async function read(id, expectedMajor) {
    const [tabs, { valueRanges }] = await Promise.all([
      tabDetails(id),
      googleDrive.sheets(apiPath(id) + "/values:batchGet", { query: { ranges: names, valueRenderOption: "UNFORMATTED_VALUE" } }),
    ]);
    for (const [title, id] of Object.entries(sheetId)) {
      if (!tabs.some((tab) => tab.title === title && tab.sheetId === id)) {
        throw new Error("スプレッドシートの " + title + " タブ構成を確認できません。");
      }
    }
    for (const [index, name] of names.entries()) {
      const header = valueRanges[index]?.values?.[0];
      if (!headers[name].every((column, offset) => column === header?.[offset])) {
        throw new Error("スプレッドシートの " + name + " タブの形式を確認できません。");
      }
    }
    const [meta, decks, fields, matches] = valueRanges.map(({ values }) => values.slice(1));
    const actual = Number(meta.find(([key]) => key === "formatMajor")?.[1]);
    if (actual !== expectedMajor) throw new Error("スプレッドシート内のデータ形式が一致しません。");
    const own = [];
    const opponent = [];
    for (const [group, id, name, archived] of decks) {
      if (!id) continue;
      (group === "own" ? own : opponent).push({ id, name, archived: archived === true });
    }
    const customFields = Object.create(null);
    for (const [deckId, id, label, type, options, archived] of fields) {
      if (!id) continue;
      (customFields[deckId] ??= []).push({ id, label, type, options: JSON.parse(options ?? "[]"), archived: archived === true });
    }
    const parsed = new Map();
    for (const row of matches) {
      const [id] = row;
      if (!id || parsed.has(id)) continue;
      parsed.set(id, matchFromRow(row));
    }
    return { decks: { own, opponent }, customFields, matches: [...parsed.values()] };
  }

  async function saveSettings(entry) {
    await update(entry.id, settingsRequests(entry));
  }

  async function matchExists(entry, id) {
    const { values } = await googleDrive.sheets(valuesPath(entry.id, "Matches!A2:A"));
    return values?.some(([saved]) => saved === id) ?? false;
  }

  async function saveMatch(entry, match, retry) {
    if (retry && await matchExists(entry, match.id)) return;
    const row = toRow([match.id, match.timestamp, match.ownDeck, ...matchAnswers(match)]);
    await update(entry.id, [
      { appendCells: { sheetId: sheetId.Matches, rows: [row], fields: "userEnteredValue" } },
    ]);
  }

  async function changeMatch(entry, original, replacement) {
    const change = async () => {
      const { values = [] } = await googleDrive.sheets(valuesPath(entry.id, "Matches!A:H"), {
        query: { valueRenderOption: "UNFORMATTED_VALUE" },
      });
      if (!headers.Matches.every((column, index) => column === values[0]?.[index])) {
        throw new Error("スプレッドシートの Matches タブの形式を確認できません。");
      }
      const indexes = [];
      for (let index = 1; index < values.length; index += 1) {
        if (values[index][0] === original.id) indexes.push(index);
      }
      if (!indexes.length && !replacement) return;
      if (indexes.length !== 1) {
        throw new Error("対象の対戦を特定できません。ページを再読み込みして、対戦履歴を確認してください。");
      }

      const [rowIndex] = indexes;
      const current = matchFromRow(values[rowIndex]);
      if (replacement && JSON.stringify(current) === JSON.stringify(replacement)) return;
      if (JSON.stringify(current) !== JSON.stringify(original)) {
        throw new Error("この対戦は別の画面で変更されています。ページを再読み込みして、対戦履歴を確認してください。");
      }

      // Clear the record without shifting other rows or touching columns outside Matches.
      const range = { sheetId: sheetId.Matches, startRowIndex: rowIndex, endRowIndex: rowIndex + 1,
        startColumnIndex: replacement ? 3 : 0, endColumnIndex: headers.Matches.length };
      await update(entry.id, [{ updateCells: {
        range, rows: replacement ? [toRow(matchAnswers(replacement))] : [], fields: "userEnteredValue",
      } }]);
    };

    if (navigator.locks) await navigator.locks.request("match-history:" + entry.id, change);
    else await change();
  }

  return { list, create, read, saveSettings, saveMatch, changeMatch };
})();
