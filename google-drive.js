"use strict";

const googleDrive = (() => {
  const scope = "https://www.googleapis.com/auth/drive.file";
  const folderMime = "application/vnd.google-apps.folder";
  const sheetsMime = "application/vnd.google-apps.spreadsheet";
  const fileFields = "id,name,mimeType,parents,appProperties,shared,driveId,trashed,inheritedPermissionsDisabled,capabilities(canAddChildren)";
  const configured = Boolean(googleConfig.clientId && googleConfig.apiKey && googleConfig.projectNumber);
  let access = null;
  let expiresAt = 0;
  let account = null;
  let sessionId = null;
  let ready;
  let storageQueue = Promise.resolve();

  function withStorage(operation) {
    const next = storageQueue.then(operation);
    storageQueue = next.catch(() => {});
    return next;
  }

  function expire() {
    const id = sessionId;
    access = null;
    sessionId = null;
    if (id) void withStorage(() => googleSession.clear(id)).catch(() => {});
    document.dispatchEvent(new Event("drive:expired"));
  }

  function loadScript(src) {
    return new Promise((resolve, reject) => {
      const script = document.createElement("script");
      script.src = src;
      script.onload = resolve;
      script.onerror = () => reject(new Error("Google のライブラリを読み込めませんでした。"));
      document.head.append(script);
    });
  }

  function prepare() {
    ready ??= Promise.all([
      loadScript("https://accounts.google.com/gsi/client"),
      loadScript("https://apis.google.com/js/api.js").then(() => new Promise((resolve, reject) => {
        gapi.load("picker", { callback: resolve, onerror: reject, timeout: 10000, ontimeout: reject });
      })),
    ]);
    return ready;
  }

  function getToken() {
    if (access && Date.now() < expiresAt) return access;
    expire();
    throw new Error("Google Drive に再接続してください。");
  }

  async function request(base, path, { query, method = "GET", body, authorization, expectedAccount } = {}) {
    if (expectedAccount && expectedAccount !== account) {
      throw new Error("戦績の保存先に使った Google アカウントで再接続してください。");
    }
    const url = new URL(base + path);
    for (const [key, value] of Object.entries(query ?? {})) {
      for (const item of Array.isArray(value) ? value : [value]) url.searchParams.append(key, item);
    }
    const token = authorization ?? getToken();
    const headers = { Authorization: "Bearer " + token };
    if (body !== undefined) headers["Content-Type"] = "application/json";
    let response;
    try {
      response = await fetch(url, {
        method, headers, body: body === undefined ? undefined : JSON.stringify(body),
        signal: AbortSignal.timeout(30000),
      });
    } catch {
      throw new Error("Google Drive との通信が途切れました。もう一度お試しください。");
    }
    if (!response.ok) {
      if (response.status === 401 && access === token) expire();
      const error = new Error(response.status === 401
        ? "Google Drive に再接続してください。"
        : "Google API の操作に失敗しました（" + response.status + "）。時間をおいて再試行してください。");
      error.status = response.status;
      throw error;
    }
    return response.status === 204 ? null : response.json();
  }

  const drive = (path, options) => request("https://www.googleapis.com/drive/v3/", path, options);
  const sheets = (path, options) => request("https://sheets.googleapis.com/v4/", path, options);

  async function accountFor(token) {
    const { user } = await drive("about", {
      query: { fields: "user(permissionId)" }, authorization: token,
    });
    return user?.permissionId;
  }

  function activate(session) {
    access = session.access;
    expiresAt = session.expiresAt;
    account = session.account;
    sessionId = session.id;
    document.dispatchEvent(new Event("drive:authorized"));
    return account;
  }

  async function connect(expectedId) {
    const token = await new Promise((resolve, reject) => {
      const auth = google.accounts.oauth2;
      const client = auth.initTokenClient({
        client_id: googleConfig.clientId,
        scope,
        callback(result) {
          if (result.access_token && auth.hasGrantedAllScopes(result, scope)) resolve(result);
          else reject(new Error("Google Drive の利用を許可して、もう一度お試しください。"));
        },
        error_callback: () => reject(new Error("Google の接続画面を完了できませんでした。もう一度お試しください。")),
      });
      client.requestAccessToken({ prompt: expectedId ? "" : "select_account" });
    });
    const expiry = Date.now() + Number(token.expires_in) * 1000 - 15000;
    const user = await accountFor(token.access_token);
    if (!user || (expectedId && user !== expectedId)) {
      throw new Error("保存先を設定したときと同じ Google アカウントを選んでください。");
    }
    if (!(expiry > Date.now())) throw new Error("Google Drive の接続期限を確認できませんでした。");
    return activate({ access: token.access_token, expiresAt: expiry, account: user, id: crypto.randomUUID() });
  }

  async function restore() {
    const saved = await withStorage(googleSession.restore).catch(() => null);
    if (!saved) return null;
    try {
      if (await accountFor(saved.access) === saved.account && saved.keepUntil > Date.now()) return activate(saved);
    } catch (error) {
      if (error.status !== 401) throw error;
    }
    await withStorage(() => googleSession.clear(saved.id)).catch(() => {});
    return null;
  }

  async function remember() {
    const choice = googleSession.preference();
    const session = { access, expiresAt, account, id: sessionId };
    try {
      await withStorage(() => session.access ? googleSession.save(session, choice) : googleSession.clear());
      return true;
    } catch {
      return choice === "off";
    }
  }

  async function disconnect() {
    access = null;
    account = null;
    sessionId = null;
    document.dispatchEvent(new Event("drive:disconnected"));
    googleSession.preference("off");
    await withStorage(() => googleSession.clear());
  }

  function pickFolder() {
    const token = getToken();
    return new Promise((resolve) => {
      const picker = google.picker;
      const view = new picker.DocsView(picker.ViewId.FOLDERS)
        .setIncludeFolders(true).setSelectFolderEnabled(true).setMimeTypes(folderMime)
        .setMode(picker.DocsViewMode.LIST);
      new picker.PickerBuilder().addView(view).setSelectableMimeTypes(folderMime)
        .setLocale("ja").setOrigin(location.origin).setAppId(googleConfig.projectNumber)
        .setDeveloperKey(googleConfig.apiKey).setOAuthToken(token).setTitle("保存先のフォルダを選ぶ")
        .setCallback((data) => {
          if (data.action === picker.Action.PICKED) resolve(data.docs[0]?.id ?? null);
          if (data.action === picker.Action.CANCEL) resolve(null);
        }).build().setVisible(true);
    });
  }

  const file = (id) => drive("files/" + encodeURIComponent(id),
    { query: { fields: fileFields, supportsAllDrives: true } });
  const quote = (value) => "'" + value.replaceAll("\\", "\\\\").replaceAll("'", "\\'") + "'";
  const appProperty = (key, value) => "appProperties has { key=" + quote(key) + " and value=" + quote(value) + " }";

  async function children(parent, mime, appFilter) {
    const files = [];
    let pageToken;
    do {
      const page = await drive("files", {
        query: {
          q: quote(parent) + " in parents and trashed=false and mimeType=" + quote(mime) + " and " + appFilter,
          fields: "nextPageToken,files(" + fileFields + ")", orderBy: "createdTime desc", pageSize: 100,
          includeItemsFromAllDrives: true, supportsAllDrives: true, ...(pageToken ? { pageToken } : {}),
        },
      });
      files.push(...(page.files ?? []));
      pageToken = page.nextPageToken;
    } while (pageToken);
    return files;
  }

  function createFile(parent, mimeType, name, appProperties) {
    return drive("files", {
      method: "POST", query: { fields: fileFields, supportsAllDrives: true },
      body: { name, mimeType, parents: [parent], appProperties },
    });
  }

  async function folder(id, trail) {
    const item = await file(id);
    if (item.trashed || item.mimeType !== folderMime) {
      throw new Error("利用できる Google Drive フォルダを選んでください。");
    }
    let parent = trail;
    const parentId = item.parents?.[0];
    if (!parent && parentId) {
      try {
        parent = await folder(parentId);
      } catch (error) {
        if (![403, 404].includes(error.status)) throw error;
      }
    }
    return {
      id: item.id, name: item.name, parent, record: item.appProperties?.mdrKind === "folder",
      shared: item.shared === true || Boolean(item.driveId), writable: item.capabilities?.canAddChildren === true,
      limited: item.inheritedPermissionsDisabled === true,
    };
  }

  async function recordFolder(parent, name, create = false) {
    const filter = appProperty("mdrKind", "folder");
    const [existing] = await children(parent.id, folderMime, filter);
    if (!existing && !create) return null;
    const result = existing ?? await createFile(parent.id, folderMime, name, { mdrKind: "folder" });
    return {
      id: result.id, name: result.name, parent, record: true,
      shared: result.shared === true || Boolean(result.driveId), writable: result.capabilities?.canAddChildren === true,
      limited: result.inheritedPermissionsDisabled === true,
    };
  }

  function savedLocation(next) {
    const key = "master-duel-record.drive-folder." + account;
    try {
      if (next) localStorage.setItem(key, next);
      return localStorage.getItem(key);
    } catch {
      return null;
    }
  }

  async function isShared(folder) {
    try {
      let pageToken;
      do {
        const page = await drive("files/" + encodeURIComponent(folder.id) + "/permissions", {
          query: { supportsAllDrives: true, fields: "nextPageToken,permissions(id,type,role,view)",
            ...(pageToken ? { pageToken } : {}) },
        });
        if ((page.permissions ?? []).some((permission) =>
          permission.view !== "metadata" && (permission.type !== "user" || permission.id !== account))) {
          return true;
        }
        pageToken = page.nextPageToken;
      } while (pageToken);
      return false;
    } catch (error) {
      if (![403, 404].includes(error.status)) throw error;
      for (let current = folder; current; current = current.parent) {
        if (current.shared) return true;
        if (current.limited) break;
      }
      return false;
    }
  }

  return { configured, get account() { return account; }, prepare, connect, restore, remember, disconnect, pickFolder, folder, recordFolder, savedLocation,
    isShared, drive, sheets, sheetsMime, appProperty, children, createFile };
})();
