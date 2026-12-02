// loadData.js
//
// Dependency-free CSV loader. The files are tiny and unquoted, so a
// hand-rolled parser is enough; a CSV library would be over-engineering.
//
// One wrinkle, found during eval (see eval/eval_results.md): the
// freeform last column can contain unquoted commas, which a naive
// split silently truncated. Overflow cells are re-joined into the
// final column instead of dropped. If quoted fields ever appear, swap
// in a real parser (csv-parse) without touching downstream code.

const fs = require("fs");
const path = require("path");

function parseCSV(filePath) {
  const raw = fs.readFileSync(filePath, "utf-8").trim();
  const [headerLine, ...lines] = raw.split("\n");
  const headers = headerLine.split(",");

  return lines.map((line) => {
    const cells = line.split(",");
    // Overflow cells belong to the freeform last column; re-join them.
    if (cells.length > headers.length) {
      const overflow = cells.splice(headers.length - 1).join(",");
      cells.push(overflow);
    }
    const row = {};
    headers.forEach((h, i) => {
      row[h.trim()] = (cells[i] ?? "").trim();
    });
    return row;
  });
}

function loadAll(dataDir = path.join(__dirname, "..", "data")) {
  const salesforceAccounts = parseCSV(
    path.join(dataDir, "salesforce_accounts.csv")
  );
  const databricksCurrent = parseCSV(
    path.join(dataDir, "databricks_audience_current.csv")
  );
  const databricksHistory = parseCSV(
    path.join(dataDir, "databricks_audience_history.csv")
  );

  // Light type coercion; everything above comes in as strings.
  salesforceAccounts.forEach((r) => {
    r.last_quoted_audience_count = Number(r.last_quoted_audience_count);
  });
  databricksCurrent.forEach((r) => {
    r.audience_count = Number(r.audience_count);
  });
  databricksHistory.forEach((r) => {
    r.audience_count = Number(r.audience_count);
  });

  return { salesforceAccounts, databricksCurrent, databricksHistory };
}

module.exports = { parseCSV, loadAll };
