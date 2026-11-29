import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../google-series.js", import.meta.url), "utf8");
const header = ["id", "timestamp", "ownDeck", "coin", "turn", "result", "opponentDeck", "custom"];
const entry = { id: "series-id" };
const original = {
  id: "target", timestamp: "2026-11-29T00:00:00.000Z", ownDeck: "own", coin: "heads",
  turn: "first", result: "win", opponentDeck: null, custom: { old: true },
};
const edited = { ...original, result: "loss", custom: { ...original.custom, note: "修正" } };

function matchRow({ id, timestamp, ownDeck, coin, turn, result, opponentDeck, custom }) {
  return [id, timestamp, ownDeck, coin, turn, result, opponentDeck ?? "", JSON.stringify(custom)];
}

function mockSeries(rows, writeError) {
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
        assert.equal(decodeURIComponent(path), "spreadsheets/series-id/values/Matches!A:H");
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
