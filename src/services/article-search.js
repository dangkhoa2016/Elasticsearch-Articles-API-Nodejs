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
  const d = new Date(value + 'T00:00:00Z');
  if (!Number.isFinite(d.getTime()) || d.toISOString().slice(0, 10) !== value) throw invalid(field);
  return value;
}
function parseSearchQuery(input) {
  for (const [key, value] of Object.entries(input)) {
    if (!keys.includes(key)) throw invalid('unknown');
    if (typeof value !== 'string' || /[\u0000-\u001f\u007f]/.test(value)) throw invalid(key);
  }
  const q = (input.q ?? '').trim();
  if (q.length > 200) throw invalid('q');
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
  return { q, scope, sort, ...labels, from, to, minShares, size, page };
}
function highlight(fields) {
  return { encoder: 'html', pre_tags: ['<mark>'], post_tags: ['</mark>'], fields: Object.fromEntries(fields.map(field => [field, { fragment_size: 150, number_of_fragments: 2 }])) };
}
function buildQuery(p) {
  const filters = [];
  if (p.category !== undefined) filters.push({ term: { categories: p.category } });
  if (p.author !== undefined) filters.push({ term: { 'authors.full_name.raw': p.author } });
  if (p.minShares !== undefined) filters.push({ range: { shares: { gte: p.minShares } } });
  if (p.from || p.to) filters.push({ range: { published_on: {
    ...(p.from ? { gte: p.from + 'T00:00:00.000Z' } : {}),
    ...(p.to ? { lte: p.to + 'T23:59:59.999Z' } : {})
  } } });
  const should = [];
  const rootFields = p.scope === 'all' ? ['title', 'abstract', 'content'] : p.scope === 'comments' ? [] : [p.scope];
  if (p.q && rootFields.length) should.push({ multi_match: { query: p.q, fields: p.scope === 'all' ? ['title^3', 'abstract^2', 'content'] : rootFields } });
  if (p.q && ['all', 'comments'].includes(p.scope)) should.push({ nested: {
    path: 'comments', score_mode: 'max', query: { match: { 'comments.body': p.q } },
    inner_hits: { name: 'matching_comments', size: 2, _source: false, highlight: highlight(['comments.body']) }
  } });
  const order = {
    relevance: [{ _score: 'desc' }, { id: 'asc' }],
    newest: [{ published_on: { order: 'desc', missing: '_last' } }, { id: 'desc' }],
    oldest: [{ published_on: { order: 'asc', missing: '_last' } }, { id: 'asc' }],
    shares: [{ shares: { order: 'desc', missing: '_last' } }, { id: 'asc' }]
  };
  return {
    from: (p.page - 1) * p.size, size: p.size, timeout: '5s', track_total_hits: true,
    _source: ['id', 'title', 'published_on', 'shares'], sort: order[p.sort],
    query: { bool: { filter: filters, ...(should.length ? { should, minimum_should_match: 1 } : { must: [{ match_all: {} }] }) } },
    ...(p.q && rootFields.length ? { highlight: highlight(rootFields) } : {})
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
function shapeResponse(body, p) {
  if (body?.timed_out !== false || body._shards?.failed !== 0 || !Number.isSafeInteger(body.took) || body.took < 0 ||
    body.hits?.total?.relation !== 'eq' || !Number.isSafeInteger(body.hits.total.value) || body.hits.total.value < 0 ||
    !Array.isArray(body.hits.hits) || body.hits.hits.length > p.size) throw unavailable();
  const total = body.hits.total.value;
  const expected = Math.max(0, Math.min(p.size, total - (p.page - 1) * p.size));
  if (body.hits.hits.length !== expected) throw unavailable();
  const ids = new Set();
  const data = body.hits.hits.map(hit => {
    const source = hit._source;
    if (!Number.isSafeInteger(source?.id) || source.id < 1 || String(source.id) !== String(hit._id) || ids.has(source.id) ||
      !(source.title == null || typeof source.title === 'string') ||
      !(source.published_on == null || typeof source.published_on === 'string') ||
      !(source.shares == null || Number.isSafeInteger(source.shares)) ||
      (p.sort === 'relevance' && !Number.isFinite(hit._score))) throw unavailable();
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
      shares: source.shares ?? null, score: p.sort === 'relevance' ? hit._score : null, highlights };
  });
  return { data, total, page: p.page, size: p.size, took: body.took };
}
async function searchArticles(input) {
  const p = parseSearchQuery(input);
  // Serialize with the existing single API writer. Never query a known stale index.
  return serialized(async () => {
    try {
      if (await SearchPendingArticle.count()) throw unavailable();
      await search.requireWritableIndex();
      if (await search.countDocuments() !== await Article.count()) throw unavailable();
      const { body } = await search.client.search({
        index: indexName, allow_partial_search_results: false, body: buildQuery(p)
      }, { requestTimeout: 8000, maxRetries: 0 });
      return shapeResponse(body, p);
    } catch (_) {
      throw unavailable();
    }
  });
}
module.exports = { searchArticles, parseSearchQuery, buildQuery, shapeResponse, segments, SearchError };
