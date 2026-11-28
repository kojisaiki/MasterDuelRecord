"use strict";

function formatDataVersion(major) {
  return "v" + major + ".x";
}

const showSeriesMigration = (() => {
  const dialog = document.querySelector("#migration-dialog");
  const message = document.querySelector("#migration-message");
  const backupNotice = document.querySelector("#migration-backup");
  const progress = document.querySelector("#migration-progress");
  const bar = document.querySelector("#migration-bar");
  const stepList = document.querySelector("#migration-steps");
  const cancel = document.querySelector("#migration-cancel");
  const proceed = document.querySelector("#migration-continue");
  const previousAttempts = new WeakMap();
  const stageDelay = 650;
  let failValidationOnce = new URLSearchParams(location.search).get("migration") === "fail";
  let current;
  let timer;

  const stages = [
    {
      label: "旧形式のデータを読み込む",
      run(attempt) {
        const { decks, customFields, matches } = attempt.entry;
        attempt.original = structuredClone({ decks, customFields, matches });
      },
    },
    {
      label: "新形式のデータを準備する",
      run(attempt) {
        attempt.staged = structuredClone(attempt.original);
      },
    },
    {
      label: "新形式のデータを検証する",
      run(attempt) {
        if (failValidationOnce) {
          failValidationOnce = false;
          throw new Error("Mock validation failure");
        }
        if (attempt.staged.matches.length !== attempt.original.matches.length) {
          throw new Error("Match count mismatch");
        }
      },
    },
    {
      label: "保存形式を切り替える",
      run(attempt) {
        const { entry, target, original, staged } = attempt;
        const backup = { ...original, major: entry.major };
        Object.assign(entry, staged, { backup, major: target });
      },
    },
  ];
  bar.max = stages.length;

  function renderProgress() {
    bar.value = current.step;
    stepList.replaceChildren(...stages.map(({ label }, index) => {
      const done = index < current.step;
      const active = index === current.step;
      const phase = current.phase === "failed" ? "failed" : "running";
      const row = element("li");
      row.dataset.state = done ? "done" : (active ? phase : "waiting");
      if (active) row.setAttribute("aria-current", "step");
      const captions = { done: "完了", running: "更新中", failed: "エラー", waiting: "待機中" };
      row.append(element("span", "", label), element("span", "migration-stage-state", captions[row.dataset.state]));
      return row;
    }));
  }

  function render(phase, text, actionLabel = "") {
    current.phase = phase;
    dialog.dataset.phase = phase;
    message.textContent = text;
    backupNotice.hidden = phase !== "confirm";
    progress.hidden = phase === "confirm";
    if (!progress.hidden) renderProgress();
    cancel.hidden = phase === "done";
    cancel.textContent = phase === "running" ? "更新を中断" : (phase === "failed" ? "閉じる" : "キャンセル");
    proceed.hidden = phase === "running";
    proceed.textContent = actionLabel;
  }

  function close() {
    clearTimeout(timer);
    dialog.close();
    current = null;
  }

  function finish() {
    const open = current.open;
    close();
    open();
  }

  function cancelUpdate() {
    if (current.phase === "done") {
      finish();
      return;
    }
    if (current.phase === "running") previousAttempts.set(current.entry, "interrupted");
    close();
  }

  function advance() {
    try {
      stages[current.step].run(current);
    } catch {
      previousAttempts.set(current.entry, "failed");
      render("failed", "更新に失敗しました。再試行すると、元のデータの読み込みからやり直します。", "再試行");
      proceed.focus();
      return;
    }

    current.step += 1;
    if (current.step === stages.length) {
      previousAttempts.delete(current.entry);
      render("done", "更新が完了しました。記録画面を開きます。", "記録画面を開く");
      timer = setTimeout(finish, 750);
      return;
    }
    renderProgress();
    timer = setTimeout(advance, stageDelay);
  }

  function start() {
    current.step = 0;
    render("running", "シリーズの保存形式を更新しています。");
    cancel.focus();
    timer = setTimeout(advance, stageDelay);
  }

  cancel.addEventListener("click", cancelUpdate);
  dialog.addEventListener("cancel", (event) => {
    event.preventDefault();
    cancelUpdate();
  });
  proceed.addEventListener("click", () => {
    if (current.phase === "done") finish();
    else start();
  });

  return (entry, target, open) => {
    current = { entry, target, open, step: 0 };
    document.querySelector("#migration-series").textContent = entry.name;
    document.querySelector("#migration-from").textContent = formatDataVersion(entry.major);
    document.querySelector("#migration-to").textContent = formatDataVersion(target);
    const previous = previousAttempts.get(entry);
    if (previous) {
      const reason = previous === "interrupted" ? "中断されました" : "失敗しました";
      render("confirm", "前回の更新は" + reason + "。元のデータの読み込みからやり直せます。", "更新をやり直す");
    } else {
      render("confirm", "このシリーズを開くには、保存形式の更新が必要です。", "更新して開く");
    }
    dialog.showModal();
    cancel.focus();
  };
})();
