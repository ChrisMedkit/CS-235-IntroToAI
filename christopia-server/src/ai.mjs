import http from "node:http";
import { hasForbiddenPrototypeKey, isPlainObject } from "./store.mjs";

export const OLLAMA_CHAT_URL = "http://127.0.0.1:11434/api/chat";

export const AI_LIMITS = Object.freeze({
  maxExcerpts: 6,
  maxQuestionChars: 4000,
  maxExcerptIdChars: 128,
  maxExcerptTextChars: 16_000,
  timeoutMs: 10_000,
  maxResponseBytes: 256 * 1024,
});

export class AiError extends Error {
  constructor(statusCode, code, message) {
    super(message);
    this.name = "AiError";
    this.statusCode = statusCode;
    this.code = code;
  }
}

/**
 * Validate and normalize a POST /ai request payload.
 * Accepts ONLY { question: string, excerpts?: [{ id: string, text: string }] }.
 * @param {unknown} body
 * @returns {{ question: string, excerpts: Array<{ id: string, text: string }> }}
 */
export function validateAiRequest(body) {
  if (!isPlainObject(body)) {
    throw new AiError(400, "invalid_body", "Request body must be a JSON object.");
  }

  for (const key of Object.keys(body)) {
    if (key !== "question" && key !== "excerpts") {
      throw new AiError(400, "invalid_request", `Unexpected field "${key}".`);
    }
  }

  if (typeof body.question !== "string" || !body.question.trim()) {
    throw new AiError(400, "invalid_question", "question must be a non-empty string.");
  }
  const question = body.question.trim();
  if (question.length > AI_LIMITS.maxQuestionChars) {
    throw new AiError(
      400,
      "question_too_large",
      `question exceeds ${AI_LIMITS.maxQuestionChars} characters.`
    );
  }

  let excerpts = [];
  if (body.excerpts !== undefined) {
    if (!Array.isArray(body.excerpts)) {
      throw new AiError(400, "invalid_excerpts", "excerpts must be an array.");
    }
    if (body.excerpts.length > AI_LIMITS.maxExcerpts) {
      throw new AiError(
        400,
        "too_many_excerpts",
        `excerpts cannot exceed ${AI_LIMITS.maxExcerpts} items.`
      );
    }

    const seenIds = new Set();
    excerpts = body.excerpts.map((item, idx) => {
      if (!isPlainObject(item)) {
        throw new AiError(400, "invalid_excerpt", `excerpts[${idx}] must be an object.`);
      }
      for (const key of Object.keys(item)) {
        if (key !== "id" && key !== "text") {
          throw new AiError(
            400,
            "invalid_excerpt",
            `Unexpected field "${key}" in excerpts[${idx}].`
          );
        }
      }
      if (typeof item.id !== "string" || !item.id.trim()) {
        throw new AiError(400, "invalid_excerpt", `excerpts[${idx}].id must be a non-empty string.`);
      }
      const id = item.id.trim();
      if (id.length > AI_LIMITS.maxExcerptIdChars) {
        throw new AiError(
          400,
          "invalid_excerpt",
          `excerpts[${idx}].id exceeds ${AI_LIMITS.maxExcerptIdChars} characters.`
        );
      }
      if (seenIds.has(id)) {
        throw new AiError(400, "duplicate_excerpt_id", `Duplicate excerpt id "${id}".`);
      }
      seenIds.add(id);

      if (typeof item.text !== "string") {
        throw new AiError(400, "invalid_excerpt", `excerpts[${idx}].text must be a string.`);
      }
      if (item.text.length > AI_LIMITS.maxExcerptTextChars) {
        throw new AiError(
          400,
          "excerpt_too_large",
          `excerpts[${idx}].text exceeds ${AI_LIMITS.maxExcerptTextChars} characters.`
        );
      }
      return { id, text: item.text };
    });
  }

  return { question, excerpts };
}

/**
 * Send a bounded, redirect-free POST request to the fixed local Ollama /api/chat endpoint.
 * Never forwards auth headers or secrets.
 * @param {object} payload
 * @param {{ timeoutMs?: number, maxResponseBytes?: number }} [opts]
 * @returns {Promise<unknown>}
 */
