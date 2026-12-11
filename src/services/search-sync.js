const { sequelize, models: { Article, SearchPendingArticle } } = require('../models');
const search = require('./elasticsearch');

class MutationError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

class SearchSyncError extends MutationError {
  constructor(resource, id, articleIds, cause) {
    super(503, 'SEARCH_SYNC_PENDING', 'Database change committed; search synchronization pending. Do not repeat this mutation.');
    this.resource = resource;
    this.id = id;
    this.articleIds = articleIds;
    this.cause = cause;
  }
}

function distinctIds(ids) {
  return [...new Set(ids.filter(id => id != null).map(Number))];
}

// Single API process: serialize index-affecting mutations and replay to avoid
// stale writes overtaking a newer update. The SQLite queue survives restarts.
let tail = Promise.resolve();
function serialized(work) {
  const result = tail.then(work);
  tail = result.catch(() => {});
  return result;
}

async function syncIds(ids) {
  const documents = [];
  const missing = [];
  for (const id of ids) {
    const article = await Article.findByPk(id);
    if (article) documents.push(await article.as_indexed_json());
    else missing.push(id);
  }
  for (let offset = 0; offset < documents.length; offset += 40) {
    const batch = documents.slice(offset, offset + 40);
    if (batch.length === 1) await search.indexDocument(batch[0].id, batch[0]);
    else await search.bulkIndexDocument(batch);
  }
  for (const id of missing) await search.removeIndexDocument(id);
  if (ids.length) await SearchPendingArticle.destroy({ where: { article_id: ids } });
}

function commitAndSync(resource, mutation) {
  return serialized(async () => {
    const { record, id, ids } = await sequelize.transaction(async transaction => {
      const result = await mutation(transaction);
      const ids = distinctIds(result.articleIds);
      if (ids.length) {
        await SearchPendingArticle.bulkCreate(ids.map(article_id => ({ article_id })), {
          transaction, ignoreDuplicates: true
        });
      }
      return { record: result.record, id: result.id, ids };
    });
    try {
      await syncIds(ids);
    } catch (error) {
      throw new SearchSyncError(resource, id, ids, error);
    }
    return record;
  });
}

function reconcilePending() {
  return serialized(async () => {
    let total = 0;
    for (;;) {
      const pending = await SearchPendingArticle.findAll({ limit: 40, order: [['article_id', 'ASC']] });
      if (!pending.length) return total;
      await syncIds(pending.map(row => row.article_id));
      total += pending.length;
    }
  });
}

async function requireParent(model, value, field, transaction) {
  const valid = (typeof value === 'number' || (typeof value === 'string' && /^[0-9]+$/.test(value)))
    && Number.isSafeInteger(Number(value)) && Number(value) > 0;
  if (!valid || !await model.findByPk(value, { transaction })) {
    throw new MutationError(400, 'INVALID_PARENT', 'Invalid ' + field + '.');
  }
  return Number(value);
}

module.exports = { serialized, commitAndSync, reconcilePending, requireParent, MutationError, SearchSyncError };
