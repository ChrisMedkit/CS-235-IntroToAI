import crypto from "node:crypto";
import http from "node:http";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { AiError, askAi } from "./ai.mjs";
import { hasForbiddenPrototypeKey, isPlainObject, StoreError } from "./store.mjs";

const gzipAsync = promisify(zlib.gzip);
const GZIP_MIN_BYTES = 1024;
const SECURITY_HEADERS = Object.freeze({
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Cache-Control": "no-store",
});

class HttpError extends Error {
  constructor(statusCode, code, message, details = undefined) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

function sha256(text) {
  return crypto.createHash("sha256").update(text, "utf8").digest();
}

function verifyBearerToken(authHeader, expectedTokenDigest) {
  if (typeof authHeader !== "string") {
    return false;
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  if (!match) {
    return false;
  }
  const provided = match[1].trim();
  if (!provided) {
    return false;
  }
  return crypto.timingSafeEqual(sha256(provided), expectedTokenDigest);
}

function extractRawBearerToken(authHeader) {
  if (typeof authHeader !== "string") {
    return "";
  }
  const match = /^Bearer\s+(.+)$/i.exec(authHeader.trim());
  return match ? match[1].trim() : "";
}

function acceptsGzip(req) {
  const enc = req?.headers?.["accept-encoding"];
  return typeof enc === "string" && /\bgzip\b/i.test(enc);
}

async function sendJson(res, statusCode, body, extraHeaders = {}, req = null) {
  const payloadBuf = Buffer.from(JSON.stringify(body), "utf8");
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    ...SECURITY_HEADERS,
    ...extraHeaders,
  };

  if (payloadBuf.length >= GZIP_MIN_BYTES && acceptsGzip(req)) {
    const compressed = await gzipAsync(payloadBuf, { level: 1 });
    if (compressed.length < payloadBuf.length) {
      headers["Content-Encoding"] = "gzip";
      headers["Content-Length"] = compressed.length;
      headers["Vary"] = headers["Vary"] ? `${headers["Vary"]}, Accept-Encoding` : "Accept-Encoding";
      res.writeHead(statusCode, headers);
      res.end(compressed);
      return;
    }
  }

  headers["Content-Length"] = payloadBuf.length;
  res.writeHead(statusCode, headers);
  res.end(payloadBuf);
}

async function readJsonBody(req, maxBytes, { allowEmpty = false } = {}) {
  const contentLengthHeader = req.headers["content-length"];
  if (contentLengthHeader !== undefined) {
    const declared = Number(contentLengthHeader);
    if (!Number.isFinite(declared) || declared < 0) {
      throw new HttpError(400, "invalid_content_length", "Invalid Content-Length header.");
    }
    if (declared > maxBytes) {
      throw new HttpError(413, "payload_too_large", `Request body exceeds ${maxBytes} bytes.`);
    }
  }

  const chunks = [];
  let total = 0;

  for await (const chunk of req) {
    total += chunk.length;
    if (total > maxBytes) {
      req.destroy();
      throw new HttpError(413, "payload_too_large", `Request body exceeds ${maxBytes} bytes.`);
    }
    chunks.push(chunk);
  }

  if (total === 0) {
    if (allowEmpty) {
      return {};
    }
    throw new HttpError(400, "empty_body", "Request body is required.");
  }

  let parsed;
  try {
    parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be valid JSON.");
  }

  if (!isPlainObject(parsed)) {
    throw new HttpError(400, "invalid_body", "Request body must be a JSON object.");
  }
  if (hasForbiddenPrototypeKey(parsed)) {
    throw new HttpError(400, "invalid_body", "Request body contains disallowed property keys.");
  }

  return parsed;
}

/**
 * Create the Christopia loopback HTTP server.
 * @param {ReturnType<import("./config.mjs").loadConfig>} config
 * @param {import("./store.mjs").Store} store
 * @param {{
 *   aiModel?: string,
 *   aiTransport?: import("./ai.mjs").defaultOllamaTransport,
 *   aiTimeoutMs?: number,
 *   aiMaxResponseBytes?: number,
 *   onlineLoader?: () => Promise<{ createOnline: (opts: { dataDir: string }) => any }>,
 * }} [options]
 */
export function createAppServer(config, store, options = {}) {
  const allowedOriginSet = new Set(config.allowedOrigins);
  const expectedTokenDigest = sha256(config.token);
  let onlineDispatchPromise = null;

  async function getOnlineDispatch() {
    if (!onlineDispatchPromise) {
      onlineDispatchPromise = (async () => {
        const mod = await (options.onlineLoader ? options.onlineLoader() : import("./online.mjs"));
        if (typeof mod?.createOnline !== "function") {
          throw new Error("online.mjs must export createOnline.");
        }
        const dispatch = await mod.createOnline({ dataDir: config.dataDir });
        if (typeof dispatch !== "function") {
          throw new Error("createOnline must return a dispatch function.");
        }
        return dispatch;
      })();
    }
    return onlineDispatchPromise;
  }

  const server = http.createServer(async (req, res) => {
    let corsHeaders = {};
    try {
      const origin = req.headers.origin;

      if (origin !== undefined) {
        if (!allowedOriginSet.has(origin)) {
          sendJson(res, 403, { error: "origin_not_allowed" });
          return;
        }
        corsHeaders["Access-Control-Allow-Origin"] = origin;
        corsHeaders["Vary"] = "Origin";
        corsHeaders["Access-Control-Allow-Methods"] = "GET, PUT, POST, OPTIONS";
        corsHeaders["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
        corsHeaders["Access-Control-Max-Age"] = "600";
      }

      if (req.method === "OPTIONS") {
        res.writeHead(204, {
          ...SECURITY_HEADERS,
          ...corsHeaders,
        });
        res.end();
        return;
      }

      const url = new URL(req.url ?? "/", `http://${config.host}:${config.port}`);
      const pathname = url.pathname;

      // Only guest endpoint: GET /health
      if (req.method === "GET" && pathname === "/health") {
        await sendJson(res, 200, { ok: true }, corsHeaders, req);
        return;
      }

      // Online account actions: exact-origin CORS enforced above, isolated from Home bearer auth.
      if (req.method === "POST" && pathname.startsWith("/online/")) {
        const rawAction = pathname.slice("/online/".length);
        if (!rawAction || rawAction.includes("/")) {
          throw new HttpError(400, "invalid_online_action", "Invalid online action path.");
        }
        let action;
        try {
          action = decodeURIComponent(rawAction).trim();
        } catch {
          throw new HttpError(400, "invalid_online_action", "Malformed online action encoding.");
        }
        if (!action) {
          throw new HttpError(400, "invalid_online_action", "Invalid online action.");
        }

        const body = await readJsonBody(req, config.limits.maxBodyBytes, { allowEmpty: true });
        const token = extractRawBearerToken(req.headers.authorization);

        let dispatch;
        try {
          dispatch = await getOnlineDispatch();
        } catch {
          onlineDispatchPromise = null;
          sendJson(res, 503, { error: "online_unavailable" }, corsHeaders);
          return;
        }

        let result;
        try {
          result = await dispatch({ action, body, token });
        } catch {
          sendJson(res, 500, { error: "online_dispatch_failed" }, corsHeaders);
          return;
        }

        if (
          !isPlainObject(result) ||
          !Number.isInteger(result.status) ||
          result.status < 200 ||
          result.status > 599
        ) {
          sendJson(res, 502, { error: "invalid_online_response" }, corsHeaders);
          return;
        }

        await sendJson(res, result.status, result.body ?? {}, corsHeaders, req);
        return;
      }

      // All other endpoints require bearer authentication.
      if (!verifyBearerToken(req.headers.authorization, expectedTokenDigest)) {
        await sendJson(
          res,
          401,
          { error: "unauthorized" },
          {
            ...corsHeaders,
            "WWW-Authenticate": "Bearer",
          },
          req
        );
        return;
      }

      if (req.method === "GET" && pathname === "/status") {
        const status = await store.getStatus();
        await sendJson(res, 200, status, corsHeaders, req);
        return;
      }

      if (req.method === "GET" && pathname === "/files") {
        const files = await store.listFiles();
        await sendJson(res, 200, files, corsHeaders, req);
        return;
      }

      if (req.method === "PUT" && pathname.startsWith("/files/")) {
        const rawId = pathname.slice("/files/".length);
        if (!rawId || rawId.includes("/")) {
          throw new HttpError(400, "invalid_file_id", "Invalid file id path.");
        }
        let id;
        try {
          id = decodeURIComponent(rawId);
        } catch {
          throw new HttpError(400, "invalid_file_id", "Malformed file id encoding.");
        }

        const body = await readJsonBody(req, config.limits.maxBodyBytes, { allowEmpty: true });
        const { record } = await store.putFile({
          id,
          expectedRevision: body.expectedRevision,
          mutationId: body.mutationId,
          item: body.item,
        });
        await sendJson(res, 200, record, corsHeaders, req);
        return;
      }

      if (req.method === "POST" && pathname === "/jobs") {
        const body = await readJsonBody(req, config.limits.maxBodyBytes, { allowEmpty: true });
        const job = await store.runSummaryJob(body.values);
        await sendJson(res, 201, job, corsHeaders, req);
        return;
      }

      if (req.method === "POST" && pathname === "/ai") {
        const body = await readJsonBody(req, config.limits.maxBodyBytes, { allowEmpty: true });
        const result = await askAi(body, {
          model: options.aiModel,
          transport: options.aiTransport,
          timeoutMs: options.aiTimeoutMs,
          maxResponseBytes: options.aiMaxResponseBytes,
        });
        await sendJson(res, 200, result, corsHeaders, req);
        return;
      }

      await sendJson(res, 404, { error: "not_found" }, corsHeaders, req);
    } catch (err) {
      if (res.headersSent) {
        res.destroy();
        return;
      }
      if (err instanceof HttpError) {
        sendJson(
          res,
          err.statusCode,
          {
            error: err.code,
            message: err.message,
            ...(err.details ?? {}),
          },
          corsHeaders
        );
        return;
      }
      if (err instanceof AiError) {
        sendJson(
          res,
          err.statusCode,
          {
            error: err.code,
            message: err.message,
          },
          corsHeaders
        );
        return;
      }
      if (err instanceof StoreError) {
        sendJson(
          res,
          err.statusCode,
          {
            error: err.code,
            message: err.message,
            ...(err.details ?? {}),
          },
          corsHeaders
        );
        return;
      }
      sendJson(res, 500, { error: "internal_error" }, corsHeaders);
    }
  });

  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;

  return server;
}
