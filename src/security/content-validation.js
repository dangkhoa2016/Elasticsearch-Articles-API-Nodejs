const bad = res => res.status(400).json({ code: 'INVALID_REQUEST', error: 'Invalid content request.' });
const positive = n => Number.isSafeInteger(n) && n > 0;
const nonnegative = n => Number.isSafeInteger(n) && n >= 0;
const id = s => typeof s === 'string' && /^[1-9][0-9]*$/.test(s) && positive(Number(s));
const uint = s => typeof s === 'string' && /^(0|[1-9][0-9]*)$/.test(s) && nonnegative(Number(s));
const text = (v, limit) => typeof v === 'string' && v.length <= limit && !v.includes('\0');
const required = (v, limit) => text(v, limit) && v.trim().length > 0;
const nullable = check => v => v === null || check(v);
const ids = v => Array.isArray(v) && v.length <= 1000 && v.every(positive) && new Set(v).size === v.length;
const date = v => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) &&
  Number.isFinite(Date.parse(v)) && new Date(v).toISOString().slice(0, 10) === v;
const fields = {
  articles: {
    title: v => required(v, 255), content: nullable(v => text(v, 500000)),
    abstract: nullable(v => text(v, 100000)), shares: nullable(nonnegative),
    published_on: nullable(date), authors: ids, categories: ids
  },
  authors: { first_name: v => required(v, 255), last_name: nullable(v => text(v, 255)) },
  categories: { title: v => required(v, 255) },
  comments: {
    article_id: positive, user: v => required(v, 255), user_location: nullable(v => text(v, 255)),
    body: v => required(v, 100000), stars: nullable(nonnegative), pick: nullable(v => typeof v === 'boolean')
  },
  authorships: { article_id: positive, author_id: positive }
};
const needed = {
  articles: ['title'], authors: ['first_name'], categories: ['title'],
  comments: ['article_id', 'user', 'body'], authorships: ['article_id', 'author_id']
};
function validateId(req, res, next, value) {
  return id(value) ? next() : bad(res);
}
function validateResource(resource) {
  return (req, res, next) => {
    const allowedQuery = new Set();
    const read = req.method === 'GET' || req.method === 'HEAD';
    if (read) {
      const list = req.path === '/' || /\/(articles|comments)\/?$/.test(req.path);
      allowedQuery.add('loadRelation');
      if (list) {
        for (const key of ['skip', 'take', 'showTotal']) allowedQuery.add(key);
        if (resource === 'articles' || resource === 'categories' || /\/articles\/?$/.test(req.path)) allowedQuery.add('title');
        if (resource === 'authors' && req.path === '/') allowedQuery.add('name');
      }
    }
    for (const [key, value] of Object.entries(req.query)) {
      if (!allowedQuery.has(key) || typeof value !== 'string') return bad(res);
      if (key === 'skip' && (!uint(value) || Number(value) > 1000000)) return bad(res);
      if (key === 'take' && (!id(value) || Number(value) > 50)) return bad(res);
      if (['loadRelation', 'showTotal'].includes(key) && !['true','false','1','0','yes','no'].includes(value)) return bad(res);
      if (['title','name'].includes(key) && !text(value, 256)) return bad(res);
    }
    if (!['POST','PUT','PATCH'].includes(req.method)) return next();
    const body = req.body;
    if (!body || typeof body !== 'object' || Array.isArray(body)) return bad(res);
    for (const [key, value] of Object.entries(body)) {
      if (!Object.hasOwn(fields[resource], key) || !fields[resource][key](value)) return bad(res);
    }
    const requiredFields = req.method === 'POST' ? needed[resource] : Object.keys(fields[resource]);
    if (requiredFields.some(key => !Object.hasOwn(body,key))) return bad(res);
    return next();
  };
}
module.exports = { validateId, validateResource };
