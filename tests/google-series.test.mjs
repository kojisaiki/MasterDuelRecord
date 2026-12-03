import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = (await Promise.all(["series-types.js", "google-series.js"]
  .map((file) => readFile(new URL("../" + file, import.meta.url), "utf8")))).join("\n");
const header = ["id", "timestamp", "ownDeck", "coin", "turn", "result", "opponentDeck", "custom"];
const rankedHeader = [...header, "rank"];
const entry = { id: "series-id" };
const original = {
  id: "target", timestamp: "2026-11-29T00:00:00.000Z", ownDeck: "own", coin: "heads",
  turn: "first", result: "win", opponentDeck: null, custom: { old: true },
};
const edited = { ...original, result: "loss", custom: { ...original.custom, note: "修正" } };

function matchRow({ id, timestamp, ownDeck, coin, turn, result, opponentDeck, custom }) {
  return [id, timestamp, ownDeck, coin, turn, result, opponentDeck ?? "", JSON.stringify(custom)];
}

function mockSeries(rows, writeError, ranked = false) {
  const writes = [];
  const locks = [];
  const series = runInNewContext(source + "\ngoogleSeries;", {
    googleDrive: {
      sheets(path, options) {
        if (options.method === "POST") {
          assert.equal(path, "spreadsheets/series-id:batchUpdate");
          writes.push(JSON.parse(JSON.stringify(options.body.requests[0].updateCells)));
          if (writeError) throw writeError;
          return {};
        }
        assert.equal(decodeURIComponent(path), "spreadsheets/series-id/values/Matches!" + (ranked ? "A:I" : "A:H"));
        assert.equal(options.query.valueRenderOption, "UNFORMATTED_VALUE");
        return { values: rows };
      },
    },
    navigator: {
      locks: {
        request(name, operation) {
          locks.push(name);
          return operation();
        },
      },
    },
  });
  return { series, writes, locks };
}

test("edits the row selected by ID and leaves identity cells intact", async () => {
  const neighbor = matchRow({ ...original, id: "another" });
  const { series, writes, locks } = mockSeries([header, neighbor, [], matchRow(original)]);
  await series.changeMatch(entry, original, edited);
  assert.deepEqual(locks, ["match-history:series-id"]);
  assert.deepEqual(writes, [{
    range: { sheetId: 300, startRowIndex: 3, endRowIndex: 4, startColumnIndex: 3, endColumnIndex: 8 },
    rows: [{ values: matchRow(edited).slice(3).map((stringValue) => ({ userEnteredValue: { stringValue } })) }],
    fields: "userEnteredValue",
  }]);
});

test("clears only the selected record's cells when deleting", async () => {
  const { series, writes } = mockSeries([header, [], matchRow(original)]);
  await series.changeMatch(entry, original, null);
  assert.deepEqual(writes, [{
    range: { sheetId: 300, startRowIndex: 2, endRowIndex: 3, startColumnIndex: 0, endColumnIndex: 8 },
    rows: [],
    fields: "userEnteredValue",
  }]);
});

test("recognizes edits and deletions that already succeeded before retrying", async () => {
  const updated = mockSeries([header, matchRow(edited)]);
  await updated.series.changeMatch(entry, original, edited);
  assert.deepEqual(updated.writes, []);

  const deleted = mockSeries([header, matchRow({ ...original, id: "another" })]);
  await deleted.series.changeMatch(entry, original, null);
  assert.deepEqual(deleted.writes, []);
});

test("leaves the sheet untouched if the record is ambiguous or changed", async () => {
  const duplicate = mockSeries([header, matchRow(original), matchRow(original)]);
  await assert.rejects(duplicate.series.changeMatch(entry, original, null), /対戦を特定できません/);
  assert.deepEqual(duplicate.writes, []);

  const changed = mockSeries([header, matchRow({ ...original, result: "draw" })]);
  await assert.rejects(changed.series.changeMatch(entry, original, edited), /別の画面で変更/);
  await assert.rejects(changed.series.changeMatch(entry, original, null), /別の画面で変更/);
  assert.deepEqual(changed.writes, []);

  const missing = mockSeries([header]);
  await assert.rejects(missing.series.changeMatch(entry, original, edited), /対戦を特定できません/);
  assert.deepEqual(missing.writes, []);
});

