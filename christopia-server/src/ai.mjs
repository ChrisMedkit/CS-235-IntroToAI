import http from "node:http";
import { isPlainObject } from "./store.mjs";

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
    const finish = (err, value) => {
      if (settled) return;
      settled = true;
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

        const chunks = [];
        let total = 0;

        res.on("data", (chunk) => {
          total += chunk.length;
          if (total > maxResponseBytes) {
            res.destroy();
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

function buildMessages(question, excerpts) {
  const hasExcerpts = excerpts.length > 0;

  const systemPrompt = hasExcerpts
    ? [
        "You are a read-only study tutor. You cannot execute tools or actions.",
        "Mode: SOURCE-BACKED. Answer using ONLY the user-supplied excerpts.",
        'Respond ONLY with a JSON object: {"answer": string, "citations": string[]}.',
        "Every factual claim must cite one or more exact excerpt IDs from the provided excerpts.",
        "Never invent citation IDs outside the provided excerpts.",
        'If the excerpts do not support answering the question, respond with {"answer": "Insufficient evidence in the provided excerpts.", "citations": []}.',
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

  const transport = options.transport ?? defaultOllamaTransport;
  const payload = {
    model,
    stream: false,
    format: "json",
    messages: buildMessages(question, excerpts),
  };

  const rawResponse = await transport(payload, {
    timeoutMs: options.timeoutMs ?? AI_LIMITS.timeoutMs,
    maxResponseBytes: options.maxResponseBytes ?? AI_LIMITS.maxResponseBytes,
  });

  if (!isPlainObject(rawResponse) || !isPlainObject(rawResponse.message)) {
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

  if (!isPlainObject(parsedContent) || typeof parsedContent.answer !== "string") {
    throw new AiError(502, "ai_invalid_response", "Local AI JSON must include an answer string.");
  }

  const rawAnswer = parsedContent.answer.trim();
  if (!rawAnswer) {
    throw new AiError(502, "ai_invalid_response", "Local AI returned an empty answer.");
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

  if (excerpts.length > 0) {
    if (uniqueCitations.length === 0) {
      return {
        answer:
          "Refusal (source-backed): The provided excerpts do not contain sufficient cited support to answer this question.",
        citations: [],
      };
    }
    return {
      answer: withModePrefix(rawAnswer, "[Source-backed]"),
      citations: uniqueCitations,
    };
  }

  return {
    answer: withModePrefix(rawAnswer, "[General tutoring]"),
    citations: [],
  };
}
