import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { setImmediate } from "node:timers/promises";
import test from "node:test";
import { runInNewContext } from "node:vm";

const source = await readFile(new URL("../record-delivery.js", import.meta.url), "utf8");

function element() {
  return {
    dataset: {},
    hidden: false,
    scrollHeight: 0,
    clientHeight: 0,
    children: [],
    append(...nodes) { this.children.push(...nodes); },
    prepend(node) { this.children.unshift(node); },
    setAttribute() {},
    removeAttribute() {},
    toggleAttribute() {},
  };
}

function app(storage, account, saveMatch) {
  const panel = element();
  const list = element();
  const recovered = element();
  panel.querySelector = () => element();
  const nodes = { "#record-delivery": panel, "#record-delivery-list": list, "#record-delivery-recovered": recovered };
  const delivery = runInNewContext(source + "\nrecordDelivery;", {
    document: { querySelector: (selector) => nodes[selector], addEventListener() {}, dispatchEvent() {} },
    element: (_tag, _className, textContent) => Object.assign(element(), { textContent }),
    actionButton: (_text, _label, click) => Object.assign(element(), { click }),
    ResizeObserver: class { observe() {} },
    Event,
    matchMedia: () => ({ matches: true }),
    mockMode: false,
    navigator: { locks: { request: (_key, operation) => operation() } },
    localStorage: {
      get length() { return storage.size; },
      key: (index) => [...storage.keys()][index],
      setItem: (key, data) => storage.set(key, data),
      getItem: (key) => storage.get(key) ?? null,
      removeItem: (key) => storage.delete(key),
    },
    structuredClone,
    saveRecordSettings: async () => {},
    googleDrive: { account },
    googleSeries: { saveMatch },
    setTimeout() {},
  });
  return { delivery, panel, list, recovered };
}

function series(id = "ranked") {
  return { id, name: id, decks: { own: [{ id: "own", name: "使用デッキ" }], opponent: [] }, customFields: {}, matches: [] };
}

function match(id = "first") {
  return { id, timestamp: "2026-12-01T05:00:00.000Z", ownDeck: "own", custom: {}, result: "win", rank: "diamond-1" };
}

test("persists queued matches before sending and processes each series in order", async () => {
  const storage = new Map();
  const gate = Promise.withResolvers();
  const writes = [];
  const entry = series();
  const { delivery } = app(storage, "owner", async (_entry, record) => {
    writes.push(record.id);
    if (record.id === "first") await gate.promise;
  });
  delivery.enqueue(entry, match(), {});
  delivery.enqueue(entry, match("second"), {});
  assert.equal(storage.size, 2);
  assert.equal(delivery.matchesForRank(entry).at(-1).rank, "diamond-1");
  await setImmediate();
  assert.deepEqual(writes, ["first"]);
  gate.resolve();
  await setImmediate();
  assert.deepEqual(writes, ["first", "second"]);
  assert.deepEqual(entry.matches.map(({ id }) => id), writes);
  assert.equal(storage.size, 0);
});

test("restores a failed match only under its account and series and retries its original ID", async () => {
  const storage = new Map();
  const first = app(storage, "owner", async () => { throw new Error("Google Drive に再接続してください。"); });
  first.delivery.enqueue(series(), match(), {});
  await setImmediate();
  assert.equal(first.list.children[0].dataset.state, "failed");
  assert.equal(storage.size, 1);

  const other = app(storage, "different-account", () => assert.fail("Wrong account"));
  other.delivery.open(series());
  assert.equal(other.panel.hidden, true);

  const entry = series();
  const reloaded = app(storage, "owner", async (target, original, retry, { account }) => {
    assert.equal(target, entry);
    assert.equal(account, "owner");
    assert.equal(original.id, "first");
    assert.equal(original.rank, "diamond-1");
    assert.equal(retry, true);
  });
  reloaded.delivery.open(series("different-series"));
  assert.equal(reloaded.panel.hidden, true);
  reloaded.delivery.open(entry);
  assert.equal(reloaded.recovered.hidden, false);
  const [card] = reloaded.list.children;
  const [content] = card.children;
  const retry = content.children.at(-1);
  await retry.click();
  assert.equal(card.dataset.state, "saved");
  assert.equal(storage.size, 0);
  assert.equal(entry.matches.length, 1);
});
