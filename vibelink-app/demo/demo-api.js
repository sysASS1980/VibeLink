/* VibeLink — демо-режим для GitHub Pages (без сервера).
 * Перехватывает запросы приложения к /api/* и отвечает из localStorage, повторяя API из server.js.
 * Данные хранятся только в этом браузере и не являются настоящей регистрацией.
 * Создатель: Егор Лебедев.
 */
(function () {
  "use strict";

  var KEY = "vibelink.demo.v2";
  var VERSION = 3;
  var store = null;

  function clone(x) { return JSON.parse(JSON.stringify(x)); }

  function seed() {
    var T = Date.now();
    var H = 3600 * 1000;
    var D = 24 * H;
    return {
      version: VERSION,
      nextId: 100,
      currentUserId: null,
      users: [
        { id: 1, name: "Егор Лебедев", email: "egor@vibelink.ru", password: "vibelink", avatar: "owner-avatar.jpg", city: "Самара", relationship: "", bio: "Создатель VibeLink. Делаю соцсеть для друзей.", createdAt: T - 5 * D, lastSeen: T, online: true, notifsSeenAt: T - D, active: true },
        { id: 2, name: "Марина Ковалёва", email: "marina@vibelink.ru", password: "secret1", avatar: null, city: "Самара", relationship: "taken", bio: "Фотографирую город и собираю плейлисты.", createdAt: T - 4 * D, lastSeen: T, online: true, notifsSeenAt: 0, active: true },
        { id: 3, name: "Дмитрий Егоров", email: "dmitry@vibelink.ru", password: "secret1", avatar: null, city: "Тольятти", relationship: "interested", bio: "Пишу код и играю в шахматы.", createdAt: T - 3 * D, lastSeen: T, online: true, notifsSeenAt: 0, active: true },
        { id: 4, name: "Анна Крылова", email: "anna@vibelink.ru", password: "secret1", avatar: null, city: "Самара", relationship: "", bio: "Рисую по вечерам.", createdAt: T - 2 * D, lastSeen: T - 2 * H, online: false, notifsSeenAt: 0, active: false },
        { id: 5, name: "Никита Соколов", email: "nikita@vibelink.ru", password: "secret1", avatar: null, city: "Самара", relationship: "not_interested", bio: "Синтезаторы и подкасты.", createdAt: T - 1 * D, lastSeen: T, online: true, notifsSeenAt: 0, active: true }
      ],
      friendships: [
        { id: 1, requesterId: 1, addresseeId: 2, status: "accepted", createdAt: T - 3 * D, updatedAt: T - 3 * D },
        { id: 2, requesterId: 1, addresseeId: 3, status: "accepted", createdAt: T - 2 * D, updatedAt: T - 2 * D },
        { id: 3, requesterId: 5, addresseeId: 2, status: "accepted", createdAt: T - D, updatedAt: T - D },
        { id: 4, requesterId: 4, addresseeId: 1, status: "pending", createdAt: T - 2 * H, updatedAt: T - 2 * H }
      ],
      posts: [
        { id: 1, userId: 2, text: "Всем привет! Я Марина, тоже во VibeLink.", image: null, visibility: "public", createdAt: T - 40 * 60 * 1000 },
        { id: 2, userId: 3, text: "Кто идёт на пробежку в субботу?", image: null, visibility: "public", createdAt: T - 25 * 60 * 1000 },
        { id: 3, userId: 1, text: "Привет, VibeLink! Это первая запись Егора.", image: null, visibility: "public", createdAt: T - 3 * H },
        { id: 4, userId: 1, text: "Запись только для друзей: созвон в 20:00.", image: null, visibility: "friends", createdAt: T - 2 * H },
        { id: 5, userId: 5, text: "Собрал новый плейлист — ставьте лайк, если любите синтвейв.", image: null, visibility: "public", createdAt: T - 80 * 60 * 1000 }
      ],
      likes: [
        { postId: 3, userId: 2, createdAt: T - 2 * H },
        { postId: 3, userId: 3, createdAt: T - 2 * H },
        { postId: 1, userId: 1, createdAt: T - 30 * 60 * 1000 },
        { postId: 2, userId: 5, createdAt: T - 20 * 60 * 1000 }
      ],
      comments: [
        { id: 1, postId: 3, userId: 2, text: "Классная запись!", createdAt: T - 160 * 60 * 1000 },
        { id: 2, postId: 1, userId: 1, text: "Добро пожаловать во VibeLink!", createdAt: T - 35 * 60 * 1000 }
      ],
      messages: [
        { id: 1, fromId: 1, toId: 2, text: "Марина, привет! Добро пожаловать во VibeLink.", createdAt: T - 50 * 60 * 1000, readAt: T - 45 * 60 * 1000 },
        { id: 2, fromId: 2, toId: 1, text: "Спасибо! Тут уютно :)", createdAt: T - 40 * 60 * 1000, readAt: T - 38 * 60 * 1000 },
        { id: 3, fromId: 3, toId: 1, text: "Егор, привет! Как дела с проектом?", createdAt: T - 15 * 60 * 1000, readAt: null }
      ]
    };
  }

  function load() {
    var data = null;
    try {
      var raw = window.localStorage.getItem(KEY);
      if (raw) data = JSON.parse(raw);
    } catch (e) { data = null; }
    if (!data || data.version !== VERSION) data = seed();
    return data;
  }
  function save() {
    try { window.localStorage.setItem(KEY, JSON.stringify(store)); } catch (e) {}
  }
  store = load();

  function idOf() { return store.currentUserId ? store.currentUserId : null; }
  function userById(id) { return store.users.filter(function (u) { return u.id === Number(id); })[0] || null; }

  function pub(u, opts) {
    opts = opts || {};
    var o = { id: u.id, name: u.name, avatar: u.avatar || null, city: u.city || "", relationship: u.relationship || "", online: !!u.online, lastSeen: u.lastSeen || 0, createdAt: u.createdAt || 0 };
    if (opts.self) { o.email = u.email; o.bio = u.bio || ""; }
    if (opts.bio) o.bio = u.bio || "";
    return o;
  }

  function friendship(a, b) {
    return store.friendships.filter(function (f) {
      return (f.requesterId === a && f.addresseeId === b) || (f.requesterId === b && f.addresseeId === a);
    })[0] || null;
  }
  function relationOf(me, other) {
    if (me === other) return "self";
    var f = friendship(me, other);
    if (!f) return "none";
    if (f.status === "accepted") return "friends";
    return f.requesterId === me ? "outgoing" : "incoming";
  }
  function friendIds(userId) {
    return store.friendships.filter(function (f) { return f.status === "accepted" && (f.requesterId === userId || f.addresseeId === userId); })
      .map(function (f) { return f.requesterId === userId ? f.addresseeId : f.requesterId; });
  }

  function postOut(p, me) {
    if (p.visibility === "friends" && p.userId !== me) {
      var f = friendship(me, p.userId);
      if (!f || f.status !== "accepted") return null;
    }
    var author = userById(p.userId);
    var likes = store.likes.filter(function (l) { return l.postId === p.id; }).sort(function (a, b) { return b.createdAt - a.createdAt; });
    var likedBy = likes.map(function (l) { var u = userById(l.userId); return u ? u.name : "?"; });
    var comments = store.comments.filter(function (c) { return c.postId === p.id; }).sort(function (a, b) { return a.createdAt - b.createdAt || a.id - b.id; })
      .map(function (c) { var u = userById(c.userId) || { name: "?" }; return { id: c.id, user: { id: c.userId, name: u.name, avatar: u.avatar || null }, text: c.text, createdAt: c.createdAt }; });
    return {
      id: p.id,
      author: { id: author.id, name: author.name, avatar: author.avatar || null },
      text: p.text || "",
      image: p.image || null,
      visibility: p.visibility || "public",
      createdAt: p.createdAt,
      likes: likes.length,
      likedByMe: likes.some(function (l) { return l.userId === me; }),
      likedBy: likedBy.slice(0, 3),
      comments: comments
    };
  }

  function feedFor(me, filterUserId) {
    var list = store.posts.slice().sort(function (a, b) { return b.createdAt - a.createdAt || b.id - a.id; });
    if (filterUserId) list = list.filter(function (p) { return p.userId === filterUserId; });
    var out = [];
    list.forEach(function (p) { var o = postOut(p, me); if (o) out.push(o); });
    return out.slice(0, 100);
  }
  function postOutById(postId, me) {
    var p = store.posts.filter(function (x) { return x.id === Number(postId); })[0];
    return p ? postOut(p, me) : null;
  }

  function friendLists(me) {
    var friends = [], incoming = [], outgoing = [];
    store.friendships.forEach(function (f) {
      if (f.requesterId !== me && f.addresseeId !== me) return;
      var otherId = f.requesterId === me ? f.addresseeId : f.requesterId;
      var u = userById(otherId);
      if (!u) return;
      var pu = pub(u);
      if (f.status === "accepted") friends.push(pu);
      else if (f.requesterId === me) { pu.requestedAt = f.createdAt; outgoing.push(pu); }
      else { pu.requestedAt = f.createdAt; incoming.push(pu); }
    });
    var related = {};
    store.friendships.forEach(function (f) { if (f.requesterId === me || f.addresseeId === me) related[f.requesterId === me ? f.addresseeId : f.requesterId] = true; });
    var all = store.users.filter(function (u) { return u.id !== me; }).sort(function (a, b) { return a.name.localeCompare(b.name, "ru"); });
    var suggestions = all.filter(function (u) { return !related[u.id]; }).map(function (u) { return pub(u); });
    var suggestionsWithEmail = all.map(function (u) { var p = pub(u); p.relation = relationOf(me, u.id); return p; });
    return { friends: friends, incoming: incoming, outgoing: outgoing, suggestions: suggestions, _all: suggestionsWithEmail };
  }

  function threadFor(me, other) {
    return store.messages.filter(function (m) { return (m.fromId === me && m.toId === other) || (m.fromId === other && m.toId === me); })
      .sort(function (a, b) { return a.createdAt - b.createdAt || a.id - b.id; })
      .map(function (m) { return { id: m.id, from: m.fromId, to: m.toId, text: m.text, createdAt: m.createdAt, mine: m.fromId === me, read: m.readAt != null }; });
  }
  function conversationsFor(me) {
    var rows = store.messages.filter(function (m) { return m.fromId === me || m.toId === me; }).sort(function (a, b) { return b.createdAt - a.createdAt || b.id - a.id; });
    var map = {}, order = [];
    rows.forEach(function (m) {
      var other = m.fromId === me ? m.toId : m.fromId;
      if (map[other]) return;
      var u = userById(other);
      if (!u) return;
      var unread = store.messages.filter(function (x) { return x.fromId === other && x.toId === me && x.readAt == null; }).length;
      map[other] = { user: pub(u), relation: relationOf(me, other), last: { text: m.text, createdAt: m.createdAt, mine: m.fromId === me }, unread: unread };
      order.push(map[other]);
    });
    return order;
  }
  function unreadCount(me) {
    return store.messages.filter(function (m) { return m.toId === me && m.readAt == null; }).length;
  }

  function notificationsFor(me) {
    var meUser = userById(me);
    var seenAt = (meUser && meUser.notifsSeenAt) || 0;
    var items = [];
    store.friendships.forEach(function (f) {
      if (f.addresseeId === me && f.status === "pending") {
        var u = userById(f.requesterId);
        if (u) items.push({ type: "friend_request", createdAt: f.createdAt, user: pub(u) });
      }
    });
    store.likes.forEach(function (l) {
      if (l.userId === me) return;
      var p = store.posts.filter(function (x) { return x.id === l.postId; })[0];
      if (!p || p.userId !== me) return;
      var u = userById(l.userId);
      if (u) items.push({ type: "like", createdAt: l.createdAt, user: { id: u.id, name: u.name, avatar: u.avatar || null }, post: { id: p.id, text: String(p.text || "").slice(0, 90) } });
    });
    store.comments.forEach(function (c) {
      if (c.userId === me) return;
      var p = store.posts.filter(function (x) { return x.id === c.postId; })[0];
      if (!p || p.userId !== me) return;
      var u = userById(c.userId);
      if (u) items.push({ type: "comment", createdAt: c.createdAt, user: { id: u.id, name: u.name, avatar: u.avatar || null }, text: c.text, post: { id: p.id, text: String(p.text || "").slice(0, 90) } });
    });
    items.sort(function (a, b) { return b.createdAt - a.createdAt; });
    var fresh = items.filter(function (it) { return it.createdAt > seenAt || it.type === "friend_request"; }).length;
    var incomingRequests = items.filter(function (it) { return it.type === "friend_request"; }).length;
    return { items: items.slice(0, 40), fresh: fresh, incomingRequests: incomingRequests };
  }

  /* ---------- HTTP-подобные ответы ---------- */

  function reply(status, data) {
    return Promise.resolve(new Response(JSON.stringify(data), { status: status, headers: { "Content-Type": "application/json; charset=utf-8" } }));
  }
  function err(status, message) { return reply(status, { error: message }); }

  function route(method, path, query, body) {
    var parts = path.replace(/^\/+|\/+$/g, "").split("/").filter(Boolean); // ['api', ...]
    var r = parts.slice(1);
    var me = idOf();

    /* ---- без входа ---- */
    if (method === "POST" && r[0] === "register") {
      var name = String(body.name == null ? "" : body.name).replace(/\s+/g, " ").trim();
      var email = String(body.email || "").trim().toLowerCase();
      var password = String(body.password || "");
      if (name.length < 2) return err(400, "Имя должно быть не короче 2 символов.");
      if (name.length > 40) return err(400, "Имя слишком длинное — максимум 40 символов.");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 120) return err(400, "Введите корректный email.");
      if (password.length < 6) return err(400, "Пароль должен быть не короче 6 символов.");
      if (store.users.some(function (u) { return u.email === email; })) return err(409, "Этот email уже зарегистрирован. Войдите или укажите другой.");
      var T = Date.now();
      var nu = { id: store.nextId++, name: name, email: email, password: password, avatar: null, city: "", relationship: "", bio: "", createdAt: T, lastSeen: T, online: true, notifsSeenAt: 0, active: true };
      store.users.push(nu);
      store.currentUserId = nu.id;
      save();
      return reply(201, { user: pub(nu, { self: true }) });
    }
    if (method === "POST" && r[0] === "login") {
      var em = String(body.email || "").trim().toLowerCase();
      var pw = String(body.password || "");
      var found = store.users.filter(function (u) { return u.email === em && u.password === pw; })[0];
      if (!found) return err(401, "Неверный email или пароль.");
      found.lastSeen = Date.now(); found.online = true;
      store.currentUserId = found.id;
      save();
      return reply(200, { user: pub(found, { self: true }) });
    }
    if (method === "POST" && r[0] === "logout") {
      if (me) { var mu = userById(me); if (mu) mu.lastSeen = Date.now(); }
      store.currentUserId = null;
      save();
      return reply(200, { ok: true });
    }
    if (method === "GET" && r[0] === "me") {
      if (!me) return reply(200, { user: null });
      var self = userById(me);
      if (!self) { store.currentUserId = null; save(); return reply(200, { user: null }); }
      self.lastSeen = Date.now(); self.online = true;
      return reply(200, { user: pub(self, { self: true }) });
    }
    if (!me || !userById(me)) return err(401, "Нужно войти в аккаунт.");
    var meUser = userById(me);
    meUser.lastSeen = Date.now();

    /* ---- профиль ---- */
    if (method === "PATCH" && r[0] === "me") {
      if ("name" in body) {
        var nm = String(body.name == null ? "" : body.name).replace(/\s+/g, " ").trim();
        if (nm.length < 2) return err(400, "Имя должно быть не короче 2 символов.");
        if (nm.length > 40) return err(400, "Имя слишком длинное — максимум 40 символов.");
        meUser.name = nm;
      }
      if ("city" in body) {
        var ct = String(body.city || "").replace(/\s+/g, " ").trim();
        if (ct.length > 60) return err(400, "Город — максимум 60 символов.");
        meUser.city = ct;
      }
      if ("relationship" in body) {
        var relv = String(body.relationship == null ? "" : body.relationship).trim().toLowerCase();
        if (["", "interested", "not_interested", "taken"].indexOf(relv) < 0) return err(400, "Неизвестный статус отношений. Допустимо: не указан, интересуюсь, не интересуюсь, есть пара.");
        meUser.relationship = relv;
      }
      if ("bio" in body) {
        var bio = String(body.bio || "").trim();
        if (bio.length > 300) return err(400, "О себе — максимум 300 символов.");
        meUser.bio = bio;
      }
      if ("avatar" in body) {
        var av = body.avatar;
        if (av != null && av !== "") {
          var okData = typeof av === "string" && /^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(av);
          var okUrl = typeof av === "string" && /^https?:\/\/[^\s"'<>]{4,600}$/i.test(av);
          if (!okData && !okUrl) return err(400, "Аватар: поддерживаются только JPEG, PNG или WebP (файл или ссылка http/https).");
          if (okData && av.length > 400000) return err(400, "Аватар слишком большое — выберите картинку поменьше.");
          meUser.avatar = av;
        } else {
          meUser.avatar = null;
        }
      }
      save();
      return reply(200, { user: pub(meUser, { self: true }) });
    }

    if (method === "GET" && r[0] === "users" && r.length === 1) {
      var q = String(query.get("q") || "").trim().toLowerCase();
      var rows = store.users.filter(function (u) { return u.id !== me; }).sort(function (a, b) { return a.name.localeCompare(b.name, "ru"); });
      var list = rows.filter(function (u) { return !q || (u.name + " " + (u.city || "")).toLowerCase().indexOf(q) >= 0; }).map(function (u) {
        var p = pub(u); p.relation = relationOf(me, u.id); return p;
      });
      return reply(200, { users: list, total: rows.length });
    }

    if (method === "GET" && r[0] === "users" && r.length === 2) {
      var uid = Number(r[1]);
      var uu = userById(uid);
      if (!uu) return err(404, "Пользователь не найден.");
      var fids = friendIds(uid);
      var fr = fids.slice(0, 6).map(function (fid) { var x = userById(fid); return x ? pub(x) : null; }).filter(Boolean);
      return reply(200, {
        user: pub(uu, { bio: true, self: uid === me }),
        relation: relationOf(me, uid),
        friendsCount: fids.length,
        friends: fr,
        postsCount: store.posts.filter(function (p) { return p.userId === uid; }).length,
        isSelf: uid === me
      });
    }

    /* ---- друзья ---- */
    if (method === "GET" && r[0] === "friends") {
      var fl = friendLists(me);
      return reply(200, { friends: fl.friends, incoming: fl.incoming, outgoing: fl.outgoing, suggestions: fl.suggestions });
    }
    if (method === "POST" && r[0] === "friends" && r[1] === "request") {
      var targetId = Number(body.userId);
      if (!userById(targetId) || targetId === me) return err(400, "Пользователь не найден.");
      var rel = relationOf(me, targetId);
      var Tn = Date.now();
      if (rel === "friends") return err(409, "Вы уже друзья.");
      if (rel === "outgoing") return err(409, "Заявка уже отправлена.");
      if (rel === "incoming") {
        var rf = friendship(me, targetId);
        rf.status = "accepted"; rf.updatedAt = Tn; save();
        return reply(200, { relation: "friends" });
      }
      store.friendships.push({ id: store.nextId++, requesterId: me, addresseeId: targetId, status: "pending", createdAt: Tn, updatedAt: Tn });
      save();
      return reply(200, { relation: "outgoing" });
    }
    if (method === "POST" && r[0] === "friends" && r[1] === "respond") {
      var fromId = Number(body.userId);
      var action = body.action === "accept" ? "accept" : (body.action === "decline" ? "decline" : "");
      if (!action) return err(400, "Неизвестное действие.");
      var pend = store.friendships.filter(function (f) { return f.requesterId === fromId && f.addresseeId === me && f.status === "pending"; })[0];
      if (!pend) return err(404, "Заявка не найдена.");
      if (action === "accept") { pend.status = "accepted"; pend.updatedAt = Date.now(); save(); return reply(200, { relation: "friends" }); }
      store.friendships = store.friendships.filter(function (f) { return f.id !== pend.id; });
      save();
      return reply(200, { relation: "none" });
    }
    if (method === "POST" && r[0] === "friends" && r[1] === "remove") {
      var otherId = Number(body.userId);
      store.friendships = store.friendships.filter(function (f) {
        return !((f.requesterId === me && f.addresseeId === otherId) || (f.requesterId === otherId && f.addresseeId === me));
      });
      save();
      return reply(200, { relation: "none" });
    }

    /* ---- лента и записи ---- */
    if (method === "GET" && r[0] === "feed") {
      var fu = query.get("user");
      return reply(200, { posts: feedFor(me, fu ? Number(fu) : null) });
    }
    if (method === "POST" && r[0] === "posts") {
      var text = String(body.text == null ? "" : body.text).replace(/\r\n/g, "\n").trim();
      var image = body.image || null;
      if (image != null && image !== "") {
        var okImg = typeof image === "string" && (/^data:image\/(jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/.test(image) || /^https?:\/\/[^\s"'<>]{4,600}$/i.test(image));
        if (!okImg) return err(400, "Фото: поддерживаются только JPEG, PNG или WebP (файл или ссылка http/https).");
        if (image.length > 1200000) return err(400, "Фото слишком большое — выберите картинку поменьше.");
      } else image = null;
      var vis = body.visibility === "friends" ? "friends" : "public";
      if (!text && !image) return err(400, "Добавьте текст или фото — пустую запись опубликовать нельзя.");
      if (text.length > 2000) return err(400, "Текст записи слишком длинный — максимум 2000 символов.");
      var np = { id: store.nextId++, userId: me, text: text, image: image, visibility: vis, createdAt: Date.now() };
      store.posts.push(np);
      save();
      return reply(201, { post: postOutById(np.id, me) });
    }
    if (r[0] === "posts" && r.length === 2 && method === "DELETE") {
      var delId = Number(r[1]);
      var dp = store.posts.filter(function (p) { return p.id === delId; })[0];
      if (!dp) return err(404, "Запись не найдена.");
      if (dp.userId !== me) return err(403, "Можно удалять только свои записи.");
      store.posts = store.posts.filter(function (p) { return p.id !== delId; });
      store.likes = store.likes.filter(function (l) { return l.postId !== delId; });
      store.comments = store.comments.filter(function (c) { return c.postId !== delId; });
      save();
      return reply(200, { ok: true });
    }
    if (r[0] === "posts" && r.length === 3 && r[2] === "like" && method === "POST") {
      var lid = Number(r[1]);
      var lp = store.posts.filter(function (p) { return p.id === lid; })[0];
      if (!lp) return err(404, "Запись не найдена.");
      var ex = store.likes.filter(function (l) { return l.postId === lid && l.userId === me; })[0];
      if (ex) store.likes = store.likes.filter(function (l) { return !(l.postId === lid && l.userId === me); });
      else store.likes.push({ postId: lid, userId: me, createdAt: Date.now() });
      save();
      return reply(200, { post: postOutById(lid, me) });
    }
    if (r[0] === "posts" && r.length === 3 && r[2] === "comments" && method === "POST") {
      var cid = Number(r[1]);
      var cp = store.posts.filter(function (p) { return p.id === cid; })[0];
      if (!cp) return err(404, "Запись не найдена.");
      var ctext = String(body.text == null ? "" : body.text).trim();
      if (!ctext) return err(400, "Поле «Комментарий» не может быть пустым.");
      if (ctext.length > 500) return err(400, "Поле «Комментарий» слишком длинное — максимум 500 символов.");
      store.comments.push({ id: store.nextId++, postId: cid, userId: me, text: ctext, createdAt: Date.now() });
      save();
      return reply(201, { post: postOutById(cid, me) });
    }

    /* ---- сообщения ---- */
    if (method === "GET" && r[0] === "messages" && r.length === 1) {
      return reply(200, { conversations: conversationsFor(me), unread: unreadCount(me) });
    }
    if (method === "GET" && r[0] === "messages" && r.length === 2) {
      var mid = Number(r[1]);
      var mu2 = userById(mid);
      if (!mu2) return err(404, "Пользователь не найден.");
      store.messages.forEach(function (m) { if (m.fromId === mid && m.toId === me && m.readAt == null) m.readAt = Date.now(); });
      save();
      return reply(200, { user: pub(mu2), relation: relationOf(me, mid), messages: threadFor(me, mid) });
    }
    if (method === "POST" && r[0] === "messages" && r.length === 1) {
      var to = Number(body.to);
      if (!userById(to) || to === me) return err(400, "Получатель не найден.");
      var mtext = String(body.text == null ? "" : body.text).trim();
      if (!mtext) return err(400, "Поле «Сообщение» не может быть пустым.");
      if (mtext.length > 1000) return err(400, "Поле «Сообщение» слишком длинное — максимум 1000 символов.");
      var nm2 = { id: store.nextId++, fromId: me, toId: to, text: mtext, createdAt: Date.now(), readAt: null };
      store.messages.push(nm2);
      save();
      return reply(201, { message: { id: nm2.id, from: me, to: to, text: mtext, createdAt: nm2.createdAt, mine: true, read: false } });
    }

    /* ---- уведомления и сводка ---- */
    if (method === "GET" && r[0] === "notifications" && r.length === 1) {
      var nf = notificationsFor(me);
      return reply(200, { items: nf.items, fresh: nf.fresh, unreadMessages: unreadCount(me), incomingRequests: nf.incomingRequests });
    }
    if (method === "POST" && r[0] === "notifications" && r[1] === "seen") {
      meUser.notifsSeenAt = Date.now(); save();
      return reply(200, { ok: true });
    }
    if (method === "GET" && r[0] === "summary") {
      var nf2 = notificationsFor(me);
      return reply(200, { unreadMessages: unreadCount(me), incomingRequests: nf2.incomingRequests, freshNotifications: nf2.fresh });
    }

    return err(404, "Неизвестный метод API (демо).");
  }

  function demoApi(method, url, body) {
    try {
      var u = new URL(url, window.location.href);
      return route((method || "GET").toUpperCase(), u.pathname.replace(/^.*\/api/, "/api"), u.searchParams, body || {});
    } catch (e) {
      return err(500, "Ошибка демо-режима: " + (e && e.message));
    }
  }

  var realFetch = window.fetch ? window.fetch.bind(window) : null;
  window.fetch = function (input, init) {
    var url = typeof input === "string" ? input : (input && input.url) || "";
    var isApi = url.indexOf("/api/") >= 0 && (url.indexOf("/api/") === 0 || url.indexOf("/api/") === url.length - 4 || /^https?:\/\/[^/]+\/api\//.test(url));
    if (isApi && url.indexOf("/api/") >= 0) {
      var method = (init && init.method) || "GET";
      var body;
      try { body = init && init.body ? JSON.parse(init.body) : {}; } catch (e) { body = {}; }
      return demoApi(method, url, body);
    }
    if (realFetch) return realFetch(input, init);
    return Promise.reject(new Error("fetch недоступен"));
  };

  window.VIBELINK_DEMO = { reset: function () { store = seed(); save(); } };
})();
