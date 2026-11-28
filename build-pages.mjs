import { copyFile, mkdir, writeFile } from "node:fs/promises";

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
  "style.css", "drive.css", "series.css", "stats.css", "migration.css",
  "google-config.js", "google-session.js", "google-drive.js", "google-series.js", "drive.js", "series.js", "record.js",
  "stats.js", "migration.js",
];
const output = new URL("./dist/", import.meta.url);
await mkdir(output, { recursive: true });
await Promise.all(files.map((file) => copyFile(new URL(file, import.meta.url), new URL(file, output))));
await writeFile(new URL("local-google-config.js", output),
  "window.masterDuelGoogleConfig = " + JSON.stringify(config) + ";\n");