export function defaultOllamaTransport(payload, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? AI_LIMITS.timeoutMs;
  const maxResponseBytes = opts.maxResponseBytes ?? AI_LIMITS.maxResponseBytes;
  const bodyBuffer = Buffer.from(JSON.stringify(payload), "utf8");

  return new Promise((resolve, reject) => {
    let settled = false;
    let wallTimer = null;
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
      if (wallTimer) {
        clearTimeout(wallTimer);
        wallTimer = null;
      }
      if (err) reject(err);
      else resolve(value);
    };

    const req = http.request(
      OLLAMA_CHAT_URL,
      {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Content-Length": bodyBuffer.length,
        },
        timeout: timeoutMs,
      },
      (res) => {
        const status = res.statusCode ?? 0;
        if (status >= 300 && status < 400) {
          res.resume();
          finish(new AiError(503, "ai_offline", "Redirects from local AI endpoint are rejected."));
          return;
        }
        if (status !== 200) {
          res.resume();
          finish(new AiError(503, "ai_offline", `Local AI service unavailable (status ${status}).`));
          return;
        }

        const declaredLength = Number(res.headers["content-length"]);
        if (Number.isFinite(declaredLength) && declaredLength > maxResponseBytes) {
          res.destroy();
          req.destroy();
          finish(
            new AiError(
              502,
              "ai_response_too_large",
              `Local AI response exceeds ${maxResponseBytes} bytes.`
            )
          );
          return;
        }

        const chunks = [];
        let total = 0;

        res.on("data", (chunk) => {
          total += chunk.length;
          if (total > maxResponseBytes) {
            res.destroy();
            req.destroy();
            finish(
              new AiError(
                502,
                "ai_response_too_large",
                `Local AI response exceeds ${maxResponseBytes} bytes.`
              )
            );
            return;
          }
          chunks.push(chunk);
        });

        res.on("end", () => {
          if (settled) return;
          try {
            const parsed = JSON.parse(Buffer.concat(chunks).toString("utf8"));
            finish(null, parsed);
          } catch {
            finish(new AiError(502, "ai_invalid_response", "Local AI returned invalid JSON."));
          }
        });

        res.on("error", () => {
          finish(new AiError(503, "ai_offline", "Local AI response stream failed."));
        });
      }
    );

    wallTimer = setTimeout(() => {
      req.destroy();
      finish(new AiError(503, "ai_offline", "Local AI request timed out."));
    }, timeoutMs);
    wallTimer.unref?.();

    req.on("timeout", () => {
      req.destroy();
      finish(new AiError(503, "ai_offline", "Local AI request timed out."));
    });

    req.on("error", () => {
      finish(new AiError(503, "ai_offline", "Local AI service is offline or unreachable."));
    });

    req.write(bodyBuffer);
    req.end();
  });
}

const GROUNDED_REFUSAL_ANSWER =
  "Refusal (source-backed): The provided excerpts do not contain sufficient cited support to answer this question.";

function buildGroundedResponseSchema(excerpts) {
  return {
    type: "object",
    properties: {
      supported: { type: "boolean" },
      citations: {
        type: "array",
        items: {
          type: "string",
          enum: excerpts.map((excerpt) => excerpt.id),
        },
      },
      quotes: { type: "array", items: { type: "string" } },
    },
    required: ["supported", "citations", "quotes"],
    additionalProperties: false,
  };
}

const GENERAL_RESPONSE_SCHEMA = Object.freeze({
  type: "object",
  properties: {
    answer: { type: "string" },
    citations: { type: "array", items: { type: "string" } },
  },
  required: ["answer", "citations"],
  additionalProperties: false,
});

