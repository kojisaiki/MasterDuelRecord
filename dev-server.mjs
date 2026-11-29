import { createServer } from "node:http";
import { readFile } from "node:fs/promises";

const contentTypes = {
  html: "text/html; charset=utf-8",
  css: "text/css; charset=utf-8",
  js: "application/javascript; charset=utf-8",
  webmanifest: "application/manifest+json; charset=utf-8",
  png: "image/png",
};
const port = 4173;

async function serve(request, response) {
  const url = new URL(request.url, "http://localhost:" + port);
  const file = url.pathname === "/" ? "index.html" : url.pathname.slice(1);
  const extension = /^(?:[a-z-]+|icon-\d+)\.(html|css|js|webmanifest|png)$/.exec(file)?.[1];
  if (!extension || !["GET", "HEAD"].includes(request.method)) {
    response.writeHead(404).end();
    return;
  }
  try {
    const data = await readFile(new URL(file, import.meta.url));
    response.writeHead(200, { "Content-Type": contentTypes[extension], "Cache-Control": "no-store" });
    response.end(request.method === "HEAD" ? undefined : data);
  } catch {
    response.writeHead(404).end();
  }
}

const loopbacks = ["127.0.0.1", "::1"];
await Promise.all(loopbacks.map((host) => new Promise((resolve, reject) => {
  const server = createServer(serve);
  server.once("error", reject);
  server.listen(port, host, resolve);
})));
console.log("http://localhost:" + port);
