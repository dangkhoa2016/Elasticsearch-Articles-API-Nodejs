const path = require('path');

if (process.env.NODE_ENV !== 'production') {
  require('dotenv').config({ path: path.join(process.cwd(), '.env.local') });
}

if (!(process.env.SEARCH_URL || process.env.ELASTICSEARCH_URL) || !(process.env.SEARCH_INDEX || process.env.defaultIndex)) {
  console.error('Explicit search endpoint and index are required.');
  process.exitCode = 1;
} else {
  const { sequelize, models: { Article } } = require('../models');
  const search = require('../services/elasticsearch');
  (async () => {
    await search.initIndex();
    let total = 0;

    for (;;) {
      const articles = await Article.findAll({ offset: total, limit: 40, order: [['id', 'ASC']] });

      if (!articles.length) break;

      await search.bulkIndexDocument(await Promise.all(articles.map(article => article.as_indexed_json())));
      total += articles.length;
    }

    if (await search.countDocuments() !== total) throw new Error('Index root count differs from SQLite');

    console.log(JSON.stringify({ indexed: total }));
  })().catch(error => {
    console.error('Import failed:', error.name);
    process.exitCode = 1;
  }).finally(() => sequelize.close());
}
