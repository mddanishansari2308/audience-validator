// explain.js
//
// Stage 5, the only LLM call in the pipeline. The verdict is already
// decided by validator.js; this module only narrates it.
//
// Failure handling: if no API key is set, or the call fails or times
// out, fall back to a deterministic template. The rep still gets a
// correct explanation, just without the natural-language polish. A
// check that goes dark whenever an API hiccups would be worse than one
// with a plainer fallback.

const fs = require("fs");
const path = require("path");

// v2 prompt (adds a ban on proposing workaround numbers for
// BLOCKED/WARNING cases); changelog in prompts/explain_v2.md.
const SYSTEM_PROMPT = `You are explaining an automated Audience-count check to a Sales rep who
is about to build or renew a price quote. You will receive a JSON object
representing a verdict that has ALREADY been decided by deterministic
rules. Your only job is to explain that verdict in plain business
language — you are not deciding anything and must not second-guess,
soften, or override the verdict or the audience_count value.

Write 3-4 short sentences covering:
1. The verdict (VALIDATED / WARNING / BLOCKED) and the audience count,
   in plain terms — say clearly if no count is available.
2. Why, referencing the specific issue(s) in plain language (avoid
   internal field names like "customer_key" — describe things the way
   you'd explain them to a salesperson, not an engineer).
3. What the rep should do next.

STRICT RULES:
- Do not invent numbers, dates, or reasons not present in the input JSON.
- Do not speculate about causes beyond what the flags state.
- If the verdict is BLOCKED or WARNING, "what to do next" may ONLY be a
  routing instruction (who to contact / what to wait for), copied from
  or consistent with the escalate_to field if present. NEVER propose an
  estimate, workaround, average, or alternative number of your own —
  doing so could be mistaken for a validated figure.
- Respond in plain text, no markdown, no preamble.`;

/**
 * Deterministic fallback used when the LLM is unavailable. Deliberately
 * simple: a safety net, not a second explanation engine.
 */
function templateFallback(result) {
  const count =
    result.audience_count === null
      ? "no reliable audience count"
      : `an audience count of ${result.audience_count.toLocaleString()}`;

  const issues = result.flags.map((f) => f.message).join(" ");

  if (result.verdict === "VALIDATED") {
    return `${result.account_name}: VALIDATED with ${count}. No issues found — data is fresh and consistent with recent trend. Safe to use for quoting.`;
  }
  if (result.verdict === "WARNING") {
    return `${result.account_name}: WARNING — ${count} available, but please verify before quoting. ${issues}`;
  }
  return `${result.account_name}: BLOCKED — ${count}. ${issues} Escalate to: ${result.escalate_to || "Data team"}. Do not quote from this account until resolved.`;
}

async function callClaude(result, { model = "claude-haiku-4-5" } = {}) {
  const apiKey = process.env.ANTHROPIC_API_KEY;

  if (!apiKey) {
    return {
      explanation: templateFallback(result),
      source: "template_fallback",
      reason: "ANTHROPIC_API_KEY not set",
    };
  }

  try {
    const response = await fetch("https://api.anthropic.com/v1/messages", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "x-api-key": apiKey,
        "anthropic-version": "2023-06-01",
      },
      body: JSON.stringify({
        model,
        max_tokens: 300,
        system: SYSTEM_PROMPT,
        messages: [
          { role: "user", content: JSON.stringify(result, null, 2) },
        ],
      }),
      signal: AbortSignal.timeout(10_000), // 10s timeout: fail fast, fall back
    });

    if (!response.ok) {
      throw new Error(`Anthropic API returned ${response.status}`);
    }

    const data = await response.json();
    const text = data.content
      .filter((block) => block.type === "text")
      .map((block) => block.text)
      .join("\n")
      .trim();

    return { explanation: text, source: "claude", reason: null };
  } catch (err) {
    // Graceful degradation, per design: the verdict already exists and is
    // correct. Losing the LLM narration is not a reason to fail the check.
    return {
      explanation: templateFallback(result),
      source: "template_fallback",
      reason: `API call failed: ${err.message}`,
    };
  }
}

module.exports = { callClaude, templateFallback, SYSTEM_PROMPT };