const QUERY_STOPWORDS = new Set([
  "a", "about", "according", "an", "and", "are", "as", "at", "be", "been", "being", "by",
  "can", "could", "describe", "did", "do", "does", "doing", "done", "explain",
  "for", "from", "had", "has", "have", "having", "he", "her", "hers", "him",
  "his", "how", "i", "if", "in", "into", "is", "it", "its", "may", "might",
  "must", "my", "no", "not", "of", "on", "or", "our", "ours", "out", "over",
  "say", "shall", "she", "should", "so", "some", "such", "tell", "than",
  "that", "the", "their", "theirs", "them", "then", "there", "these", "they",
  "this", "those", "through", "to", "too", "under", "up", "us", "very", "was",
  "we", "were", "what", "whatever", "when", "where", "which", "who", "whom",
  "whose", "why", "will", "with", "would", "you", "your", "yours",
]);

function normalizeToken(token) {
  if (token.length > 4 && token.endsWith("ies")) {
    return `${token.slice(0, -3)}y`;
  }
  if (token.length > 4 && token.endsWith("es")) {
    return token.slice(0, -2);
  }
  if (token.length > 3 && token.endsWith("s")) {
    return token.slice(0, -1);
  }
  if (token.length > 5 && token.endsWith("ing")) {
    return token.slice(0, -3);
  }
  if (token.length > 4 && token.endsWith("ed")) {
    return token.slice(0, -2);
  }
  return token;
}

function extractMeaningfulTokens(text) {
  const words = text.toLowerCase().match(/[a-z0-9]+/g) ?? [];
  const tokens = [];
  for (const word of words) {
    if (word.length < 2 || QUERY_STOPWORDS.has(word)) continue;
    tokens.push(normalizeToken(word));
  }
  return tokens;
}

function isRelevantToQuery(question, evidenceText) {
  const queryTokens = [...new Set(extractMeaningfulTokens(question))];
  if (queryTokens.length === 0) {
    return false;
  }
  const evidenceTokens = new Set(extractMeaningfulTokens(evidenceText));
  if (evidenceTokens.size === 0) {
    return false;
  }
  let matched = 0;
  for (const token of queryTokens) {
    if (evidenceTokens.has(token)) {
      matched += 1;
    }
  }
  const minRequired = queryTokens.length === 1 ? 1 : 2;
  return matched >= minRequired;
}

function normalizeExcerptForMatching(excerptText) {
  let normText = "";
  const origStarts = [];
  const origEnds = [];
  let inWhitespace = false;

  for (let i = 0; i < excerptText.length; i += 1) {
    const ch = excerptText[i];
    if (/\s/.test(ch)) {
      if (normText.length > 0 && !inWhitespace) {
        normText += " ";
        origStarts.push(i);
        origEnds.push(i + 1);
        inWhitespace = true;
      }
    } else {
      normText += ch;
      origStarts.push(i);
      origEnds.push(i + 1);
      inWhitespace = false;
    }
  }

  if (normText.endsWith(" ")) {
    normText = normText.slice(0, -1);
    origStarts.pop();
    origEnds.pop();
  }

  return {
    raw: excerptText,
    normText,
    normLower: normText.toLowerCase(),
    origStarts,
    origEnds,
  };
}

function extractVerbatimSlice(normalizedExcerpt, candidateQuote) {
  const normQuote = candidateQuote.trim().replace(/\s+/g, " ");
  if (!normQuote || extractMeaningfulTokens(normQuote).length === 0) {
    return null;
  }

  const { raw, normText, normLower, origStarts, origEnds } = normalizedExcerpt;
  let idx = normText.indexOf(normQuote);
  if (idx === -1) {
    idx = normLower.indexOf(normQuote.toLowerCase());
  }
  if (idx === -1) {
    return null;
  }

  const start = origStarts[idx];
  const end = origEnds[idx + normQuote.length - 1];
  return raw.slice(start, end);
}

