# Audience Count Pre-Quote Check: Pilot Proposal

**To:** VP of Sales, Data Governance  
**From:** AI Excellence Hub  
**Re:** Piloting an automated check before we build it further

## The problem, in one line

Reps are pricing quotes off Audience numbers that are sometimes stale
or don't match what Databricks actually has. That's causing pricing
errors and rework under the new P&P model.

## What we're proposing to pilot

A tool a rep runs **before sending a quote**, for one account at a
time. It looks up the account's current Audience count in Databricks
and tells the rep one of three things:

- **✅ Good to use.** The number checks out; here it is.
- **⚠️ Use with caution.** Here's the number, but something about it is
  unusual (it's old, it jumped a lot recently, or the account spans
  multiple business units), so it's worth a second look before quoting.
- **⛔ Don't use this yet.** We can't produce a trustworthy number for
  this account (for example, its Databricks record is shared with
  another account and can't be split), and here's exactly who to
  contact to get it fixed.

## What this does NOT do

It does not automatically change any price, does not write anything
into Salesforce, and does not replace a rep's judgment. **The number is
always a recommendation for the rep to review, never a final answer
they can send without a glance.** That's deliberate for this first
version: we want reps to trust the tool because it's been right, not
because we asked them to trust it on day one.

## How we'll judge the pilot

**Primary metric:** fewer pricing errors and less rework on quotes that
went through the check, compared to ones that didn't.

**We'd shut it off if** the flags turn out to be wrong more often than
they're right. We'll sample and manually verify a slice of flagged
accounts each week during the pilot. A tool that cries wolf gets
ignored, and worse, it teaches reps to stop trusting flags entirely,
which would hurt us later even after we fix it. We'd rather pause and
retune than let that trust erode.

## Rollout plan

1. **Pilot with one team first** (a single regional sales pod), not
   company-wide. Small enough that we can manually review every flag
   for a couple of weeks and catch anything we missed.
2. **Reps keep doing what they do today in parallel.** This is an added
   check, not a replacement for existing quote review, until we've
   earned trust in the numbers.
3. **The "AI's count doesn't match Databricks" escalation path:** every
   check result is logged with exactly what data it saw and when. If a
   rep or manager disputes a number, we can show the source record and
   timestamp behind it in minutes, not "trust us." Anything that looks
   like a genuine data problem (rather than a disagreement) routes
   straight to the Data Team, the same team that would fix it today.
4. **Expand gradually** once the primary metric shows real improvement
   over 4-6 weeks and flag accuracy holds up under review, not on a
   fixed calendar date.

## What we'd need to start

**From Data Governance:** confirmation that the tool's read-only access
to Salesforce and Databricks (scoped to one account per check, no bulk
export) is sufficient, and a green light on our data-logging approach
for audit. Happy to walk through the specifics in the technical design
doc alongside this brief.

**From Sales:** nominate one pilot pod and a manager sponsor. That's
the only commitment we're asking for at this stage.
