import { createHash } from "node:crypto";
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";

const config = {
  clientId: process.env.GOOGLE_CLIENT_ID,
  apiKey: process.env.GOOGLE_PICKER_API_KEY,
  projectNumber: process.env.GOOGLE_PROJECT_NUMBER,
};
if (!config.clientId || !config.apiKey || !/^\d+$/.test(config.projectNumber ?? "")) {
  throw new Error("Google Picker の公開設定に必要な変数が未設定です。");
}

const files = [
  "index.html", "guide.html", "terms.html", "privacy.html", "close-tab.js",
  "manifest.webmanifest", "icon-192.png", "icon-512.png", "app-viewport.js",
  "style.css", "drive.css", "series.css", "stats.css", "migration.css",
  "google-config.js", "google-session.js", "google-drive.js", "google-series.js", "drive.js", "series.js", "series-types.js", "record.js",
  "record-delivery.js", "stats.js", "migration.js",
];
const output = new URL("./dist/", import.meta.url);
const stylesheetVersions = new Map(await Promise.all(files.filter((file) => file.endsWith(".css")).map(async (file) => {
  const contents = await readFile(new URL(file, import.meta.url));
  const hash = createHash("sha256").update(contents).digest("hex").slice(0, 12);
  return [file, hash];
})));

await mkdir(output, { recursive: true });
await Promise.all(files.map(async (file) => {
  const source = new URL(file, import.meta.url);
  const destination = new URL(file, output);
  if (!file.endsWith(".html")) return copyFile(source, destination);

  const html = await readFile(source, "utf8");
  const page = html.replace(/(<link rel="stylesheet" href=")([a-z-]+\.css)"/g, (link, prefix, stylesheet) => {
    const version = stylesheetVersions.get(stylesheet);
    return version ? prefix + stylesheet + "?v=" + version + '"' : link;
  });
  await writeFile(destination, page);
}));
await writeFile(new URL("local-google-config.js", output),
  "window.masterDuelGoogleConfig = " + JSON.stringify(config) + ";\n");
