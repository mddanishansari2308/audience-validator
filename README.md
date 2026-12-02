# Audience Count Pre-Quote Validator

A small Node.js tool that a sales rep runs before sending a quote. It checks an account's audience count from the data warehouse against a set of deterministic rules, returns a `VALIDATED`, `WARNING` or `BLOCKED` verdict with evidence, and uses Claude only to explain that verdict in plain language, never to decide it. See `docs/design.md` for the full reasoning behind this design.

## Read in this order

1. [`docs/scope.md`](docs/scope.md): clarifying questions, assumptions, success metrics, out of scope
2. [`docs/design.md`](docs/design.md): architecture, agent vs. workflow reasoning, diagram
3. This README: how to run the code
4. [`eval/eval_results.md`](eval/eval_results.md): expected vs. actual per account, and a real bug found and fixed
5. [`docs/brief.md`](docs/brief.md): a one page summary for sales and data governance stakeholders

## Running it

No dependencies and no build step. You only need Node.js 18+ and the mock dataset in `data/`.

```bash
# Check every account (this is also the eval, compare with eval/eval_results.md)
node src/main.js

# Check a single account, by name, customer_key, or Salesforce ID
node src/main.js "Wayne Industries"
node src/main.js CK-1006
```

### With real Claude explanations

```bash
export ANTHROPIC_API_KEY=sk-ant-...
node src/main.js "Fabrikam Consumer Brands"
```

Without a key, the tool still runs end to end. It falls back to a deterministic template explanation instead of calling the API (see `src/explain.js`). The verdict and audience count never depend on the LLM being reachable; only the natural language explanation does. See `eval/eval_results.md` for exactly what was tested live.

## Project structure

```
src/
  loadData.js    dependency free CSV loader
  validator.js   the deterministic core (stages 2 to 4 of the design)
  explain.js     the single LLM step (stage 5), with graceful fallback
  main.js        CLI entry point
  testRun.js     eval runner used to produce eval/eval_results.md
prompts/
  explain_v1.md  first version of the explanation prompt
  explain_v2.md  hardened version and changelog (active in explain.js)
docs/
  scope.md
  design.md
  brief.md
eval/
  eval_results.md
data/
  *.csv          mock dataset (fabricated, no real customer data)
```

## Next steps

- Run the explanation layer against a live Claude API key and spot check the output for all three verdict types.
- Add a CI assertion that fails any result where `verdict === "BLOCKED"` but `audience_count !== null`, turning the bug found during evaluation into a permanent regression guard.
- Connect stage 1 to a real data warehouse query and CRM API instead of local CSVs, behind the same interface. The validator and explanation logic would not need to change, which shows the boundary is drawn in the right place.
- Calibrate the 50% jump threshold against real historical data instead of a single reasoned starting point.
