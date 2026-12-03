"use strict";

(() => {
  const folderName = "Master Duel 対戦記録";
  const root = { id: "my-drive", name: "マイドライブ" };
  const games = { id: "games", name: "ゲーム", parent: root };
  const folders = [
    recordFolderIn(root),
    games,
    { id: "logs", name: "対戦ログ", parent: games },
    { id: "documents", name: "ドキュメント", parent: root },
    { id: "shared", name: "共有フォルダ", parent: root, shared: true },
  ];
  const folderChoices = {
    direct: {
      action: "選んだ記録フォルダに直接保存します。",
      button: "この記録フォルダを選択",
    },
    existing: {
      action: "選んだフォルダ内にある既存の記録フォルダを使います。",
      button: "中にある記録フォルダを選択",
    },
    create: {
      action: "選んだフォルダの中に「Master Duel 対戦記録」を新規作成します。",
      button: "記録フォルダの作成先として選択",
    },
  };
  const byId = (id) => document.getElementById(id);
  const screen = byId("drive-screen");
  const picker = byId("drive-picker");
  const pickerList = byId("drive-picker-list");
  const pickerPath = byId("drive-picker-path");
  const pickerUp = byId("drive-picker-up");
  const pickerSelect = byId("drive-picker-select");
  const pickButton = byId("drive-pick");
  const connectButton = byId("drive-connect");
  const confirmButton = byId("drive-confirm");
  const cancelPreview = byId("drive-cancel-preview");
  const returnButton = byId("drive-return");
  const disconnectButton = byId("drive-disconnect");
  const status = byId("drive-status");
  const accessStatus = byId("drive-auth-status");
  const accessMessage = byId("drive-auth-message");
  const reauthorize = byId("drive-reauthorize");
  const retentionControls = [byId("drive-retention-before"), byId("drive-retention-after")];

  let connected = false;
  let savedFolder = null;
  let candidate = null;
  let browsing = root;
  let accountId;
  let working = false;

  function pathParts(folder) {
    const parts = [];
    for (let current = folder; current; current = current.parent) parts.unshift(current);
    return parts;
  }

  function folderPath(folder) {
    return pathParts(folder).map((part) => part.name).join(" / ");
  }

  function recordFolderIn(parent) {
    return { id: parent.id + "-records", name: folderName, parent, record: true };
  }

  function chooseDestination(selected) {
    if (selected.record) return { selected, destination: selected, mode: "direct" };
    const existing = folders.find((folder) => folder.parent === selected && folder.record);
    return {
      selected,
      destination: existing ?? recordFolderIn(selected),
      mode: existing ? "existing" : "create",
    };
  }

  function renderDrive() {
    byId("screen-title").textContent = connected
      ? (savedFolder ? "保存先の設定" : "保存先を選択")
      : (savedFolder ? "Google Drive に再接続" : "Google Drive に接続");
    byId("drive-connect-panel").hidden = connected;
    byId("drive-folder-panel").hidden = !connected;
    byId("drive-reconnect-path-box").hidden = !savedFolder;
    connectButton.textContent = savedFolder ? "Google Drive に再接続" : "Google Drive に接続";
    byId("drive-first-help").hidden = Boolean(savedFolder || candidate);
    byId("drive-current-box").hidden = !savedFolder || candidate?.destination === savedFolder;
    if (savedFolder) {
      const path = folderPath(savedFolder);
      byId("drive-current-path").textContent = path;
      byId("drive-reconnect-path").textContent = path;
    }
    byId("drive-preview").hidden = !candidate;
    if (candidate) {
      byId("drive-selected-path").textContent = folderPath(candidate.selected);
      byId("drive-preview-path").textContent = folderPath(candidate.destination);
      byId("drive-preview-action").textContent = folderChoices[candidate.mode].action;
      byId("drive-change-note").hidden = !savedFolder || candidate.destination === savedFolder;
      byId("drive-share-note").hidden = mockMode
        ? !pathParts(candidate.destination).some((part) => part.shared) : !candidate.shared;
      confirmButton.textContent = candidate.mode === "create" ? "作成して保存先にする" : "この記録フォルダを使う";
    }
    pickButton.textContent = candidate ? "フォルダを選び直す" : (savedFolder ? "保存先を変更" : "フォルダを選ぶ");
    confirmButton.hidden = !candidate;
    cancelPreview.hidden = !candidate;
    returnButton.hidden = !savedFolder || Boolean(candidate);
    disconnectButton.hidden = returnButton.hidden;
    byId("drive-retention-settings").hidden = mockMode || returnButton.hidden;
  }

  function openSeries() {
    screen.hidden = true;
    document.dispatchEvent(new CustomEvent("drive:ready", {
      detail: { id: savedFolder.id, path: folderPath(savedFolder), account: accountId },
    }));
  }

  function renderPicker() {
    pickerPath.textContent = folderPath(browsing);
    pickerUp.hidden = !browsing.parent;
    const children = folders.filter((folder) => folder.parent === browsing);
    pickerList.replaceChildren(...children.map((folder) => {
      const row = element("li");
      const label = folder.record ? folder.name + "（記録フォルダ）を開く" : folder.name + "を開く";
      const button = actionButton(folder.name, label, () => navigatePicker(folder));
      if (folder.record) button.append(element("span", "drive-folder-kind", "記録フォルダ"));
      row.append(button);
      return row;
    }));
    byId("drive-picker-empty").hidden = children.length > 0;
    byId("drive-picker-record-note").hidden = !browsing.record || !hasSeriesInFolder(browsing.id);
    const copy = folderChoices[chooseDestination(browsing).mode];
    byId("drive-picker-mode").textContent = copy.action;
    pickerSelect.textContent = copy.button;
  }

  function navigatePicker(folder) {
    browsing = folder;
    renderPicker();
    pickerPath.focus({ preventScroll: true });
  }

  async function perform(message, operation) {
    if (working) return;
    working = true;
    const buttons = [connectButton, pickButton, confirmButton, cancelPreview, returnButton, disconnectButton,
      ...retentionControls];
    for (const button of buttons) button.disabled = true;
    status.textContent = message;
    status.setAttribute("data-loading", "");
    try {
      await operation();
      if (status.textContent === message) status.textContent = "";
    } catch (error) {
      status.textContent = error.message;
    } finally {
      status.removeAttribute("data-loading");
      working = false;
      for (const button of buttons) button.disabled = false;
    }
  }

  async function useConnection(id) {
    accountId = id;
    connected = true;
    candidate = null;
    savedFolder = null;
    const last = googleDrive.savedLocation();
    if (last) {
      try {
        savedFolder = await googleDrive.folder(last);
        if (savedFolder.record && savedFolder.writable) {
          openSeries();
          return;
        }
      } catch (error) {
        if (![403, 404].includes(error.status)) {
          connected = false;
          renderDrive();
          throw error;
        }
      }
      savedFolder = null;
      status.textContent = "前回の保存先を利用できません。保存先を選び直してください。";
    }
    renderDrive();
  }

  function accessNotice(message, canReconnect) {
    accessMessage.textContent = message;
    reauthorize.hidden = !canReconnect;
    accessStatus.hidden = !message;
  }

  async function rememberConnection() {
    if (!await googleDrive.remember()) accessNotice("このブラウザでは接続を保持できませんでした。", false);
  }

  connectButton.addEventListener("click", async () => {
    await perform("Google Drive に接続しています。", async () => {
      if (mockMode) {
        await waitForMockIO();
        connected = true;
        if (savedFolder) openSeries();
        else renderDrive();
      } else {
        const id = await googleDrive.connect();
        await rememberConnection();
        await useConnection(id);
      }
    });
    if (connected && !screen.hidden) pickButton.focus();
  });
  pickButton.addEventListener("click", () => {
    if (!mockMode) {
      perform("Google Drive のフォルダを選択してください。", async () => {
        const id = await googleDrive.pickFolder();
        if (!id) return;
        status.textContent = "選択したフォルダを確認しています。";
        const selected = await googleDrive.folder(id);
        const existing = selected.record ? null : await googleDrive.recordFolder(selected, folderName);
        const destination = selected.record ? selected : existing ?? recordFolderIn(selected);
        const writable = existing || selected.record ? destination.writable : selected.writable;
        if (!writable) throw new Error("このフォルダに書き込めません。書き込み可能なフォルダを選んでください。");
        const shared = await googleDrive.isShared(existing || selected);
        candidate = { selected, destination, shared, mode: selected.record ? "direct" : (existing ? "existing" : "create") };
        renderDrive();
        status.textContent = "";
      });
      return;
    }
    browsing = candidate?.selected ?? savedFolder?.parent ?? root;
    renderPicker();
    picker.showModal();
    pickerPath.focus({ preventScroll: true });
  });
  pickerUp.addEventListener("click", () => navigatePicker(browsing.parent));
  byId("drive-picker-close").addEventListener("click", () => picker.close());
  pickerSelect.addEventListener("click", () => {
    candidate = chooseDestination(browsing);
    picker.close();
    renderDrive();
    confirmButton.focus();
  });
  cancelPreview.addEventListener("click", () => {
    candidate = null;
    renderDrive();
    pickButton.focus();
  });
  confirmButton.addEventListener("click", () => {
    perform("保存先を準備しています。", async () => {
      if (mockMode) {
        await waitForMockIO();
        if (candidate.mode === "create") folders.push(candidate.destination);
        savedFolder = candidate.destination;
      } else {
        savedFolder = candidate.mode === "create"
          ? await googleDrive.recordFolder(candidate.selected, folderName, true)
          : candidate.destination;
        googleDrive.savedLocation(savedFolder.id);
      }
      candidate = null;
      openSeries();
    });
  });
  byId("drive-settings").addEventListener("click", () => {
    byId("series-screen").hidden = true;
    screen.hidden = false;
    renderDrive();
    byId("screen-title").focus({ preventScroll: true });
  });
  returnButton.addEventListener("click", openSeries);
  disconnectButton.addEventListener("click", () => {
    if (!mockMode) {
      perform("接続を解除しています。", async () => {
        connected = false;
        accessNotice("", false);
        renderDrive();
        for (const control of retentionControls) control.value = "off";
        await googleDrive.disconnect();
      });
      return;
    }
    connected = false;
    renderDrive();
    connectButton.focus();
  });

  if (!mockMode) {
    const choices = [
      ["保持しない", "off"],
      ["15分間", "15"],
      ["30分間", "30"],
      ["Google の有効期限まで", "google"],
    ];
    byId("drive-retention-login").hidden = false;
    for (const control of retentionControls) {
      control.replaceChildren(...choices.map(([label, value]) => new Option(label, value)));
      control.value = googleSession.preference();
      control.addEventListener("change", () => {
        const choice = googleSession.preference(control.value);
        for (const input of retentionControls) input.value = choice;
        if (connected) perform("接続の保持期間を更新しています。", rememberConnection);
      });
    }
    connectButton.disabled = true;
    if (!googleDrive.configured) {
      status.textContent = "Google Cloud の接続設定を入力すると、Google Drive に接続できます。";
    } else if (!["http:", "https:"].includes(location.protocol)) {
      status.textContent = "Google Drive へ接続するには、localhost または公開サイトで開いてください。";
    } else {
      status.textContent = "Google Drive の接続を準備しています。";
      status.setAttribute("data-loading", "");
      googleDrive.prepare().then(() => perform("保存した接続を確認しています。", async () => {
        const id = await googleDrive.restore();
        if (id) await useConnection(id);
      })).catch(() => {
        status.removeAttribute("data-loading");
        status.textContent = "Google の接続ライブラリを読み込めませんでした。ページを開き直してください。";
      });
    }
    document.addEventListener("drive:expired", () => {
      if (!connected) return;
      accessNotice("Google Drive の接続期限が切れました。", true);
    });
    document.addEventListener("drive:authorized", () => accessNotice("", false));
    reauthorize.addEventListener("click", async () => {
      reauthorize.disabled = true;
      accessMessage.setAttribute("data-loading", "");
      accessMessage.textContent = "Google Drive に再接続しています。";
      try {
        await googleDrive.connect(accountId);
        await rememberConnection();
      } catch (error) {
        accessMessage.textContent = error.message;
      } finally {
        accessMessage.removeAttribute("data-loading");
        reauthorize.disabled = false;
      }
    });
  } else {
    byId("drive-mock-hint").hidden = false;
  }
  renderDrive();
})();
