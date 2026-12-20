'use strict';

// Автотест API VibeLink: поднимает сервер на отдельной временной БД и гоняет полный сценарий.
// Запуск: node test-api.js  (или npm test)

const { spawn } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const http = require('node:http');

const ROOT = __dirname;
const DB = path.join(os.tmpdir(), 'vibelink-test-' + process.pid + '-' + Date.now() + '.db');
const PORT = 3450;
const BASE = 'http://127.0.0.1:' + PORT;

function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

function req(method, url, body, cookie, extraHeaders) {
  return new Promise(function (resolve, reject) {
    const data = body !== undefined ? Buffer.from(JSON.stringify(body), 'utf8') : null;
    const headers = Object.assign({ Accept: 'application/json' }, data ? { 'Content-Type': 'application/json', 'Content-Length': data.length } : {}, cookie ? { Cookie: cookie } : {}, extraHeaders || {});
    const r = http.request(BASE + url, { method: method, headers: headers }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        let json = null;
        try { json = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) {}
        resolve({ status: res.statusCode, json: json, headers: res.headers });
      });
    });
    r.on('error', reject);
    if (data) r.write(data);
    r.end();
  });
}

function cookieOf(res) {
  const sc = res.headers['set-cookie'];
  if (!sc || !sc.length) return '';
  return sc[0].split(';')[0];
}

let passed = 0, failed = 0;
function check(name, cond, extra) {
  if (cond) { passed++; return; }
  failed++;
  console.log('  FAIL: ' + name + (extra !== undefined ? ' — ' + JSON.stringify(extra) : ''));
}

