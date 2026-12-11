const { sequelize, models: { Article, Comment, SearchPendingArticle } } = require('../models');
const search = require('./elasticsearch');
const { withinProjectionBudget, withinResourceBudget, projectionBytes } = require('./projection-capacity');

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
let queued = 0;

function serialized(work) {
  const limit = search.writableResourceLimits?.maximumActiveRequests;

  if (limit && queued >= limit) {
    return Promise.reject(new MutationError(429, 'BUSINESS_BUSY', 'Too many requests in progress. Try again later.'));
  }

  queued++;
  const result = tail.then(work).finally(() => { queued--; });
  tail = result.catch(() => {});

  return result;
}

function drainSerialized() {
  return tail;
}

async function syncIds(ids) {
  // Bound materialized projection data to one batch. Keep the original ID
  // order (comment moves put the source article before the destination).
  for (let offset = 0; offset < ids.length; offset += 40) {
    const batch = ids.slice(offset, offset + 40);
    const documents = [];

    for (const id of batch) {
      const article = await Article.findByPk(id);

      if (article) documents.push(await article.as_indexed_json());
      else await search.removeIndexDocument(id);
    }

    if (documents.length === 1) await search.indexDocument(documents[0].id, documents[0]);
    else if (documents.length) await search.bulkIndexDocument(documents);

    await SearchPendingArticle.destroy({ where: { article_id: batch } });
  }
}

// Caller already holds the serialization boundary.
async function replayPending() {
  let total = 0;

  for (;;) {
    const pending = await SearchPendingArticle.findAll({ limit: 40, order: [['article_id', 'ASC']] });

    if (!pending.length) return total;

    await syncIds(pending.map(row => row.article_id));
    total += pending.length;
  }
}

function commitAndSync(resource, mutation) {
  return serialized(async () => {
    // Do not let SQL churn outrun the remote projection budget. In the
    // ephemeral profile, repair any earlier committed mutation first.
    if (search.writableProjectionLimits) {
      try {
        await replayPending();
      } catch {
        throw new MutationError(503, 'SEARCH_SYNC_UNAVAILABLE',
          'Earlier search synchronization is pending. This mutation was not committed; try again later.');
      }
    }

    const { record, id, ids } = await sequelize.transaction(async transaction => {
      const result = await mutation(transaction);
      const ids = distinctIds(result.articleIds);
      const limits = search.writableProjectionLimits;

      if (limits && ['articles', 'comments'].includes(resource) &&
          !await withinProjectionBudget({ Article, Comment }, limits, transaction)) {
        throw new MutationError(409, 'PROJECTION_CAPACITY_REACHED', 'Content capacity reached. Delete existing content before adding more.');
      }

      const resources = search.writableResourceLimits;

      if (resources) {
        const capacityError = () => new MutationError(409, 'CONTENT_RESOURCE_LIMIT',
          'Content resource limit reached. Reduce content size or delete existing content.');
        if (!await withinResourceBudget(sequelize, resources, transaction)) throw capacityError();

        let bytes = 0;
        for (const id of ids) {
          const article = await Article.findByPk(id, { transaction });
          if (!article) continue;

          const size = projectionBytes(await article.as_indexed_json(transaction));
          bytes += size;
          if (size > resources.maximumDocumentBytes || bytes > resources.maximumMutationBytes) throw capacityError();
        }
      }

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

function createUnlinked(resource, model, fields) {
  if (!search.writableResourceLimits) return model.create(fields);

  return commitAndSync(resource, async transaction => {
    const record = await model.create(fields, { transaction });

    return { record, id: record.id, articleIds: [] };
  });
}

function reconcilePending() {
  return serialized(replayPending);
}

async function requireParent(model, value, field, transaction) {
  const valid = (typeof value === 'number' || (typeof value === 'string' && /^[0-9]+$/.test(value)))
    && Number.isSafeInteger(Number(value)) && Number(value) > 0;

  if (!valid || !await model.findByPk(value, { transaction })) {
    throw new MutationError(400, 'INVALID_PARENT', 'Invalid ' + field + '.');
  }

  return Number(value);
}

module.exports = { serialized, drainSerialized, commitAndSync, createUnlinked, reconcilePending, requireParent, MutationError, SearchSyncError };
