const { models: { Article, SearchPendingArticle } } = require('../models');
const { elasticsearch: { indexName } } = require('../libs');
const search = require('./elasticsearch');
const { serialized } = require('./search-sync');

class SearchError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

const invalid = field => new SearchError(400, 'INVALID_SEARCH_QUERY', 'Invalid search parameter: ' + field);
const unavailable = () => new SearchError(503, 'SEARCH_UNAVAILABLE', 'Search is temporarily unavailable. Try again after synchronization.');
const scopes = ['all', 'title', 'abstract', 'content', 'comments'];
const sorts = ['relevance', 'newest', 'oldest', 'shares'];
const keys = ['q', 'scope', 'category', 'author', 'from', 'to', 'min_shares', 'sort', 'page', 'size'];
const integer = (value, field, min, max) => {
  if (!/^(0|[1-9]\d*)$/.test(value) || !Number.isSafeInteger(Number(value)) || Number(value) < min || Number(value) > max) throw invalid(field);

  return Number(value);
};

function date(value, field) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) throw invalid(field);

  const parsedDate = new Date(value + 'T00:00:00Z');

  if (!Number.isFinite(parsedDate.getTime()) || parsedDate.toISOString().slice(0, 10) !== value) throw invalid(field);

  return value;
}

function parseSearchQuery(input) {
  for (const [key, value] of Object.entries(input)) {
    if (!keys.includes(key)) throw invalid('unknown');

    // Reject control characters in untrusted query parameters.
    // eslint-disable-next-line no-control-regex
    if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) throw invalid(key);
  }

  const searchText = (input.q ?? '').trim();

  if (searchText.length > 200) throw invalid('q');

  const scope = input.scope ?? 'all';
  const sort = input.sort ?? 'relevance';

  if (!scopes.includes(scope)) throw invalid('scope');

  if (!sorts.includes(sort)) throw invalid('sort');

  const labels = {};

  for (const field of ['category', 'author']) {
    if (input[field] !== undefined) {
      if (!input[field].trim() || input[field].length > (field === 'author' ? 511 : 256)) throw invalid(field);

      labels[field] = input[field];
    }
  }

  const from = input.from === undefined ? undefined : date(input.from, 'from');
  const to = input.to === undefined ? undefined : date(input.to, 'to');

  if (from && to && from > to) throw invalid('to');

  const minShares = input.min_shares === undefined ? undefined : integer(input.min_shares, 'min_shares', 0, Number.MAX_SAFE_INTEGER);
  const size = integer(input.size ?? '20', 'size', 1, 50);
  const page = integer(input.page ?? '1', 'page', 1, 10000);

  if (page * size > 10000) throw invalid('page');

  return { q: searchText, scope, sort, ...labels, from, to, minShares, size, page };
}

function highlight(fields) {
  return { encoder: 'html', pre_tags: ['<mark>'], post_tags: ['</mark>'], fields: Object.fromEntries(fields.map(field => [field, { fragment_size: 150, number_of_fragments: 2 }])) };
}

function buildQuery(searchParameters) {
  const filters = [];

  if (searchParameters.category !== undefined) filters.push({ term: { categories: searchParameters.category } });

  if (searchParameters.author !== undefined) filters.push({ term: { 'authors.full_name.raw': searchParameters.author } });

  if (searchParameters.minShares !== undefined) filters.push({ range: { shares: { gte: searchParameters.minShares } } });

  if (searchParameters.from || searchParameters.to) filters.push({ range: { published_on: {
    ...(searchParameters.from ? { gte: searchParameters.from + 'T00:00:00.000Z' } : {}),
    ...(searchParameters.to ? { lte: searchParameters.to + 'T23:59:59.999Z' } : {})
  } } });

  const should = [];
  const rootFields = searchParameters.scope === 'all' ? ['title', 'abstract', 'content'] : searchParameters.scope === 'comments' ? [] : [searchParameters.scope];

  if (searchParameters.q && rootFields.length) should.push({ multi_match: { query: searchParameters.q, fields: searchParameters.scope === 'all' ? ['title^3', 'abstract^2', 'content'] : rootFields } });

  if (searchParameters.q && ['all', 'comments'].includes(searchParameters.scope)) should.push({ nested: {
    path: 'comments', score_mode: 'max', query: { match: { 'comments.body': searchParameters.q } },
    inner_hits: { name: 'matching_comments', size: 2, _source: false, highlight: highlight(['comments.body']) }
  } });

  const order = {
    relevance: [{ _score: 'desc' }, { id: 'asc' }],
    newest: [{ published_on: { order: 'desc', missing: '_last' } }, { id: 'desc' }],
    oldest: [{ published_on: { order: 'asc', missing: '_last' } }, { id: 'asc' }],
    shares: [{ shares: { order: 'desc', missing: '_last' } }, { id: 'asc' }]
  };

  return {
    from: (searchParameters.page - 1) * searchParameters.size, size: searchParameters.size, timeout: '5s', track_total_hits: true,
    _source: ['id', 'title', 'published_on', 'shares'], sort: order[searchParameters.sort],
    query: { bool: { filter: filters, ...(should.length ? { should, minimum_should_match: 1 } : { must: [{ match_all: {} }] }) } },
    ...(searchParameters.q && rootFields.length ? { highlight: highlight(rootFields) } : {})
  };
}

