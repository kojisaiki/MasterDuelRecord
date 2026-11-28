"use strict";

const googleSession = (() => {
  const preferenceKey = "master-duel-record.retention";
  const durations = { off: 0, "15": 15 * 60 * 1000, "30": 30 * 60 * 1000, google: Infinity };
  const storeName = "connection";
  const recordKey = googleConfig.clientId;
  let database;

  function preference(next) {
    try {
      if (Object.hasOwn(durations, next)) localStorage.setItem(preferenceKey, next);
      const saved = localStorage.getItem(preferenceKey);
      if (Object.hasOwn(durations, saved)) return saved;
    } catch {
      // A browser can disable site storage independently of Drive access.
    }
    return "off";
  }

  function openDatabase() {
    return database ??= new Promise((resolve, reject) => {
      const request = indexedDB.open("master-duel-record", 1);
      request.onupgradeneeded = () => request.result.createObjectStore(storeName);
      request.onsuccess = () => resolve(request.result);
      request.onerror = () => reject(request.error);
    });
  }

  async function transact(mode, apply) {
    const db = await openDatabase();
    return new Promise((resolve, reject) => {
      const transaction = db.transaction(storeName, mode);
      const request = apply(transaction.objectStore(storeName));
      transaction.oncomplete = () => resolve(request?.result);
      transaction.onabort = () => reject(transaction.error);
    });
  }

  function clear(id) {
    return transact("readwrite", (store) => {
      if (id === undefined) return store.delete(recordKey);
      const request = store.get(recordKey);
      request.onsuccess = () => {
        if (request.result?.id === id) store.delete(recordKey);
      };
    });
  }

  async function save(session, choice) {
    const keepUntil = Math.min(session.expiresAt, Date.now() + durations[choice]);
    if (choice === "off" || keepUntil <= Date.now()) {
      await clear();
      return;
    }
    const key = await crypto.subtle.generateKey({ name: "AES-GCM", length: 256 }, false, ["encrypt", "decrypt"]);
    const iv = crypto.getRandomValues(new Uint8Array(12));
    const plaintext = new TextEncoder().encode(JSON.stringify({ ...session, keepUntil }));
    const encrypted = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, plaintext);
    await transact("readwrite", (store) => store.put({ id: session.id, key, iv, encrypted, keepUntil }, recordKey));
  }

  async function restore() {
    if (preference() === "off") return null;
    const stored = await transact("readonly", (store) => store.get(recordKey));
    if (!stored) return null;
    if (!(stored.keepUntil > Date.now())) {
      await clear(stored.id);
      return null;
    }
    try {
      const contents = await crypto.subtle.decrypt({ name: "AES-GCM", iv: stored.iv }, stored.key, stored.encrypted);
      const session = JSON.parse(new TextDecoder().decode(contents));
      if (typeof session.access === "string" && typeof session.account === "string" &&
          session.id === stored.id && session.keepUntil === stored.keepUntil &&
          Number.isFinite(session.expiresAt) && session.expiresAt >= session.keepUntil &&
          session.keepUntil > Date.now()) return session;
    } catch {
      // An unreadable credential is treated like an expired connection.
    }
    await clear(stored.id);
    return null;
  }

  return { preference, save, restore, clear };
})();
