// validator.js
//
// Deterministic core: every check in this file is rules-based and
// reproducible. The LLM step (src/explain.js) only narrates verdicts
// decided here. Full rationale in docs/design.md.
//
// Verdict levels, worst flag wins:
//   VALIDATED - clean 1:1 match, fresh data, normal trend
//   WARNING   - number available, human should glance before quoting
//   BLOCKED   - no defensible number exists, do not quote from this

const STALENESS_DAYS = 7; // matches the weekly Databricks refresh cadence
const JUMP_THRESHOLD_PCT = 50; // see docs/design.md for how this was chosen
const REFERENCE_NOW = new Date("2026-07-01T23:59:59Z"); // the data's stated "as of" date

function daysBetween(a, b) {
  return Math.abs(a - b) / (1000 * 60 * 60 * 24);
}

/**
 * Fallback lookup for renamed/suffixed keys (e.g. "CK-1008" ->
 * "CK-1008-OLD"). Stands in for a data-team-owned crosswalk table.
 * A recovered match is always a WARNING, never a clean match.
 */
function findKeyVariants(customerKey, databricksCurrent) {
  return databricksCurrent.filter(
    (r) =>
      r.customer_key !== customerKey &&
      r.customer_key.startsWith(customerKey + "-")
  );
}

/**
 * Stage 2 + 3 + 4 for a single Salesforce account.
 */
