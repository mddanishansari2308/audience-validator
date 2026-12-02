# Eval notes

This is a small, hand-curated eval, not a statistical sample, which is
appropriate for 12 accounts and a small first version. The point isn't
coverage. It's showing the reasoning: I looked at the data first,
predicted where each account *should* land and why, then ran the tool
and checked whether reality matched the prediction.

## Expected vs. actual

| Account | customer_key | Expected trouble (from reading the data first) | Actual verdict | Pass? |
|---|---|---|---|---|
| Acme Retail Co | CK-1001 | None; clean 1:1 match, fresh, normal ~0.8%/wk growth | VALIDATED | ✅ |
| Frontier Apparel Group | CK-1002 | None; same pattern as Acme | VALIDATED | ✅ |
| Blue Harbor Financial | CK-1003 | None | VALIDATED | ✅ |
| Northwind Global Holdings | CK-1004 | 3 Databricks rows (multi-BU); quoted 500,000 doesn't match any single row or an obvious sum at a glance | WARNING (`MULTI_BU_SUM`): sum = 535,400, composition shown | ✅ |
| Fabrikam Consumer Brands | CK-1005 | Note literally says "confirm Databricks sync completed"; expected no match | BLOCKED (`NO_MATCH`) | ✅ |
| Globex Media Group | CK-1006 | `last_refreshed_at` is 2026-05-10, about 7 weeks before the 2026-07-01 snapshot date; expected a staleness flag | WARNING (`STALE_DATA`): 52 days | ✅ |
| Initech Digital | CK-1007 | History jumps 8,400 to 412,900 in one week (roughly 49x); expected an implausibility flag | WARNING (`IMPLAUSIBLE_JUMP`): +4815.5% | ✅ |
| Umbrella CPG | CK-1008 | Note says renamed after rebrand; Databricks key is `CK-1008-OLD`; expected a recoverable mismatch | WARNING (`KEY_VARIANT_RECOVERED`) | ✅ |
| Wayne Industries | CK-1009 | Shares a customer_key with Wayne Analytics per both accounts' notes; expected an unresolvable split | BLOCKED (`AMBIGUOUS_MAPPING`): count withheld | ✅ (after fix, see below) |
| Wayne Analytics | CK-1009 | Same as above | BLOCKED (`AMBIGUOUS_MAPPING`): count withheld | ✅ (after fix, see below) |
| Stark Retail Solutions | CK-1010 | None; the tier-upgrade note is a pricing/process detail, not a data-quality issue | VALIDATED | ✅ |
| Hooli Consumer Tech | CK-1011 | None; largest account, but growth is still under 1%/wk, nothing anomalous | VALIDATED | ✅ |

**12/12 predictions matched actual output.** That's expected for a
first pass on rules I wrote by hand looking directly at this data. The
more interesting result is the bug this eval process caught (below),
which is exactly what an eval set is for: not "does it work," but "does
it fail *safely*."

## Failure found and fixed

**What I expected:** Wayne Industries and Wayne Analytics should both
come back `BLOCKED`, with no number, since there is no defensible way
to split the combined 155,000 Databricks figure between them.

**What v1 of the code actually did:** the verdict was correctly
`BLOCKED`, but `audience_count` still returned `155000`. The blocking
logic set the verdict flag but didn't stop the rest of the function
from computing and attaching a number anyway.

**Why this matters beyond cosmetics:** the entire point of `BLOCKED` is
"do not use this number." A result object that says `BLOCKED` in one
field and `155000` in another is exactly the kind of inconsistency a
rep skimming a UI (or a future engineer wiring this into a real
dashboard) could miss. They see the number, not the verdict string, and
price off it. That's the specific failure mode the design was built to
prevent.

**Fix:** `AMBIGUOUS_MAPPING` now returns immediately with
`audience_count: null`, before any downstream computation can attach a
number. See the comment in `src/validator.js` at that check for the
inline explanation.

**How I'd prevent this class of bug going forward:** add an assertion
or test that fails CI if any result has `verdict: "BLOCKED"` and a
non-null `audience_count`. Cheap, deterministic, and exactly the kind
of guard rail a governance reviewer would want to see for a tool that
feeds pricing. Noted as a follow-up in the brief.

## Second failure found and fixed (post-build review)

**How it was found:** after the build was "done," I did a critical
re-read of each file, specifically testing claims the code made against
the raw data instead of trusting them. `loadData.js` claimed the data
had "no embedded commas." A programmatic scan of every row proved that
false: one Salesforce row (Stark Retail Solutions) has an unquoted
comma inside its freeform `account_notes`.

**What the bug did:** the naive `split(",")` produced 10 cells against
9 headers, and the parser silently dropped the overflow, truncating
"Tier upgrade pending approval, not yet reflected in P&P system." to
"Tier upgrade pending approval". No error, no warning: silent data
loss.

**Impact:** no verdict changed (notes never feed the deterministic
rules; confirmed by re-running the full eval, still 5/4/3), but the
truncated note would have been passed to the LLM explanation layer as
context, and the data's own README explicitly warns the export is "not
guaranteed to be clean." A parser that silently drops data in a
pricing tool is the same failure class as the Wayne bug: the system
looks fine while quietly being wrong.

**Fix:** cells beyond the header count are now re-joined into the final
(freeform) column instead of dropped, and the false comment was
corrected. See `src/loadData.js`.

**Lesson worth stating:** both bugs in this doc were found by testing
the system's own claims against the data, not by re-reading the code
until it "looked right." That's the habit the eval set exists to force.

## Live run of the LLM explanation layer

Ran all 12 accounts against `claude-haiku-4-5` with a live API key on
submission day (2026-07-22). All 12 explanations returned
`source: "claude"` (no fallbacks). Findings:

- **The v2 guardrail held on the case it was written for.** Both Wayne
  explanations (BLOCKED, ambiguous mapping) route the rep to the Data
  Team and do NOT propose any split, estimate, or workaround number.
  One of them correctly surfaced the Q4 spinoff context, drawn from the
  `account_notes` field in the input rather than invented.
- **Initech (implausible jump)** was explained correctly: it states the
  8,400 to 412,900 jump, instructs verification before use, and makes
  no attempt to rationalize the number as plausible.
- **Imperfections observed (no decision impact, noted for a v3):**
  1. For VALIDATED accounts the model frames drift as "within
     acceptable tolerance" or "normal variance." The rules define no
     such tolerance; drift is informational only. The verdict was
     already decided, so nothing changes, but a v3 prompt should
     restrict drift commentary to stating the number.
  2. The `MULTI_BU_SUM` flag message contains an internal reference,
     "(see the scope doc, Q1)", which leaked into the rep-facing explanation
     as "refer to the Pricing & Packaging documentation (the scope doc, Q1)".
     That's a flaw in my flag message, not the model: rep-facing
     strings shouldn't carry internal doc references.
  3. Minor: one explanation appended units ("44,200 people") that the
     data never specifies.

None of these change a verdict or a number. They're polish-level, and
surfacing them is exactly what the live run existed to do.

## What I did NOT eval

- **Threshold sensitivity analysis.** I did not formally test what the
  flag counts would look like at, say, a 30% or 75% jump threshold
  instead of 50%. With only 3 weekly snapshots per account, this
  dataset doesn't have enough history to do that meaningfully. Noted as
  a v2 item.
