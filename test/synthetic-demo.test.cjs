const { test } = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs");
const { createHash } = require("node:crypto");
const os = require("node:os");
const path = require("node:path");
const { spawnSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const root = path.resolve(__dirname, "..");
const data = path.join(root, "datasets", "synthetic");
const counts = { articles: 1000, authors: 200, categories: 30, comments: 10000,
  authorships: 1300, articles_categories: 2000, search_pending_articles: 0 };
function runAt(cwd, env, script, ...args) {
  return spawnSync(process.execPath, [path.join(root, script), ...args],
    {cwd, env: {...process.env, ...env}, encoding: "utf8", timeout: 60000});
}
function run(script, ...args) {
  return runAt(root, {}, script, ...args);
}
function temporary(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "synthetic-demo-"));
  t.after(() => fs.rmSync(dir, {recursive: true, force: true}));
  return dir;
}
function inspect(file, full) {
  const db = new DatabaseSync(file, {readOnly:true});
  try {
    assert.equal(db.prepare("PRAGMA integrity_check").get().integrity_check, "ok");
    assert.deepEqual(db.prepare("PRAGMA foreign_key_check").all(), []);
    for (const [table, count] of Object.entries(counts)) {
      assert.equal(db.prepare("SELECT count(*) AS n FROM " + table).get().n, full ? count : Math.min(count,1), table);
    }
    if (full) {
      for (const [table, field] of [["articles","title"],["articles","content"],["articles","url"],["comments","body"],["authors","first_name||' '||last_name"],["categories","title"],["authorships","article_id||':'||author_id"],["articles_categories","article_id||':'||category_id"]]) {
        assert.equal(db.prepare("SELECT count(DISTINCT "+field+") AS n FROM "+table).get().n, counts[table], table+" "+field);
      }
      assert.equal(db.prepare("SELECT count(*) AS n FROM articles WHERE url NOT LIKE 'https://example.invalid/demo/articles/%'").get().n,0);
      assert.equal(db.prepare("SELECT count(*) AS n FROM comments WHERE user NOT LIKE 'Demo Reader %' OR user_location NOT LIKE 'Fictional %' OR stars NOT BETWEEN 1 AND 5").get().n,0);
      assert.equal(db.prepare("SELECT count(*) AS n FROM articles a WHERE NOT EXISTS (SELECT 1 FROM authorships h WHERE h.article_id=a.id) OR NOT EXISTS (SELECT 1 FROM articles_categories c WHERE c.article_id=a.id)").get().n,0);
    }
    return Object.fromEntries(Object.keys(counts).map(table => [table,
      db.prepare("SELECT * FROM "+table+" ORDER BY "+(table==="search_pending_articles"?"article_id":"id")).all()]));
  } finally { db.close(); }
}
test("synthetic records regenerate to recorded SHA256 identities", t => {
  const dir = temporary(t);
  const result = run("datasets/generate-synthetic.cjs",dir);
  assert.equal(result.status,0,result.stderr);
  const entries = fs.readFileSync(path.join(data, "SHA256SUMS"), "utf8").trim().split("\n");
  assert.equal(entries.length, 6);
  for (const entry of entries) {
    const [sha, name] = entry.split("  ");
    assert.equal(createHash("sha256").update(fs.readFileSync(path.join(dir,name))).digest("hex"), sha, name);
  }
});
test("minimal initializer stays compatible and refuses overwriting", t => {
  const dir = temporary(t), file=path.join(dir,"minimal.sqlite3");
  const result=run("src/manual/init-demo.js",file);
  assert.equal(result.status,0,result.stderr);
  inspect(file,false);
  if(process.platform!=="win32") assert.equal(fs.statSync(file).mode & 0o777,0o600);
  const before=fs.readFileSync(file);
  assert.notEqual(run("src/manual/init-demo.js",file,"--full").status,0);
  assert.deepEqual(fs.readFileSync(file),before);
  assert.notEqual(run("src/manual/init-demo.js",path.join(dir,"bad.sqlite3"),"--unknown").status,0);
  assert.equal(fs.existsSync(path.join(dir,"bad.sqlite3")),false);
});
test("full initializer loads valid and logically reproducible synthetic content", t => {
  const dir=temporary(t), first=path.join(dir,"one.sqlite3"), second=path.join(dir,"two.sqlite3");
  for(const file of [first,second]) {
    const result=run("src/manual/init-demo.js",file,"--full");
    assert.equal(result.status,0,result.stderr);
    if(process.platform!=="win32") assert.equal(fs.statSync(file).mode & 0o777,0o600);
  }
  assert.deepEqual(inspect(first,true),inspect(second,true));
});

test("seed commands use local defaults and preserve existing output", t => {
  const dir = temporary(t), env = {NODE_ENV: "test"};
  const generate = () => runAt(dir, env, "datasets/generate-synthetic.cjs");
  assert.equal(generate().status, 0);
  const output = path.join(dir, "datasets/synthetic/generated");
  for (const entry of fs.readFileSync(path.join(data, "SHA256SUMS"), "utf8").trim().split("\n")) {
    const [sha, name] = entry.split("  ");
    assert.equal(createHash("sha256").update(fs.readFileSync(path.join(output, name))).digest("hex"), sha);
  }
  assert.notEqual(generate().status, 0);
  for (const [flag, name, full] of [["--minimal", "development.sqlite3", false], ["--full", "full-demo.sqlite3", true]]) {
    const init = () => runAt(dir, env, "src/manual/init-demo.js", flag);
    assert.equal(init().status, 0);
    const file = path.join(dir, "src/database", name), before = fs.readFileSync(file);
    inspect(file, full);
    assert.notEqual(init().status, 0);
    assert.deepEqual(fs.readFileSync(file), before);
  }
});
test("production seed commands require an explicit destination", t => {
  const dir = temporary(t), env = {NODE_ENV: "production"};
  assert.notEqual(runAt(dir, env, "datasets/generate-synthetic.cjs").status, 0);
  for (const flag of ["--minimal", "--full"]) {
    assert.notEqual(runAt(dir, env, "src/manual/init-demo.js", flag).status, 0);
  }
  assert.deepEqual(fs.readdirSync(dir), []);
  const file = path.join(dir, "explicit.sqlite3");
  assert.equal(runAt(dir, env, "src/manual/init-demo.js", "--minimal", file).status, 0);
  inspect(file, false);
});
