// Run with the API stopped; do not run concurrently with other writers.
if (!(process.env.SEARCH_URL || process.env.ELASTICSEARCH_URL) || !(process.env.SEARCH_INDEX || process.env.defaultIndex)) {
  console.error('Explicit search endpoint and index are required.');
  process.exitCode = 1;
} else {
  const { sequelize, models: { SearchPendingArticle } } = require('../models');
  const search = require('../services/elasticsearch');
  const { reconcilePending } = require('../services/search-sync');
  (async () => {
    await SearchPendingArticle.sync();
    await search.requireWritableIndex();
    console.log(JSON.stringify({ reconciled: await reconcilePending() }));
  })().catch(error => {
    console.error('Reconciliation failed:', error.name);
    process.exitCode = 1;
  }).finally(() => sequelize.close());
}
