const { loadAll } = require("./loadData");
const { validateAll } = require("./validator");

const data = loadAll();
const results = validateAll(data);

results.forEach((r) => {
  console.log(`\n${r.account_name} (${r.customer_key}) -> ${r.verdict}`);
  console.log(`  audience_count: ${r.audience_count}`);
  if (r.flags.length) {
    r.flags.forEach((f) => console.log(`  [${f.level}] ${f.code}: ${f.message}`));
  }
  if (r.escalate_to) console.log(`  escalate_to: ${r.escalate_to}`);
});

console.log(`\n\nTotal: ${results.length} accounts`);
console.log(`VALIDATED: ${results.filter((r) => r.verdict === "VALIDATED").length}`);
console.log(`WARNING:   ${results.filter((r) => r.verdict === "WARNING").length}`);
console.log(`BLOCKED:   ${results.filter((r) => r.verdict === "BLOCKED").length}`);
