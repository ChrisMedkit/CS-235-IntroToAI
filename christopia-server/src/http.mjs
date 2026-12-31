import crypto from "node:crypto";
import http from "node:http";
import zlib from "node:zlib";
import { promisify } from "node:util";
import { AiError, askAi } from "./ai.mjs";
import {
  assertJsonDepth,
  FORBIDDEN_PROTOTYPE_KEYS,
  hasForbiddenPrototypeKey,
  isPlainObject,
  StoreError,
} from "./store.mjs";

const gzipAsync = promisify(zlib.gzip);
const GZIP_MIN_BYTES = 1024;
const MAX_JSON_DEPTH = 32;
const MAX_JSON_KEYS = 10_000;
const MAX_JSON_NODES = 20_000;
const MAX_AUTH_RATE_BUCKETS = 4096;
const DEFAULT_AUTH_RATE_LIMIT = Object.freeze({
  windowMs: 60_000,
  max: 15,
});
const DEFAULT_ONLINE_ACTIONS = new Set([
  "register",
  "login",
  "recover",
  "logout",
  "logoutAll",
  "me",
  "profile",
  "invite",
  "accept",
  "revoke",
  "block",
  "unblock",
  "report",
  "moderate",
  "state",
  "social",
  "arcade",
  "experiments",
]);
const SECURITY_HEADERS = Object.freeze({
  "X-Content-Type-Options": "nosniff",
  "X-Frame-Options": "DENY",
  "Referrer-Policy": "no-referrer",
  "Content-Security-Policy": "default-src 'none'; frame-ancestors 'none'",
  "Cache-Control": "no-store",
});

