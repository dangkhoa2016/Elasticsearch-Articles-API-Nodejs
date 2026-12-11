const path = require('node:path');
const { statSync } = require('node:fs');
const configured = process.env.SQLITE_DATABASE_PATH;

if (process.env.NODE_ENV === 'production' && !configured) {
  throw new Error('Explicit SQLITE_DATABASE_PATH required in production.');
}

if (configured && (!path.isAbsolute(configured) || !statSync(configured).isFile())) {
  throw new Error('Invalid SQLite database path.');
}

module.exports = {
  dialect: 'sqlite',
  storage: configured || path.join(__dirname, '../database/development.sqlite3'),
  logging: false,
  ...(process.env.CONTENT_DEMO_READ_ONLY === '1' ? { dialectOptions: { mode: require('sqlite3').OPEN_READONLY } } : {})
};
