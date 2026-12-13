const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const root = path.resolve(__dirname, "../..");
const data = path.join(root, "datasets", "synthetic");
const counts = { articles: 5000, authors: 500, categories: 50, comments: 20000,
  authorships: 7000, articles_categories: 10000, search_pending_articles: 0 };

function runAt(cwd, env, script, ...args) {
  return spawnSync(process.execPath, [path.join(root, script), ...args],
    {cwd, env: {...process.env, ...env}, encoding: "utf8", timeout: 60000});
}

function run(script, ...args) {
  return runAt(root, {}, script, ...args);
}

function temporary(context) {
  const temporaryDirectory = fs.mkdtempSync(path.join(os.tmpdir(), "synthetic-demo-"));
  context.after(() => fs.rmSync(temporaryDirectory, {recursive: true, force: true}));

  return temporaryDirectory;
}

function inspect(file, full) {
  const database = new DatabaseSync(file, {readOnly:true});

  try {
    assert.equal(database.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.deepEqual(database.prepare("PRAGMA foreign_key_check").all(), []);

    for (const [table, count] of Object.entries(counts)) {
      assert.equal(database.prepare("SELECT count(*) AS n FROM " + table).get().n, full ? count : Math.min(count,1), table);
    }

    if (full) {
      const coverageQueries = [
        "N+1 queries", "machine learning", "database performance", "container deployment", "session management",
        "wave interference", "night sky observation", "pollinator gardens", "graph theory", "water hardness",
        "product discovery", "project planning", "content strategy", "inventory planning", "product catalogs",
        "interest rates", "payment clearing", "portfolio diversification", "household budgeting", "mobile payments",
        "urban heat island", "renewable energy storage", "circular economy", "soil moisture", "wetland restoration",
        "community wellness", "meal planning", "recreation programs", "attention management", "daily organization",
        "classroom projects", "spaced repetition", "research design", "catalog discovery", "interview preparation",
        "public murals", "ensemble rehearsal", "film editing", "short fiction", "street photography",
        "public transit", "walkable neighborhoods", "building layouts", "public consultation", "volunteer coordination",
        "walking itineraries", "neighborhood mapping", "community sports", "trail maintenance", "hotel operations"
      ];
      const titleMatches = database.prepare("SELECT count(*) AS total FROM articles WHERE title LIKE ?");
      const abstractMatches = database.prepare("SELECT count(*) AS total FROM articles WHERE abstract LIKE ?");
      const contentMatches = database.prepare("SELECT count(*) AS total FROM articles WHERE content LIKE ?");
      const commentMatches = database.prepare("SELECT count(DISTINCT article_id) AS total FROM comments WHERE body LIKE ?");

      for (const query of coverageQueries) {
        const term = "%" + query + "%";
        assert.ok(titleMatches.get(term).total >= 10, query + " title");
        assert.ok(abstractMatches.get(term).total >= 10, query + " abstract");
        assert.ok(contentMatches.get(term).total >= 10, query + " content");
        assert.ok(commentMatches.get(term).total >= 8, query + " comments");
      }

      const perArticle = database.prepare("SELECT a.id, count(c.id) AS total FROM articles a LEFT JOIN comments c ON c.article_id=a.id GROUP BY a.id").all();
      assert.equal(perArticle.filter(article => article.total === 0).length, 1000);
      assert.equal(Math.max(...perArticle.map(article => article.total)), 14);
      assert.equal(database.prepare("SELECT count(*) AS total FROM authors WHERE id NOT IN (SELECT author_id FROM authorships)").get().total, 0);
      assert.equal(database.prepare("SELECT count(*) AS total FROM articles WHERE id NOT IN (SELECT article_id FROM articles_categories GROUP BY article_id HAVING count(*)=2)").get().total, 0);
      assert.equal(database.prepare("SELECT count(*) AS total FROM (SELECT article_id FROM authorships GROUP BY article_id HAVING count(*)=2)").get().total, 2000);

      for (const [table, field] of [["articles","title"],["articles","content"],["articles","url"],["comments","body"],["authors","first_name||' '||last_name"],["categories","title"],["authorships","article_id||':'||author_id"],["articles_categories","article_id||':'||category_id"]]) {
        assert.equal(database.prepare("SELECT count(DISTINCT "+field+") AS n FROM "+table).get().n, counts[table], table+" "+field);
      }

      assert.equal(database.prepare("SELECT count(*) AS n FROM articles WHERE url NOT LIKE 'https://example.invalid/demo/articles/%'").get().n,0);
      assert.equal(database.prepare("SELECT count(*) AS n FROM comments WHERE user NOT LIKE 'Demo Reader %' OR user_location NOT LIKE 'Fictional %' OR stars NOT BETWEEN 1 AND 5").get().n,0);
      assert.equal(database.prepare("SELECT count(*) AS n FROM articles a WHERE NOT EXISTS (SELECT 1 FROM authorships h WHERE h.article_id=a.id) OR NOT EXISTS (SELECT 1 FROM articles_categories c WHERE c.article_id=a.id)").get().n,0);
    }

    return Object.fromEntries(Object.keys(counts).map(table => [table,
      database.prepare("SELECT * FROM "+table+" ORDER BY "+(table==="search_pending_articles"?"article_id":"id")).all()]));
  } finally { database.close(); }
}

test("synthetic records regenerate to recorded SHA256 identities", context => {
  const temporaryDirectory = temporary(context);
  const result = run("datasets/generate-synthetic.cjs",temporaryDirectory);
  assert.equal(result.status,0,result.stderr);
  const entries = fs.readFileSync(path.join(data, "SHA256SUMS"), "utf8").trim().split("\n");
  assert.equal(entries.length, 6);

  for (const entry of entries) {
    const [sha, name] = entry.split("  ");
    assert.equal(createHash("sha256").update(fs.readFileSync(path.join(temporaryDirectory,name))).digest("hex"), sha, name);
  }
});
test("minimal initializer stays compatible and refuses overwriting", context => {
  const temporaryDirectory = temporary(context), file=path.join(temporaryDirectory,"minimal.sqlite3");
  const result=run("src/manual/init-demo.js",file);
  assert.equal(result.status,0,result.stderr);
  inspect(file,false);

  if(process.platform!=="win32") assert.equal(fs.statSync(file).mode & 0o777,0o600);

  const before=fs.readFileSync(file);
  assert.notEqual(run("src/manual/init-demo.js",file,"--full").status,0);
  assert.deepEqual(fs.readFileSync(file),before);
  assert.notEqual(run("src/manual/init-demo.js",path.join(temporaryDirectory,"bad.sqlite3"),"--unknown").status,0);
  assert.equal(fs.existsSync(path.join(temporaryDirectory,"bad.sqlite3")),false);
});
test("full initializer loads valid and logically reproducible synthetic content", context => {
  const temporaryDirectory=temporary(context), first=path.join(temporaryDirectory,"one.sqlite3"), second=path.join(temporaryDirectory,"two.sqlite3");

  for(const file of [first,second]) {
    const result=run("src/manual/init-demo.js",file,"--full");
    assert.equal(result.status,0,result.stderr);

    if(process.platform!=="win32") assert.equal(fs.statSync(file).mode & 0o777,0o600);
  }

  assert.deepEqual(inspect(first,true),inspect(second,true));
});

test("seed commands use local defaults and preserve existing output", context => {
  const temporaryDirectory = temporary(context), env = {NODE_ENV: "test"};
  const generate = () => runAt(temporaryDirectory, env, "datasets/generate-synthetic.cjs");
  assert.equal(generate().status, 0);
  const output = path.join(temporaryDirectory, "datasets/synthetic/generated");

  for (const entry of fs.readFileSync(path.join(data, "SHA256SUMS"), "utf8").trim().split("\n")) {
    const [sha, name] = entry.split("  ");
    assert.equal(createHash("sha256").update(fs.readFileSync(path.join(output, name))).digest("hex"), sha);
  }

  assert.notEqual(generate().status, 0);

  for (const [flag, name, full] of [["--minimal", "development.sqlite3", false], ["--full", "full-demo.sqlite3", true]]) {
    const init = () => runAt(temporaryDirectory, env, "src/manual/init-demo.js", flag);
    assert.equal(init().status, 0);
    const file = path.join(temporaryDirectory, "src/database", name), before = fs.readFileSync(file);
    inspect(file, full);
    assert.notEqual(init().status, 0);
    assert.deepEqual(fs.readFileSync(file), before);
  }
});
test("production seed commands require an explicit destination", context => {
  const temporaryDirectory = temporary(context), env = {NODE_ENV: "production"};
  assert.notEqual(runAt(temporaryDirectory, env, "datasets/generate-synthetic.cjs").status, 0);

  for (const flag of ["--minimal", "--full"]) {
    assert.notEqual(runAt(temporaryDirectory, env, "src/manual/init-demo.js", flag).status, 0);
  }

  assert.deepEqual(fs.readdirSync(temporaryDirectory), []);
  const file = path.join(temporaryDirectory, "explicit.sqlite3");
  assert.equal(runAt(temporaryDirectory, env, "src/manual/init-demo.js", "--minimal", file).status, 0);
  inspect(file, false);
});