class HttpError extends Error {
  constructor(statusCode, code, message, details = undefined, closeConnection = false) {
    super(message);
    this.name = "HttpError";
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
    this.closeConnection = closeConnection;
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

async function sendJson(
  res,
  statusCode,
  body,
  extraHeaders = {},
  req = null,
  { closeAfterSend = false } = {}
) {
  if (res.writableEnded || res.destroyed || res.headersSent) {
    return;
  }
  const payloadBuf = Buffer.from(JSON.stringify(body), "utf8");
  const headers = {
    "Content-Type": "application/json; charset=utf-8",
    ...SECURITY_HEADERS,
    ...extraHeaders,
  };
  if (closeAfterSend) {
    headers.Connection = "close";
  }

  let outBuf = payloadBuf;
  if (payloadBuf.length >= GZIP_MIN_BYTES && acceptsGzip(req)) {
    const compressed = await gzipAsync(payloadBuf, { level: 1 });
    if (res.writableEnded || res.destroyed || res.headersSent) {
      return;
    }
    if (compressed.length < payloadBuf.length) {
      outBuf = compressed;
      headers["Content-Encoding"] = "gzip";
      headers["Vary"] = headers["Vary"] ? `${headers["Vary"]}, Accept-Encoding` : "Accept-Encoding";
    }
  }

  if (res.writableEnded || res.destroyed || res.headersSent) {
    return;
  }
  headers["Content-Length"] = outBuf.length;
  res.writeHead(statusCode, headers);
  await new Promise((resolve) => {
    let settled = false;
    const done = () => {
      if (settled) return;
      settled = true;
      res.off("close", done);
      res.off("error", done);
      if (closeAfterSend && req && !req.destroyed) {
        req.destroy();
      }
      resolve();
    };
    res.once("close", done);
    res.once("error", done);
    res.end(outBuf, done);
  });
}

function inspectParsedJson(
  root,
  { maxDepth = MAX_JSON_DEPTH, maxKeys = MAX_JSON_KEYS, maxNodes = MAX_JSON_NODES } = {}
) {
  const stack = [[root, 0]];
  let nodes = 0;
  let keys = 0;
  while (stack.length > 0) {
    const [val, depth] = stack.pop();
    nodes += 1;
    if (nodes > maxNodes) {
      throw new HttpError(400, "invalid_body", "Request body exceeds maximum JSON complexity.");
    }
    if (val === null || typeof val !== "object") {
      continue;
    }
    if (depth > maxDepth) {
      throw new HttpError(400, "invalid_body", "Request body exceeds maximum JSON nesting depth.");
    }
    if (Array.isArray(val)) {
      for (let i = 0; i < val.length; i++) {
        stack.push([val[i], depth + 1]);
      }
    } else {
      const ownKeys = Object.getOwnPropertyNames(val);
      keys += ownKeys.length;
      if (keys > maxKeys) {
        throw new HttpError(400, "invalid_body", "Request body exceeds maximum JSON key count.");
      }
      for (let i = 0; i < ownKeys.length; i++) {
        const k = ownKeys[i];
        if (FORBIDDEN_PROTOTYPE_KEYS.has(k)) {
          throw new HttpError(400, "invalid_body", "Request body contains disallowed property keys.");
        }
        stack.push([val[k], depth + 1]);
      }
    }
  }
}

async function readJsonBody(req, maxBytes, { allowEmpty = false } = {}) {
  const contentLengthHeader = req.headers["content-length"];
  let declaredLength = null;
  if (contentLengthHeader !== undefined) {
    const trimmedLen = String(contentLengthHeader).trim();
    if (!/^\d+$/.test(trimmedLen)) {
      throw new HttpError(400, "invalid_content_length", "Invalid Content-Length header.");
    }
    declaredLength = Number(trimmedLen);
    if (!Number.isSafeInteger(declaredLength) || declaredLength < 0) {
      throw new HttpError(400, "invalid_content_length", "Invalid Content-Length header.");
    }
    if (declaredLength > maxBytes) {
      throw new HttpError(
        413,
        "payload_too_large",
        `Request body exceeds ${maxBytes} bytes.`,
        undefined,
        true
      );
    }
  }

  const rawContentType = req.headers["content-type"];
  const hasContentTypeHeader = typeof rawContentType === "string" && rawContentType.trim().length > 0;
  const mediaType = hasContentTypeHeader ? rawContentType.split(";")[0].trim().toLowerCase() : "";
  const hasInvalidContentType = hasContentTypeHeader && mediaType !== "application/json";
  if (hasInvalidContentType && declaredLength !== null && declaredLength > 0) {
    throw new HttpError(
      415,
      "unsupported_media_type",
      "Content-Type must be application/json.",
      undefined,
      true
    );
  }

  const chunks = [];
  let total = 0;

  await new Promise((resolve, reject) => {
    const cleanup = () => {
      req.off("data", onData);
      req.off("end", onEnd);
      req.off("error", onError);
    };
    const onData = (chunk) => {
      total += chunk.length;
      if (total > maxBytes) {
        cleanup();
        req.pause();
        reject(
          new HttpError(
            413,
            "payload_too_large",
            `Request body exceeds ${maxBytes} bytes.`,
            undefined,
            true
          )
        );
        return;
      }
      if (total > 0 && hasInvalidContentType) {
        cleanup();
        req.pause();
        reject(
          new HttpError(
            415,
            "unsupported_media_type",
            "Content-Type must be application/json.",
            undefined,
            true
          )
        );
        return;
      }
      chunks.push(chunk);
    };
    const onEnd = () => {
      cleanup();
      resolve();
    };
    const onError = () => {
      cleanup();
      reject(new HttpError(400, "invalid_body", "Failed to read request body.", undefined, true));
    };
    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
  });

  if (total === 0) {
    if (allowEmpty) {
      return {};
    }
    throw new HttpError(400, "empty_body", "Request body is required.");
  }

  const rawText = Buffer.concat(chunks).toString("utf8");
  if (!assertJsonDepth(rawText, MAX_JSON_DEPTH)) {
    throw new HttpError(
      400,
      "invalid_body",
      `Request body exceeds maximum JSON nesting depth (${MAX_JSON_DEPTH}).`
    );
  }

  let parsed;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new HttpError(400, "invalid_json", "Request body must be valid JSON.");
  }

  if (!isPlainObject(parsed)) {
    throw new HttpError(400, "invalid_body", "Request body must be a JSON object.");
  }
  inspectParsedJson(parsed, {
    maxDepth: MAX_JSON_DEPTH,
    maxKeys: MAX_JSON_KEYS,
    maxNodes: MAX_JSON_NODES,
  });
  if (hasForbiddenPrototypeKey(parsed, 0, MAX_JSON_DEPTH)) {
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
  const authRateLimit = {
    windowMs: options.authRateLimit?.windowMs ?? DEFAULT_AUTH_RATE_LIMIT.windowMs,
    max: options.authRateLimit?.max ?? DEFAULT_AUTH_RATE_LIMIT.max,
  };
  const nowFn = options.now ?? (() => Date.now());
  const homeAuthFailures = new Map();
  let onlineDispatchPromise = null;

  function pruneAuthBuckets(nowMs) {
    const cutoff = nowMs - authRateLimit.windowMs;
    for (const [key, entries] of homeAuthFailures) {
      while (entries.length > 0 && entries[0] <= cutoff) {
        entries.shift();
      }
      if (entries.length === 0) {
        homeAuthFailures.delete(key);
      }
    }
    if (homeAuthFailures.size < MAX_AUTH_RATE_BUCKETS) {
      return;
    }
    for (const [key, entries] of homeAuthFailures) {
      if (homeAuthFailures.size < MAX_AUTH_RATE_BUCKETS) break;
      if (entries.length < authRateLimit.max) {
        homeAuthFailures.delete(key);
      }
    }
  }

  function isHomeAuthBlocked(clientKey, nowMs) {
    const entries = homeAuthFailures.get(clientKey);
    if (!entries) return false;
    const cutoff = nowMs - authRateLimit.windowMs;
    while (entries.length > 0 && entries[0] <= cutoff) {
      entries.shift();
    }
    if (entries.length === 0) {
      homeAuthFailures.delete(clientKey);
      return false;
    }
    return entries.length >= authRateLimit.max;
  }

  function recordHomeAuthFailure(clientKey, nowMs) {
    let entries = homeAuthFailures.get(clientKey);
    if (!entries) {
      if (homeAuthFailures.size >= MAX_AUTH_RATE_BUCKETS) {
        pruneAuthBuckets(nowMs);
      }
      if (homeAuthFailures.size >= MAX_AUTH_RATE_BUCKETS) {
        return;
      }
      entries = [];
      homeAuthFailures.set(clientKey, entries);
    } else {
      homeAuthFailures.delete(clientKey);
      homeAuthFailures.set(clientKey, entries);
    }
    const cutoff = nowMs - authRateLimit.windowMs;
    while (entries.length > 0 && entries[0] <= cutoff) {
      entries.shift();
    }
    entries.push(nowMs);
  }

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
        const allowedActions =
          mod?.ONLINE_ACTIONS instanceof Set ? mod.ONLINE_ACTIONS : DEFAULT_ONLINE_ACTIONS;
        return { dispatch, allowedActions };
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
          await sendJson(res, 403, { error: "origin_not_allowed" }, {}, req);
          return;
        }
        corsHeaders["Access-Control-Allow-Origin"] = origin;
        corsHeaders["Vary"] = "Origin";
        corsHeaders["Access-Control-Allow-Methods"] = "GET, PUT, POST, OPTIONS";
        corsHeaders["Access-Control-Allow-Headers"] = "Authorization, Content-Type";
        corsHeaders["Access-Control-Max-Age"] = "600";
      }

