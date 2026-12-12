// Generate and import fictional demo records into a newly created database.
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const generate = require("../../datasets/generate-synthetic.cjs");
const timestamp = new Date("2025-01-01T00:00:00.000Z");
const { syntheticProfile } = require("../config/synthetic-profile");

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

    return Object.fromEntries(columns.map((key, columnIndex) => {
      const value = fields[columnIndex];

      if (numeric.includes(key)) {
        if (!/^[1-9]\d*$/.test(value) || !Number.isSafeInteger(Number(value))) throw Error("Invalid demo ID");

        return [key, Number(value)];
      }

      return [key, value];
    }));
  });
}

async function seedFullDemo(models, transaction, articlesPerCategory = 100) {
  const { includesArticle, counts } = syntheticProfile(articlesPerCategory);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "content-demo-"));

  try {
    generate(root);
    const groups = [
      [models.Author, csv(root, "authors.csv", ["id","first_name","last_name"], ["id"]), 500],
      [models.Category, csv(root, "categories.csv", ["id","title"], ["id"]), 50],
      [models.Article, jsonl(root, "articles.jsonl"), 5000],
      [models.Authorship, csv(root, "authorships.csv", ["article_id","author_id"], ["article_id","author_id"]), 7000],
      [models.ArticleCategory, csv(root, "articles_categories.csv", ["article_id","category_id"], ["article_id","category_id"]), 10000],
      [models.Comment, jsonl(root, "comments.jsonl"), 20000]
    ];

    const tables = ["authors", "categories", "articles", "authorships", "articles_categories", "comments"];

    for (const [index, [model, rows, expected]] of groups.entries()) {
      if (rows.length !== expected) throw Error("Unexpected demo row count");

      const table = tables[index];
      const selected = index < 2 ? rows : rows.filter(row => includesArticle(table === "articles" ? row.id : row.article_id));
      if (selected.length !== counts[table]) throw Error("Unexpected selected row count");

      for (let batchOffset = 0; batchOffset < selected.length; batchOffset += 100) {
        const batch = selected.slice(batchOffset, batchOffset + 100).map(row => model.options.timestamps
          ? {...row, created_at: timestamp, updated_at: timestamp} : row);
        await model.bulkCreate(batch, {transaction, validate: true});
      }
    }
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
}

module.exports = seedFullDemo;