function buildMessages(question, excerpts) {
  const hasExcerpts = excerpts.length > 0;

  const systemPrompt = hasExcerpts
    ? [
        "You are a read-only study tutor. You cannot execute tools or actions.",
        "Mode: SOURCE-BACKED. Answer using ONLY exact verbatim text from the user-supplied excerpts.",
        'Respond ONLY with a JSON object: {"supported": boolean, "citations": string[], "quotes": string[]}.',
        "If one or more excerpts contain information that answers the question, set supported to true, list those exact excerpt IDs in citations, and copy the exact verbatim complete sentences from those excerpts into quotes.",
        "Never invent citation IDs outside the provided excerpts, and never use outside knowledge.",
        'If the excerpts do not contain relevant information to answer the question, set supported to false with empty citations and quotes: {"supported": false, "citations": [], "quotes": []}.',
      ].join(" ")
    : [
        "You are a read-only study tutor. You cannot execute tools or actions.",
        "Mode: GENERAL TUTORING. No source excerpts were provided.",
        'Respond ONLY with a JSON object: {"answer": string, "citations": []}.',
        "Provide general educational explanation clearly framed as general tutoring, with an empty citations array.",
      ].join(" ");

  const userPayload = hasExcerpts
    ? { mode: "source_backed", question, excerpts }
    : { mode: "general_tutoring", question };

  return [
    { role: "system", content: systemPrompt },
    { role: "user", content: JSON.stringify(userPayload) },
  ];
}

function withModePrefix(answer, prefix) {
  const trimmed = answer.trim();
  if (trimmed.toLowerCase().startsWith(prefix.toLowerCase())) {
    return trimmed;
  }
  return `${prefix} ${trimmed}`;
}

function buildGroundedResult(question, excerpts, parsedContent, uniqueCitations) {
  if (parsedContent.supported !== undefined && typeof parsedContent.supported !== "boolean") {
    throw new AiError(502, "ai_invalid_response", "Local AI supported flag must be a boolean.");
  }
  if (
    parsedContent.quotes !== undefined &&
    (!Array.isArray(parsedContent.quotes) ||
      !parsedContent.quotes.every((quote) => typeof quote === "string"))
  ) {
    throw new AiError(502, "ai_invalid_response", "Local AI quotes must be an array of strings.");
  }

  const isStructured =
    parsedContent.supported !== undefined || parsedContent.quotes !== undefined;
  if (!isStructured) {
    if (typeof parsedContent.answer !== "string") {
      throw new AiError(502, "ai_invalid_response", "Local AI JSON must include an answer string.");
    }
    if (!parsedContent.answer.trim()) {
      throw new AiError(502, "ai_invalid_response", "Local AI returned an empty answer.");
    }
  }

  if (parsedContent.supported === false || uniqueCitations.length === 0) {
    return {
      answer: GROUNDED_REFUSAL_ANSWER,
      citations: [],
    };
  }

  const candidateQuotes = Array.isArray(parsedContent.quotes)
    ? parsedContent.quotes.map((quote) => quote.trim()).filter(Boolean)
    : typeof parsedContent.answer === "string"
      ? [parsedContent.answer.trim()].filter(Boolean)
      : [];

  if (candidateQuotes.length === 0) {
    return {
      answer: GROUNDED_REFUSAL_ANSWER,
      citations: [],
    };
  }

  const normalizedExcerptsById = new Map(
    excerpts.map((excerpt) => [excerpt.id, normalizeExcerptForMatching(excerpt.text)])
  );
  const verifiedQuotes = [];

  for (const candidate of candidateQuotes) {
    for (const id of uniqueCitations) {
      const normalizedExcerpt = normalizedExcerptsById.get(id);
      if (!normalizedExcerpt) continue;
      const verbatim = extractVerbatimSlice(normalizedExcerpt, candidate);
      if (!verbatim) continue;
      const alreadyIncluded = verifiedQuotes.some(
        (item) => item.excerptId === id && item.text.includes(verbatim)
      );
      if (!alreadyIncluded) {
        verifiedQuotes.push({ excerptId: id, text: verbatim });
      }
      break;
    }
  }

  if (verifiedQuotes.length === 0) {
    return {
      answer: GROUNDED_REFUSAL_ANSWER,
      citations: [],
    };
  }

  const extractiveAnswer = verifiedQuotes.map((item) => item.text).join(" ");
  if (!isRelevantToQuery(question, extractiveAnswer)) {
    return {
      answer: GROUNDED_REFUSAL_ANSWER,
      citations: [],
    };
  }

  return {
    answer: withModePrefix(extractiveAnswer, "[Source-backed]"),
    citations: [...new Set(verifiedQuotes.map((item) => item.excerptId))],
  };
}

