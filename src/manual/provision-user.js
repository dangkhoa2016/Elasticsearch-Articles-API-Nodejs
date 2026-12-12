const fs = require('node:fs');
const path = require('node:path');
const { randomBytes, scryptSync } = require('node:crypto');
const { createAuth, loadUsers, hashOptions } = require('../security/auth');

let temporary;

try {
  const [username, role] = process.argv.slice(2);
  const file = process.env.AUTH_USERS_FILE;

  if (process.argv.length !== 4 || !file || !path.isAbsolute(file) ||
      !/^[a-zA-Z0-9_.-]{1,64}$/.test(username || '') ||
      !['viewer', 'editor', 'admin'].includes(role)) throw new Error('Invalid input');

  // Password is provided over stdin, never a command-line argument or stdout.
  const bytes = fs.readFileSync(0);
  const password = bytes.toString('utf8').replace(/\r?\n$/, '');

  if (Buffer.byteLength(password) < 12 || Buffer.byteLength(password) > 256) throw new Error('Invalid password length');

  const users = fs.existsSync(file) ? loadUsers(file) : [];

  if (!Array.isArray(users) || users.some(user => user.username === username)) throw new Error('Duplicate user');

  const salt = randomBytes(16);
  users.push({ username, role, salt: salt.toString('hex'),
    hash: scryptSync(password, salt, 64, hashOptions).toString('hex') });
  bytes.fill(0);
  createAuth(users);
  temporary = file + '.' + randomBytes(8).toString('hex') + '.tmp';
  fs.writeFileSync(temporary, JSON.stringify(users, null, 2) + '\n', { mode: 0o600, flag: 'wx' });
  fs.renameSync(temporary, file);
  temporary = undefined;
  console.log('User provisioned. Restart the API to load the updated configuration.');
} catch {
  if (temporary) { try { fs.unlinkSync(temporary); } catch { /* Best-effort cleanup of the owned temporary file. */ } }

  console.error('Provisioning failed. Verify the private file, unique username, role and password length.');
  process.exitCode = 1;
}
