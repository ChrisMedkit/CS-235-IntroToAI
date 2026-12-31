import { once } from "node:events";
import { createReadStream, existsSync, statSync } from "node:fs";
import http from "node:http";
import { extname, join, resolve } from "node:path";
import { SITE_ROOT } from "./site.js";

const LOOPBACK_HOSTS = new Set(["127.0.0.1", "localhost", "::1", "[::1]"]);

export const MIME_TYPES = {
  ".css": "text/css; charset=utf-8",
  ".gif": "image/gif",
  ".gz": "application/gzip",
  ".html": "text/html; charset=utf-8",
  ".ico": "image/x-icon",
  ".jpeg": "image/jpeg",
  ".jpg": "image/jpeg",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".mjs": "text/javascript; charset=utf-8",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".ttf": "font/ttf",
  ".txt": "text/plain; charset=utf-8",
  ".wasm": "application/wasm",
  ".webmanifest": "application/manifest+json; charset=utf-8",
  ".webp": "image/webp",
  ".woff": "font/woff",
  ".woff2": "font/woff2",
};

/**
 * Validate that `rawUrl` points to a loopback HTTP(S) host and normalize a trailing slash.
 */
export function assertLoopbackUrl(rawUrl) {
  const parsed = new URL(rawUrl);
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`Loopback HTTP(S) URL required, got: ${rawUrl}`);
  }
  if (!LOOPBACK_HOSTS.has(parsed.hostname)) {
    throw new Error(`Refusing non-loopback target host "${parsed.hostname}" in ${rawUrl}`);
  }
  return new URL(parsed.href.replace(/\/?$/, "/"));
}

function normalizeMounts(mountMap) {
  const entries = mountMap instanceof Map ? Array.from(mountMap.entries()) : Object.entries(mountMap);
  return entries
    .map(([prefix, config]) => {
      const normalizedPrefix = prefix.startsWith("/") ? prefix.replace(/\/+$/, "") : `/${prefix.replace(/\/+$/, "")}`;
      const spec = typeof config === "string" || typeof config === "function" ? { root: config } : config;
      return {
        prefix: normalizedPrefix,
        encodedPrefix: spec.encodedPrefix ?? encodeURI(normalizedPrefix),
        resolveRoot: typeof spec.root === "function" ? spec.root : () => resolve(spec.root),
        handle: spec.handle ?? null,
      };
    })
    .sort((a, b) => b.prefix.length - a.prefix.length);
}

/**
 * Start an ephemeral loopback HTTP static file server on 127.0.0.1:0.
 * Supports either single-root serving (`root`) or multi-scope subpath mounts (`mountMap`),
 * optional custom `onRequest(pathname, req, res)`, and per-mount request logs.
 */
export async function startStaticServer({
  root = SITE_ROOT,
  cacheControl = "no-store",
  swCacheControl = "no-store",
  mountMap = null,
  onRequest = null,
} = {}) {
  const resolvedRoot = resolve(root);
  const mounts = mountMap ? normalizeMounts(mountMap) : null;
  const requestLogs = new Map();
  if (mounts) {
    for (const mount of mounts) requestLogs.set(mount.prefix, []);
  }

  const server = http.createServer(async (req, res) => {
    const pathname = decodeURIComponent(new URL(req.url || "/", "http://127.0.0.1").pathname);

    if (onRequest && (await onRequest(pathname, req, res))) {
      return;
    }

    let activeRoot = resolvedRoot;
    let rel = pathname === "/" ? "index.html" : pathname.replace(/^\/+/, "");

    if (mounts) {
      const mount = mounts.find(
        (item) => pathname === item.prefix || pathname.startsWith(`${item.prefix}/`),
      );
      if (!mount) {
        res.writeHead(404);
        res.end("Not found");
        return;
      }
      if (pathname === mount.prefix) {
        res.writeHead(302, { location: `${mount.encodedPrefix}/index.html` });
        res.end();
        return;
      }
      rel = pathname.slice(mount.prefix.length + 1) || "index.html";
      requestLogs.get(mount.prefix).push(rel);
      if (mount.handle && (await mount.handle(rel, req, res))) {
        return;
      }
      activeRoot = resolve(mount.resolveRoot());
    }

    const target = resolve(activeRoot, rel);
    if (target !== activeRoot && !target.startsWith(`${activeRoot}/`)) {
      res.writeHead(403);
      res.end("Forbidden");
      return;
    }

    const finalPath =
      existsSync(target) && statSync(target).isDirectory() ? join(target, "index.html") : target;
    if (!existsSync(finalPath) || !statSync(finalPath).isFile()) {
      res.writeHead(404);
      res.end("Not found");
      return;
    }

    const type = MIME_TYPES[extname(finalPath).toLowerCase()] || "application/octet-stream";
    const cacheHeader = rel === "sw.js" ? swCacheControl : cacheControl;
    res.writeHead(200, { "content-type": type, "cache-control": cacheHeader });
    if (req.method === "HEAD") res.end();
    else createReadStream(finalPath).pipe(res);
  });

  server.listen(0, "127.0.0.1");
  await once(server, "listening");
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;

  return {
    server,
    origin,
    port,
    url: `${origin}/`,
    baseUrlFor(prefix) {
      const normalized = prefix.startsWith("/") ? prefix.replace(/\/+$/, "") : `/${prefix.replace(/\/+$/, "")}`;
      const mount = mounts?.find((item) => item.prefix === normalized);
      return `${origin}${mount ? mount.encodedPrefix : encodeURI(normalized)}/`;
    },
    clearRequests(prefix) {
      const log = requestLogs.get(prefix);
      if (log) log.length = 0;
    },
    getRequests(prefix) {
      return [...(requestLogs.get(prefix) ?? [])];
    },
    async close() {
      server.closeAllConnections?.();
      await new Promise((resolveClose, rejectClose) => {
        server.close((err) => (err ? rejectClose(err) : resolveClose()));
      });
    },
  };
}