/**
 * Query the opt-in local Ollama model with strict grounding and citation checks.
 * @param {unknown} rawBody
 * @param {{
 *   model?: string,
 *   transport?: typeof defaultOllamaTransport,
 *   timeoutMs?: number,
 *   maxResponseBytes?: number,
 * }} [options]
 * @returns {Promise<{ answer: string, citations: string[] }>}
 */
export async function askAi(rawBody, options = {}) {
  const { question, excerpts } = validateAiRequest(rawBody);

  const model = (options.model ?? process.env.CHRISTOPIA_AI_MODEL ?? "").trim();
  if (!model) {
    throw new AiError(
      503,
      "ai_offline",
      "Local AI is disabled (CHRISTOPIA_AI_MODEL is not configured)."
    );
  }
  if (/[\s\x00-\x1f]/.test(model) || model.length > 128) {
    throw new AiError(503, "ai_offline", "Invalid CHRISTOPIA_AI_MODEL configuration.");
  }

  const hasExcerpts = excerpts.length > 0;
  const transport = options.transport ?? defaultOllamaTransport;
  const payload = {
    model,
    stream: false,
    format: hasExcerpts ? buildGroundedResponseSchema(excerpts) : GENERAL_RESPONSE_SCHEMA,
    ...(hasExcerpts ? { options: { temperature: 0 } } : {}),
    messages: buildMessages(question, excerpts),
  };

  const rawResponse = await transport(payload, {
    timeoutMs: options.timeoutMs ?? AI_LIMITS.timeoutMs,
    maxResponseBytes: options.maxResponseBytes ?? AI_LIMITS.maxResponseBytes,
  });

  if (
    !isPlainObject(rawResponse) ||
    hasForbiddenPrototypeKey(rawResponse) ||
    !isPlainObject(rawResponse.message)
  ) {
    throw new AiError(502, "ai_invalid_response", "Local AI response is missing message content.");
  }
  if (typeof rawResponse.message.content !== "string") {
    throw new AiError(502, "ai_invalid_response", "Local AI message content must be a string.");
  }

  let parsedContent;
  try {
    parsedContent = JSON.parse(rawResponse.message.content);
  } catch {
    throw new AiError(502, "ai_invalid_response", "Local AI message content must be valid JSON.");
  }

  if (!isPlainObject(parsedContent) || hasForbiddenPrototypeKey(parsedContent)) {
    throw new AiError(502, "ai_invalid_response", "Local AI JSON must be a safe object.");
  }

  let citations;
  if (parsedContent.citations === undefined) {
    citations = [];
  } else if (
    Array.isArray(parsedContent.citations) &&
    parsedContent.citations.every((id) => typeof id === "string" && id.trim().length > 0)
  ) {
    citations = parsedContent.citations.map((id) => id.trim());
  } else {
    throw new AiError(
      502,
      "ai_invalid_response",
      "Local AI citations must be an array of non-empty strings."
    );
  }

  const allowedIds = new Set(excerpts.map((excerpt) => excerpt.id));
  const invalidIds = citations.filter((id) => !allowedIds.has(id));
  if (invalidIds.length > 0) {
    throw new AiError(
      502,
      "invalid_citations",
      "Local AI returned citation IDs outside the provided excerpts."
    );
  }

  const uniqueCitations = [...new Set(citations)];

  if (hasExcerpts) {
    return buildGroundedResult(question, excerpts, parsedContent, uniqueCitations);
  }

  if (typeof parsedContent.answer !== "string") {
    throw new AiError(502, "ai_invalid_response", "Local AI JSON must include an answer string.");
  }
  const rawAnswer = parsedContent.answer.trim();
  if (!rawAnswer) {
    throw new AiError(502, "ai_invalid_response", "Local AI returned an empty answer.");
  }

  return {
    answer: withModePrefix(rawAnswer, "[General tutoring]"),
    citations: [],
  };
}
