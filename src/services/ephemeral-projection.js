const { createProjectionAdapter } = require('./projection-adapter');
const { reconcileProjection } = require('./projection-reconciliation');
const { projectionLimits, withinProjectionBudget, resourceLimits, withinResourceBudget, projectionBytes } = require('./projection-capacity');

// Run before accepting HTTP requests, with an exclusively owned SQLite state
// and an independently fenced or isolated search target. No live entrypoint
// selects this profile until that ownership mechanism has been established.
async function reconcileEphemeralProjection({ models, search, indexName, maximumDocuments,
  maximumLuceneDocuments, protectedTargets, assertExclusiveTarget, resources }) {
  const adapter = createProjectionAdapter({ search, indexName, maximumDocuments, assertExclusiveTarget });
  const { Article, SearchPendingArticle } = models;
  const expectedLocalCount = await Article.count();

  const limits = projectionLimits(maximumDocuments, maximumLuceneDocuments);

  if (!await withinProjectionBudget(models, limits)) throw new Error('Local projection exceeds capacity bound');

  resources = resourceLimits(resources);
  if (resources && !await withinResourceBudget(Article.sequelize, resources)) throw new Error('Local content exceeds resource capacity');

  search.configureWritableProjection({ target: indexName, protectedTargets, assertExclusiveTarget, ...limits, resources });

  async function* documents() {
    for (let offset = 0; offset < expectedLocalCount; offset += 40) {
      const rows = await Article.findAll({ offset, limit: 40, order: [['id', 'ASC']] });

      for (const row of rows) {
        const document = await row.as_indexed_json();

        if (resources && projectionBytes(document) > resources.maximumDocumentBytes) {
          throw new Error('Local document exceeds resource capacity');
        }

        yield document;
      }
    }
  }

  const result = await reconcileProjection({ ...adapter, documents: documents(), expectedLocalCount,
    loadDocument: async id => (await Article.findByPk(id)).as_indexed_json() });

  // Full parity includes all pending changes, including deleted articles.
  // Do not replay or clear the queue before the successful parity check.
  await search.assertProjectionTarget(indexName);
  await SearchPendingArticle.destroy({ where: {} });

  return result;
}

module.exports = { reconcileEphemeralProjection };