async function main() {
  // тест работает на отдельной временной БД и не трогает data/vibelink.db
  const child = spawn(process.execPath, [path.join(ROOT, 'server.js'), '--port', String(PORT), '--no-open'], { stdio: ['ignore', 'pipe', 'pipe'], env: Object.assign({}, process.env, { VIBELINK_DB: DB, PORT: '', HOST: '', TRUST_PROXY: '1', COOKIE_SECURE: '' }) });
  let out = '';
  child.stdout.on('data', function (d) { out += d; });
  child.stderr.on('data', function (d) { out += d; });
  for (let i = 0; i < 60 && !out.includes('VibeLink запущен'); i++) await sleep(100);
  if (!out.includes('VibeLink запущен')) { console.log('server did not start:', out); child.kill(); process.exit(1); }

  try {
    // --- статика
    const home = await new Promise(function (res) { http.get(BASE + '/', function (r) { let s = ''; r.on('data', function (c) { s += c; }); r.on('end', function () { res({ status: r.statusCode, body: s, headers: r.headers }); }); }); });
    check('index.html served', home.status === 200 && home.body.includes('VibeLink'), home.status);
    check('html has no-store cache header', /no-store/.test(home.headers['cache-control'] || ''), home.headers['cache-control']);
    const head = await new Promise(function (res) { const rq = http.request(BASE + '/', { method: 'HEAD' }, function (r) { res({ status: r.statusCode }); r.resume(); }); rq.end(); });
    check('HEAD / works', head.status === 200, head.status);
    const css = await new Promise(function (res) { http.get(BASE + '/styles.css', function (r) { res({ status: r.statusCode, type: r.headers['content-type'] }); r.resume(); }); });
    check('styles.css served', css.status === 200 && /text\/css/.test(css.type || ''), css);
    const trav = await new Promise(function (res) { http.get(BASE + '/..%2fserver.js', function (r) { res(r.statusCode); r.resume(); }); });
    check('path traversal blocked', trav === 404 || trav === 400, trav);
    const gd = await new Promise(function (res) { http.get(BASE + '/data/vibelink.db', function (r) { res(r.statusCode); r.resume(); }); });
    check('data dir is not public', gd === 404, gd);

    // --- регистрация
    let r = await req('POST', '/api/register', { name: 'Егор Лебедев', email: 'egor@vibelink.test', password: '123456' });
    check('register ok', r.status === 201 && r.json.user.name === 'Егор Лебедев' && r.json.user.email === 'egor@vibelink.test', r);
    const egorCookie = cookieOf(r);
    check('cookie set', /vl_sid=[a-f0-9]{64}/.test(egorCookie), egorCookie);
    check('cookie is HttpOnly', /HttpOnly/i.test(r.headers['set-cookie'][0]), r.headers['set-cookie']);
    check('no password in response', !('pass_hash' in r.json.user) && !('passHash' in r.json.user) && !('password' in r.json.user), r.json.user);

    r = await req('POST', '/api/register', { name: 'X', email: 'bad', password: '1' });
    check('register validation', r.status === 400, r.status);
    r = await req('POST', '/api/register', { name: 'Егор Два', email: 'EGOR@vibelink.test', password: '123456' });
    check('duplicate email 409', r.status === 409, r.status);

    r = await req('POST', '/api/register', { name: 'Марина Ковалёва', email: 'marina@vibelink.test', password: 'secret' });
    check('second user register', r.status === 201, r.status);
    const marinaCookie = cookieOf(r);
    const marinaId = r.json.user.id;
    r = await req('POST', '/api/register', { name: 'Дмитрий Егоров', email: 'dmitry@vibelink.test', password: 'secret' });
    const dmitryCookie = cookieOf(r);
    const dmitryId = r.json.user.id;
    check('third user register', r.status === 201, r.status);

    // --- вход / выход / сессии
    r = await req('POST', '/api/login', { email: 'egor@vibelink.test', password: 'wrong' });
    check('login wrong password 401', r.status === 401, r.status);
    r = await req('POST', '/api/login', { email: 'egor@vibelink.test', password: '123456' });
    check('login ok', r.status === 200 && r.json.user.email === 'egor@vibelink.test', r);
    const egorCookie2 = cookieOf(r);
    check('new session differs', egorCookie2 && egorCookie2 !== egorCookie, egorCookie2);
    r = await req('GET', '/api/me', undefined, egorCookie2);
    check('me with cookie', r.status === 200 && r.json.user && r.json.user.email === 'egor@vibelink.test', r.json);
    const egorId = r.json.user.id;
    r = await req('GET', '/api/me');
    check('me without cookie is null', r.status === 200 && r.json.user === null, r.json);
    r = await req('GET', '/api/feed');
    check('feed requires auth', r.status === 401, r.status);
    const tmp = await req('POST', '/api/login', { email: 'egor@vibelink.test', password: '123456' });
    const tmpCookie = cookieOf(tmp);
    r = await req('POST', '/api/logout', undefined, tmpCookie);
    check('logout ok', r.status === 200, r.status);
    r = await req('GET', '/api/me', undefined, tmpCookie);
    check('logged-out session rejected', r.json.user === null, r.json);

    // --- реальные IP клиентов (для хостинга за прокси)
    const ipA = await req('GET', '/api/me', undefined, undefined, { 'X-Forwarded-For': '203.0.113.10' });
    check('first forwarded ip works', ipA.status === 200, ipA.status);
    const ipA2 = await req('GET', '/api/me', undefined, undefined, { 'X-Forwarded-For': '203.0.113.10' });
    check('repeated forwarded ip works', ipA2.status === 200, ipA2.status);
    const ipB = await req('GET', '/api/me', undefined, undefined, { 'X-Forwarded-For': '203.0.113.11' });
    check('another forwarded ip works', ipB.status === 200, ipB.status);
    const httpsLogin = await req('POST', '/api/login', { email: 'egor@vibelink.test', password: '123456' }, undefined, { 'X-Forwarded-Proto': 'https' });
    check('login over https proxy sets Secure cookie', httpsLogin.status === 200 && /;\s*Secure/i.test(httpsLogin.headers['set-cookie'][0] || ''), httpsLogin.headers['set-cookie']);

    // --- защита от перебора паролей
    let last = null;
    for (let i = 0; i < 14; i++) last = await req('POST', '/api/login', { email: 'dmitry@vibelink.test', password: 'wrong' + i });
    check('login rate limit kicks in', last.status === 429, last.status);

    // --- профиль
    r = await req('PATCH', '/api/me', { name: 'Егор Лебедев', city: 'Самара', bio: 'Создатель VibeLink' }, egorCookie2);
    check('patch me', r.status === 200 && r.json.user.city === 'Самара' && r.json.user.bio === 'Создатель VibeLink', r.json);
    check('new user relationship is empty', r.json.user.relationship === '', r.json.user.relationship);
    r = await req('PATCH', '/api/me', { relationship: 'taken' }, egorCookie2);
    check('patch relationship taken', r.status === 200 && r.json.user.relationship === 'taken', r.json);
    r = await req('GET', '/api/users/' + egorId, undefined, marinaCookie);
    check('user card exposes relationship', r.status === 200 && r.json.user.relationship === 'taken' && r.json.isSelf === false, r.json.user);
    r = await req('PATCH', '/api/me', { relationship: 'interested' }, egorCookie2);
    check('patch relationship interested', r.status === 200 && r.json.user.relationship === 'interested', r.json);
    r = await req('PATCH', '/api/me', { relationship: 'not_interested' }, egorCookie2);
    check('patch relationship not_interested', r.status === 200 && r.json.user.relationship === 'not_interested', r.json);
    r = await req('PATCH', '/api/me', { relationship: 'любовь до гроба' }, egorCookie2);
    check('bad relationship rejected', r.status === 400, r.status);
    r = await req('PATCH', '/api/me', { relationship: '' }, egorCookie2);
    check('relationship can be cleared', r.status === 200 && r.json.user.relationship === '', r.json);
    r = await req('PATCH', '/api/me', { relationship: 'taken' }, egorCookie2);
    r = await req('GET', '/api/users/' + egorId, undefined, marinaCookie);
    check('other user sees relationship', r.status === 200 && r.json.user.relationship === 'taken' && r.json.user.id === egorId, r.json.user);
    r = await req('GET', '/api/users', undefined, marinaCookie);
    var egorInList = r.json.users.filter(function (u) { return u.id === egorId; })[0];
    check('users list exposes relationship', !!egorInList && egorInList.relationship === 'taken', egorInList);
    r = await req('GET', '/api/users/' + marinaId, undefined, egorCookie2);
    check('user card', r.status === 200 && r.json.relation === 'none' && r.json.isSelf === false && r.json.user.name === 'Марина Ковалёва', r.json);
    r = await req('GET', '/api/users/9999', undefined, egorCookie2);
    check('missing user 404', r.status === 404, r.status);

    // --- посты, лайки, комментарии
    r = await req('POST', '/api/posts', { text: '   ' }, egorCookie2);
    check('empty post rejected', r.status === 400, r.status);
    r = await req('POST', '/api/posts', { text: 'Привет, VibeLink! Это первая запись.', visibility: 'public' }, egorCookie2);
    check('create post', r.status === 201 && r.json.post.author.name === 'Егор Лебедев', r.json);
    const post1 = r.json.post.id;
    r = await req('POST', '/api/posts', { text: 'Запись только для друзей', visibility: 'friends' }, egorCookie2);
    const post2 = r.json.post.id;
    check('create friends-only post', r.status === 201 && r.json.post.visibility === 'friends', r.json);
    r = await req('POST', '/api/posts', { text: '', image: 'data:image/png;base64,iVBORw0KGgo=' }, egorCookie2);
    check('image-only post allowed', r.status === 201 && r.json.post.image, r.status);
    const post3 = r.json.post.id;
    r = await req('POST', '/api/posts', { text: 'bad image', image: 'javascript:alert(1)' }, egorCookie2);
    check('bad image rejected', r.status === 400, r.status);

    r = await req('GET', '/api/feed', undefined, marinaCookie);
    check('marina sees public post but not friends-only', r.json.posts.some(function (p) { return p.id === post1; }) && !r.json.posts.some(function (p) { return p.id === post2; }) && r.json.posts.some(function (p) { return p.id === post3; }), r.json.posts.map(function (p) { return p.id; }));
    r = await req('GET', '/api/feed', undefined, egorCookie2);
    check('egor sees all own posts', [post1, post2, post3].every(function (id) { return r.json.posts.some(function (p) { return p.id === id; }); }), r.json.posts.length);

    r = await req('POST', '/api/posts/' + post1 + '/like', undefined, marinaCookie);
    check('like', r.status === 200 && r.json.post.likes === 1 && r.json.post.likedByMe === true && r.json.post.likedBy[0] === 'Марина Ковалёва', r.json.post);
    r = await req('POST', '/api/posts/' + post1 + '/comments', { text: 'Классная запись!' }, marinaCookie);
    check('comment', r.status === 201 && r.json.post.comments.length === 1 && r.json.post.comments[0].user.name === 'Марина Ковалёва', r.json.post);
    r = await req('POST', '/api/posts/' + post1 + '/comments', { text: '' }, marinaCookie);
    check('empty comment rejected', r.status === 400, r.status);
    r = await req('DELETE', '/api/posts/' + post1, undefined, marinaCookie);
    check('cannot delete foreign post', r.status === 403, r.status);
    r = await req('POST', '/api/posts/' + post1 + '/like', undefined, marinaCookie);
    check('unlike', r.json.post.likes === 0 && r.json.post.likedByMe === false, r.json.post);

    // --- друзья
    r = await req('POST', '/api/friends/request', { userId: marinaId }, egorCookie2);
    check('friend request sent', r.status === 200 && r.json.relation === 'outgoing', r.json);
    r = await req('POST', '/api/friends/request', { userId: marinaId }, egorCookie2);
    check('duplicate request rejected', r.status === 409, r.status);
    r = await req('GET', '/api/friends', undefined, marinaCookie);
    check('marina sees incoming', r.json.incoming.length === 1 && r.json.incoming[0].id === egorId && r.json.incoming[0].name === 'Егор Лебедев', r.json.incoming);
    r = await req('GET', '/api/feed', undefined, marinaCookie);
    check('friends-only post hidden before friendship', !r.json.posts.some(function (p) { return p.id === post2; }), r.json.posts.length);
    r = await req('POST', '/api/friends/respond', { userId: egorId, action: 'accept' }, marinaCookie);
    check('accept friend', r.status === 200 && r.json.relation === 'friends', r.json);
    r = await req('GET', '/api/feed', undefined, marinaCookie);
    check('friends-only post visible to friend', r.json.posts.some(function (p) { return p.id === post2; }), r.json.posts.length);
    r = await req('GET', '/api/feed', undefined, dmitryCookie);
    check('friends-only post hidden from stranger', !r.json.posts.some(function (p) { return p.id === post2; }), r.json.posts.length);
    r = await req('GET', '/api/friends', undefined, egorCookie2);
    check('egor friends list', r.json.friends.length === 1 && r.json.friends[0].name === 'Марина Ковалёва' && r.json.outgoing.length === 0, r.json);
    r = await req('GET', '/api/users/' + egorId, undefined, marinaCookie);
    check('user card relation friends', r.json.relation === 'friends' && r.json.friendsCount === 1, r.json);
    r = await req('GET', '/api/users?q=дмит', undefined, egorCookie2);
    check('user search works', r.json.users.length === 1 && r.json.users[0].name === 'Дмитрий Егоров' && r.json.users[0].relation === 'none', r.json);

    // --- сообщения
    r = await req('POST', '/api/messages', { to: marinaId, text: 'Привет! Как дела?' }, egorCookie2);
    check('send message', r.status === 201 && r.json.message.mine === true, r.json);
    r = await req('POST', '/api/messages', { to: marinaId, text: '   ' }, egorCookie2);
    check('empty message rejected', r.status === 400, r.status);
    r = await req('GET', '/api/summary', undefined, marinaCookie);
    check('unread message counted', r.json.unreadMessages === 1, r.json);
    r = await req('GET', '/api/messages', undefined, marinaCookie);
    check('conversations list', r.json.conversations.length === 1 && r.json.conversations[0].user.id === egorId && r.json.conversations[0].unread === 1, r.json.conversations);
    r = await req('GET', '/api/messages/' + egorId, undefined, marinaCookie);
    check('thread read', r.json.messages.length === 1 && r.json.messages[0].text === 'Привет! Как дела?' && r.json.relation === 'friends', r.json);
    r = await req('GET', '/api/summary', undefined, marinaCookie);
    check('unread cleared after read', r.json.unreadMessages === 0, r.json);
    r = await req('POST', '/api/messages', { to: egorId, text: 'Привет, Егор!' }, marinaCookie);
    r = await req('GET', '/api/messages/' + marinaId, undefined, egorCookie2);
    check('thread has both messages', r.json.messages.length === 2 && r.json.messages[1].mine === false && r.json.messages[1].text === 'Привет, Егор!', r.json.messages);

    // --- уведомления
    r = await req('POST', '/api/posts/' + post2 + '/like', undefined, marinaCookie);
    r = await req('POST', '/api/posts/' + post2 + '/comments', { text: 'Отличная идея' }, marinaCookie);
    r = await req('POST', '/api/friends/request', { userId: egorId }, dmitryCookie);
    r = await req('GET', '/api/notifications', undefined, egorCookie2);
    check('notifications include request, like, comment', r.json.items.some(function (i) { return i.type === 'friend_request'; }) && r.json.items.some(function (i) { return i.type === 'like'; }) && r.json.items.some(function (i) { return i.type === 'comment'; }), r.json.items.map(function (i) { return i.type; }));
    check('summary counts request', r.json.incomingRequests === 1, r.json.incomingRequests);
    r = await req('POST', '/api/friends/respond', { userId: dmitryId, action: 'decline' }, egorCookie2);
    check('decline friend', r.status === 200 && r.json.relation === 'none', r.json);

    // --- удаление
    r = await req('DELETE', '/api/posts/' + post3, undefined, egorCookie2);
    check('delete own post', r.status === 200, r.status);
    r = await req('GET', '/api/feed', undefined, egorCookie2);
    check('post removed from feed', !r.json.posts.some(function (p) { return p.id === post3; }), r.json.posts.length);
    r = await req('POST', '/api/friends/remove', { userId: marinaId }, egorCookie2);
    r = await req('GET', '/api/feed', undefined, marinaCookie);
    check('friends-only hidden after unfriend', !r.json.posts.some(function (p) { return p.id === post2; }), r.json.posts.length);

    // --- регистрация после правок валидации
    r = await req('POST', '/api/register', { name: '  ', email: 'x@y.ru', password: '123456' });
    check('blank name rejected', r.status === 400, r.status);
    const health = await req('GET', '/api/health');
    check('health endpoint', health.status === 200 && health.json.ok === true, health.json);
  } finally {
    child.kill();
    await sleep(250);
    for (const f of [DB, DB + '-wal', DB + '-shm']) { try { fs.unlinkSync(f); } catch (e) {} }
  }

  console.log('API tests: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
}

main().catch(function (e) { console.error(e); process.exit(1); });
