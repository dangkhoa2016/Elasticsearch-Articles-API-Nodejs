const express = require('express');
const cors = require('cors');
const helmet = require('helmet');
const compression = require('compression');
const routes = require('./routes');
const { createAuth, loadUsers } = require('./security/auth');

const { resourceLimits } = require('./services/projection-capacity');

function createApp(auth, origins = [], resources) {
  resources = resourceLimits(resources);
  const app = express();
  const allowed = new Set(origins);

  for (const origin of allowed) {
    const parsed = new URL(origin);

    if (parsed.origin !== origin || !['http:', 'https:'].includes(parsed.protocol)) {
      throw new Error('Invalid CORS origin.');
    }
  }

  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const start = process.hrtime.bigint();
    const method = ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'].includes(req.method) ? req.method : 'OTHER';
    res.once('finish', () => {
      console.info(JSON.stringify({ event: 'http_request', method, status: res.statusCode,
        durationMs: Math.round(Number(process.hrtime.bigint() - start) / 1e6) }));
    });
    next();
  });
  app.use(helmet());
  app.use(compression());
  app.get('/', (req, res) => res.status(200).send('Content Management API'));
  const api = express.Router();
  api.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    res.vary('Origin');
    const origin = req.get('origin');

    if (origin && !allowed.has(origin)) return res.status(403).json({ code: 'ORIGIN_FORBIDDEN', error: 'Origin not allowed.' });

    return next();
  });
  api.use(cors({
    origin: (origin, cb) => cb(null, Boolean(origin && allowed.has(origin))),
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization'],
    maxAge: 600
  }));
  if (resources) {
    let active = 0, count = 0, windowStart = performance.now();
    api.use((req, res, next) => {
      const now = performance.now();
      if (now - windowStart >= 60000) {
        windowStart = now;
        count = 0;
      }

      if (active >= resources.maximumActiveRequests || count >= resources.maximumRequestsPerMinute) {
        res.set('Retry-After', String(active >= resources.maximumActiveRequests ? 1 :
          Math.max(1, Math.ceil((60000 - now + windowStart) / 1000))));

        return res.status(429).json({ code: 'BUSINESS_BUSY', error: 'Too many requests. Try again later.' });
      }

      active++;
      count++;
      let released = false;
      const release = () => {
        if (!released) {
          released = true;
          active--;
        }
      };
      res.once('finish', release);
      res.once('close', release);

      return next();
    });
  }
  const json = express.json({ limit: '1mb', strict: true, inflate: false });
  const loginJson = express.json({ limit: '4kb', strict: true, inflate: false });
  const requireJson = parser => (req, res, next) => {
    if (!req.is('application/json')) return res.status(415).json({ code: 'UNSUPPORTED_MEDIA_TYPE', error: 'JSON request required.' });

    return parser(req, res, next);
  };
  api.post('/auth/login', requireJson(loginJson), auth.login);
  api.get('/auth/me', auth.authenticate, (req, res) => res.json({ user: req.identity }));
  api.post('/auth/logout', auth.authenticate, auth.logout);
  api.use(auth.authenticate, auth.authorize);
  api.use((req, res, next) => ['POST', 'PUT', 'PATCH'].includes(req.method) ? requireJson(json)(req, res, next) : next());
  api.use(routes);
  app.use('/api', api);
  app.use((req, res) => res.status(404).json({ code: 'NOT_FOUND', error: 'Route not found.' }));
  // Express identifies error middleware by its four-argument signature.
  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, next) => {
    if (res.headersSent) return res.destroy();

    if (err.code === 'SEARCH_SYNC_PENDING') {
      console.warn('Search synchronization pending after SQL commit.');

      return res.status(503).json({
        error: err.message, code: err.code, sqlCommitted: true, retryMutation: false,
        resource: err.resource, id: err.id, articleIds: err.articleIds
      });
    }

    if (err.code === 'INVALID_PARENT' || err.code === 'DUPLICATE_AUTHORSHIP' || err.code === 'NOT_FOUND' ||
        err.code === 'PROJECTION_CAPACITY_REACHED' || err.code === 'SEARCH_SYNC_UNAVAILABLE' ||
        err.code === 'CONTENT_RESOURCE_LIMIT' || err.code === 'BUSINESS_BUSY') {
      return res.status(err.status).json({ error: err.message, code: err.code, sqlCommitted: false });
    }

    if (err.type === 'entity.too.large') return res.status(413).json({ code: 'BODY_TOO_LARGE', error: 'Request body too large.' });

    if (err.type === 'entity.parse.failed' || err.status === 400 || err instanceof URIError) return res.status(400).json({ code: 'INVALID_REQUEST', error: 'Invalid request.' });

    if (err.status === 415) return res.status(415).json({ code: 'UNSUPPORTED_MEDIA_TYPE', error: 'Unsupported media type.' });

    console.error('API request failed.');

    return res.status(500).json({ code: 'INTERNAL_ERROR', error: 'Something wrong on our server.' });
  });

  return app;
}

module.exports = { createApp, createConfiguredApp: resources => {
  const users = loadUsers(process.env.AUTH_USERS_FILE);

  if (process.env.CONTENT_DEMO_READ_ONLY === '1' &&
      (!Array.isArray(users) || users.some(user => user?.role !== 'viewer'))) {
    throw new Error('Demo accounts must be viewers.');
  }

  return createApp(createAuth(users),
    (process.env.CORS_ALLOWED_ORIGINS || '').split(',').map(origin => origin.trim()).filter(Boolean), resources);
} };
