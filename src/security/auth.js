const { readFileSync, statSync } = require('node:fs');
const { randomBytes, scrypt, timingSafeEqual, createHash } = require('node:crypto');
const { promisify } = require('node:util');
const derive = promisify(scrypt);
const roles = new Set(['viewer', 'editor', 'admin']);
const usernamePattern = /^[a-zA-Z0-9_.-]{1,64}$/;
const hashOptions = { N: 32768, r: 8, p: 3, maxmem: 64 * 1024 * 1024 };
const digest = value => createHash('sha256').update(value).digest('hex');
const respond = (res, status, code, error) => res.status(status).json({ code, error });

function loadUsers(path) {
  if (!path) throw new Error('AUTH_USERS_FILE is required.');

  const stat = statSync(path);

  if (!stat.isFile() || (stat.mode & 0o077) || stat.size > 65536) {
    throw new Error('Invalid authentication configuration file permissions or size.');
  }

  let users;

  try { users = JSON.parse(readFileSync(path, 'utf8')); }
  catch { throw new Error('Invalid authentication configuration.'); }

  return users;
}

function createAuth(users, { now = Date.now, ttl = 60 * 60 * 1000 } = {}) {
  if (!Array.isArray(users) || users.length < 1 || users.length > 100) throw new Error('Invalid authentication users.');

  const accounts = new Map();

  for (const user of users) {
    if (!user || Object.keys(user).length !== 4 || typeof user.username !== 'string' || !usernamePattern.test(user.username) ||
        !roles.has(user.role) || typeof user.salt !== 'string' || !/^[0-9a-f]{32}$/.test(user.salt) ||
        typeof user.hash !== 'string' || !/^[0-9a-f]{128}$/.test(user.hash) || accounts.has(user.username)) {
      throw new Error('Invalid authentication users.');
    }

    accounts.set(user.username, { username: user.username, role: user.role, salt: Buffer.from(user.salt, 'hex'), hash: Buffer.from(user.hash, 'hex') });
  }

  const dummy = { salt: randomBytes(16), hash: randomBytes(64) };
  const sessions = new Map();
  let attempts = [], active = 0;
  const prune = time => {
    for (const [key, session] of sessions) if (session.expiresAt <= time) sessions.delete(key);
  };

  async function login(req, res) {
    const { username, password } = req.body || {};

    if (!req.body || Object.keys(req.body).length !== 2 || typeof username !== 'string' ||
        !usernamePattern.test(username) || typeof password !== 'string' ||
        Buffer.byteLength(password) < 1 || Buffer.byteLength(password) > 256) {
      return respond(res, 400, 'INVALID_LOGIN', 'Invalid login request.');
    }

    const time = now();
    attempts = attempts.filter(attemptTimestamp => attemptTimestamp > time - 60000);

    if (attempts.length >= 30 || active >= 2) {
      res.set('Retry-After', '60');

      return respond(res, 429, 'LOGIN_LIMIT', 'Try again later.');
    }

    attempts.push(time);
    active++;
    let account, matches;

    try {
      account = accounts.get(username);
      const target = account || dummy;
      const derived = await derive(password, target.salt, 64, hashOptions);
      matches = timingSafeEqual(derived, target.hash);
    } finally { active--; }

    if (!account || !matches) return respond(res, 401, 'INVALID_CREDENTIALS', 'Invalid username or password.');

    prune(now());

    if (sessions.size >= 1024) return respond(res, 503, 'SESSION_LIMIT', 'Try again later.');

    const token = randomBytes(32).toString('base64url');
    const expiresAt = now() + ttl;
    const identity = { username: account.username, role: account.role };
    sessions.set(digest(token), { identity, expiresAt });

    return res.json({ token, expiresAt, user: identity });
  }

  function authenticate(req, res, next) {
    const match = /^Bearer ([A-Za-z0-9_-]{43})$/i.exec(req.get('authorization') || '');
    prune(now());
    const key = match && digest(match[1]);
    const session = key && sessions.get(key);

    if (!session) {
      res.set('WWW-Authenticate', 'Bearer');

      return respond(res, 401, 'AUTH_REQUIRED', 'Authentication required.');
    }

    req.identity = session.identity;
    req.sessionKey = key;

    return next();
  }

  function authorize(req, res, next) {
    const role = req.identity.role;
    const allowed = ['GET', 'HEAD'].includes(req.method) ||
      (['POST', 'PUT', 'PATCH'].includes(req.method) && ['editor', 'admin'].includes(role)) ||
      (req.method === 'DELETE' && role === 'admin');

    if (!allowed) return respond(res, 403, 'FORBIDDEN', 'Permission denied.');

    return next();
  }

  function logout(req, res) {
    sessions.delete(req.sessionKey);

    return res.status(204).end();
  }

  return { login, authenticate, authorize, logout };
}

module.exports = { createAuth, loadUsers, hashOptions };
