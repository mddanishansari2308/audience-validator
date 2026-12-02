# Design

## The slice

An on-demand, per-account **pre-quote Audience validation check**. A rep
(or Sales Ops) triggers it for one account before building or renewing a
quote. It returns a verdict, not just a number, and it never writes to
Salesforce.

## Why this slice, and not a daily full sync

I considered a daily-refreshed sync across the whole portfolio first,
since it's closer to the literal "keep it current" line from the
leadership ask. I chose the on-demand check instead, for three reasons:

1. **Blast radius.** A sync that auto-writes into Salesforce touches
   every account, every day. A wrong join or a bad upstream refresh
   pollutes records silently at scale. The check is read-only and
   scoped to one account at a time, so a bad run affects one lookup,
   not the portfolio.
2. **Scale economics.** At real volume (a real company's Salesforce
   likely has thousands of accounts), a daily full sync means thousands
   of Databricks queries and Salesforce writes every day, most of them
   for accounts nobody is actively quoting. It also runs into
   Salesforce API rate limits. An on-demand check scales with quoting
   activity, maybe hundreds of checks a day, not with total account
   count.
3. **Human-in-the-loop by default.** With the check, the person who
   triggered it is the natural reviewer. A daily batch sync needs an
   invented review queue and owner for its flags, which is real added
   scope for a v1.

The daily sync is a reasonable **v2** once flag precision is proven and
an incremental (changed-only) refresh strategy is designed to address
the scale concern above.

## Pipeline: deterministic core, one LLM step

**Stage 1: Retrieve (plumbing).** Pull the Salesforce account row, then
query Databricks for all records under that account's customer_key. In
production this is the Genie/SQL layer. The prototype simulates it by
reading the mock CSVs directly.

**Stage 2: Structural checks (deterministic, run before any math).**
- *Ambiguous mapping.* Does this customer_key belong to more than one
  Salesforce account? If yes: **BLOCKED**.
- *No match.* Zero Databricks records for the key? Attempt a
  key-variant resolution (a renamed or suffixed key). A recovered
  variant is a **WARNING**, since the match was found but the mapping
  table needs cleanup. No variant at all is **BLOCKED**.
- *Multi-BU.* More than one Databricks record for one account? Sum
  them, but attach the full composition breakdown: **WARNING**.

**Stage 3: Trust checks (deterministic).**
- *Staleness.* Data older than the expected refresh cadence: **WARNING**.
- *Plausibility.* Week-over-week change beyond threshold: **WARNING**,
  with the trend shown.
- *Quote drift.* Current vs. last quoted count, informational only.

**Stage 4: Verdict assembly (deterministic).** Worst flag wins:
`VALIDATED` / `WARNING` / `BLOCKED`, plus the number (or explicitly no
number, for BLOCKED), the flags, and the raw evidence (record IDs,
timestamps, history) for audit.

**Stage 5: Explanation (the only LLM step).** Claude turns the
structured verdict into a few plain-language sentences for the rep, and
can surface relevant freeform `account_notes` as context. It never
computes, never overrides a flag, and never invents a number. It
explains a decision the rules already made. See `prompts/` for the
versioned system prompt.

## Agent vs. deterministic workflow

This is a **deterministic workflow with one LLM step at the end**, not
an agent. Counting, joining, and thresholding are rules problems: they
must produce the same answer for the same input every time, be
explainable to a governance reviewer in one sentence, and be auditable
months later if a customer disputes a contract. An agent freely
deciding its own retrieval and validation path would risk the same
account validating differently on different days, which is unacceptable
for a number that feeds pricing. Language is the genuine AI problem
here: explaining a flag, reading a messy freeform note. Counting is
not. **Rules decide, AI explains.**

## Human in the loop and failure handling

- The requesting rep is the built-in human: the tool advises, the rep
  decides. Output is explicitly labeled advisory.
- **BLOCKED** verdicts name who unblocks them (Data Team for mapping
  issues, Data Eng for missing or stalled syncs). The tool routes; it
  doesn't guess.
- If the LLM call fails or is unavailable, the pipeline degrades to a
  deterministic template explanation rather than failing the check
  outright. The verdict and number were already decided by rules and
  don't depend on the LLM being reachable (implemented in
  `src/explain.js`).
- If source retrieval fails: retry with backoff. On persistent failure,
  return "cannot validate now" rather than a stale cached number
  presented as current.

## Model and tool selection

| Step | Tool | Why |
|---|---|---|
| Databricks querying | Genie (simulated via CSV in the prototype) | Purpose-built NL-to-SQL over Databricks. In production I'd use pinned, parameterized queries per check rather than free-form NL each time, for reproducibility |
| Checks and verdict | Plain code | Deterministic, free, auditable, no external dependency |
| Explanation and notes reading | Claude Haiku | Cheap and fast. A 4-sentence summary doesn't need a frontier model, and cost stays near zero per check |
| Gemini | Not used in this slice | Including it just to say I used all three named tools would be tool-driven design rather than problem-driven. I'd consider it as an A/B alternative for the explanation step or a fallback provider, not a core dependency |

## Integration surface (production view)

Salesforce read via REST (rate-limited, which is another reason
on-demand beats bulk), Databricks via the Genie/SQL warehouse endpoint,
retries with exponential backoff on both, timeouts, and structured
logging of every check (who ran it, inputs, verdict, evidence) for
audit. The key-mapping table deserves to become a governed artifact
owned by the data team. This tool surfaces mapping breaks; it doesn't
fix them.

## Governance and data handling

- Read-only on both systems. Each check queries one customer_key, not a
  bulk export.
- Results are shown only to the requesting rep, not broadcast.
- Audience counts are business-sensitive but not PII in this dataset.
  Access follows existing Salesforce visibility rules.
- Every verdict is logged with data provenance (source record IDs plus
  refresh timestamps) so any quoted number can be traced to exactly
  what the system saw and when.
- A governance reviewer's first question, "can this silently change a
  price?", has a clean answer: no. It cannot write, and its worst
  failure mode is a wrong *advisory* flag reviewed by a human before
  any money moves.

## Architecture diagram

```mermaid
flowchart TD
    A[Rep triggers check for one account] --> B[Fetch Salesforce account row]
    B --> C[Query Databricks by customer_key<br/>Genie layer - simulated with CSV]
    C --> D{Structural checks}
    D -->|key shared by more than 1 account| X[BLOCKED - ambiguous mapping<br/>escalate to Data Team]
    D -->|no record and no variant| Y[BLOCKED - no match<br/>escalate to Data Eng]
    D -->|variant key found or multi-BU| E[WARNING flags attached]
    D -->|clean 1:1 match| F[Trust checks]
    E --> F
    F -->|stale greater than 7 days or WoW jump greater than 50 percent| G[WARNING flags attached]
    F -->|all pass| H[Verdict: VALIDATED]
    G --> I[Verdict: WARNING]
    X --> J{Explanation step}
    Y --> J
    H --> J
    I --> J
    J -->|API succeeds| L[Claude: plain-language explanation<br/>plus account_notes context]
    J -->|API fails / no key / timeout| M[Deterministic template fallback<br/>same verdict, plainer wording]
    L --> K[Rep reviews verdict and evidence<br/>decides the number to quote]
    M --> K
```

(Renders natively in GitHub's markdown viewer. If you're reading this
somewhere that doesn't render Mermaid, paste the block into
https://mermaid.live for a quick view.)