      if (req.method === "OPTIONS") {
        if (!res.writableEnded && !res.destroyed && !res.headersSent) {
          res.writeHead(204, {
            ...SECURITY_HEADERS,
            ...corsHeaders,
          });
          res.end();
        }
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

        let onlineService;
        try {
          onlineService = await getOnlineDispatch();
        } catch {
          onlineDispatchPromise = null;
          await sendJson(res, 503, { error: "online_unavailable" }, corsHeaders, req);
          return;
        }

        if (!onlineService.allowedActions.has(action)) {
          await sendJson(
            res,
            404,
            { error: "unknown_action", message: `Unknown online action: ${action}` },
            corsHeaders,
            req,
            { closeAfterSend: true }
          );
          return;
        }

        const body = await readJsonBody(req, config.limits.maxBodyBytes, { allowEmpty: true });
        const token = extractRawBearerToken(req.headers.authorization);

        let result;
        try {
          result = await onlineService.dispatch({ action, body, token });
        } catch {
          await sendJson(res, 500, { error: "online_dispatch_failed" }, corsHeaders, req);
          return;
        }

        if (
          !isPlainObject(result) ||
          !Number.isInteger(result.status) ||
          result.status < 200 ||
          result.status > 599
        ) {
          await sendJson(res, 502, { error: "invalid_online_response" }, corsHeaders, req);
          return;
        }

        await sendJson(res, result.status, result.body ?? {}, corsHeaders, req);
        return;
      }

      // All other endpoints require bearer authentication (with failed-attempt rate limiting).
      const clientKey = req.socket?.remoteAddress || "unknown";
      const nowMs = nowFn();
      if (isHomeAuthBlocked(clientKey, nowMs)) {
        await sendJson(
          res,
          429,
          {
            error: "rate_limited",
            message: "Too many failed authentication attempts. Please try again later.",
          },
          {
            ...corsHeaders,
            "Retry-After": String(Math.max(1, Math.ceil(authRateLimit.windowMs / 1000))),
          },
          req
        );
        return;
      }
      if (!verifyBearerToken(req.headers.authorization, expectedTokenDigest)) {
        recordHomeAuthFailure(clientKey, nowMs);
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
      try {
        if (res.headersSent || res.writableEnded || res.destroyed) {
          if (!res.destroyed) {
            res.destroy();
          }
          return;
        }
        if (err instanceof HttpError) {
          await sendJson(
            res,
            err.statusCode,
            {
              error: err.code,
              message: err.message,
              ...(err.details ?? {}),
            },
            corsHeaders,
            req,
            { closeAfterSend: Boolean(err.closeConnection) }
          );
          return;
        }
        if (err instanceof AiError) {
          await sendJson(
            res,
            err.statusCode,
            {
              error: err.code,
              message: err.message,
            },
            corsHeaders,
            req
          );
          return;
        }
        if (err instanceof StoreError) {
          await sendJson(
            res,
            err.statusCode,
            {
              error: err.code,
              message: err.message,
              ...(err.details ?? {}),
            },
            corsHeaders,
            req
          );
          return;
        }
        await sendJson(res, 500, { error: "internal_error" }, corsHeaders, req);
      } catch {
        if (!res.destroyed) {
          res.destroy();
        }
      }
    }
  });

  server.requestTimeout = 15_000;
  server.headersTimeout = 10_000;

  return server;
}
