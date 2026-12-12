const fs = require("node:fs");
const path = require("node:path");

// Create a new, explicitly named demo database. Never replace existing data.
const args = process.argv.slice(2);
const modeFirst = ["--minimal", "--full"].includes(args[0]);
const full = modeFirst ? args[0] === "--full" : args[1] === "--full";
const localDefault = modeFirst && args.length === 1 && process.env.NODE_ENV !== "production";
const target = localDefault
  ? path.resolve("src/database", full ? "full-demo.sqlite3" : "development.sqlite3")
  : modeFirst ? args[1] : args[0];
const validArgs = modeFirst ? args.length <= 2 : args.length === 1 || (args.length === 2 && full);
if (!validArgs || !target || !path.isAbsolute(target) || !target.endsWith(".sqlite3")) {
  console.error("Usage: node src/manual/init-demo.js /absolute/path/new-demo.sqlite3 [--full] or --minimal|--full [absolute-new-path]");
  process.exitCode = 1;
} else {
  let owned = false;
  let sequelize;
  (async () => {
    if (localDefault) fs.mkdirSync(path.dirname(target), {recursive: true, mode: 0o700});
    const fd = fs.openSync(target, "wx", 0o600);
    owned = true;
    fs.closeSync(fd);
    process.env.SQLITE_DATABASE_PATH = target;
    const db = require("../models");
    sequelize = db.sequelize;
    await sequelize.sync();
    await sequelize.transaction(async transaction => {
      if (full) return require("./seed-full-demo")(db.models, transaction);
      const { Article, Author, Category, Comment } = db.models;
      const author = await Author.create({ first_name: "Demo", last_name: "Writer" }, { transaction });
      const category = await Category.create({ title: "Engineering" }, { transaction });
      const article = await Article.create({
        title: "A fictional guide to content management",
        abstract: "An original synthetic example for a local demonstration.",
        content: "Store editorial records in SQLite and build a separate search projection.",
        published_on: "2024-01-01", shares: 3, url: "https://example.invalid/demo/content"
      }, { transaction });
      await article.setAuthors([author], { transaction });
      await article.setCategories([category], { transaction });
      await Comment.create({
        article_id: article.id, body: "An invented example comment.",
        user: "Demo reader", user_location: "Fictional location", stars: 1, pick: false
      }, { transaction });
    });
    await sequelize.close();
    sequelize = null;
    console.log("Created synthetic demo database.");
  })().catch(async () => {
    if (sequelize) await sequelize.close().catch(() => {});
    if (owned) for (const suffix of ["", "-journal", "-wal", "-shm"]) {
      try { fs.unlinkSync(target + suffix); } catch {}
    }
    console.error("Demo initialization failed. Use an existing private directory and a new database path.");
    process.exitCode = 1;
  });
}
