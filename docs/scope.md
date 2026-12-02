# Scope

## Clarifying questions I'd take back to the business

1. **What does "Audience count" mean under the new P&P rules when an
   account has multiple business units?** One account in the sample has
   three separate Databricks records. Is price based on the sum, the
   max, or per-BU line items?
2. **Who owns the Salesforce-to-Databricks account mapping, and what's
   the process when it breaks?** I found accounts sharing one customer
   key, and a key renamed on one side but not the other. Is fixing that
   mapping in scope for this tool, or is it a data-team escalation?
3. **How fresh does the number need to be at quote time?** Is day-old
   data acceptable, or does it need to be point-in-time at the moment
   the quote is built?
4. **What happens today when a wrong count goes out on a quote?** What
   does it actually cost (repricing, credit notes, legal amendments),
   and who handles the escalation? This defines how conservative the
   tool should be by default.
5. **Is there a materiality threshold** below which a discrepancy
   doesn't matter (say, quoted vs. actual within 2%)?

## Assumptions I'm making instead

There's no stakeholder to ask at this stage, so I picked a working
default for each question above and kept it deliberately conservative:

- Pricing-relevant Audience count = the **sum of all business units**
  under an account's customer key. Multi-BU accounts are flagged so the
  rep sees the composition, not just the total (answers Q1
  conservatively).
- Where **two Salesforce accounts share one customer key**, no
  automatic split is possible. The tool flags for human resolution and
  withholds a number rather than guessing (answers Q2 for the worst
  case found).
- Data **older than 7 days** counts as stale and is flagged. This
  matches the apparent weekly refresh cadence in the sample data. Part
  2 has the full reasoning.
- A **week-over-week change greater than 50%** is treated as
  implausible and flagged for verification rather than trusted.
- The **rep remains the decision-maker.** This tool validates and
  flags. It never auto-writes a number into a quote or into Salesforce.

## First-pass success metrics (post-launch)

- **Primary:** reduction in pricing errors and rework on quotes that
  went through the check, compared to quotes that didn't.
- **Secondary:** percentage of quotes validated before send (adoption),
  and flag precision: of the accounts flagged, how many were genuinely
  problematic on human review. Flag precision is what tells us whether
  the thresholds are well calibrated or just noisy.

## Explicitly out of scope for v1

- Auto-writing counts back into Salesforce. v1 is advisory only; this
  is the natural v2 once flag precision is proven.
- A full-portfolio daily sync. v1 is on-demand, per-account, triggered
  at quote time. the design doc explains why this is the safer starting slice
  at scale.
- Fixing the underlying key-mapping data-quality issues. v1 detects
  and escalates them; remediation belongs to the data team.
- Any UI. v1 is a runnable CLI/script returning a structured verdict.
