'use strict';

// VibeLink — полноценная версия: HTTP-сервер + база данных SQLite (node:sqlite).
// Создатель: Егор Лебедев.
//
// Запуск локально:   node server.js [--port 3210] [--host 127.0.0.1] [--no-open]
// Запуск на хостинге: переменные окружения PORT (задаёт хостинг), VIBELINK_DB (путь к файлу БД,
//                    например /data/vibelink.db на постоянном диске), COOKIE_SECURE=1 (HTTPS),
//                    TRUST_PROXY=1 (за обратным прокси хостинга), HOST=0.0.0.0 при необходимости.

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { DatabaseSync } = require('node:sqlite');
const { exec } = require('node:child_process');

const ROOT = __dirname;
const PUBLIC_DIR = path.join(ROOT, 'public');
const DATA_DIR = path.join(ROOT, 'data');

const args = process.argv.slice(2);
function argValue(flag, fallback) {
  const i = args.indexOf(flag);
  return i >= 0 && args[i + 1] ? args[i + 1] : fallback;
}
const IS_PLATFORM = !!(process.env.PORT || process.env.RAILWAY_ENVIRONMENT || process.env.RENDER || process.env.FLY_APP_NAME || process.env.DYNO || process.env.K_SERVICE || process.env.WEBSITE_SITE_NAME || process.env.SPACE_ID || process.env.CLEVER_CLOUD_APP || process.env.HOSTINGER || process.env.VERCEL || process.env.NODE_ENV === 'production');
const NO_OPEN = args.includes('--no-open') || process.env.VIBELINK_NO_OPEN === '1' || IS_PLATFORM;
const BASE_PORT = parseInt(argValue('--port', process.env.PORT || '3210'), 10) || 3210;
const HOST = argValue('--host', process.env.HOST || (IS_PLATFORM ? '0.0.0.0' : '127.0.0.1'));
const DB_PATH = process.env.VIBELINK_DB || path.join(DATA_DIR, 'vibelink.db');
const TRUST_PROXY = process.env.TRUST_PROXY === '1' || process.env.TRUST_PROXY === 'true' || IS_PLATFORM;
const COOKIE_SECURE = process.env.COOKIE_SECURE === '1' || process.env.COOKIE_SECURE === 'true';
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const ONLINE_WINDOW_MS = 3 * 60 * 1000;
const COOKIE_NAME = 'vl_sid';

fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

/* ============================== база данных ============================== */

