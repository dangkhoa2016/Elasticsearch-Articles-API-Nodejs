// Budget the live primary Lucene documents for this mapping: one root
// per article and one nested document per comment. This is a local SQL
// bound, not a measurement of provider-wide storage, traffic or quota.
function projectionLimits(maximumDocuments, maximumLuceneDocuments) {
  if (!Number.isSafeInteger(maximumDocuments) || maximumDocuments < 1 ||
      !Number.isSafeInteger(maximumLuceneDocuments) || maximumLuceneDocuments < maximumDocuments) {
    throw new Error('Explicit valid projection capacity limits required');
  }

  return Object.freeze({ maximumDocuments, maximumLuceneDocuments });
}

async function withinProjectionBudget({ Article, Comment }, limits, transaction) {
  const articles = await Article.count({ transaction });
  const comments = await Comment.count({ transaction });

  return Number.isSafeInteger(articles) && articles >= 0 &&
    Number.isSafeInteger(comments) && comments >= 0 &&
    articles <= limits.maximumDocuments && comments <= limits.maximumLuceneDocuments - articles;
}

// Limits are explicit for the ephemeral profile; ordinary installations
// continue to use their existing validation and storage policy.
function resourceLimits(values) {
  if (values === undefined) return undefined;

  const names = ['maximumRows', 'maximumTextBytes', 'maximumDocumentBytes',
    'maximumMutationBytes', 'maximumActiveRequests', 'maximumRequestsPerMinute'];

  if (!values || names.some(name => !Number.isSafeInteger(values[name]) || values[name] < 1) ||
      values.maximumMutationBytes < values.maximumDocumentBytes) {
    throw new Error('Invalid resource capacity limits');
  }

  return Object.freeze(Object.fromEntries(names.map(name => [name, values[name]])));
}

const textColumns = {
  articles: ['title', 'content', 'published_on', 'abstract', 'url', 'created_at', 'updated_at'],
  authors: ['first_name', 'last_name', 'created_at', 'updated_at'],
  categories: ['title', 'created_at', 'updated_at'],
  comments: ['body', 'user', 'user_location', 'created_at', 'updated_at'],
  authorships: ['created_at', 'updated_at'],
  articles_categories: []
};

async function withinResourceBudget(sequelize, limits, transaction) {
  const parts = Object.entries(textColumns).map(([table, columns]) => {
    const bytes = columns.map(column => 'coalesce(length(cast("' + column + '" as blob)),0)').join('+') || '0';

    return 'SELECT count(*) AS rows, coalesce(sum(' + bytes + '),0) AS bytes FROM "' + table + '"';
  });
  const [rows] = await sequelize.query('SELECT sum(rows) AS rows, sum(bytes) AS bytes FROM (' +
    parts.join(' UNION ALL ') + ')', { transaction });
  const count = rows[0];

  return Number.isSafeInteger(count?.rows) && count.rows >= 0 && count.rows <= limits.maximumRows &&
    Number.isSafeInteger(count.bytes) && count.bytes >= 0 && count.bytes <= limits.maximumTextBytes;
}

function projectionBytes(document) {
  return Buffer.byteLength(JSON.stringify(require('./projection-reconciliation').hashedDocument(document)));
}

module.exports = { projectionLimits, withinProjectionBudget, resourceLimits, withinResourceBudget, projectionBytes };
