import http from "node:http";
import { readFile } from "node:fs/promises";
import { extname } from "node:path";

const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".wasm": "application/wasm",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".woff2": "font/woff2",
};

export async function startServer(root) {
  const server = http.createServer(async (req, res) => {
    const { pathname: asked } = new URL(req.url, "http://localhost");
    const pathname = asked.endsWith("/") ? `${asked}index.html` : asked;
    try {
      const data = await readFile(new URL(`.${pathname}`, root));
      res.writeHead(200, {
        "content-type": mime[extname(pathname)] || "application/octet-stream",
        "cache-control": "no-store",
        "Cross-Origin-Opener-Policy": "same-origin",
        "Cross-Origin-Embedder-Policy": "require-corp",
      });
      res.end(data);
    } catch {
      res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
      res.end("Not found");
    }
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  return {
    origin: `http://localhost:${server.address().port}`,
    async close() {
      server.closeAllConnections();
      await new Promise((resolve) => server.close(resolve));
    },
  };
}