const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA journal_mode = WAL;');
db.exec('PRAGMA foreign_keys = ON;');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  email TEXT NOT NULL UNIQUE,
  pass_hash TEXT NOT NULL,
  pass_salt TEXT NOT NULL,
  avatar TEXT,
  city TEXT NOT NULL DEFAULT '',
  bio TEXT NOT NULL DEFAULT '',
  relationship TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  last_seen INTEGER NOT NULL,
  notifs_seen_at INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS friendships (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  requester_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  addressee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL,
  UNIQUE(requester_id, addressee_id)
);
CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL DEFAULT '',
  image TEXT,
  visibility TEXT NOT NULL DEFAULT 'public',
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS likes (
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  PRIMARY KEY (post_id, user_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  post_id INTEGER NOT NULL REFERENCES posts(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  to_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);
CREATE INDEX IF NOT EXISTS idx_posts_created ON posts(created_at DESC);
CREATE INDEX IF NOT EXISTS idx_comments_post ON comments(post_id, created_at);
CREATE INDEX IF NOT EXISTS idx_likes_post ON likes(post_id);
CREATE INDEX IF NOT EXISTS idx_messages_from ON messages(from_id, created_at);
CREATE INDEX IF NOT EXISTS idx_messages_to ON messages(to_id, read_at);
`);

// Миграция для баз, созданных до появления статуса отношений.
(function migrateRelationship() {
  const cols = db.prepare('PRAGMA table_info(users)').all().map(function (c) { return c.name; });
  if (cols.indexOf('relationship') < 0) db.exec("ALTER TABLE users ADD COLUMN relationship TEXT NOT NULL DEFAULT '';");
})();

/* ============================== утилиты ============================== */

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function now() {
  return Date.now();
}

function hashPassword(password, salt) {
  const s = salt || crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), s, 64).toString('hex');
  return { salt: s, hash };
}

function verifyPassword(password, salt, expectedHex) {
  const actual = crypto.scryptSync(String(password), salt, 64);
  let expected;
  try {
    expected = Buffer.from(expectedHex, 'hex');
  } catch (e) {
    return false;
  }
  if (expected.length !== actual.length) return false;
  return crypto.timingSafeEqual(actual, expected);
}

function parseCookies(header) {
  const out = {};
  if (!header) return out;
  header.split(';').forEach(function (part) {
    const i = part.indexOf('=');
    if (i < 0) return;
    const k = part.slice(0, i).trim();
    const v = part.slice(i + 1).trim();
    if (k) out[k] = decodeURIComponent(v);
  });
  return out;
}

function publicUser(row, opts) {
  opts = opts || {};
  const t = now();
  const u = {
    id: Number(row.id),
    name: row.name,
    avatar: row.avatar || null,
    city: row.city || '',
    relationship: row.relationship || '',
    online: t - Number(row.last_seen || 0) < ONLINE_WINDOW_MS,
    lastSeen: Number(row.last_seen || 0)
  };
  if (opts.self) {
    u.email = row.email;
    u.bio = row.bio || '';
  }
  if (opts.bio) u.bio = row.bio || '';
  if (row.created_at != null) u.createdAt = Number(row.created_at);
  return u;
}

function userById(id) {
  return db.prepare('SELECT * FROM users WHERE id = ?').get(Number(id));
}

function friendshipBetween(a, b) {
  return db.prepare(
    'SELECT * FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)'
  ).get(a, b, b, a);
}

function relationOf(meId, otherId) {
  if (meId === otherId) return 'self';
  const f = friendshipBetween(meId, otherId);
  if (!f) return 'none';
  if (f.status === 'accepted') return 'friends';
  return Number(f.requester_id) === meId ? 'outgoing' : 'incoming';
}

function friendIdsOf(userId) {
  const rows = db.prepare(
    "SELECT requester_id, addressee_id FROM friendships WHERE status = 'accepted' AND (requester_id = ? OR addressee_id = ?)"
  ).all(userId, userId);
  return rows.map(function (r) {
    return Number(r.requester_id) === userId ? Number(r.addressee_id) : Number(r.requester_id);
  });
}

function validateName(name) {
  const v = String(name == null ? '' : name).replace(/\s+/g, ' ').trim();
  if (v.length < 2) throw new HttpError(400, 'Имя должно быть не короче 2 символов.');
  if (v.length > 40) throw new HttpError(400, 'Имя слишком длинное — максимум 40 символов.');
  return v;
}

function validateText(value, field, min, max) {
  const v = String(value == null ? '' : value).replace(/\r\n/g, '\n').trim();
  if (v.length < min) throw new HttpError(400, min <= 1 ? 'Поле «' + field + '» не может быть пустым.' : 'Поле «' + field + '» слишком короткое.');
  if (v.length > max) throw new HttpError(400, 'Поле «' + field + '» слишком длинное — максимум ' + max + ' символов.');
  return v;
}

// Статус отношений: пусто — не указан; interested — «Интересуюсь»; not_interested — «Не интересуюсь»; taken — «Есть пара».
const RELATIONSHIP_VALUES = ['', 'interested', 'not_interested', 'taken'];
function validateRelationship(value) {
  const v = String(value == null ? '' : value).trim().toLowerCase();
  if (RELATIONSHIP_VALUES.indexOf(v) < 0) throw new HttpError(400, 'Неизвестный статус отношений. Допустимо: не указан, интересуюсь, не интересуюсь, есть пара.');
  return v;
}

const IMAGE_RE = /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
function validateImage(value, maxChars, label) {
  if (value == null || value === '') return null;
  if (typeof value === 'string' && /^https?:\/\/[^\s"'<>]{4,600}$/i.test(value)) return value;
  if (typeof value !== 'string' || !IMAGE_RE.test(value)) throw new HttpError(400, label + ': поддерживаются только JPEG, PNG или WebP (файл или ссылка http/https).');
  if (value.length > maxChars) throw new HttpError(400, label + ' слишком большое — выберите картинку поменьше.');
  return value;
}

/* ============================== посты, друзья, сообщения ============================== */

function serializePosts(rows, meId, friendSet) {
  const out = [];
  const likesStmt = db.prepare('SELECT l.user_id, u.name FROM likes l JOIN users u ON u.id = l.user_id WHERE l.post_id = ? ORDER BY l.created_at DESC');
  const commentsStmt = db.prepare('SELECT c.id, c.user_id, c.text, c.created_at, u.name, u.avatar FROM comments c JOIN users u ON u.id = c.user_id WHERE c.post_id = ? ORDER BY c.created_at ASC, c.id ASC');
  rows.forEach(function (p) {
    if (p.visibility === 'friends') {
      const uid = Number(p.user_id);
      if (uid !== meId && !(friendSet && friendSet.has(uid))) return;
    }
    const likes = likesStmt.all(p.id);
    const comments = commentsStmt.all(p.id);
    out.push({
      id: Number(p.id),
      author: { id: Number(p.user_id), name: p.name, avatar: p.avatar || null },
      text: p.text || '',
      image: p.image || null,
      visibility: p.visibility || 'public',
      createdAt: Number(p.created_at),
      likes: likes.length,
      likedByMe: likes.some(function (l) { return Number(l.user_id) === meId; }),
      likedBy: likes.slice(0, 3).map(function (l) { return l.name; }),
      comments: comments.map(function (c) {
        return {
          id: Number(c.id),
          user: { id: Number(c.user_id), name: c.name, avatar: c.avatar || null },
          text: c.text,
          createdAt: Number(c.created_at)
        };
      })
    });
  });
  return out;
}

function feedFor(meId, filterUserId) {
  const rows = db.prepare(
    'SELECT p.id, p.user_id, p.text, p.image, p.visibility, p.created_at, u.name, u.avatar FROM posts p JOIN users u ON u.id = p.user_id ORDER BY p.created_at DESC, p.id DESC LIMIT 300'
  ).all();
  let list = rows;
  if (filterUserId) list = rows.filter(function (p) { return Number(p.user_id) === Number(filterUserId); });
  const friends = new Set(friendIdsOf(meId));
  return serializePosts(list, meId, friends).slice(0, 100);
}

function postById(postId, meId) {
  const row = db.prepare(
    'SELECT p.id, p.user_id, p.text, p.image, p.visibility, p.created_at, u.name, u.avatar FROM posts p JOIN users u ON u.id = p.user_id WHERE p.id = ?'
  ).get(Number(postId));
  if (!row) return null;
  const friends = new Set(friendIdsOf(meId));
  const arr = serializePosts([row], meId, friends);
  return arr[0] || null;
}

function listFriends(meId) {
  const friends = [];
  const incoming = [];
  const outgoing = [];
  const rows = db.prepare(
    "SELECT f.*, u.id AS uid, u.name, u.avatar, u.city, u.relationship, u.last_seen FROM friendships f JOIN users u ON u.id = CASE WHEN f.requester_id = ? THEN f.addressee_id ELSE f.requester_id END WHERE f.requester_id = ? OR f.addressee_id = ? ORDER BY f.updated_at DESC"
  ).all(meId, meId, meId);
  rows.forEach(function (r) {
    const u = publicUser({ id: r.uid, name: r.name, avatar: r.avatar, city: r.city, relationship: r.relationship, last_seen: r.last_seen });
    if (r.status === 'accepted') friends.push(u);
    else if (Number(r.requester_id) === meId) outgoing.push(Object.assign(u, { requestedAt: Number(r.created_at) }));
    else incoming.push(Object.assign(u, { requestedAt: Number(r.created_at) }));
  });
  const related = new Set(rows.map(function (r) { return Number(r.uid); }));
  const all = db.prepare('SELECT id, name, avatar, city, relationship, last_seen FROM users WHERE id != ? ORDER BY created_at DESC').all(meId);
  const suggestions = all.filter(function (u) { return !related.has(Number(u.id)); }).map(function (u) { return publicUser(u); });
  return { friends: friends, incoming: incoming, outgoing: outgoing, suggestions: suggestions };
}

function threadWith(meId, otherId) {
  return db.prepare(
    'SELECT id, from_id, to_id, text, created_at, read_at FROM messages WHERE (from_id = ? AND to_id = ?) OR (from_id = ? AND to_id = ?) ORDER BY created_at ASC, id ASC LIMIT 300'
  ).all(meId, otherId, otherId, meId).map(function (m) {
    return {
      id: Number(m.id),
      from: Number(m.from_id),
      to: Number(m.to_id),
      text: m.text,
      createdAt: Number(m.created_at),
      mine: Number(m.from_id) === meId,
      read: m.read_at != null
    };
  });
}

function conversationsFor(meId) {
  const rows = db.prepare(
    'SELECT m.id, m.from_id, m.to_id, m.text, m.created_at, m.read_at FROM messages m WHERE m.from_id = ? OR m.to_id = ? ORDER BY m.created_at DESC, m.id DESC LIMIT 500'
  ).all(meId, meId);
  const map = new Map();
  const unreadStmt = db.prepare('SELECT COUNT(*) AS n FROM messages WHERE from_id = ? AND to_id = ? AND read_at IS NULL');
  rows.forEach(function (m) {
    const other = Number(m.from_id) === meId ? Number(m.to_id) : Number(m.from_id);
    if (!map.has(other)) {
      const u = userById(other);
      if (!u) return;
      map.set(other, {
        user: publicUser(u),
        relation: relationOf(meId, other),
        last: { text: m.text, createdAt: Number(m.created_at), mine: Number(m.from_id) === meId },
        unread: Number(unreadStmt.get(other, meId).n)
      });
    }
  });
  return Array.from(map.values());
}

function unreadMessagesCount(meId) {
  return Number(db.prepare('SELECT COUNT(*) AS n FROM messages WHERE to_id = ? AND read_at IS NULL').get(meId).n);
}

function notificationsFor(meId, seenAt) {
  const items = [];
  const reqs = db.prepare(
    "SELECT f.created_at, u.id, u.name, u.avatar, u.city, u.relationship, u.last_seen FROM friendships f JOIN users u ON u.id = f.requester_id WHERE f.addressee_id = ? AND f.status = 'pending' ORDER BY f.created_at DESC LIMIT 30"
  ).all(meId);
  reqs.forEach(function (r) {
    items.push({ type: 'friend_request', createdAt: Number(r.created_at), user: publicUser({ id: r.id, name: r.name, avatar: r.avatar, city: r.city, relationship: r.relationship, last_seen: r.last_seen }) });
  });
  const likes = db.prepare(
    'SELECT l.created_at, l.user_id, u.name, u.avatar, p.id AS post_id, p.text AS post_text FROM likes l JOIN posts p ON p.id = l.post_id JOIN users u ON u.id = l.user_id WHERE p.user_id = ? AND l.user_id != ? ORDER BY l.created_at DESC LIMIT 30'
  ).all(meId, meId);
  likes.forEach(function (r) {
    items.push({ type: 'like', createdAt: Number(r.created_at), user: { id: Number(r.user_id), name: r.name, avatar: r.avatar || null }, post: { id: Number(r.post_id), text: String(r.post_text || '').slice(0, 90) } });
  });
  const comments = db.prepare(
    'SELECT c.created_at, c.user_id, c.text, u.name, u.avatar, p.id AS post_id, p.text AS post_text FROM comments c JOIN posts p ON p.id = c.post_id JOIN users u ON u.id = c.user_id WHERE p.user_id = ? AND c.user_id != ? ORDER BY c.created_at DESC LIMIT 30'
  ).all(meId, meId);
  comments.forEach(function (r) {
    items.push({ type: 'comment', createdAt: Number(r.created_at), user: { id: Number(r.user_id), name: r.name, avatar: r.avatar || null }, text: r.text, post: { id: Number(r.post_id), text: String(r.post_text || '').slice(0, 90) } });
  });
  items.sort(function (a, b) { return b.createdAt - a.createdAt; });
  const fresh = items.filter(function (it) { return it.createdAt > seenAt || it.type === 'friend_request'; }).length;
  return { items: items.slice(0, 40), fresh: fresh };
}

/* ============================== HTTP ============================== */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon'
};

function send(res, status, body, headers) {
  const h = Object.assign({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' }, headers || {});
  res.writeHead(status, h);
  res.end(body);
}

function json(res, status, data, headers) {
  send(res, status, JSON.stringify(data), Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, headers || {}));
}

  function readJson(req) {
  return new Promise(function (resolve, reject) {
    const limit = 4 * 1024 * 1024;
    let size = 0;
    const chunks = [];
    req.on('data', function (c) {
      size += c.length;
      if (size > limit) { reject(new HttpError(413, 'Слишком большой запрос.')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', function () {
      if (!chunks.length) return resolve({});
      try {
        const v = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        resolve(v && typeof v === 'object' ? v : {});
      } catch (e) {
        reject(new HttpError(400, 'Некорректный JSON.'));
      }
    });
    req.on('error', function () { reject(new HttpError(400, 'Ошибка чтения запроса.')); });
  });
}

function sessionUser(req) {
  const cookies = parseCookies(req.headers.cookie);
  const token = cookies[COOKIE_NAME];
  if (!token) return null;
  const s = db.prepare('SELECT s.token, s.expires_at, u.* FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?').get(token);
  if (!s) return null;
  if (Number(s.expires_at) < now()) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  db.prepare('UPDATE users SET last_seen = ? WHERE id = ?').run(now(), s.id);
  return { user: s, token: token };
}

function startSession(userId) {
  const token = crypto.randomBytes(32).toString('hex');
  const t = now();
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(token, userId, t, t + SESSION_TTL_MS);
  return token;
}

function isSecureRequest(req) {
  if (COOKIE_SECURE) return true;
  const h = (req && req.headers) || {};
  if (TRUST_PROXY) {
    const xf = String(h['x-forwarded-proto'] || '').toLowerCase().split(',')[0].trim();
    if (xf === 'https') return true;
    if (String(h['x-forwarded-ssl'] || '').toLowerCase() === 'on') return true;
    if (String(h['cf-visitor'] || '').indexOf('"scheme":"https"') >= 0) return true;
  }
  return !!(req && req.socket && req.socket.encrypted);
}

// ---- IP клиента (для ограничения попыток входа); за прокси хостинга берём X-Forwarded-For ----
function clientIp(req) {
  let ra = String((req && req.socket && req.socket.remoteAddress) || 'unknown').replace(/^::ffff:/, '');
  if (ra === '::1') ra = '127.0.0.1';
  if (!TRUST_PROXY || !req || !req.headers) return ra;
  const xff = String(req.headers['x-forwarded-for'] || '');
  if (xff) {
    const parts = xff.split(',').map(function (s) { return s.trim().replace(/^::ffff:/, ''); }).filter(Boolean);
    if (parts.length) return parts[0];
  }
  return ra;
}

// Ограничение перебора пароля: 10 неудачных попыток на пару «IP + email» за 15 минут.
const LOGIN_WINDOW_MS = 15 * 60 * 1000;
const LOGIN_MAX_FAILS = 10;
const loginAttempts = new Map();
function loginBlocked(ip, email) {
  const key = ip + '|' + email;
  const e = loginAttempts.get(key);
  if (!e) return false;
  if (now() - e.first > LOGIN_WINDOW_MS) { loginAttempts.delete(key); return false; }
  return e.n >= LOGIN_MAX_FAILS;
}
function loginFailed(ip, email) {
  const key = ip + '|' + email;
  const e = loginAttempts.get(key);
  if (!e || now() - e.first > LOGIN_WINDOW_MS) loginAttempts.set(key, { first: now(), n: 1 });
  else e.n += 1;
  if (loginAttempts.size > 5000) {
    const cutoff = now() - LOGIN_WINDOW_MS;
    loginAttempts.forEach(function (v, k) { if (v.first < cutoff) loginAttempts.delete(k); });
  }
}
function loginSucceeded(ip, email) { loginAttempts.delete(ip + '|' + email); }
function sessionCookie(token, secure) {
  return COOKIE_NAME + '=' + token + '; HttpOnly; SameSite=Lax; Path=/; Max-Age=' + Math.floor(SESSION_TTL_MS / 1000) + (secure ? '; Secure' : '');
}
function clearCookie(secure) {
  return COOKIE_NAME + '=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' + (secure ? '; Secure' : '');
}

function requireAuth(req) {
  const s = sessionUser(req);
  if (!s) throw new HttpError(401, 'Нужно войти в аккаунт.');
  return s;
}

function serveStatic(req, res, pathname) {
  let rel = pathname === '/' ? '/index.html' : pathname;
  try { rel = decodeURIComponent(rel); } catch (e) { throw new HttpError(400, 'Некорректный путь.'); }
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR + path.sep) && file !== PUBLIC_DIR) throw new HttpError(404, 'Не найдено.');
  fs.stat(file, function (err, st) {
    if (err || !st.isFile()) {
      send(res, 404, 'Не найдено', { 'Content-Type': 'text/plain; charset=utf-8' });
      return;
    }
    const ext = path.extname(file).toLowerCase();
    const type = MIME[ext] || 'application/octet-stream';
    res.writeHead(200, { 'Content-Type': type, 'Cache-Control': ext === '.html' ? 'no-store' : 'no-cache', 'X-Content-Type-Options': 'nosniff' });
    if (req.method === 'HEAD') { res.end(); return; }
    fs.createReadStream(file).pipe(res);
  });
}

async function handleApi(req, res, url) {
  const method = req.method || 'GET';
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const route = parts.slice(1);
  const key = method + ' /' + route.join('/');

  // ---- auth ----
  if (method === 'POST' && key === 'POST /register') {
    const body = await readJson(req);
    const name = validateName(body.name);
    const email = String(body.email || '').trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) throw new HttpError(400, 'Введите корректный email.');
    const password = String(body.password || '');
    if (password.length < 6) throw new HttpError(400, 'Пароль должен быть не короче 6 символов.');
    if (password.length > 100) throw new HttpError(400, 'Слишком длинный пароль.');
    if (db.prepare('SELECT id FROM users WHERE email = ?').get(email)) throw new HttpError(409, 'Этот email уже зарегистрирован. Войдите или укажите другой.');
    const pw = hashPassword(password);
    const t = now();
    const info = db.prepare('INSERT INTO users (name, email, pass_hash, pass_salt, city, bio, created_at, last_seen) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(name, email, pw.hash, pw.salt, '', '', t, t);
    const id = Number(info.lastInsertRowid);
    const token = startSession(id);
    const row = userById(id);
    json(res, 201, { user: publicUser(row, { self: true }) }, { 'Set-Cookie': sessionCookie(token, isSecureRequest(req)) });
    return;
  }
  if (method === 'POST' && key === 'POST /login') {
    const body = await readJson(req);
    const email = String(body.email || '').trim().toLowerCase();
    const password = String(body.password || '');
    const ip = clientIp(req);
    if (loginBlocked(ip, email)) throw new HttpError(429, 'Слишком много попыток входа. Попробуйте снова через 15 минут.');
    const row = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
    if (!row || !verifyPassword(password, row.pass_salt, row.pass_hash)) {
      loginFailed(ip, email);
      throw new HttpError(401, 'Неверный email или пароль.');
    }
    loginSucceeded(ip, email);
    const token = startSession(Number(row.id));
    json(res, 200, { user: publicUser(userById(row.id), { self: true }) }, { 'Set-Cookie': sessionCookie(token, isSecureRequest(req)) });
    return;
  }
  if (method === 'GET' && key === 'GET /health') {
    json(res, 200, { ok: true, app: 'VibeLink', creator: 'Егор Лебедев' });
    return;
  }
  if (method === 'POST' && key === 'POST /logout') {
    const cookies = parseCookies(req.headers.cookie);
    if (cookies[COOKIE_NAME]) db.prepare('DELETE FROM sessions WHERE token = ?').run(cookies[COOKIE_NAME]);
    json(res, 200, { ok: true }, { 'Set-Cookie': clearCookie(isSecureRequest(req)) });
    return;
  }
  if (method === 'GET' && key === 'GET /me') {
    const s = sessionUser(req);
    if (!s) { json(res, 200, { user: null }); return; }
    json(res, 200, { user: publicUser(s.user, { self: true }) });
    return;
  }

  // ---- всё ниже требует входа ----
  const auth = requireAuth(req);
  const me = auth.user;
  const meId = Number(me.id);

  if (method === 'PATCH' && key === 'PATCH /me') {
    const body = await readJson(req);
    let name = me.name, city = me.city || '', bio = me.bio || '', avatar = me.avatar || null, relationship = me.relationship || '';
    if ('name' in body) name = validateName(body.name);
    if ('relationship' in body) relationship = validateRelationship(body.relationship);
    if ('city' in body) {
      city = String(body.city || '').replace(/\s+/g, ' ').trim();
      if (city.length > 60) throw new HttpError(400, 'Город — максимум 60 символов.');
    }
    if ('bio' in body) {
      bio = String(body.bio || '').trim();
      if (bio.length > 300) throw new HttpError(400, 'О себе — максимум 300 символов.');
    }
    if ('avatar' in body) avatar = validateImage(body.avatar, 400000, 'Аватар');
    db.prepare('UPDATE users SET name = ?, city = ?, bio = ?, avatar = ?, relationship = ? WHERE id = ?').run(name, city, bio, avatar, relationship, meId);
    json(res, 200, { user: publicUser(userById(meId), { self: true }) });
    return;
  }

  if (method === 'GET' && key === 'GET /users') {
    const q = String(url.searchParams.get('q') || '').trim().toLowerCase();
    const rows = db.prepare('SELECT id, name, avatar, city, relationship, last_seen FROM users WHERE id != ? ORDER BY name COLLATE NOCASE ASC').all(meId);
    const list = rows.filter(function (u) {
      if (!q) return true;
      return (u.name + ' ' + (u.city || '')).toLowerCase().indexOf(q) >= 0;
    }).map(function (u) {
      const pu = publicUser(u);
      pu.relation = relationOf(meId, Number(u.id));
      return pu;
    });
    json(res, 200, { users: list, total: rows.length });
    return;
  }

  if (method === 'GET' && key === 'GET /friends') {
    json(res, 200, listFriends(meId));
    return;
  }

  if (method === 'POST' && key === 'POST /friends/request') {
    const body = await readJson(req);
    const targetId = Number(body.userId);
    const target = userById(targetId);
    if (!target || targetId === meId) throw new HttpError(400, 'Пользователь не найден.');
    const rel = relationOf(meId, targetId);
    const t = now();
    if (rel === 'friends') throw new HttpError(409, 'Вы уже друзья.');
    if (rel === 'outgoing') throw new HttpError(409, 'Заявка уже отправлена.');
    if (rel === 'incoming') {
      db.prepare("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE requester_id = ? AND addressee_id = ?").run(t, targetId, meId);
      json(res, 200, { relation: 'friends' });
      return;
    }
    db.prepare("INSERT INTO friendships (requester_id, addressee_id, status, created_at, updated_at) VALUES (?, ?, 'pending', ?, ?)").run(meId, targetId, t, t);
    json(res, 200, { relation: 'outgoing' });
    return;
  }

  if (method === 'POST' && key === 'POST /friends/respond') {
    const body = await readJson(req);
    const fromId = Number(body.userId);
    const action = body.action === 'accept' ? 'accept' : (body.action === 'decline' ? 'decline' : '');
    if (!action) throw new HttpError(400, 'Неизвестное действие.');
    const f = db.prepare("SELECT * FROM friendships WHERE requester_id = ? AND addressee_id = ? AND status = 'pending'").get(fromId, meId);
    if (!f) throw new HttpError(404, 'Заявка не найдена.');
    if (action === 'accept') {
      db.prepare("UPDATE friendships SET status = 'accepted', updated_at = ? WHERE id = ?").run(now(), f.id);
      json(res, 200, { relation: 'friends' });
    } else {
      db.prepare('DELETE FROM friendships WHERE id = ?').run(f.id);
      json(res, 200, { relation: 'none' });
    }
    return;
  }

  if (method === 'POST' && key === 'POST /friends/remove') {
    const body = await readJson(req);
    const otherId = Number(body.userId);
    db.prepare('DELETE FROM friendships WHERE (requester_id = ? AND addressee_id = ?) OR (requester_id = ? AND addressee_id = ?)').run(meId, otherId, otherId, meId);
    json(res, 200, { relation: 'none' });
    return;
  }

  if (method === 'GET' && key === 'GET /feed') {
    const filter = url.searchParams.get('user');
    const posts = feedFor(meId, filter ? Number(filter) : null);
    json(res, 200, { posts: posts });
    return;
  }

  if (method === 'POST' && key === 'POST /posts') {
    const body = await readJson(req);
    const text = String(body.text == null ? '' : body.text).replace(/\r\n/g, '\n').trim();
    const image = validateImage(body.image, 1200000, 'Фото');
    const visibility = body.visibility === 'friends' ? 'friends' : 'public';
    if (!text && !image) throw new HttpError(400, 'Добавьте текст или фото — пустую запись опубликовать нельзя.');
    if (text.length > 2000) throw new HttpError(400, 'Текст записи слишком длинный — максимум 2000 символов.');
    const t = now();
    const info = db.prepare('INSERT INTO posts (user_id, text, image, visibility, created_at) VALUES (?, ?, ?, ?, ?)').run(meId, text, image, visibility, t);
    const post = postById(Number(info.lastInsertRowid), meId);
    json(res, 201, { post: post });
    return;
  }

  if (route[0] === 'posts' && route.length === 2 && method === 'DELETE') {
    const postId = Number(route[1]);
    const p = db.prepare('SELECT id, user_id FROM posts WHERE id = ?').get(postId);
    if (!p) throw new HttpError(404, 'Запись не найдена.');
    if (Number(p.user_id) !== meId) throw new HttpError(403, 'Можно удалять только свои записи.');
    db.prepare('DELETE FROM posts WHERE id = ?').run(postId);
    json(res, 200, { ok: true });
    return;
  }

  if (route[0] === 'posts' && route.length === 3 && route[2] === 'like' && method === 'POST') {
    const postId = Number(route[1]);
    const p = db.prepare('SELECT id, visibility, user_id FROM posts WHERE id = ?').get(postId);
    if (!p) throw new HttpError(404, 'Запись не найдена.');
    const existing = db.prepare('SELECT 1 AS x FROM likes WHERE post_id = ? AND user_id = ?').get(postId, meId);
    if (existing) {
      db.prepare('DELETE FROM likes WHERE post_id = ? AND user_id = ?').run(postId, meId);
    } else {
      db.prepare('INSERT INTO likes (post_id, user_id, created_at) VALUES (?, ?, ?)').run(postId, meId, now());
    }
    const post = postById(postId, meId);
    json(res, 200, { post: post });
    return;
  }

  if (route[0] === 'posts' && route.length === 3 && route[2] === 'comments' && method === 'POST') {
    const postId = Number(route[1]);
    const p = db.prepare('SELECT id, user_id, visibility FROM posts WHERE id = ?').get(postId);
    if (!p) throw new HttpError(404, 'Запись не найдена.');
    const body = await readJson(req);
    const text = validateText(body.text, 'Комментарий', 1, 500);
    db.prepare('INSERT INTO comments (post_id, user_id, text, created_at) VALUES (?, ?, ?, ?)').run(postId, meId, text, now());
    const post = postById(postId, meId);
    json(res, 201, { post: post });
    return;
  }

  if (method === 'GET' && key === 'GET /messages') {
    json(res, 200, { conversations: conversationsFor(meId), unread: unreadMessagesCount(meId) });
    return;
  }

  if (route[0] === 'messages' && route.length === 2 && method === 'GET') {
    const otherId = Number(route[1]);
    const other = userById(otherId);
    if (!other) throw new HttpError(404, 'Пользователь не найден.');
    db.prepare('UPDATE messages SET read_at = ? WHERE from_id = ? AND to_id = ? AND read_at IS NULL').run(now(), otherId, meId);
    json(res, 200, { user: publicUser(other), relation: relationOf(meId, otherId), messages: threadWith(meId, otherId) });
    return;
  }

  if (method === 'POST' && key === 'POST /messages') {
    const body = await readJson(req);
    const toId = Number(body.to);
    const target = userById(toId);
    if (!target || toId === meId) throw new HttpError(400, 'Получатель не найден.');
    const text = validateText(body.text, 'Сообщение', 1, 1000);
    const t = now();
    const info = db.prepare('INSERT INTO messages (from_id, to_id, text, created_at) VALUES (?, ?, ?, ?)').run(meId, toId, text, t);
    json(res, 201, { message: { id: Number(info.lastInsertRowid), from: meId, to: toId, text: text, createdAt: t, mine: true, read: false } });
    return;
  }

  if (method === 'GET' && key === 'GET /notifications') {
    const full = notificationsFor(meId, Number(me.notifs_seen_at || 0));
    json(res, 200, { items: full.items, fresh: full.fresh, unreadMessages: unreadMessagesCount(meId), incomingRequests: full.items.filter(function (i) { return i.type === 'friend_request'; }).length });
    return;
  }

  if (method === 'POST' && key === 'POST /notifications/seen') {
    db.prepare('UPDATE users SET notifs_seen_at = ? WHERE id = ?').run(now(), meId);
    json(res, 200, { ok: true });
    return;
  }

  if (method === 'GET' && key === 'GET /summary') {
    const full = notificationsFor(meId, Number(me.notifs_seen_at || 0));
    json(res, 200, {
      unreadMessages: unreadMessagesCount(meId),
      incomingRequests: full.items.filter(function (i) { return i.type === 'friend_request'; }).length,
      freshNotifications: full.fresh
    });
    return;
  }

  if (route[0] === 'users' && route.length === 2 && method === 'GET') {
    const id = Number(route[1]);
    const row = userById(id);
    if (!row) throw new HttpError(404, 'Пользователь не найден.');
    const fids = friendIdsOf(id);
    const friends = fids.slice(0, 6).map(function (fid) { const u = userById(fid); return u ? publicUser(u) : null; }).filter(Boolean);
    const postsCount = Number(db.prepare('SELECT COUNT(*) AS n FROM posts WHERE user_id = ?').get(id).n);
    json(res, 200, {
      user: publicUser(row, { bio: true, self: id === meId }),
      relation: relationOf(meId, id),
      friendsCount: fids.length,
      friends: friends,
      postsCount: postsCount,
      isSelf: id === meId
    });
    return;
  }

  throw new HttpError(404, 'Неизвестный метод API.');
}

const server = http.createServer(function (req, res) {
  let url;
  try {
    url = new URL(req.url, 'http://' + (req.headers.host || HOST));
  } catch (e) {
    send(res, 400, 'Некорректный запрос', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch(function (err) {
      if (res.headersSent) { try { res.end(); } catch (e) {} return; }
      const status = err instanceof HttpError ? err.status : 500;
      const message = err instanceof HttpError ? err.message : 'Внутренняя ошибка сервера.';
      if (status >= 500) console.error('[api]', req.method, url.pathname, err);
      json(res, status, { error: message });
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    send(res, 405, 'Метод не поддерживается', { 'Content-Type': 'text/plain; charset=utf-8' });
    return;
  }
  try {
    serveStatic(req, res, url.pathname);
  } catch (err) {
    const status = err instanceof HttpError ? err.status : 500;
    send(res, status, err.message || 'Ошибка', { 'Content-Type': 'text/plain; charset=utf-8' });
  }
});

function listen(port, attemptsLeft) {
  server.once('error', function (err) {
    if (err && err.code === 'EADDRINUSE' && attemptsLeft > 0) {
      listen(port + 1, attemptsLeft - 1);
    } else {
      console.error('Не удалось запустить сервер:', err.message);
      process.exit(1);
    }
  });
  server.listen(port, HOST, function () {
    const shownHost = HOST === '0.0.0.0' ? '127.0.0.1' : HOST;
    const url = 'http://' + shownHost + ':' + port;
    console.log('VibeLink запущен: ' + url + ' (слушает ' + HOST + ':' + port + ')');
    if (HOST === '0.0.0.0') console.log('Доступен по сети: http://<ваш-IP>:' + port);
    console.log('База данных: ' + DB_PATH);
    console.log('Создатель: Егор Лебедев. Остановить сервер — Ctrl+C.');
    if (!NO_OPEN) {
      try {
        if (process.platform === 'win32') exec('cmd /c start "" "' + url + '"');
        else if (process.platform === 'darwin') exec('open "' + url + '"');
        else exec('xdg-open "' + url + '"');
      } catch (e) {}
    }
  });
}

listen(BASE_PORT, IS_PLATFORM ? 0 : 20);

// сообщения о падении в лог хостинга
process.on('uncaughtException', function (err) {
  console.error('[fatal]', err && err.stack ? err.stack : err);
  if (IS_PLATFORM) process.exit(1);
});
process.on('unhandledRejection', function (err) {
  console.error('[rejection]', err && err.stack ? err.stack : err);
});

function shutdown() {
  try { db.exec('PRAGMA wal_checkpoint(TRUNCATE);'); } catch (e) {}
  try { db.close(); } catch (e) {}
  try { server.close(); } catch (e) {}
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
process.on('SIGBREAK', shutdown);
process.on('SIGHUP', shutdown);