test("propagates a write failure without treating the edit as saved", async () => {
  const failure = new Error("connection interrupted");
  const { series, writes } = mockSeries([header, matchRow(original)], failure);
  await assert.rejects(series.changeMatch(entry, original, edited), failure);
  assert.equal(writes.length, 1);
});

test("includes rank in edits and deletions and recognizes completed rank edits on retry", async () => {
  const rankedEntry = { ...entry, type: "ranked" };
  const before = { rank: "diamond-1", ...original };
  const after = { ...before, rank: "master-5" };
  const { series, writes } = mockSeries([rankedHeader, [...matchRow(original), before.rank]], undefined, true);
  await series.changeMatch(rankedEntry, before, after);
  assert.equal(writes[0].range.startColumnIndex, 3);
  assert.equal(writes[0].range.endColumnIndex, 9);
  assert.deepEqual(writes[0].rows[0].values.at(-1), { userEnteredValue: { stringValue: "master-5" } });

  const retry = mockSeries([rankedHeader, [...matchRow(original), after.rank]], undefined, true);
  await retry.series.changeMatch(rankedEntry, before, after);
  assert.equal(retry.writes.length, 0);
  await retry.series.changeMatch(rankedEntry, after, null);
  assert.equal(retry.writes[0].range.startColumnIndex, 0);
  assert.equal(retry.writes[0].range.endColumnIndex, 9);
  assert.deepEqual(retry.writes[0].rows, []);
});

function storageMock({ type, rows = [], files = [], existingSheet = true } = {}) {
  const tabs = [
    { title: "Meta", sheetId: 0 }, { title: "Decks", sheetId: 100 },
    { title: "CustomFields", sheetId: 200 }, { title: "Matches", sheetId: 300 },
  ];
  const calls = { batches: [], creates: [], patches: [], writesBy: [], lookupsBy: [] };
  const series = runInNewContext(source + "\ngoogleSeries;", {
    googleDrive: {
      children: () => files,
      appProperty: () => "",
      createFile(folder, mime, name, properties) {
        calls.creates.push(properties);
        return entry;
      },
      drive(path, options) {
        calls.patches.push(options.body.appProperties);
      },
      sheets(path, options) {
        if (path.endsWith(":batchUpdate")) {
          calls.batches.push(options.body.requests);
          calls.writesBy.push(options.expectedAccount);
          return {};
        }
        if (path.endsWith("/values:batchGet")) {
          const meta = [["key", "value"], ["formatMajor", 1]];
          if (type) meta.push(["seriesType", type]);
          return { valueRanges: [
            { values: meta },
            { values: [["group", "id", "name", "archived"]] },
            { values: [["deckId", "id", "label", "type", "options", "archived"]] },
            { values: [type === "ranked" ? rankedHeader : header, ...rows] },
          ] };
        }
        if (decodeURIComponent(path).endsWith("/values/Matches!A2:A")) {
          calls.lookupsBy.push(options.expectedAccount);
          return { values: rows.map(([id]) => [id]) };
        }
        assert.equal(path, "spreadsheets/series-id");
        return { sheets: (existingSheet ? tabs : [{ title: "Sheet1", sheetId: 0 }]).map((properties) => ({ properties })) };
      },
    },
  });
  return { series, calls };
}

test("lists and reads a v1 sheet without type metadata as none and writes the original eight cells", async () => {
  const { series, calls } = storageMock({
    rows: [matchRow(original)],
    files: [{ id: entry.id, name: "旧シリーズ", appProperties: { mdrReady: "yes", mdrMajor: "1" } }],
  });
  const [listed] = await series.list("folder");
  assert.equal(listed.type, "none");
  const data = await series.read(entry.id, 1);
  assert.equal(data.type, "none");
  assert.equal(Object.hasOwn(data.matches[0], "rank"), false);
  await series.saveMatch(listed, { ...original, id: "new" });
  assert.equal(calls.batches[0][0].appendCells.rows[0].values.length, 8);
});