function decodeText(value) {
  // Engine HTML encoder protects original source tags. Decode once, after splitting
  // only the engine's explicit mark delimiters. Returned strings are plain text.
  const entities = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", '#39': "'", '#x27': "'", '#x2F': '/', '#47': '/' };

  return value.replace(/&(amp|lt|gt|quot|apos|#39|#x27|#x2F|#47);/g, (_, key) => entities[key]);
}

function segments(fragment) {
  if (typeof fragment !== 'string' || fragment.length > 8192) throw unavailable();

  const result = [];
  let matched = false;

  for (const part of fragment.split(/(<mark>|<\/mark>)/)) {
    if (part === '<mark>') matched = true;
    else if (part === '</mark>') matched = false;
    else if (part) result.push({ text: decodeText(part), matched });
  }

  return result;
}

function snippets(values) {
  if (values === undefined) return [];

  if (!Array.isArray(values) || values.length > 2) throw unavailable();

  return values.map(segments);
}

function shapeResponse(body, searchParameters) {
  if (body?.timed_out !== false || body._shards?.failed !== 0 || !Number.isSafeInteger(body.took) || body.took < 0 ||
    body.hits?.total?.relation !== 'eq' || !Number.isSafeInteger(body.hits.total.value) || body.hits.total.value < 0 ||
    !Array.isArray(body.hits.hits) || body.hits.hits.length > searchParameters.size) throw unavailable();

  const total = body.hits.total.value;
  const expected = Math.max(0, Math.min(searchParameters.size, total - (searchParameters.page - 1) * searchParameters.size));

  if (body.hits.hits.length !== expected) throw unavailable();

  const ids = new Set();
  const data = body.hits.hits.map(hit => {
    const source = hit._source;

    if (!Number.isSafeInteger(source?.id) || source.id < 1 || String(source.id) !== String(hit._id) || ids.has(source.id) ||
      !(source.title == null || typeof source.title === 'string') ||
      !(source.published_on == null || typeof source.published_on === 'string') ||
      !(source.shares == null || Number.isSafeInteger(source.shares)) ||
      (searchParameters.sort === 'relevance' && !Number.isFinite(hit._score))) throw unavailable();

    ids.add(source.id);
    const highlights = {};

    for (const field of ['title', 'abstract', 'content']) {
      const values = snippets(hit.highlight?.[field]);

      if (values.length) highlights[field] = values;
    }

    const inner = hit.inner_hits?.matching_comments?.hits?.hits ?? [];

    if (!Array.isArray(inner) || inner.length > 2) throw unavailable();

    const comments = inner.flatMap(comment => snippets(comment.highlight?.['comments.body']));

    if (comments.length) highlights.comments = comments;

    return { id: source.id, title: source.title ?? null, published_on: source.published_on ?? null,
      shares: source.shares ?? null, score: searchParameters.sort === 'relevance' ? hit._score : null, highlights };
  });

  return { data, total, page: searchParameters.page, size: searchParameters.size, took: body.took };
}

async function searchArticles(input) {
  const searchParameters = parseSearchQuery(input);

  // Serialize with the existing single API writer. Never query a known stale index.
  return serialized(async () => {
    try {
      if (await SearchPendingArticle.count()) throw unavailable();

      await search.requireWritableIndex();

      if (await search.countDocuments() !== await Article.count()) throw unavailable();

      const { body } = await search.client.search({
        index: indexName, allow_partial_search_results: false, body: buildQuery(searchParameters)
      }, { requestTimeout: 8000, maxRetries: 0 });

      return shapeResponse(body, searchParameters);
    } catch {
      throw unavailable();
    }
  });
}

module.exports = { searchArticles, parseSearchQuery, buildQuery, shapeResponse, segments, SearchError };
