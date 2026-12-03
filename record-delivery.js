"use strict";

const recordDelivery = (() => {
  const panel = document.querySelector("#record-delivery");
  const viewport = panel.querySelector(".record-delivery-panel");
  const list = document.querySelector("#record-delivery-list");
  const recovered = document.querySelector("#record-delivery-recovered");
  const jobs = new Map();
  const writes = new Map();
  const results = { win: "勝", loss: "負", draw: "引き分け", disconnect: "通信切断" };
  const clock = new Intl.DateTimeFormat("ja-JP", { hour: "2-digit", minute: "2-digit", second: "2-digit" });
  let active = null;
  let nextMockFailure = false;

  const resize = new ResizeObserver(() => {
    const overflowing = viewport.scrollHeight > viewport.clientHeight;
    viewport.toggleAttribute("data-overflow", overflowing);
    if (overflowing) viewport.tabIndex = 0;
    else viewport.removeAttribute("tabindex");
  });
  resize.observe(viewport);
  resize.observe(list);
  resize.observe(recovered);

  const seriesKey = (account, id) => "mdr.pendingMatch/" + account + "/" + id + "/";

  function write(entry, account, operation) {
    const key = seriesKey(account, entry.id);
    const previous = writes.get(key);
    const run = (previous ? previous.catch(() => {}) : Promise.resolve()).then(operation);
    writes.set(key, run);
    return run.finally(() => {
      if (writes.get(key) === run) writes.delete(key);
    });
  }

  function updateVisibility() {
    const account = googleDrive.account;
    let any = false;
    let hasRecovered = false;
    for (const job of jobs.values()) {
      const visible = (mockMode || account === job.data.account) &&
        (!job.recovered || (active?.id === job.data.seriesId && active?.account === account));
      job.card.hidden = !visible;
      any ||= visible;
      hasRecovered ||= visible && job.recovered && job.card.dataset.state === "failed";
    }
    panel.hidden = !any;
    recovered.hidden = !hasRecovered;
  }

  function setState(job, state, error = "") {
    job.card.dataset.state = state;
    job.message.textContent = {
      queued: "登録待ち", sending: "送信中", saved: "登録完了", failed: "登録失敗",
    }[state];
    job.message.toggleAttribute("data-loading", state === "queued" || state === "sending");
    const reason = error.includes("再接続") ? "Google 再接続" : error.includes("通信") ? "通信エラー" : "";
    job.error.textContent = reason;
    job.error.hidden = !reason;
    job.retry.title = error;
    if (error) job.retry.setAttribute("aria-description", error);
    else job.retry.removeAttribute("aria-description");
    job.retry.hidden = state !== "failed";
    job.action.hidden = state !== "saved" && state !== "failed";
    job.action.setAttribute("aria-label", job.summary +
      (state === "saved" ? "の完了通知を閉じる" : "の失敗通知を畳む"));
    updateVisibility();
  }

  function dismiss(job) {
    clearTimeout(job.dismissTimer);
    jobs.delete(job.key);
    job.card.remove();
    updateVisibility();
  }

  function setCollapsed(job, collapsed) {
    job.card.toggleAttribute("data-collapsed", collapsed);
    job.content.inert = collapsed;
    job.tag.hidden = !collapsed;
    (collapsed ? job.tag : job.action).focus({ preventScroll: true });
  }

  function addJob(key, data, entry, restored = false) {
    const card = element("li", "record-delivery-card");
    const content = element("div", "record-delivery-content");
    content.id = "record-delivery-" + data.match.id;
    const message = element("strong");
    const error = element("p", "record-delivery-error");
    const detail = element("p", "record-delivery-detail",
      clock.format(Date.parse(data.match.timestamp)) + " · " + results[data.match.result]);
    const summary = [entry.name, data.deckName, detail.textContent].filter(Boolean).join(" · ");
    const announcement = element("div");
    announcement.setAttribute("role", "status");
    announcement.append(message, detail, error);
    const retry = actionButton("再送", summary + "の戦績を再送", () => send(job, true));
    retry.className = "record-delivery-retry";
    const action = actionButton("", "", () => {
      if (card.dataset.state === "saved") dismiss(job);
      else if (card.dataset.state === "failed") setCollapsed(job, true);
    });
    action.className = "record-delivery-action";
    const tag = actionButton("未送信", summary + "の失敗通知を開く", () => setCollapsed(job, false));
    tag.className = "record-delivery-tag";
    tag.setAttribute("aria-controls", content.id);
    tag.setAttribute("aria-expanded", "false");
    tag.hidden = true;
    const job = { key, data, entry, recovered: restored, card, content, message, error, detail, summary, retry, action, tag };
    content.append(announcement, action, retry);
    card.append(content, tag);
    list.prepend(card);
    jobs.set(key, job);
    setState(job, restored ? "failed" : "queued", restored ? data.lastError : "");
    return job;
  }

  function transfer(from, job) {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches || !from.animate || job.card.hidden) return;
    const start = from.getBoundingClientRect();
    const end = job.card.getBoundingClientRect();
    const badge = element("div", "record-delivery-flight", [job.data.deckName, job.detail.textContent].filter(Boolean).join(" · "));
    badge.setAttribute("aria-hidden", "true");
    badge.style.left = start.left + start.width / 2 + "px";
    badge.style.top = start.top + start.height / 2 + "px";
    document.body.append(badge);
    const x = end.left + end.width / 2 - start.left - start.width / 2;
    const y = end.top + end.height / 2 - start.top - start.height / 2;
    const animation = badge.animate([
      { transform: "translate(-50%, -50%) scale(1)", opacity: 1 },
      { transform: `translate(calc(-50% + ${x}px), calc(-50% + ${y}px)) scale(.55)`, opacity: 0 },
    ], { duration: 460, easing: "cubic-bezier(.35, 0, .65, 1)" });
    animation.finished.then(() => badge.remove(), () => badge.remove());
  }

  async function send(job, retry) {
    const { key, data, entry } = job;
    const { account, match } = data;
    setState(job, "queued");
    try {
      await write(entry, account, async () => {
        setState(job, "sending");
        if (mockMode) {
          await waitForMockIO();
          if (job.mockFailure && !retry) throw new Error("Google Drive との通信に失敗しました（モック）。");
        } else {
          const persist = async () => {
            try {
              const checkExisting = retry || !localStorage.getItem(key);
              await saveRecordSettings(entry, account);
              const decks = data.decks.filter(({ group, deck }) =>
                !entry.decks[group].some(({ id }) => id === deck.id));
              const fields = data.fields.filter(({ id }) =>
                !entry.customFields[match.ownDeck]?.some((field) => field.id === id));
              await googleSeries.saveMatch(entry, match, checkExisting, { account, decks, fields });
              localStorage.removeItem(key);
            } catch (error) {
              try {
                localStorage.setItem(key, JSON.stringify({ ...data, lastError: error.message }));
              } catch {
                // The original payload was saved before sending and can still be retried.
              }
              throw error;
            }
          };
          // Prevent two tabs from retrying the same saved job at the same time.
          if (navigator.locks) await navigator.locks.request(key, persist);
          else await persist();
        }
        let settingsChanged = addSavedMatch(entry, data);
        if (!mockMode && active && active.entry !== entry && active.id === data.seriesId && active.account === account) {
          settingsChanged = addSavedMatch(active.entry, data);
        }
        if (active && (active.entry === entry ||
            (!mockMode && active.id === data.seriesId && active.account === account))) {
          if (settingsChanged) refreshRecordOptions();
          document.dispatchEvent(new Event("record:saved"));
        }
      });
      setState(job, "saved");
      job.dismissTimer = setTimeout(() => dismiss(job), 3000);
    } catch (error) {
      setState(job, "failed", error.message);
    }
  }

  function addSavedMatch(entry, { match, decks, fields }) {
    let changed = false;
    for (const { group, deck } of decks) {
      if (!entry.decks[group].some(({ id }) => id === deck.id)) {
        entry.decks[group].push(deck);
        changed = true;
      }
    }
    for (const field of fields) {
      const deckFields = entry.customFields[match.ownDeck] ??= [];
      if (!deckFields.some(({ id }) => id === field.id)) {
        deckFields.push(field);
        changed = true;
      }
    }
    if (!entry.matches.some(({ id }) => id === match.id)) entry.matches.push(match);
    return changed;
  }

  function enqueue(entry, match, source) {
    const account = googleDrive.account;
    const seriesId = entry.id;
    const decks = [["own", match.ownDeck], ["opponent", match.opponentDeck]].flatMap(([group, id]) => {
      const deck = entry.decks[group].find((candidate) => candidate.id === id);
      return deck ? [{ group, deck }] : [];
    });
    const fields = (entry.customFields[match.ownDeck] ?? []).filter(({ id }) => Object.hasOwn(match.custom, id));
    const data = structuredClone({ account, seriesId, match, decks, fields, deckName: decks[0]?.deck.name });
    const key = seriesKey(account, seriesId) + match.id;
    if (!mockMode) {
      try {
        localStorage.setItem(key, JSON.stringify(data));
      } catch {
        throw new Error("このブラウザに戦績を一時保存できませんでした。サイトデータの設定を確認して、もう一度登録してください。");
      }
    }
    const job = addJob(key, data, entry);
    if (mockMode) {
      job.mockFailure = nextMockFailure;
      nextMockFailure = !nextMockFailure;
    }
    transfer(source, job);
    void send(job, false);
  }

  function open(entry) {
    const account = googleDrive.account;
    active = entry && { id: entry.id, account, entry };
    if (entry && !mockMode) {
      const prefix = seriesKey(account, entry.id);
      for (const job of jobs.values()) {
        if (job.key.startsWith(prefix) && job.card.dataset.state === "failed") job.entry = entry;
      }
      const stored = [];
      try {
        for (let index = 0; index < localStorage.length; index += 1) {
          const key = localStorage.key(index);
          if (!key?.startsWith(prefix) || jobs.has(key)) continue;
          try {
            const data = JSON.parse(localStorage.getItem(key));
            if (data?.account === account && data.seriesId === entry.id &&
                key === prefix + data.match?.id && Number.isFinite(Date.parse(data.match.timestamp)) &&
                Array.isArray(data.decks) && Array.isArray(data.fields)) stored.push({ key, data });
          } catch {
            // A damaged item should not prevent the other jobs from being recovered.
          }
        }
      } catch {
        showStatus("このブラウザの未登録の戦績を確認できませんでした。");
      }
      stored.sort((a, b) => a.data.match.timestamp.localeCompare(b.data.match.timestamp));
      for (const { key, data } of stored) addJob(key, data, entry, true);
    }
    updateVisibility();
  }

  function matchesForRank(entry) {
    const pending = [...jobs.values()].filter(({ data, entry: source, card }) =>
      card.dataset.state !== "saved" && (source === entry ||
        (!mockMode && data.seriesId === entry.id && data.account === googleDrive.account)));
    return [...entry.matches, ...pending.map(({ data }) => data.match)];
  }

  document.addEventListener("drive:authorized", updateVisibility);
  document.addEventListener("drive:disconnected", updateVisibility);
  return { enqueue, open, write, matchesForRank };
})();