test("creates a ranked sheet with type in Drive and Meta and an appended rank column", async () => {
  const { series, calls } = storageMock({ existingSheet: false });
  await series.create("folder", {
    ...entry, name: "ランクマッチ", major: 1, type: "ranked", decks: {}, customFields: {},
  });
  assert.equal(calls.creates[0].mdrType, "ranked");
  assert.equal(calls.creates[0].mdrMajor, "1");
  assert.equal(calls.patches[0].mdrType, "ranked");
  assert.equal(calls.patches[0].mdrReady, "yes");
  const cells = calls.batches[0].filter(({ updateCells }) => updateCells);
  assert.deepEqual(Array.from(cells[0].updateCells.rows[2].values, (cell) => cell.userEnteredValue.stringValue), ["seriesType", "ranked"]);
  const matches = cells.find(({ updateCells }) => updateCells.range.sheetId === 300).updateCells;
  assert.deepEqual(Array.from(matches.rows[0].values, (cell) => cell.userEnteredValue.stringValue), rankedHeader);
});

test("keeps the series type fixed across incomplete creation retries", async () => {
  const draft = { ...entry, name: "ランクマッチ", major: 1, type: "ranked", decks: {}, customFields: {} };
  const { series, calls } = storageMock({
    files: [{ id: entry.id, name: draft.name, appProperties: { mdrType: "ranked", mdrReady: "no" } }],
  });
  await assert.rejects(series.create("folder", { ...draft, type: "none" }), /別のタイプ/);
  assert.deepEqual(calls.patches, []);
  assert.equal(await series.create("folder", draft), entry.id);
  assert.deepEqual(calls.batches, []);
  assert.deepEqual(calls.creates, []);
  assert.equal(calls.patches[0].mdrType, "ranked");
});

test("reads rank from v1, requires it on append, and retains deduplication when retrying", async () => {
  const { series, calls } = storageMock({ type: "ranked", rows: [[...matchRow(original), "diamond-1"]] });
  const data = await series.read(entry.id, 1);
  assert.equal(data.type, "ranked");
  assert.equal(data.matches[0].rank, "diamond-1");
  const rankedEntry = { ...entry, type: data.type };
  await assert.rejects(series.saveMatch(rankedEntry, original), /ランクを選択/);
  await series.saveMatch(rankedEntry, data.matches[0], true);
  assert.equal(calls.batches.length, 0);
  await series.saveMatch(rankedEntry, { ...original, id: "new", rank: "master-5" });
  const values = calls.batches[0][0].appendCells.rows[0].values;
  assert.equal(values.length, 9);
  assert.equal(values[8].userEnteredValue.stringValue, "master-5");
});

test("recovers missing settings and the ranked match in a single account-scoped batch", async () => {
  const { series, calls } = storageMock({ type: "ranked" });
  const match = { ...original, rank: "diamond-1" };
  await series.saveMatch({ ...entry, type: "ranked" }, match, true, {
    account: "owner",
    decks: [{ group: "own", deck: { id: match.ownDeck, name: "使用デッキ" } }],
    fields: [{ id: "old", type: "checkbox", label: "確認" }],
  });
  const [batch] = calls.batches;
  assert.deepEqual(Array.from(batch, ({ appendCells }) => appendCells.sheetId), [100, 200, 300]);
  assert.equal(batch[1].appendCells.rows[0].values[0].userEnteredValue.stringValue, match.ownDeck);
  assert.equal(batch[2].appendCells.rows[0].values[8].userEnteredValue.stringValue, match.rank);
  assert.deepEqual(calls.lookupsBy, ["owner"]);
  assert.deepEqual(calls.writesBy, ["owner"]);
});

test("retry skips the whole batch when the match ID already reached Sheets", async () => {
  const { series, calls } = storageMock({ rows: [matchRow(original)] });
  await series.saveMatch(entry, original, true, {
    account: "owner",
    decks: [{ group: "own", deck: { id: original.ownDeck, name: "使用デッキ" } }],
  });
  assert.deepEqual(calls.lookupsBy, ["owner"]);
  assert.deepEqual(calls.batches, []);
});

test("uses the newest recorded rank by timestamp and falls back to Rookie 5 for an empty ranked series", () => {
  const latestRank = runInNewContext(source + "\nlatestRank;");
  assert.equal(latestRank([]), "rookie-5");
  assert.equal(latestRank([
    { timestamp: "2026-12-01T06:20:00.000Z", rank: "diamond-4" },
    { timestamp: "2026-12-01T06:01:00.000Z", rank: "master-5" },
    { timestamp: "2026-12-01T06:20:00.000Z", rank: "diamond-3" },
    { timestamp: "2026-12-01T06:21:00.000Z" },
  ]), "diamond-3");
});