function validateAccount(account, allAccounts, databricksCurrent, databricksHistory) {
  const flags = [];
  let verdict = "VALIDATED";
  let escalateTo = null;

  const bump = (level) => {
    if (level === "BLOCKED") verdict = "BLOCKED";
    else if (level === "WARNING" && verdict !== "BLOCKED") verdict = "WARNING";
  };

  // --- Stage 2a: ambiguous mapping ------------------------------------
  // Does this customer_key belong to more than one Salesforce account?
  const sharingAccounts = allAccounts.filter(
    (a) => a.customer_key === account.customer_key
  );
  if (sharingAccounts.length > 1) {
    flags.push({
      level: "BLOCKED",
      code: "AMBIGUOUS_MAPPING",
      message: `customer_key ${account.customer_key} is shared by ${sharingAccounts.length} Salesforce accounts (${sharingAccounts.map((a) => a.account_name).join(", ")}). No reliable per-account split exists in Databricks.`,
    });
    bump("BLOCKED");
    escalateTo = "Data Team — split shared customer_key before this account can be quoted";

    // Bug fix (see eval/eval_results.md): v1 fell through here and still
    // returned the combined number on a BLOCKED verdict. Return early
    // with a null count instead; an ambiguous mapping has no defensible
    // per-account number.
    return finalizeResult(account, verdict, flags, escalateTo, {
      audienceCount: null,
      composition: [],
      usedVariant: false,
    });
  }

  // --- Stage 2b: match / no match / variant recovery -------------------
  let matches = databricksCurrent.filter(
    (r) => r.customer_key === account.customer_key
  );
  let usedVariant = false;

  if (matches.length === 0) {
    const variants = findKeyVariants(account.customer_key, databricksCurrent);
    if (variants.length > 0) {
      matches = variants;
      usedVariant = true;
      flags.push({
        level: "WARNING",
        code: "KEY_VARIANT_RECOVERED",
        message: `No exact match for ${account.customer_key}; recovered via related key(s) ${variants.map((v) => v.customer_key).join(", ")}. Mapping table needs cleanup.`,
      });
      bump("WARNING");
    } else {
      flags.push({
        level: "BLOCKED",
        code: "NO_MATCH",
        message: `No Databricks record found for customer_key ${account.customer_key}, and no related key variant could be found either.`,
      });
      bump("BLOCKED");
      escalateTo = escalateTo || "Data Eng — confirm Databricks sync for this account";
    }
  }

  // Nothing more to compute if we truly have no data to work with.
  if (matches.length === 0) {
    return finalizeResult(account, verdict, flags, escalateTo, {
      audienceCount: null,
      composition: [],
      usedVariant,
    });
  }

  // --- Stage 2c: multi-business-unit accounts ---------------------------
  let audienceCount;
  if (matches.length > 1) {
    audienceCount = matches.reduce((sum, r) => sum + r.audience_count, 0);
    flags.push({
      level: "WARNING",
      code: "MULTI_BU_SUM",
      message: `Account spans ${matches.length} business units; audience_count is a SUM (${matches
        .map((m) => `${m.business_unit}: ${m.audience_count.toLocaleString()}`)
        .join(", ")} = ${audienceCount.toLocaleString()}). Confirm this is how "Audience" should be counted under the new P&P model for multi-BU accounts (see the scope doc, Q1).`,
    });
    bump("WARNING");
  } else {
    audienceCount = matches[0].audience_count;
  }

  // --- Stage 3a: staleness ----------------------------------------------
  // Take the oldest last_refreshed_at among matched records; the account
  // is only as fresh as its stalest business unit.
  const refreshDates = matches.map((m) => new Date(m.last_refreshed_at.replace(" ", "T") + "Z"));
  const oldestRefresh = new Date(Math.min(...refreshDates));
  const staleDays = daysBetween(REFERENCE_NOW, oldestRefresh);

  if (staleDays > STALENESS_DAYS) {
    flags.push({
      level: "WARNING",
      code: "STALE_DATA",
      message: `Data is ${Math.floor(staleDays)} days old (last refreshed ${oldestRefresh.toISOString().slice(0, 10)}), older than the ${STALENESS_DAYS}-day expected refresh cadence. At least one refresh cycle was missed.`,
    });
    bump("WARNING");
    escalateTo = escalateTo || "Data Eng — refresh appears to have stalled for this account";
  }

  // --- Stage 3b: plausibility (week-over-week jump) ----------------------
  const historyForKey = databricksHistory
    .filter((h) => matches.some((m) => m.customer_key === h.customer_key))
    .sort((a, b) => new Date(a.snapshot_date) - new Date(b.snapshot_date));

  // Group history by business_unit so multi-BU accounts are checked per BU,
  // not on a misleading combined trend.
  const byBU = {};
  historyForKey.forEach((h) => {
    byBU[h.business_unit] = byBU[h.business_unit] || [];
    byBU[h.business_unit].push(h);
  });

  const implausibleJumps = [];
  Object.entries(byBU).forEach(([bu, snapshots]) => {
    for (let i = 1; i < snapshots.length; i++) {
      const prev = snapshots[i - 1].audience_count;
      const curr = snapshots[i].audience_count;
      if (prev === 0) continue;
      const pctChange = ((curr - prev) / prev) * 100;
      if (Math.abs(pctChange) > JUMP_THRESHOLD_PCT) {
        implausibleJumps.push({
          business_unit: bu,
          from: prev,
          to: curr,
          from_date: snapshots[i - 1].snapshot_date,
          to_date: snapshots[i].snapshot_date,
          pct_change: Math.round(pctChange * 10) / 10,
        });
      }
    }
  });

  if (implausibleJumps.length > 0) {
    flags.push({
      level: "WARNING",
      code: "IMPLAUSIBLE_JUMP",
      message: implausibleJumps
        .map(
          (j) =>
            `${j.business_unit}: ${j.from.toLocaleString()} -> ${j.to.toLocaleString()} (${j.pct_change > 0 ? "+" : ""}${j.pct_change}%) between ${j.from_date} and ${j.to_date}`
        )
        .join("; "),
    });
    bump("WARNING");
    escalateTo = escalateTo || "Verify with Databricks/data source before trusting this count";
  }

  // --- Stage 3c: drift vs. last quoted (informational, non-blocking) -----
  const quoted = account.last_quoted_audience_count;
  let quoteDriftPct = null;
  if (quoted && !Number.isNaN(quoted) && quoted !== 0) {
    quoteDriftPct = Math.round(((audienceCount - quoted) / quoted) * 1000) / 10;
  }

  return finalizeResult(account, verdict, flags, escalateTo, {
    audienceCount,
    composition: matches.map((m) => ({
      business_unit: m.business_unit,
      audience_count: m.audience_count,
      last_refreshed_at: m.last_refreshed_at,
    })),
    usedVariant,
    quoteDriftPct,
    staleDays: Math.floor(staleDays),
  });
}

function finalizeResult(account, verdict, flags, escalateTo, extra) {
  return {
    sfdc_account_id: account.sfdc_account_id,
    account_name: account.account_name,
    customer_key: account.customer_key,
    region: account.region,
    p_and_p_tier: account.p_and_p_tier,
    verdict,
    audience_count: extra.audienceCount,
    last_quoted_audience_count: account.last_quoted_audience_count || null,
    quote_drift_pct: extra.quoteDriftPct ?? null,
    stale_days: extra.staleDays ?? null,
    composition: extra.composition,
    used_key_variant: extra.usedVariant,
    flags,
    escalate_to: escalateTo,
    account_notes: account.account_notes || null,
  };
}

function validateAll({ salesforceAccounts, databricksCurrent, databricksHistory }) {
  return salesforceAccounts.map((account) =>
    validateAccount(account, salesforceAccounts, databricksCurrent, databricksHistory)
  );
}

module.exports = {
  validateAccount,
  validateAll,
  STALENESS_DAYS,
  JUMP_THRESHOLD_PCT,
};
