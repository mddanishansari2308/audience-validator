#!/usr/bin/env node
// main.js
//
// CLI entrypoint simulating "a rep triggers a pre-quote validation check."
//
// Usage:
//   node src/main.js                    -> checks ALL accounts (demo/eval mode)
//   node src/main.js "Acme Retail Co"    -> checks one account by name
//   node src/main.js CK-1009             -> checks one account by customer_key
//
// Set ANTHROPIC_API_KEY in your environment to get real LLM explanations;
// without it, the tool still runs end-to-end using the template fallback
// (see src/explain.js).

const { loadAll } = require("./loadData");
const { validateAll } = require("./validator");
const { callClaude } = require("./explain");

function printResult(result, explanation, source) {
  const bar = "=".repeat(60);
  console.log(bar);
  console.log(`${result.account_name}  (${result.sfdc_account_id})`);
  console.log(bar);
  console.log(`Verdict:         ${result.verdict}`);
  console.log(
    `Audience count:  ${result.audience_count === null ? "— not available —" : result.audience_count.toLocaleString()}`
  );
  if (result.quote_drift_pct !== null) {
    console.log(`Drift vs last quote: ${result.quote_drift_pct > 0 ? "+" : ""}${result.quote_drift_pct}%`);
  }
  if (result.flags.length) {
    console.log("Flags:");
    result.flags.forEach((f) => console.log(`  - [${f.level}] ${f.code}: ${f.message}`));
  }
  if (result.escalate_to) {
    console.log(`Escalate to:     ${result.escalate_to}`);
  }
  console.log(`\nExplanation (${source}):`);
  console.log(explanation);
  console.log("");
}

async function main() {
  const query = process.argv[2];
  const data = loadAll();
  const allResults = validateAll(data);

  const targets = query
    ? allResults.filter(
        (r) =>
          r.account_name.toLowerCase() === query.toLowerCase() ||
          r.customer_key.toLowerCase() === query.toLowerCase() ||
          r.sfdc_account_id === query
      )
    : allResults;

  if (query && targets.length === 0) {
    console.error(`No account found matching "${query}"`);
    process.exit(1);
  }

  for (const result of targets) {
    const { explanation, source } = await callClaude(result);
    printResult(result, explanation, source);
  }

  if (!query) {
    const counts = {
      VALIDATED: allResults.filter((r) => r.verdict === "VALIDATED").length,
      WARNING: allResults.filter((r) => r.verdict === "WARNING").length,
      BLOCKED: allResults.filter((r) => r.verdict === "BLOCKED").length,
    };
    console.log(
      `Summary: ${allResults.length} accounts checked — ${counts.VALIDATED} validated, ${counts.WARNING} warnings, ${counts.BLOCKED} blocked.`
    );
  }
}

main();
