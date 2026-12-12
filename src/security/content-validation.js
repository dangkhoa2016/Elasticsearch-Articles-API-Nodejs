const bad = res => res.status(400).json({ code: 'INVALID_REQUEST', error: 'Invalid content request.' });
const positive = number => Number.isSafeInteger(number) && number > 0;
const nonnegative = number => Number.isSafeInteger(number) && number >= 0;
const id = input => typeof input === 'string' && /^[1-9][0-9]*$/.test(input) && positive(Number(input));
const unsignedInteger = input => typeof input === 'string' && /^(0|[1-9][0-9]*)$/.test(input) && nonnegative(Number(input));
const text = (value, limit) => typeof value === 'string' && value.length <= limit && !value.includes('\0');
const required = (value, limit) => text(value, limit) && value.trim().length > 0;
const nullable = validator => value => value === null || validator(value);
const ids = value => Array.isArray(value) && value.length <= 1000 && value.every(positive) && new Set(value).size === value.length;
const date = value => typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) &&
  Number.isFinite(Date.parse(value)) && new Date(value).toISOString().slice(0, 10) === value;
const fields = {
  articles: {
    title: value => required(value, 255), content: nullable(value => text(value, 500000)),
    abstract: nullable(value => text(value, 100000)), shares: nullable(nonnegative),
    published_on: nullable(date), authors: ids, categories: ids
  },
  authors: { first_name: value => required(value, 255), last_name: nullable(value => text(value, 255)) },
  categories: { title: value => required(value, 255) },
  comments: {
    article_id: positive, user: value => required(value, 255), user_location: nullable(value => text(value, 255)),
    body: value => required(value, 100000), stars: nullable(nonnegative), pick: nullable(value => typeof value === 'boolean')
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

      if (key === 'skip' && (!unsignedInteger(value) || Number(value) > 1000000)) return bad(res);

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
