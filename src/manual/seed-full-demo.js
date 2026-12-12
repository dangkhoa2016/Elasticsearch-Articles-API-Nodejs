// Generate and import fictional demo records into a newly created database.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const generate = require("../../datasets/generate-synthetic.cjs");
const timestamp = new Date("2025-01-01T00:00:00.000Z");
function lines(root, name) {
  return fs.readFileSync(path.join(root, name), "utf8").trimEnd().split("\n");
}
function jsonl(root, name) {
  return lines(root, name).map(line => JSON.parse(line));
}
// The bundled CSV files contain only simple, unquoted fields (no commas in values).
function csv(root, name, columns, numeric) {
  const [header, ...rows] = lines(root, name);
  if (header !== columns.join(",")) throw Error("Unexpected demo CSV header");
  return rows.map(row => {
    const fields = row.split(",");
    if (fields.length !== columns.length) throw Error("Unexpected demo CSV row");
    return Object.fromEntries(columns.map((key, i) => {
      const value = fields[i];
      if (numeric.includes(key)) {
        if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw Error("Invalid demo ID");
        return [key, Number(value)];
      }
      return [key, value];
    }));
  });
}
async function seedFullDemo(models, transaction) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "content-demo-"));
  try {
    generate(root);
    const groups = [
      [models.Author, csv(root, "authors.csv", ["id","first_name","last_name"], ["id"]), 200],
      [models.Category, csv(root, "categories.csv", ["id","title"], ["id"]), 30],
      [models.Article, jsonl(root, "articles.jsonl"), 1000],
      [models.Authorship, csv(root, "authorships.csv", ["article_id","author_id"], ["article_id","author_id"]), 1300],
      [models.ArticleCategory, csv(root, "articles_categories.csv", ["article_id","category_id"], ["article_id","category_id"]), 2000],
      [models.Comment, jsonl(root, "comments.jsonl"), 10000]
    ];
    for (const [model, rows, expected] of groups) {
      if (rows.length !== expected) throw Error("Unexpected demo row count");
      for (let i = 0; i < rows.length; i += 100) {
        const batch = rows.slice(i, i + 100).map(row => model.options.timestamps
          ? {...row, created_at: timestamp, updated_at: timestamp} : row);
        await model.bulkCreate(batch, {transaction, validate: true});
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}
module.exports = seedFullDemo;
