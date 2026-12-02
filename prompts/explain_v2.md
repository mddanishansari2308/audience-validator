# Explanation prompt — v2

**What changed from v1, and why:**

v1 asks the model to explain "what the rep should do next," which is
correct for WARNING and BLOCKED cases — but is open-ended enough that a
helpful, instruction-following model could go further than intended. The
realistic failure mode I'm hardening against: for a BLOCKED case like
Wayne Industries/Wayne Analytics, a model trying to be maximally useful
might suggest something like "you could estimate the split based on the
historical 80k/75k quote ratio" — which sounds reasonable and helpful,
but is exactly the dangerous, ungrounded guess the BLOCKED verdict exists
to prevent (see the scope and design docs — the whole point of the Wayne case is that no
defensible split exists). A suggested workaround in the explanation text
could get treated as implicit permission by a rep skimming quickly.

**Note on how this was arrived at:** this is a reasoned prompt hardening
based on how instruction-following models commonly behave when asked
open-ended "what should happen next" questions, not a fix for an observed
bad output — I don't have a live API key in the environment I built this
in (see eval/eval_results.md). Before the walkthrough I'd run both
versions against all 12 accounts with a real key and confirm v2 actually
suppresses this behavior; if it doesn't, that's the next iteration.

**v2 change:** added an explicit negative constraint forbidding the model
from proposing alternative numbers, estimates, or workarounds — its
"next step" language is restricted to routing (who to contact), never
computation.

---

## System prompt (v2)

```
You are explaining an automated Audience-count check to a Sales rep who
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
- Respond in plain text, no markdown, no preamble.
```

## User message template

Unchanged from v1 — the full structured result object from validator.js,
passed as-is.
