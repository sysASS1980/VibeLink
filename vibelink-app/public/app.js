/* VibeLink — клиентская часть. Создатель: Егор Лебедев. */
(function () {
  "use strict";

  var CREATOR = "Егор Лебедев";
  var app = document.getElementById("app");

  var S = {
    user: null,
    route: "",
    param: "",
    feed: [],
    feedFilter: "",
    feedLoading: false,
    friends: null,
    conversations: [],
    activeChat: "",
    chatCache: {},
    notifications: [],
    notificationsSeen: true,
    summary: { unreadMessages: 0, incomingRequests: 0, freshNotifications: 0 },
    users: [],
    usersTotal: 0,
    usersQuery: "",
    usersLoaded: false,
    profile: null,
    profilePosts: { key: "", list: [] },
    composer: { text: "", image: "", visibility: "public", tab: "status", error: "" },
    commentDraft: {},
    threadDraft: "",
    threadError: "",
    toast: "",
    toastAt: 0,
    busy: false,
    allUsers: null
  };

  /* ============================== утилиты ============================== */

  function esc(s) {
    return String(s == null ? "" : s).replace(/[&<>"']/g, function (c) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c];
    });
  }
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $all(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function sleep(ms) { return new Promise(function (r) { setTimeout(r, ms); }); }

  function toast(text) {
    S.toast = text; S.toastAt = Date.now();
    var el = document.getElementById("toast");
    if (!el) { el = document.createElement("div"); el.id = "toast"; el.className = "toast"; el.setAttribute("role", "status"); el.setAttribute("aria-live", "polite"); document.body.appendChild(el); }
    el.textContent = text;
    clearTimeout(toast._t);
    toast._t = setTimeout(function () { el.textContent = ""; S.toast = ""; }, 2800);
  }

  function hueOf(str) {
    var h = 0;
    for (var i = 0; i < str.length; i++) h = (h * 31 + str.charCodeAt(i)) % 360;
    return h;
  }
  function initialOf(name) {
    var t = String(name || "?").trim();
    return t ? t.charAt(0).toUpperCase() : "?";
  }

  function timeAgo(ts) {
    var d = Date.now() - Number(ts || 0);
    if (d < 45000) return "только что";
    var m = Math.floor(d / 60000);
    if (m < 60) return m + " мин";
    var h = Math.floor(m / 60);
    if (h < 24) return h + " ч";
    if (h < 48) return "вчера";
    var days = Math.floor(h / 24);
    if (days < 7) return days + " дн";
    var dt = new Date(ts);
    return String(dt.getDate()).padStart(2, "0") + "." + String(dt.getMonth() + 1).padStart(2, "0") + "." + dt.getFullYear();
  }
  function clockTime(ts) {
    var dt = new Date(ts);
    return String(dt.getHours()).padStart(2, "0") + ":" + String(dt.getMinutes()).padStart(2, "0");
  }

  function avatarHTML(user, size, square) {
    var name = (user && user.name) || "?";
    var style = "--sz:" + size + "px;" + (user && user.avatar ? "" : "background:hsl(" + hueOf(name) + " 52% 52%);");
    var inner = user && user.avatar
      ? '<img src="' + esc(user.avatar) + '" alt="">'
      : esc(initialOf(name));
    return '<span class="ava' + (square ? " sq" : "") + '" style="' + style + '" aria-hidden="true">' + inner + "</span>";
  }
  function onlineLabel(user) {
    if (!user) return "Web";
    if (user.online) return "Web";
    return timeAgo(user.lastSeen || Date.now()) + " назад";
  }

  var ICONS = {
    feed: '<path d="M4 5h16M4 10h16M4 15h10M4 20h7" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    friends: '<circle cx="9" cy="8" r="3.2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M2.5 19c.5-3.2 3.2-5 6.5-5s6 1.8 6.5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><circle cx="17" cy="9" r="2.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M17.5 14c2.2.2 3.7 1.6 4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    messages: '<path d="M4 5h16v11H9l-5 4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    bell: '<path d="M6 16V11a6 6 0 0 1 12 0v5l1.5 2h-15zM10 20a2 2 0 0 0 4 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    photo: '<rect x="3" y="5" width="18" height="14" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="8.5" cy="10" r="1.6" fill="currentColor"/><path d="M4 17l5-4 4 3 3-2 4 3" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    video: '<rect x="3" y="6" width="12" height="12" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M15 10l6-3v10l-6-3z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    heart: '<path d="M12 20s-7-4.4-7-9.5A4 4 0 0 1 12 8a4 4 0 0 1 7 2.5c0 5.1-7 9.5-7 9.5z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    like: '<path d="M7 11v8H4v-8zM7 11l4-7c1.4 0 2.2 1 2 2.4L12.5 10H18a2 2 0 0 1 2 2.3l-1 5.7A2 2 0 0 1 17 20H7" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    share: '<path d="M14 5l6 5-6 5v-3c-5 0-8 1.5-10 5 1-5 4-8 10-8z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    comment: '<path d="M4 5h16v11H10l-4 3v-3H4z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    search: '<circle cx="10.5" cy="10.5" r="6" fill="none" stroke="currentColor" stroke-width="2.2"/><path d="M15.5 15.5L20 20" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/>',
    edit: '<path d="M4 20h4L19 9l-4-4L4 16zM13 7l4 4" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    camera: '<rect x="3" y="7" width="18" height="13" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><circle cx="12" cy="13.5" r="3.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 7l1.5-2h5L16 7" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    lock: '<rect x="5" y="11" width="14" height="9" rx="2" fill="none" stroke="currentColor" stroke-width="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3" fill="none" stroke="currentColor" stroke-width="2"/>',
    globe: '<circle cx="12" cy="12" r="9" fill="none" stroke="currentColor" stroke-width="2"/><path d="M3 12h18M12 3c3 3.5 3 14.5 0 18M12 3c-3 3.5-3 14.5 0 18" fill="none" stroke="currentColor" stroke-width="2"/>',
    send: '<path d="M4 12l16-7-5 16-3-6z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>',
    gear: '<circle cx="12" cy="12" r="3" fill="none" stroke="currentColor" stroke-width="2"/><path d="M12 3v2.5M12 18.5V21M3 12h2.5M18.5 12H21M5.6 5.6l1.8 1.8M16.6 16.6l1.8 1.8M18.4 5.6l-1.8 1.8M7.4 16.6l-1.8 1.8" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>',
    plus: '<path d="M12 5v14M5 12h14" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"/>',
    users: '<circle cx="12" cy="8" r="3.4" fill="none" stroke="currentColor" stroke-width="2"/><path d="M5 20c.6-3.6 3.3-5.4 7-5.4s6.4 1.8 7 5.4" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
  };
  function icon(name, size, cls) {
    var sz = size || 20;
    return '<svg class="ic' + (cls ? " " + cls : "") + '" viewBox="0 0 24 24" width="' + sz + '" height="' + sz + '" aria-hidden="true" focusable="false">' + (ICONS[name] || "") + "</svg>";
  }
  var LOGO_MARK = '<svg viewBox="0 0 64 64" aria-hidden="true" focusable="false"><path d="M14 16L32 48L50 16" fill="none" stroke="#2f68ae" stroke-width="10" stroke-linecap="round" stroke-linejoin="round"/></svg>';

  /* ============================== API ============================== */

  function api(method, url, body) {
    var opts = { method: method, credentials: "same-origin", headers: {} };
    if (body !== undefined) {
      opts.headers["Content-Type"] = "application/json";
      opts.body = JSON.stringify(body);
    }
    return fetch(url, opts).then(function (res) {
      return res.text().then(function (txt) {
        var data = null;
        try { data = txt ? JSON.parse(txt) : null; } catch (e) { data = null; }
        if (!res.ok) {
          var err = new Error((data && data.error) || "Ошибка сервера (" + res.status + ").");
          err.status = res.status;
          throw err;
        }
        return data;
      });
    }, function () {
      throw new Error("Нет связи с сервером. Проверьте, что VibeLink запущен (start-vibelink.cmd).");
    });
  }

  /* ============================== маршруты ============================== */

  function parseHash() {
    var h = (location.hash || "#/feed").replace(/^#\/?/, "");
    var parts = h.split("/").filter(Boolean).map(function (s) { try { return decodeURIComponent(s); } catch (e) { return s; } });
    return { route: parts[0] || "feed", param: parts[1] || "" };
  }
  function go(hash) {
    if (location.hash === hash) { bootHash(false); } else { location.hash = hash; }
  }

  var bootHash = function (initial) {
    var p = parseHash();
    if (!S.user) {
      S.route = "auth";
      render();
      return;
    }
    if (p.route === "auth") { location.hash = "#/feed"; return; }
    S.route = p.route; S.param = p.param;
    if (p.route === "friends") { var t = p.param || "all"; if (t === "friends" || t === "suggestions" || t === "incoming" || t === "outgoing") { S.friendsTab = t; } }
    render();
    loadRoute();
  };

  /* ============================== загрузка данных ============================== */

  function refreshSummary() {
    return api("GET", "/api/summary").then(function (d) { S.summary = d; updateBadges(); }, function () {});
  }
  function updateBadges() {
    var setB = function (id, n) {
      var el = document.getElementById(id);
      if (!el) return;
      if (n > 0) { el.textContent = n > 99 ? "99+" : String(n); el.hidden = false; } else { el.hidden = true; }
    };
    setB("badge-msg", S.summary.unreadMessages || 0);
    setB("badge-notif", (S.summary.incomingRequests || 0) + (S.summary.freshNotifications || 0) > 0 && !S.notifSeen ? (S.summary.incomingRequests || 0) : (S.summary.incomingRequests || 0));
    setB("badge-friends", (S.summary.incomingRequests || 0));
  }

  function loadRoute() {
    if (S.route === "feed") return loadFeed();
    if (S.route === "friends") return loadFriends();
    if (S.route === "messages") return loadMessages();
    if (S.route === "notifications") return loadNotifications();
    if (S.route === "user") return loadUser(S.param);
    if (S.route === "profile") { return loadProfile(); }
  }

  function loadFeed() {
    var q = S.feedFilter ? "?user=" + encodeURIComponent(S.feedFilter) : "";
    S.feedLoading = true;
    return api("GET", "/api/feed" + q).then(function (d) {
      S.feed = d.posts || [];
      S.feedLoading = false;
      if (S.route === "feed") renderFeedOnly();
    }, function (e) {
      S.feedLoading = false;
      if (e.status === 401) { logoutLocal(); return; }
      toast(e.message);
    });
  }

  function loadFriends() {
    return api("GET", "/api/friends").then(function (d) {
      S.friends = d;
      S.summary.incomingRequests = (d.incoming || []).length;
      updateBadges();
      if (S.route === "friends") render();
      if (!S.peopleSearch) loadUsersForTab(S.friendsTab || "all");
    }, function (e) { if (e.status === 401) { logoutLocal(); return; } toast(e.message); });
  }

  function loadMessages() {
    return api("GET", "/api/messages").then(function (d) {
      S.conversations = d.conversations || [];
      S.summary.unreadMessages = d.unread || 0;
      updateBadges();
      if (S.route === "messages") {
        if (S.param && !S.activeChat) { S.activeChat = String(S.param); S.param = ""; }
        if (!S.activeChat && S.conversations.length) S.activeChat = String(S.conversations[0].user.id);
        if (S.activeChat) return loadChat(S.activeChat);
        render();
      }
    }, function (e) { if (e.status === 401) { logoutLocal(); return; } toast(e.message); });
  }

  function loadChat(userId) {
    return api("GET", "/api/messages/" + encodeURIComponent(userId)).then(function (d) {
      S.chatCache[String(userId)] = d;
      S.threadError = "";
      if (S.route === "messages") render();
      refreshSummary();
    }, function (e) { toast(e.message); });
  }

  function loadNotifications() {
    return api("GET", "/api/notifications").then(function (d) {
      S.notifications = d.items || [];
      S.summary.unreadMessages = d.unreadMessages || 0;
      S.notifSeen = true;
      if (!d.fresh && !(d.incomingRequests > 0)) S.summary.freshNotifications = 0;
      if (S.route === "notifications") render();
    }, function (e) { toast(e.message); });
  }

  function loadUser(id) {
    return api("GET", "/api/users/" + encodeURIComponent(id)).then(function (d) {
      S.profile = d;
      S.profilePosts.key = "";
      if (S.route === "user") render();
      return api("GET", "/api/feed?user=" + encodeURIComponent(id)).then(function (f) {
        S.profilePosts = { key: "user:" + id, list: f.posts || [] };
        if (S.route === "user") render();
      });
    }, function (e) { toast(e.message); if (S.route === "user") go("#/friends"); });
  }

  function loadProfile() {
    return api("GET", "/api/users/" + encodeURIComponent(S.user.id)).then(function (d) {
      S.profile = d;
      S.profilePosts.key = "self";
      if (S.route === "profile") render();
      return api("GET", "/api/feed?user=" + encodeURIComponent(S.user.id)).then(function (f) {
        S.profilePosts = { key: "self", list: f.posts || [] };
        if (S.route === "profile") render();
      });
    }, function (e) { toast(e.message); });
  }

  function logoutLocal() {
    S.user = null; S.feed = []; S.friends = null; S.conversations = []; S.chatCache = {}; S.summary = { unreadMessages: 0, incomingRequests: 0, freshNotifications: 0 }; S.allUsers = null; S.notifications = []; S.profile = null; S.profilePosts = { key: "", list: [] };
    stopPolling();
    render();
  }

  function doLogout() {
    return api("POST", "/api/logout").then(logoutLocal, logoutLocal);
  }

  /* ============================== обновление по таймеру ============================== */

  var pollTimer = null;
  function startPolling() {
    stopPolling();
    pollTimer = setInterval(function () {
      if (!S.user || document.hidden) return;
      api("GET", "/api/summary").then(function (d) {
        var changed = d.unreadMessages !== S.summary.unreadMessages || d.incomingRequests !== S.summary.incomingRequests;
        S.summary = d; updateBadges();
        if (changed && S.route === "messages") loadMessages();
        if (changed && S.route === "friends") loadFriends();
      }, function () {});
      if (S.route === "messages" && S.activeChat) {
        api("GET", "/api/messages/" + encodeURIComponent(S.activeChat)).then(function (d) {
          var c = S.chatCache[String(S.activeChat)];
          var prev = c && c.messages ? c.messages.length : -1;
          S.chatCache[String(S.activeChat)] = d;
          if ((d.messages || []).length !== prev && S.route === "messages") render();
        }, function () {});
      }
    }, 12000);
  }
  function stopPolling() { if (pollTimer) { clearInterval(pollTimer); pollTimer = null; } }

  /* ============================== экран входа ============================== */

  var authState = { tab: "login", error: "", fields: {}, busy: false };

  function viewAuth() {
    var tab = authState.tab;
    var f = authState.fields;
    return '<div class="auth">' +
      '<div class="auth-brand">' +
        '<div class="auth-logo"><span class="logo-mark">' + LOGO_MARK + '</span><span class="auth-word">VibeLink</span></div>' +
        '<p class="auth-sub">Общайтесь, делитесь и будьте на связи. Создатель — <b>' + esc(CREATOR) + "</b></p>" +
      "</div>" +
      '<div class="auth-card">' +
        '<div class="auth-side">' +
          "<h1>Добро пожаловать в VibeLink</h1>" +
          "<p>Полноценная соцсеть: каждый регистрируется сам, у каждого свой профиль, друзья, записи и переписка.</p>" +
          '<ul class="auth-points">' +
            "<li>Своя лента: посты с фото, лайки и комментарии</li>" +
            "<li>Друзья: заявки, подтверждения, общие связи</li>" +
            "<li>Личные сообщения и уведомления</li>" +
            "<li>Регистрируйтесь и зовите друзей</li>" +
          "</ul>" +
        "</div>" +
        '<div class="auth-form">' +
          '<div class="auth-tabs" role="tablist">' +
            '<button type="button" class="auth-tab" role="tab" aria-selected="' + (tab === "login") + '" data-action="auth-tab" data-tab="login" id="tab-login">Вход</button>' +
            '<button type="button" class="auth-tab" role="tab" aria-selected="' + (tab === "register") + '" data-action="auth-tab" data-tab="register" id="tab-register">Регистрация</button>' +
          "</div>" +
          (tab === "login" ? formLogin(f) : formRegister(f)) +
        "</div>" +
      "</div>" +
      '<div class="auth-foot">VibeLink · создатель — ' + esc(CREATOR) + "</div>" +
    "</div>";
  }

  function authErr() {
    return '<p class="form-err" id="auth-err" role="alert">' + esc(authState.error || "") + "</p>";
  }

  function formLogin(f) {
    return '<form id="login-form" data-form="login" novalidate>' +
      '<h2 id="auth-title">Вход в аккаунт</h2>' +
      '<p class="lead">Рады видеть снова. Введите email и пароль.</p>' +
      '<div class="field"><label for="li-email">Email</label><input id="li-email" name="email" type="email" autocomplete="email" placeholder="you@example.ru" value="' + esc(f.email || "") + '"></div>' +
      '<div class="field"><label for="li-pass">Пароль</label><input id="li-pass" name="password" type="password" autocomplete="current-password" placeholder="Ваш пароль"></div>' +
      authErr() +
      '<button type="submit" class="btn btn-block" id="login-btn">Войти</button>' +
    "</form>";
  }

  function formRegister(f) {
    return '<form id="reg-form" data-form="register" novalidate>' +
      '<h2 id="auth-title">Создать аккаунт</h2>' +
      '<p class="lead">Своё имя, свой профиль — и вы во VibeLink.</p>' +
      '<div class="field"><label for="r-name">Имя и фамилия</label><input id="r-name" name="name" type="text" autocomplete="name" maxlength="40" placeholder="Например, Егор Лебедев" value="' + esc(f.name || "") + '"></div>' +
      '<div class="field"><label for="r-email">Email</label><input id="r-email" name="email" type="email" autocomplete="email" maxlength="120" placeholder="you@example.ru" value="' + esc(f.email || "") + '"></div>' +
      '<div class="field-row">' +
        '<div class="field"><label for="r-pass">Пароль</label><input id="r-pass" name="password" type="password" autocomplete="new-password" placeholder="не короче 6 символов"></div>' +
        '<div class="field"><label for="r-pass2">Ещё раз</label><input id="r-pass2" name="password2" type="password" autocomplete="new-password" placeholder="повторите пароль"></div>' +
      "</div>" +
      authErr() +
      '<button type="submit" class="btn btn-block" id="reg-btn">Зарегистрироваться</button>' +
    "</form>";
  }

  /* ============================== каркас приложения ============================== */

  function shell(content, opts) {
    opts = opts || {};
    var u = S.user;
    var r = S.route;
    var unread = S.summary.unreadMessages || 0;
    var reqs = S.summary.incomingRequests || 0;
    var notifN = reqs;
    return '<header class="topbar"><div class="topbar-in">' +
        '<a class="top-brand" href="#/feed" aria-label="VibeLink — на главную"><span class="logo-mark">' + LOGO_MARK + "</span><b>VibeLink</b></a>" +
        '<form class="top-search" id="top-search" role="search"><input id="top-q" name="q" type="search" placeholder="Найти людей" aria-label="Найти людей" value="' + esc(opts.query != null ? opts.query : S.usersQuery) + '" autocomplete="off"><button type="submit" aria-label="Искать">' + icon("search", 18) + "</button></form>" +
        '<nav class="top-nav" aria-label="Основная навигация">' +
          '<a class="top-link' + (r === "profile" ? " is-active" : "") + '" href="#/profile">' + avatarHTML(u, 26) + '<span class="txt">' + esc(u.name) + "</span></a>" +
          '<a class="top-link' + (r === "feed" ? " is-active" : "") + '" href="#/feed"><span class="txt">Главная</span></a>' +
          '<a class="top-link' + (r === "friends" ? " is-active" : "") + '" href="#/friends"><span class="txt">Друзья</span>' + (reqs ? '<span class="badge" id="badge-friends">' + reqs + "</span>" : "") + "</a>" +
          '<a class="top-link' + (r === "messages" ? " is-active" : "") + '" href="#/messages" aria-label="Сообщения">' + icon("messages", 20) + '<span class="txt">Сообщения</span><span class="badge" id="badge-msg"' + (unread ? "" : " hidden") + ">" + (unread > 99 ? "99+" : unread) + "</span></a>" +
          '<a class="top-link' + (r === "notifications" ? " is-active" : "") + '" href="#/notifications" aria-label="Уведомления">' + icon("bell", 20) + '<span class="badge" id="badge-notif"' + (notifN ? "" : " hidden") + ">" + notifN + "</span></a>" +
          '<button type="button" class="top-link top-logout" data-action="logout">Выйти</button>' +
        "</nav>" +
      "</div></header>" +
      '<div class="layout">' +
        '<aside class="sidebar" aria-label="Меню">' +
          '<a class="side-me" href="#/profile">' + avatarHTML(u, 36) + "<span>" + esc(u.name) + "</span></a>" +
          '<ul class="side-nav">' +
            '<li><a class="side-link' + (r === "feed" ? " is-active" : "") + '" href="#/feed">' + icon("feed") + "Моя лента</a></li>" +
            '<li><a class="side-link' + (r === "friends" ? " is-active" : "") + '" href="#/friends">' + icon("friends") + 'Мои друзья' + (reqs ? '<span class="badge" id="side-badge-friends">' + reqs + "</span>" : "") + "</a></li>" +
            '<li><a class="side-link' + (r === "messages" ? " is-active" : "") + '" href="#/messages">' + icon("messages") + 'Мои сообщения' + (unread ? '<span class="badge" id="side-badge-msg">' + unread + "</span>" : "") + "</a></li>" +
            '<li><a class="side-link' + (r === "notifications" ? " is-active" : "") + '" href="#/notifications">' + icon("bell") + "Уведомления</a></li>" +
            '<li><a class="side-link' + (r === "profile" ? " is-active" : "") + '" href="#/profile">' + icon("users") + "Мой профиль</a></li>" +
          "</ul>" +
          '<div class="side-rule"></div>' +
          '<a class="side-link' + (opts.feedFilter ? " is-active" : "") + '" href="#/feed/' + esc(u.id) + '">' + icon("photo") + "Мои записи</a>" +
          '<div class="side-credit">VibeLink · создатель<br><b>' + esc(CREATOR) + "</b></div>" +
        "</aside>" +
        '<main class="center" id="main"><div class="center-in">' + content + '<div class="credit-bar">VibeLink — социальная сеть · <b>Создатель — ' + esc(CREATOR) + "</b></div></div></main>" +
        '<aside class="rightcol" aria-label="Контакты">' + rightColumn(unread) + "</aside>" +
      "</div>";
  }

  function rightColumn(unread) {
    var friends = (S.friends && S.friends.friends) || [];
    var online = friends.filter(function (f) { return f.online; });
    var others = friends.filter(function (f) { return !f.online; });
    var list = friends.slice().sort(function (a, b) { return (b.online ? 1 : 0) - (a.online ? 1 : 0); });
    var peopleHTML = list.length
      ? list.slice(0, 14).map(function (p) {
          return '<li class="person">' + avatarHTML(p, 34) +
            '<span class="pinfo"><a class="pname" href="#/user/' + p.id + '">' + esc(p.name) + '</a><span class="pstatus' + (p.online ? " on" : "") + '"><span class="online-dot' + (p.online ? " on" : "") + '"></span>' + (p.online ? "Web" : esc(timeAgo(p.lastSeen) + " назад")) + "</span></span>" +
            '<span class="pact"><button type="button" class="btn btn-soft btn-sm" data-action="open-chat" data-id="' + p.id + '" aria-label="Написать ' + esc(p.name) + '">' + icon("messages", 15) + "</button></span></li>";
        }).join("")
      : '<li class="small muted" style="padding:6px 4px">Добавьте друзей — и они появятся здесь.</li>';
    return '<div class="rblock">' +
        "<h3>Чаты" + (unread ? " · новые " + unread : "") + "</h3>" +
        '<div class="person"><span class="ava" style="--sz:34px;background:#4267b2">' + icon("messages", 18) + '</span><span class="pinfo"><a class="pname" href="#/messages">Мои сообщения</a><span class="pstatus">переписка с друзьями</span></span>' + (unread ? '<span class="badge">' + unread + "</span>" : "") + "</div>" +
      "</div>" +
      '<div class="rblock">' +
        "<h3>Друзья онлайн (" + online.length + ")</h3>" +
        '<ul class="people">' + peopleHTML + "</ul>" +
        (friends.length > 14 ? '<a class="r-more" href="#/friends">Показать всех друзей (' + friends.length + ") →</a>" : (friends.length ? "" : '<a class="r-more" href="#/friends">Найти друзей →</a>')) +
      "</div>" +
      '<div class="rblock">' +
        "<h3>Поиск людей</h3>" +
        '<p class="small muted" style="margin:0 2px 6px">Ищите по имени или городу — сверху или на странице друзей.</p>' +
        '<a class="btn btn-ghost btn-sm" href="#/friends" id="all-people-link">Все люди VibeLink</a>' +
      "</div>";
  }

  /* ============================== рендер по маршруту ============================== */

  function render() {
    if (!S.user) { app.innerHTML = viewAuth(); afterRender(); return; }
    var content = "";
    if (S.route === "feed") content = viewFeed();
    else if (S.route === "friends") content = viewFriends();
    else if (S.route === "messages") content = viewMessages();
    else if (S.route === "notifications") content = viewNotifications();
    else if (S.route === "user") content = viewUser();
    else content = viewProfile();
    app.innerHTML = shell(content, { query: S.usersQuery, feedFilter: S.feedFilter });
    afterRender();
  }

  function renderFeedOnly() {
    if (S.route !== "feed" || !$("#feed-list")) { render(); return; }
    var fl = $("#feed-list");
    if (fl) fl.innerHTML = feedListHTML();
    afterRender();
  }

  function feedListHTML() {
    if (S.feedLoading && !S.feed.length) return '<div class="empty">Загружаем ленту…</div>';
    if (!S.feed.length) {
      return '<div class="empty"><b>Пока ни одной записи</b>Напишите первую — её увидят все, кто зайдёт во VibeLink.</div>';
    }
    return S.feed.map(postHTML).join("");
  }

  function afterRender() {
    // фокус в поле ввода комментария, если пользователь туда печатал
    if (S.focusSel) {
      var el = $(S.focusSel);
      S.focusSel = "";
      if (el) { try { el.focus(); if (el.setSelectionRange && el.value) el.setSelectionRange(el.value.length, el.value.length); } catch (e) {} }
    }
    updateBadges();
  }

  /* ============================== лента ============================== */

  function viewFeed() {
    var isMine = S.feedFilter && String(S.feedFilter) === String(S.user.id);
    var c = S.composer;
    var composer =
      '<div class="card" style="overflow:hidden">' +
        '<div class="quick-tabs" role="tablist" aria-label="Создать запись">' +
          '<button type="button" class="quick-tab' + (c.tab === "status" ? " is-active" : "") + '" role="tab" aria-selected="' + (c.tab === "status") + '" data-action="composer-tab" data-tab="status">' + icon("edit", 16) + 'Обновить статус</button>' +
          '<button type="button" class="quick-tab' + (c.tab === "photo" ? " is-active" : "") + '" role="tab" aria-selected="' + (c.tab === "photo") + '" data-action="composer-tab" data-tab="photo">' + icon("photo", 16) + 'Добавить фото</button>' +
        "</div>" +
        '<div class="composer">' +
          '<div class="composer-top">' + avatarHTML(S.user, 36) +
            '<textarea id="composer-text" placeholder="' + (isMine ? "Что у вас нового?" : "Что у вас на уме?") + '" maxlength="2000" aria-label="Текст записи">' + esc(c.text) + "</textarea>" +
          "</div>" +
          (c.image ? '<div class="composer-photo"><img src="' + esc(c.image) + '" alt="Прикреплённое фото"><button type="button" data-action="remove-composer-photo" aria-label="Убрать фото">×</button></div>' : "") +
          '<div class="composer-bar">' +
            '<label class="composer-tool file-btn">' + icon("camera", 16) + 'Фото и видео (JPG/PNG)<input type="file" id="composer-file" accept="image/jpeg,image/png,image/webp" aria-label="Прикрепить фото к записи"></label>' +
            '<span class="grow"></span>' +
            '<select class="composer-vis" id="composer-vis" aria-label="Кто увидит запись"><option value="public"' + (c.visibility === "public" ? " selected" : "") + '>🌍 Все</option><option value="friends"' + (c.visibility === "friends" ? " selected" : "") + '>👥 Только друзья</option></select>' +
            '<button type="button" class="btn" id="composer-post" data-action="publish">Опубликовать</button>' +
          "</div>" +
          '<p class="composer-err" id="composer-err" role="alert">' + esc(c.error || "") + "</p>" +
        "</div>" +
      "</div>";
    var head = isMine
      ? '<div class="card-head"><h2>Мои записи</h2><a class="btn-link" href="#/feed">← Вся лента</a></div>'
      : "";
    return head + composer + '<div class="card" id="feed-list">' + feedListHTML() + "</div>";
  }

  function feedListHTML() {
    if (S.feedLoading && !S.feed.length) return '<div class="empty">Загружаем ленту…</div>';
    if (!S.feed.length) {
      return '<div class="empty"><b>Пока ни одной записи</b>Напишите первую — её увидят все, кто зайдёт во VibeLink.</div>';
    }
    return S.feed.map(postHTML).join("");
  }

  function postHTML(p) {
    var mine = p.author.id === S.user.id;
    var vis = p.visibility === "friends"
      ? '<span class="post-vis" title="Видно только друзьям">' + icon("lock", 13) + "друзья</span>"
      : '<span class="post-vis" title="Видно всем">' + icon("globe", 13) + "все</span>";
    var likedText = "";
    if (p.likes > 0) {
      var names = p.likedBy.slice(0, 2).join(", ");
      likedText = '<span class="post-likes"><span class="like-dot">' + icon("like", 11) + "</span>" + (p.likes <= 2 || p.likedBy.length <= 2 ? esc(p.likedBy.join(", ")) : esc(names) + " и ещё " + (p.likes - 2)) + "</span>";
    } else {
      likedText = '<span></span>';
    }
    var commentsHTML = "";
    if (p.comments.length) {
      commentsHTML = '<div class="post-comments" id="comments-' + p.id + '">' +
        p.comments.map(function (c) {
          return '<div class="comment">' + avatarHTML(c.user, 30) + '<div class="comment-bubble"><b>' + esc(c.user.name) + "</b><span>" + esc(c.text) + "</span></div><span class=\"comment-time\">" + esc(timeAgo(c.createdAt)) + "</span></div>";
        }).join("") + commentsFormHTML(p) + "</div>";
    } else {
      commentsHTML = '<div class="post-comments" id="comments-' + p.id + '" hidden>' + commentsFormHTML(p) + "</div>";
    }
    return '<article class="post" data-post="' + p.id + '">' +
      '<div class="post-head">' +
        avatarHTML(p.author, 40) +
        '<div class="who"><a class="post-author" href="#/user/' + p.author.id + '">' + esc(p.author.name) + '</a><div class="post-meta"><span title="' + esc(new Date(p.createdAt).toLocaleString("ru-RU")) + '">' + esc(timeAgo(p.createdAt)) + '</span><span class="sep">·</span>' + vis + "</div></div>" +
        (mine ? '<button type="button" class="post-del" data-action="delete-post" data-id="' + p.id + '" aria-label="Удалить запись">Удалить</button>' : "") +
      "</div>" +
      (p.text ? '<p class="post-text">' + esc(p.text) + "</p>" : "") +
      (p.image ? '<img class="post-img" src="' + esc(p.image) + '" alt="Фото в записи" data-action="lightbox">' : "") +
      '<div class="post-stats">' + likedText + '<span>' + (p.comments.length ? "Комментариев: " + p.comments.length : "") + "</span></div>" +
      '<div class="post-actions">' +
        '<button type="button" class="post-btn' + (p.likedByMe ? " is-on" : "") + '" data-action="like" data-id="' + p.id + '" aria-pressed="' + (p.likedByMe ? "true" : "false") + '">' + icon("like", 16) + "Нравится</button>" +
        '<button type="button" class="post-btn" data-action="toggle-comments" data-id="' + p.id + '">' + icon("comment", 16) + "Комментировать</button>" +
        '<button type="button" class="post-btn" data-action="share" data-id="' + p.id + '">' + icon("share", 16) + "Поделиться</button>" +
      "</div>" +
      commentsHTML +
    "</article>";
  }

  function commentsFormHTML(p) {
    var draft = S.commentDraft[p.id] || "";
    return '<form class="comment-form" data-form="comment" data-id="' + p.id + '" novalidate>' +
      avatarHTML(S.user, 30) +
      '<label class="sr" for="comment-input-' + p.id + '">Комментарий</label>' +
      '<input id="comment-input-' + p.id + '" name="text" type="text" maxlength="500" placeholder="Написать комментарий…" value="' + esc(draft) + '" autocomplete="off">' +
      '<button type="submit" class="btn btn-sm">Отправить</button>' +
    "</form>";
  }

  function replacePostInState(updated) {
    if (!updated) return;
    S.feed = S.feed.map(function (p) { return p.id === updated.id ? updated : p; });
    if (S.profilePosts.key) S.profilePosts.list = S.profilePosts.list.map(function (p) { return p.id === updated.id ? updated : p; });
  }
  function removePostFromState(id) {
    S.feed = S.feed.filter(function (p) { return p.id !== id; });
    S.profilePosts.list = S.profilePosts.list.filter(function (p) { return p.id !== id; });
  }

  /* ============================== друзья ============================== */

  function viewFriends() {
    var d = S.friends;
    var tab = S.friendsTab || "all";
    if (!d) return '<div class="card"><div class="empty">Загружаем друзей…</div></div>';
    if (S.peopleSearch) return viewPeopleSearch();
    var incoming = d.incoming || [], outgoing = d.outgoing || [], friends = d.friends || [], suggestions = d.suggestions || [];
    // полный список участников для вкладок «Все люди» / «Возможные друзья» (без дублей с друзьями и заявками)
    if ((tab === "all" || tab === "suggestions") && Array.isArray(S.allUsers) && S.allUsers.length) {
      var rel = {};
      [].concat(friends, incoming, outgoing).forEach(function (u) { rel[String(u.id)] = true; });
      var seenIds = {};
      suggestions = S.allUsers.filter(function (u) {
        var k = String(u.id);
        if (rel[k] || seenIds[k]) return false;
        seenIds[k] = true;
        return true;
      });
    }
    var counts = { all: friends.length + incoming.length + outgoing.length + suggestions.length, friends: friends.length, suggestions: suggestions.length, incoming: incoming.length, outgoing: outgoing.length };
    var tabsHTML = '<div class="tabs" role="tablist">' +
      [["all", "Все люди"], ["friends", "Мои друзья"], ["suggestions", "Возможные друзья"], ["incoming", "Входящие заявки"], ["outgoing", "Исходящие"]].map(function (t) {
        return '<button type="button" class="tab" role="tab" aria-selected="' + (tab === t[0]) + '" data-action="friends-tab" data-tab="' + t[0] + '">' + t[1] + '<span class="n">' + counts[t[0]] + "</span></button>";
      }).join("") + "</div>";
    var body = "";
    if (tab === "incoming") {
      body = incoming.length
        ? '<div class="cards">' + incoming.map(function (u) { return userCard(u, "incoming"); }).join("") + "</div>"
        : '<div class="empty"><b>Входящих заявок нет</b>Когда кто-то захочет добавить вас в друзья, заявка появится здесь.</div>';
    } else if (tab === "outgoing") {
      body = outgoing.length
        ? '<div class="cards">' + outgoing.map(function (u) { return userCard(u, "outgoing"); }).join("") + "</div>"
        : '<div class="empty"><b>Исходящих заявок нет</b>Найдите людей в списке и отправьте заявку.</div>';
    } else if (tab === "friends") {
      body = friends.length
        ? '<div class="cards">' + friends.map(function (u) { return userCard(u, "friends"); }).join("") + "</div>"
        : '<div class="empty"><b>В друзьях пока никого</b>Откройте «Возможные друзья» и добавьте тех, с кем хотите общаться.</div>';
    } else if (tab === "suggestions") {
      body = suggestions.length
        ? '<div class="cards">' + suggestions.map(function (u) { return userCard(u, "none"); }).join("") + "</div>"
        : '<div class="empty"><b>Вы уже со всеми</b>В VibeLink пока больше нет новых регистраций.</div>';
    } else {
      var all = [].concat(friends.map(function (u) { return [u, "friends"]; }), incoming.map(function (u) { return [u, "incoming"]; }), outgoing.map(function (u) { return [u, "outgoing"]; }), suggestions.map(function (u) { return [u, "none"]; }));
      body = all.length
        ? '<div class="cards">' + all.map(function (x) { return userCard(x[0], x[1]); }).join("") + "</div>"
        : '<div class="empty"><b>Пока только вы</b>Позовите друзей — они зарегистрируются сами и появятся здесь.</div>';
    }
    return '<div class="card">' +
      '<div class="card-head"><h2>Друзья</h2><span class="small muted">Всего участников: ' + (counts.all + 1) + "</span></div>" +
      tabsHTML + body +
    "</div>";
  }

  function viewPeopleSearch() {
    var q = (S.peopleQuery || "").trim();
    var body;
    if (!S.usersLoaded) body = '<div class="empty">Ищем людей…</div>';
    else if (!S.users.length) body = '<div class="empty"><b>Никого не нашли</b>' + (q ? "По запросу «" + esc(q) + "» никого нет. Попробуйте другое имя или город." : "В VibeLink пока никто не зарегистрировался.") + "</div>";
    else body = '<div class="cards">' + S.users.map(function (u) { return userCard(u, u.relation, true); }).join("") + "</div>";
    return '<div class="card">' +
      '<div class="card-head"><h2>Поиск людей</h2><button type="button" class="btn-link" data-action="people-tab">← Назад к друзьям</button></div>' +
      '<div class="search-row">' +
        '<label class="sr" for="people-q">Имя или город</label>' +
        '<input id="people-q" type="search" placeholder="Имя или город" value="' + esc(q) + '" autocomplete="off">' +
        '<button type="button" class="btn" data-action="find-people">Найти</button>' +
        '<button type="button" class="btn btn-ghost" data-action="people-tab">Сбросить</button>' +
      "</div>" +
      '<p class="small muted" style="margin:10px 14px 0">Найдено: ' + S.users.length + ' из ' + S.usersTotal + " участников VibeLink</p>" +
      body +
    "</div>";
  }

  /* ============================== статус отношений ============================== */

  var RELATIONSHIP_OPTIONS = [
    { value: "", label: "Не указан" },
    { value: "interested", label: "Интересуюсь" },
    { value: "not_interested", label: "Не интересуюсь" },
    { value: "taken", label: "Есть пара" }
  ];

  function relationshipInfo(value) {
    for (var i = 0; i < RELATIONSHIP_OPTIONS.length; i++) {
      if (RELATIONSHIP_OPTIONS[i].value === value) return RELATIONSHIP_OPTIONS[i];
    }
    return RELATIONSHIP_OPTIONS[0];
  }

  function relationshipBadge(value) {
    var info = relationshipInfo(value);
    if (!info.value) return "";
    return '<span class="relb relb-' + esc(info.value) + '">' + esc(info.label) + "</span>";
  }

  function userCard(u, rel, searching) {
    var actions = "";
    var tag = "";
    if (rel === "friends") {
      tag = '<span class="rel-tag">Вы друзья</span>';
      actions = '<button type="button" class="btn btn-ghost btn-sm" data-action="start-chat" data-id="' + u.id + '">' + icon("messages", 15) + 'Сообщение</button><button type="button" class="btn btn-danger-ghost btn-sm" data-action="remove-friend" data-id="' + u.id + '">Удалить из друзей</button>';
    } else if (rel === "incoming") {
      tag = '<span class="rel-tag">Хочет добавить вас</span>';
      actions = '<button type="button" class="btn btn-sm" data-action="accept-friend" data-id="' + u.id + '">Принять</button><button type="button" class="btn btn-ghost btn-sm" data-action="decline-friend" data-id="' + u.id + '">Отклонить</button>';
    } else if (rel === "outgoing") {
      tag = '<span class="rel-tag">Заявка отправлена</span>';
      actions = '<button type="button" class="btn btn-ghost btn-sm" data-action="remove-friend" data-id="' + u.id + '">Отменить</button>';
    } else {
      tag = '<span class="rel-tag">Можно подружиться</span>';
      actions = '<button type="button" class="btn btn-sm" data-action="add-friend" data-id="' + u.id + '">' + icon("plus", 15) + 'Добавить в друзья</button>';
    }
    return '<div class="ucard" style="' + (searching ? "" : "") + '">' +
      '<a href="#/user/' + u.id + '" aria-label="Профиль: ' + esc(u.name) + '">' + avatarHTML(u, 72) + "</a>" +
      '<a class="uc-name" href="#/user/' + u.id + '">' + esc(u.name) + "</a>" +
      '<span class="uc-city">' + esc(u.city || "Город не указан") + '</span>' +
      (relationshipBadge(u.relationship) ? '<span class="uc-rel">' + relationshipBadge(u.relationship) + "</span>" : "") +
      '<span class="pstatus' + (u.online ? " on" : "") + '" style="font-size:11.5px;color:' + (u.online ? "#2e9e4f" : "#8d949e") + '"><span class="online-dot' + (u.online ? " on" : "") + '"></span>' + (u.online ? "Web" : esc(onlineLabel(u))) + "</span>" +
      tag +
      '<div class="uc-actions">' + actions + "</div>" +
    "</div>";
  }

  /* ============================== сообщения ============================== */

  function viewMessages() {
    var conv = S.conversations;
    var active = S.activeChat;
    if (!active && S.param) active = S.param;
    var listHTML = conv.length
      ? conv.map(function (c) {
          return '<button type="button" class="conv' + (String(c.user.id) === String(active) ? " is-active" : "") + '" data-action="open-conversation" data-id="' + c.user.id + '">' +
            avatarHTML(c.user, 38) +
            '<span class="cinfo"><span class="cname">' + esc(c.user.name) + '</span><span class="clast">' + (c.last.mine ? "Вы: " : "") + esc(c.last.text) + "</span></span>" +
            (c.unread ? '<span class="badge">' + c.unread + "</span>" : "") +
          "</button>";
        }).join("")
      : '<div class="empty">Сообщений пока нет.<br>Откройте профиль друга и напишите первым.</div>';
    var pane = "";
    if (active) {
      var convHit = conv.filter(function (c) { return String(c.user.id) === String(active); })[0];
      if (convHit && convHit.unread) { convHit.unread = 0; }
      var cache = S.chatCache[String(active)];
      if (!cache) {
        pane = '<div class="thread-pane"><div class="empty">Загружаем переписку…</div></div>';
      } else {
        var u = cache.user;
        var rel = cache.relation;
        var act = rel === "friends"
          ? '<a class="btn btn-ghost btn-sm" href="#/user/' + u.id + '">Профиль</a>'
          : (rel === "outgoing" ? '<span class="rel-tag">Заявка отправлена</span><a class="btn btn-ghost btn-sm" href="#/user/' + u.id + '">Профиль</a>' : '<button type="button" class="btn btn-sm" data-action="add-friend" data-id="' + u.id + '">Добавить в друзья</button><a class="btn btn-ghost btn-sm" href="#/user/' + u.id + '">Профиль</a>');
        var msgs = cache.messages || [];
        pane = '<div class="thread-pane">' +
          '<div class="thread-head">' + avatarHTML(u, 36) + '<span class="tname">' + esc(u.name) + '</span><span class="pstatus' + (u.online ? " on" : "") + '"><span class="online-dot' + (u.online ? " on" : "") + '"></span>' + (u.online ? "Web" : esc(onlineLabel(u))) + '</span><span class="thead-actions">' + act + "</span></div>" +
          '<div class="thread-body" id="thread-body">' + (msgs.length
            ? msgs.map(function (m) {
                return '<div class="bubble-row' + (m.mine ? " mine" : "") + '">' + avatarHTML(m.mine ? S.user : u, 28) + '<div><div class="bubble">' + esc(m.text) + '</div><div class="bubble-time" title="' + esc(new Date(m.createdAt).toLocaleString("ru-RU")) + '">' + (m.mine ? "Вы · " : "") + esc(clockTime(m.createdAt)) + "</div></div></div>";
              }).join("")
            : '<div class="empty">Переписка пуста. Напишите первым!</div>') + "</div>" +
          '<form class="thread-form" id="thread-form" data-form="thread" novalidate>' +
            '<label class="sr" for="thread-input">Сообщение для ' + esc(u.name) + '</label>' +
            '<input id="thread-input" name="text" type="text" maxlength="1000" placeholder="Напишите сообщение…" value="' + esc(S.threadDraft) + '" autocomplete="off">' +
            '<button type="submit" class="btn">' + icon("send", 16) + "Отправить</button>" +
          "</form>" +
          '<p class="thread-err" id="thread-err" role="alert">' + esc(S.threadError || "") + "</p>" +
        "</div>";
      }
    } else {
      pane = '<div class="empty"><b>Выберите диалог</b>Слева — ваши переписки. Или найдите друга и напишите ему первым.</div>';
    }
    return '<div class="card">' +
      '<div class="card-head"><h2>Сообщения</h2><span class="small muted">' + (conv.length ? "Диалогов: " + conv.length : "") + "</span></div>" +
      '<div class="msg-layout"><div class="conv-list" aria-label="Диалоги">' + listHTML + "</div>" + pane + "</div>" +
    "</div>";
  }

  /* ============================== уведомления ============================== */

  function viewNotifications() {
    var items = S.notifications;
    var html = items.length
      ? items.map(function (n) {
          var fresh = !S.notifSeen && n.type !== "friend_request" && n.createdAt > (S.lastSeenNotifs || 0);
          if (n.type === "friend_request") {
            return '<div class="notif is-new">' + avatarHTML(n.user, 40) +
              '<div class="ntext"><b>' + esc(n.user.name) + '</b> хочет добавить вас в друзья</div>' +
              '<span class="ntime">' + esc(timeAgo(n.createdAt)) + "</span>" +
              '<span class="nact"><button type="button" class="btn btn-sm" data-action="accept-friend" data-id="' + n.user.id + '">Принять</button><button type="button" class="btn btn-ghost btn-sm" data-action="decline-friend" data-id="' + n.user.id + '">Отклонить</button></span></div>';
          }
          if (n.type === "like") {
            return '<div class="notif">' + avatarHTML(n.user, 40) +
              '<div class="ntext"><b><a href="#/user/' + n.user.id + '">' + esc(n.user.name) + "</a></b> нравится ваша запись" + (n.post.text ? ': «' + esc(n.post.text) + "»" : "") + "</div>" +
              '<span class="ntime">' + esc(timeAgo(n.createdAt)) + "</span></div>";
          }
          return '<div class="notif">' + avatarHTML(n.user, 40) +
            '<div class="ntext"><b><a href="#/user/' + n.user.id + '">' + esc(n.user.name) + "</a></b> прокомментировал(а) вашу запись: «" + esc(n.text) + "»</div>" +
            '<span class="ntime">' + esc(timeAgo(n.createdAt)) + "</span></div>";
        }).join("")
      : '<div class="empty"><b>Уведомлений пока нет</b>Здесь появятся заявки в друзья, лайки и комментарии к вашим записям.</div>';
    return '<div class="card"><div class="card-head"><h2>Уведомления</h2><span class="small muted">' + items.length + "</span></div>" + html + "</div>";
  }

  /* ============================== профиль (свой и чужой) ============================== */

  function profilePostList(key, posts) {
    if (S.profilePosts.key !== key) return '<div class="empty">Загружаем записи…</div>';
    if (!posts.length) return '<div class="empty"><b>Записей пока нет</b></div>';
    return posts.map(postHTML).join("");
  }

  function profileCard(d, postsKey, posts) {
    var u = d.user;
    var rel = d.relation;
    var actions = "";
    if (d.isSelf) {
      actions = '<button type="button" class="btn" data-action="edit-profile">' + icon("edit", 16) + 'Редактировать профиль</button>' +
        '<button type="button" class="btn btn-ghost" data-action="edit-avatar">' + icon("camera", 16) + 'Сменить аватар</button>' +
        '<a class="btn btn-ghost" href="#/feed">Написать запись</a>';
    } else if (rel === "friends") {
      actions = '<button type="button" class="btn" data-action="start-chat" data-id="' + u.id + '">' + icon("messages", 16) + 'Сообщение</button><button type="button" class="btn btn-danger-ghost" data-action="remove-friend" data-id="' + u.id + '">Удалить из друзей</button>';
    } else if (rel === "incoming") {
      actions = '<button type="button" class="btn" data-action="accept-friend" data-id="' + u.id + '">Принять заявку</button><button type="button" class="btn btn-ghost" data-action="decline-friend" data-id="' + u.id + '">Отклонить</button>';
    } else if (rel === "outgoing") {
      actions = '<button type="button" class="btn btn-ghost" data-action="remove-friend" data-id="' + u.id + '">Отменить заявку</button><span class="rel-tag">Заявка отправлена</span>';
    } else {
      actions = '<button type="button" class="btn" data-action="add-friend" data-id="' + u.id + '">' + icon("plus", 16) + 'Добавить в друзья</button><button type="button" class="btn btn-ghost" data-action="start-chat" data-id="' + u.id + '">' + icon("messages", 16) + 'Написать</button>';
    }
    var friendsBlock = (d.friends || []).length
      ? '<div class="profile-friends">' + d.friends.map(function (f) { return '<a class="pfriend" href="#/user/' + f.id + '">' + avatarHTML(f, 24) + esc(f.name) + "</a>"; }).join("") + (d.friendsCount > d.friends.length ? '<span class="small muted" style="align-self:center">и ещё ' + (d.friendsCount - d.friends.length) + "</span>" : "") + "</div>"
      : '<div class="profile-friends"><span class="small muted">Друзья появятся, когда вы их добавите.</span></div>';
    return '<div class="card" style="overflow:hidden">' +
      '<div class="profile-cover"></div>' +
      '<div class="profile-top">' + avatarHTML(u, 96) +
        '<div class="profile-id"><h1 class="profile-name" id="main-title">' + esc(u.name) + '</h1><p class="profile-sub">' + (d.isSelf ? "Это вы" : (rel === "friends" ? "У вас в друзьях" : rel === "incoming" ? "Хочет добавить вас в друзья" : rel === "outgoing" ? "Вы отправили заявку" : "Участник VibeLink")) + (u.city ? " · " + esc(u.city) : "") + '</p><p class="profile-sub"><span class="pstatus' + (u.online ? " on" : "") + '"><span class="online-dot' + (u.online ? " on" : "") + '"></span>' + (u.online ? "Web · в сети" : esc(onlineLabel(u))) + " · в VibeLink с " + esc(new Date(u.createdAt || Date.now()).toLocaleDateString("ru-RU")) + "</span></p></div>" +
      "</div>" +
      '<div class="profile-actions">' + actions + "</div>" +
      '<div class="profile-stats"><span class="pstat"><b>' + d.friendsCount + '</b>друзей</span><span class="pstat"><b>' + d.postsCount + '</b>записей</span><span class="pstat"><b>' + (u.online ? "online" : "—") + "</b>статус</span></div>" +
      '<div class="profile-rel"><span class="profile-rel-label">Статус отношений:</span> ' + (relationshipInfo(u.relationship).value
        ? relationshipBadge(u.relationship)
        : '<span class="small muted">' + (d.isSelf ? 'не указан — выберите в «Редактировать профиль»' : "не указан") + "</span>") + "</div>" +
      (u.bio ? '<p class="profile-bio">' + esc(u.bio) + "</p>" : (d.isSelf ? '<p class="profile-bio muted">Расскажите о себе в «Редактировать профиль» — это увидят друзья.</p>' : "")) +
      '<div class="card-head" style="border-top:1px solid var(--line);border-bottom:0;padding-bottom:6px"><h3>Друзья (' + d.friendsCount + ")</h3></div>" + friendsBlock +
    "</div>" +
    '<div class="card"><div class="card-head"><h2>Записи</h2><span class="small muted">' + (d.postsCount) + "</span></div><div id=\"feed-list\">" + profilePostList(postsKey, posts) + "</div></div>";
  }

  function viewUser() {
    if (!S.profile || S.profile.user.id !== Number(S.param)) return '<div class="card"><div class="empty">Загружаем профиль…</div></div>';
    if (S.profile.isSelf) { return viewProfile(); }
    return profileCard(S.profile, S.profilePosts.key, S.profilePosts.list);
  }

  function viewProfile() {
    if (!S.profile || !S.profile.isSelf) return '<div class="card"><div class="empty">Загружаем профиль…</div></div>';
    return profileCard(S.profile, S.profilePosts.key, S.profilePosts.list);
  }

  /* ============================== модальные окна ============================== */

  var modal = { open: false, mode: "", error: "", draft: {} };

  function openModal(mode, draft) {
    modal.open = true; modal.mode = mode; modal.error = ""; modal.draft = draft || {};
    renderModal();
  }
  function closeModal() {
    var m = document.getElementById("modal");
    if (m) m.remove();
    modal.open = false; modal.mode = ""; modal.error = "";
  }
  function renderModal() {
    var old = document.getElementById("modal");
    if (old) old.remove();
    if (!modal.open) return;
    var d = modal.draft;
    var title = modal.mode === "edit" ? "Редактировать профиль" : (modal.mode === "avatar" ? "Сменить аватар" : (modal.mode === "confirm" ? d.title : "Окно"));
    var body = "";
    if (modal.mode === "edit") {
      body = '<form id="edit-form" data-form="edit" novalidate>' +
        '<div class="field"><label for="e-name">Имя и фамилия</label><input id="e-name" name="name" maxlength="40" value="' + esc(d.name || "") + '"></div>' +
        '<div class="field"><label for="e-city">Город</label><input id="e-city" name="city" maxlength="60" value="' + esc(d.city || "") + '"></div>' +
        '<div class="field"><label for="e-rel">Статус отношений</label><select id="e-rel" name="relationship">' + RELATIONSHIP_OPTIONS.map(function (o) {
          return '<option value="' + esc(o.value) + '"' + ((d.relationship || "") === o.value ? " selected" : "") + ">" + esc(o.label) + "</option>";
        }).join("") + "</select></div>" +
        '<div class="field"><label for="e-bio">О себе</label><textarea id="e-bio" name="bio" rows="4" maxlength="300" placeholder="Пара слов о себе">' + esc(d.bio || "") + "</textarea></div>" +
        '<p class="form-err" id="modal-err" role="alert">' + esc(modal.error || "") + "</p>" +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button><button type="submit" class="btn">Сохранить</button></div>' +
      "</form>";
    } else if (modal.mode === "avatar") {
      body = '<form id="avatar-form" data-form="avatar" novalidate>' +
        '<div class="avatar-edit">' + avatarHTML({ name: S.user.name, avatar: d.preview || S.user.avatar }, 84) + '<div class="hint">JPG или PNG. Квадратное фото подойдёт лучше всего.</div></div>' +
        '<div class="field"><label for="t-avatar-url">Ссылка на картинку</label><input id="t-avatar-url" name="url" type="url" placeholder="https://…" value="' + esc(d.url || "") + '"></div>' +
        '<div class="modal-foot" style="justify-content:space-between;flex-wrap:wrap">' +
          '<label class="btn btn-ghost file-btn">' + icon("camera", 16) + 'Выбрать файл<input type="file" id="t-avatar-file" accept="image/jpeg,image/png,image/webp" aria-label="Загрузить фото с компьютера"></label>' +
          '<span><button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button> <button type="submit" class="btn">Сохранить аватар</button></span>' +
        "</div>" +
        '<p class="form-err" id="modal-err" role="alert">' + esc(modal.error || "") + "</p>" +
      "</form>";
    } else if (modal.mode === "confirm") {
      body = '<p style="margin:0 0 6px">' + esc(d.text || "") + '</p><p class="form-err" id="modal-err" role="alert"></p>' +
        '<div class="modal-foot"><button type="button" class="btn btn-ghost" data-action="close-modal">Отмена</button><button type="button" class="btn' + (d.danger ? " btn-danger" : "") + '" data-action="confirm-yes" id="confirm-yes">' + esc(d.ok || "Да") + "</button></div>";
    }
    var wrap = document.createElement("div");
    wrap.className = "modal"; wrap.id = "modal"; wrap.setAttribute("role", "dialog"); wrap.setAttribute("aria-modal", "true"); wrap.setAttribute("aria-labelledby", "modal-title");
    wrap.innerHTML = '<div class="modal-box"><div class="modal-head"><h2 id="modal-title">' + esc(title) + '</h2><button type="button" class="modal-x" data-action="close-modal" aria-label="Закрыть окно">×</button></div><div class="modal-body">' + body + "</div></div>";
    document.body.appendChild(wrap);
    var inp = wrap.querySelector("input, textarea, button.btn:not(.modal-x)");
    if (inp) { try { inp.focus(); } catch (e) {} }
  }

  function readImageFile(file, cb, fail) {
    if (!file) return;
    if (!/^image\/(jpeg|png|webp)$/.test(file.type)) { fail("Поддерживаются только JPG, PNG и WebP."); return; }
    if (file.size > 2.2 * 1024 * 1024) { fail("Файл больше 2,2 МБ — выберите картинку поменьше."); return; }
    var fr = new FileReader();
    fr.onload = function () { cb(String(fr.result)); };
    fr.onerror = function () { fail("Не удалось прочитать файл. Попробуйте другой."); };
    fr.readAsDataURL(file);
  }

  /* ============================== обработчики: клики ============================== */

  document.addEventListener("click", function (ev) {
    var t = ev.target.closest ? ev.target.closest("[data-action]") : null;
    if (!t) return;
    var action = t.getAttribute("data-action");
    var id = t.getAttribute("data-id");

    // ссылки-кнопки: разрешаем переход по href
    var href = t.getAttribute("href");

    if (action === "lightbox") {
      var lb = document.createElement("div"); lb.className = "lightbox"; lb.id = "lightbox"; lb.innerHTML = '<img src="' + esc(t.src) + '" alt="">';
      lb.addEventListener("click", function () { lb.remove(); });
      document.body.appendChild(lb); return;
    }
    if (!href) ev.preventDefault();

    if (action === "auth-tab") { authState.tab = t.getAttribute("data-tab"); authState.error = ""; render(); var ni = $(authState.tab === "login" ? "#li-email" : "#r-name"); if (ni) ni.focus(); return; }
    if (action === "logout") { doLogout(); return; }
    if (action === "composer-tab") {
      S.composer.tab = t.getAttribute("data-tab");
      if (S.composer.tab === "photo") setTimeout(function () { var f = $("#composer-file"); if (f) f.click(); }, 0);
      render(); return;
    }
    if (action === "remove-composer-photo") { S.composer.image = ""; render(); return; }
    if (action === "publish") { publishPost(); return; }
    if (action === "like") { toggleLike(id, t); return; }
    if (action === "toggle-comments") {
      var box = document.getElementById("comments-" + id);
      if (box) { box.hidden = !box.hidden; if (!box.hidden) { var ci = document.getElementById("comment-input-" + id); if (ci) ci.focus(); } }
      return;
    }
    if (action === "share") { sharePost(id); return; }
    if (action === "delete-post") { askDeletePost(id); return; }
    if (action === "friends-tab") { S.friendsTab = t.getAttribute("data-tab"); S.peopleSearch = false; S.peopleQuery = ""; S.usersQuery = ""; render(); if (S.friendsTab === "all") loadUsersForTab("all"); return; }
    if (action === "find-people") { doPeopleSearch(); return; }
    if (action === "people-tab") { S.friendsTab = "all"; S.peopleSearch = false; S.peopleQuery = ""; S.usersQuery = ""; S.users = []; render(); return; }
    if (action === "add-friend") { friendAction("request", id, t); return; }
    if (action === "accept-friend") { friendAction("accept", id, t); return; }
    if (action === "decline-friend") { friendAction("decline", id, t); return; }
    if (action === "remove-friend") { friendAction("remove", id, t); return; }
    if (action === "open-conversation") { S.activeChat = String(id); S.param = ""; S.threadError = ""; S.threadDraft = ""; location.hash = "#/messages/" + id; return; }
    if (action === "open-chat") { S.activeChat = String(id); S.param = ""; go("#/messages/" + id); return; }
    if (action === "start-chat") { if (href) return; S.activeChat = String(id); S.param = ""; go("#/messages/" + id); return; }
    if (action === "edit-profile") { openModal("edit", { name: S.user.name, city: S.user.city || "", relationship: S.user.relationship || "", bio: S.user.bio || "" }); return; }
    if (action === "edit-avatar") { openModal("avatar", { preview: S.user.avatar || "", url: "" }); return; }
    if (action === "close-modal") { closeModal(); return; }
    if (action === "confirm-yes") {
      var fn = modal.draft.onYes;
      if (fn) { fn(); } else closeModal();
      return;
    }
  });

  document.addEventListener("keydown", function (ev) {
    if (ev.key === "Escape") {
      if (document.getElementById("lightbox")) { document.getElementById("lightbox").remove(); return; }
      if (modal.open) { closeModal(); return; }
    }
    if (ev.key === "Enter" && ev.target && ev.target.tagName === "INPUT") {
      var form = ev.target.form;
      var fid = form ? form.id : "";
      if (ev.target.id === "people-q") { ev.preventDefault(); doPeopleSearch(); return; }
      if (fid === "top-search" || fid === "login-form" || fid === "reg-form" || fid === "thread-form") {
        ev.preventDefault();
        var sb = form.querySelector('button[type="submit"]');
        if (sb) sb.click();
      }
    }
  });

  /* ============================== обработчики: формы ============================== */

  document.addEventListener("submit", function (ev) {
    var f = ev.target;
    if (!f || !f.getAttribute) return;
    var kind = f.getAttribute("data-form");
    if (!kind) {
      // ни одна форма в SPA не должна перезагружать страницу
      ev.preventDefault();
      if (f.id === "top-search") {
        var query = (document.getElementById("top-q") || {}).value || "";
        startPeopleSearch(query);
        return;
      }
      if (f.id === "people-form") { doPeopleSearch(); return; }
      return;
    }
    ev.preventDefault();
    if (kind === "login") submitLogin(f);
    else if (kind === "register") submitRegister(f);
    else if (kind === "comment") submitComment(f);
    else if (kind === "thread") submitThread(f);
    else if (kind === "edit") submitEdit(f);
    else if (kind === "avatar") submitAvatar(f);
  });

  document.addEventListener("input", function (ev) {
    var t = ev.target;
    if (!t) return;
    if (t.id === "composer-text") S.composer.text = t.value;
    else if (t.id && t.id.indexOf("comment-input-") === 0) S.commentDraft[t.id.slice("comment-input-".length)] = t.value;
    else if (t.id === "thread-input") S.threadDraft = t.value;
    else if (t.id === "t-avatar-url") modal.draft.url = t.value;
    else if (t.id === "friends-q") S.peopleQuery = t.value;
  });

  document.addEventListener("change", function (ev) {
    var t = ev.target;
    if (!t) return;
    if (t.id === "composer-file" && t.files && t.files[0]) {
      readImageFile(t.files[0], function (data) {
        S.composer.image = data; S.composer.error = ""; S.composer.tab = "photo";
        var img = $(".composer-photo"); render();
      }, function (msg) { S.composer.error = msg; var e = $("#composer-err"); if (e) e.textContent = msg; });
      t.value = "";
    } else if (t.id === "composer-vis") {
      S.composer.visibility = t.value;
    } else if (t.id === "t-avatar-file" && t.files && t.files[0]) {
      readImageFile(t.files[0], function (data) { modal.draft.preview = data; modal.draft.url = ""; renderModal(); }, function (msg) { modal.error = msg; renderModal(); });
      t.value = "";
    }
  });

  /* ============================== действия: auth ============================== */

  function setAuthBusy(on) { authState.busy = on; }

  function submitLogin(f) {
    var email = (f.email.value || "").trim();
    var password = f.password.value;
    var errEl = $("#auth-err");
    var emailOk = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);
    f.email.setAttribute("aria-invalid", emailOk ? "false" : "true");
    f.password.setAttribute("aria-invalid", !password ? "true" : "false");
    var err = !emailOk ? "Введите корректный email." : (!password ? "Введите пароль." : "");
    if (err) { authState.error = err; errEl.textContent = err; (emailOk ? f.password : f.email).focus(); return; }
    authState.fields.email = email;
    setAuthBusy(true);
    api("POST", "/api/login", { email: email, password: password }).then(function (d) {
      authState.fields = {}; authState.error = "";
      onAuthed(d.user);
    }, function (e) { authState.error = e.message; setAuthBusy(false); errEl.textContent = e.message; });
  }

  function submitRegister(f) {
    var name = (f.name.value || "").replace(/\s+/g, " ").trim();
    var email = (f.email.value || "").trim();
    var password = f.password.value;
    var password2 = f.password2.value;
    authState.fields = { name: f.name.value, email: f.email.value };
    var errs = [];
    if (name.length < 2) errs.push(["name", "Введите имя (минимум 2 буквы)."]);
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) errs.push(["email", "Введите корректный email."]);
    if (password.length < 6) errs.push(["password", "Пароль должен быть не короче 6 символов."]);
    if (password !== password2) errs.push(["password2", "Пароли не совпадают."]);
    ["name", "email", "password", "password2"].forEach(function (k) { f[k].setAttribute("aria-invalid", errs.some(function (e) { return e[0] === k; }) ? "true" : "false"); });
    var errEl = $("#auth-err");
    if (errs.length) { authState.error = errs[0][1]; errEl.textContent = errs[0][1]; f[errs[0][0]].focus(); return; }
    setAuthBusy(true);
    api("POST", "/api/register", { name: name, email: email, password: password }).then(function (d) {
      authState.fields = {}; authState.error = "";
      onAuthed(d.user, "Добро пожаловать во VibeLink, " + d.user.name + "!");
    }, function (e) {
      authState.error = e.message; setAuthBusy(false);
      var errEl2 = $("#auth-err"); if (errEl2) errEl2.textContent = e.message;
      var em = $("#r-email"); if (em && e.status === 409) { em.setAttribute("aria-invalid", "true"); em.focus(); }
    });
  }

  function onAuthed(user, greeting) {
    S.user = user; authState.busy = false; authState.tab = "login";
    S.route = "feed"; S.feedFilter = ""; S.friends = null; S.profile = null; S.feed = [];
    if (greeting) toast(greeting);
    startPolling();
    refreshSummary();
    if (location.hash !== "#/feed") location.hash = "#/feed"; else bootHash(false);
    loadFeed(); loadFriendsQuiet();
  }

  function loadFriendsQuiet() {
    api("GET", "/api/friends").then(function (d) {
      S.friends = d; S.summary.incomingRequests = (d.incoming || []).length;
      if (S.route !== "friends") render(); else if (S.user) updateBadges();
    }, function () {});
  }

  /* ============================== действия: запись ============================== */

  function publishPost() {
    var c = S.composer;
    var textEl = $("#composer-text");
    if (textEl) c.text = textEl.value;
    var text = c.text.replace(/\s+/g, " ").trim() === "" ? "" : c.text.trim();
    var errEl = $("#composer-err");
    if (!text && !c.image) {
      c.error = "Добавьте текст или фото — пустую запись опубликовать нельзя.";
      if (textEl) { textEl.setAttribute("aria-invalid", "true"); textEl.focus(); }
      if (errEl) errEl.textContent = c.error;
      return;
    }
    if (text.length > 2000) { c.error = "Текст записи слишком длинный — максимум 2000 символов."; if (errEl) errEl.textContent = c.error; return; }
    c.error = "";
    var btn = $("#composer-post"); if (btn) { btn.disabled = true; btn.textContent = "Публикуем…"; }
    api("POST", "/api/posts", { text: text, image: c.image || undefined, visibility: c.visibility }).then(function (d) {
      var post = d.post;
      if (S.feedFilter && String(S.feedFilter) !== String(S.user.id)) S.feed.unshift(post); else if (!S.feedFilter) S.feed.unshift(post);
      if (S.route === "profile") S.profilePosts.list.unshift(post);
      S.composer = { text: "", image: "", visibility: c.visibility, tab: "status", error: "" };
      toast("Запись опубликована");
      render();
    }, function (e) { c.error = e.message; if (btn) { btn.disabled = false; btn.textContent = "Опубликовать"; } if (errEl) errEl.textContent = e.message; if (e.status === 401) logoutLocal(); });
  }

  function toggleLike(id, btn) {
    if (btn) btn.disabled = true;
    api("POST", "/api/posts/" + id + "/like").then(function (d) {
      replacePostInState(d.post);
      if (S.route === "feed" || S.route === "profile" || S.route === "user") renderPostBoxes();
    }, function (e) { toast(e.message); if (S.route === "feed") renderFeedOnly(); });
  }

  function renderPostBoxes() {
    // перерисовываем только список, не трогая поле ввода композера
    var fl = $("#feed-list");
    if (fl) { fl.innerHTML = S.route === "feed" ? feedListHTML() : profilePostList(S.profilePosts.key, S.profilePosts.list); }
  }

  function sharePost(id) {
    var p = S.feed.filter(function (x) { return x.id === Number(id); })[0] || S.profilePosts.list.filter(function (x) { return x.id === Number(id); })[0];
    if (!p) return;
    var link = location.origin + "/#/user/" + p.author.id;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard.writeText(link).then(function () { toast("Ссылка на профиль автора скопирована"); }, function () { toast(link); });
    } else toast(link);
  }

  function askDeletePost(id) {
    openModal("confirm", {
      title: "Удалить запись?", text: "Запись, её лайки и комментарии исчезнут. Отменить нельзя.", ok: "Удалить", danger: true,
      onYes: function () {
        closeModal();
        api("DELETE", "/api/posts/" + id).then(function () {
          removePostFromState(Number(id)); toast("Запись удалена");
          if (S.route === "feed" || S.route === "profile" || S.route === "user") render();
          if (S.profile) S.profile.postsCount = Math.max(0, (S.profile.postsCount || 1) - 1);
        }, function (e) { toast(e.message); });
      }
    });
  }

  function submitComment(f) {
    var id = f.getAttribute("data-id");
    var input = f.querySelector("input[name=text]");
    var text = (input.value || "").replace(/\s+/g, " ").trim();
    if (!text) { input.setAttribute("aria-invalid", "true"); input.focus(); return; }
    input.setAttribute("aria-invalid", "false");
    api("POST", "/api/posts/" + id + "/comments", { text: text }).then(function (d) {
      replacePostInState(d.post);
      S.commentDraft[id] = "";
      if (S.route === "feed") { renderFeedOnly(); var ni = document.getElementById("comment-input-" + id); if (ni) ni.focus(); }
      else { var old = document.getElementById("modal"); render(); var ni2 = document.getElementById("comment-input-" + id); if (ni2) ni2.focus(); }
    }, function (e) { toast(e.message); });
  }

  /* ============================== действия: друзья ============================== */

  function friendAction(kind, id, btn) {
    if (btn) btn.disabled = true;
    var p;
    if (kind === "request") p = api("POST", "/api/friends/request", { userId: Number(id) }).then(function () { toast("Заявка в друзья отправлена"); });
    else if (kind === "accept") p = api("POST", "/api/friends/respond", { userId: Number(id), action: "accept" }).then(function () { toast("Теперь вы друзья"); });
    else if (kind === "decline") p = api("POST", "/api/friends/respond", { userId: Number(id), action: "decline" }).then(function () { toast("Заявка отклонена"); });
    else p = api("POST", "/api/friends/remove", { userId: Number(id) }).then(function () { toast("Связь удалена"); });
    p.then(function () {
      refreshSummary();
      return api("GET", "/api/friends").then(function (d) {
        S.friends = d; S.summary.incomingRequests = (d.incoming || []).length;
        if (S.route === "friends" || S.route === "notifications") { if (S.route === "notifications") loadNotifications(); render(); if (S.route === "friends" && !S.peopleSearch) loadUsersForTab(S.friendsTab || "all"); }
        else if (S.route === "user") { loadUser(id); }
        else if (S.route === "profile") { loadProfile(); }
        else render();
      });
    }, function (e) { toast(e.message); if (btn) btn.disabled = false; if (e.status === 401) logoutLocal(); });
  }

  function doPeopleSearch() {
    var el = $("#people-q");
    if (!el) el = $("#top-q");
    if (!el) return;
    var q = el.value.trim();
    startPeopleSearch(q);
  }

  function startPeopleSearch(q) {
    q = String(q || "").trim();
    S.usersQuery = q; S.peopleQuery = q; S.peopleSearch = true; S.usersLoaded = false; S.users = []; S.friendsTab = "all";
    if (S.route !== "friends") go("#/friends"); else render();
    var pq = $("#people-q"); if (pq && document.activeElement !== pq) { pq.focus(); try { pq.setSelectionRange(q.length, q.length); } catch (e) {} }
    api("GET", "/api/users" + (q ? "?q=" + encodeURIComponent(q) : "")).then(function (d) {
      if (S.usersQuery !== q) return;
      S.users = d.users || []; S.usersTotal = d.total || 0; S.usersLoaded = true;
      if (S.route === "friends" && S.peopleSearch) render();
    }, function (e) { S.usersLoaded = true; S.users = []; toast(e.message); if (S.route === "friends" && S.peopleSearch) render(); });
  }

  // отдельная загрузка всех людей (для вкладок «Все люди» / «Возможные друзья»); результаты поиска лежат в S.users и не смешиваются
  function loadUsersForTab(tab) {
    api("GET", "/api/users").then(function (all) {
      S.allUsers = all.users || [];
      S.usersTotal = all.total || 0;
      if (S.route === "friends" && S.friendsTab === tab && !S.peopleSearch) render();
    }, function () {});
  }

  /* ============================== действия: сообщения ============================== */

  function submitThread(f) {
    var input = f.querySelector("input[name=text]");
    var text = (input.value || "").replace(/\s+/g, " ").trim();
    var errEl = $("#thread-err");
    if (!text) { input.setAttribute("aria-invalid", "true"); f.threadError && 0; S.threadError = "Сообщение не может быть пустым."; if (errEl) errEl.textContent = S.threadError; input.focus(); return; }
    input.setAttribute("aria-invalid", "false"); S.threadError = "";
    var to = Number(S.activeChat);
    api("POST", "/api/messages", { to: to, text: text }).then(function () {
      S.threadDraft = "";
      return loadChat(to);
    }, function (e) { S.threadError = e.message; if (errEl) errEl.textContent = e.message; });
  }

  /* ============================== действия: профиль ============================== */

  function submitEdit(f) {
    var name = (f.name.value || "").replace(/\s+/g, " ").trim();
    var city = (f.city.value || "").replace(/\s+/g, " ").trim();
    var bio = (f.bio.value || "").trim();
    var relationship = (f.relationship && f.relationship.value) || "";
    var errEl = $("#modal-err");
    var err = name.length < 2 ? "Имя должно быть не короче 2 символов." : (city.length > 60 ? "Город — максимум 60 символов." : (bio.length > 300 ? "О себе — максимум 300 символов." : ""));
    if (err) { modal.error = err; errEl.textContent = err; (name.length < 2 ? f.name : (city.length > 60 ? f.city : f.bio)).focus(); return; }
    api("PATCH", "/api/me", { name: name, city: city, relationship: relationship, bio: bio }).then(function (d) {
      S.user = d.user; closeModal(); toast("Профиль обновлён");
      refreshSummary();
      if (S.route === "profile") loadProfile(); else render();
    }, function (e) { modal.error = e.message; errEl.textContent = e.message; });
  }

  function submitAvatar(f) {
    var url = (f.url.value || "").trim();
    var data = modal.draft.preview || "";
    var errEl = $("#modal-err");
    if (url) {
      if (!/^https?:\/\/[^\s]+$/i.test(url)) { modal.error = "Ссылка должна начинаться с http:// или https://"; errEl.textContent = modal.error; f.url.focus(); return; }
      data = url;
    }
    if (!data) { modal.error = "Выберите файл или укажите ссылку на картинку."; errEl.textContent = modal.error; return; }
    api("PATCH", "/api/me", { avatar: data }).then(function (d) {
      S.user = d.user; closeModal(); toast("Аватар обновлён");
      var top = $(".top-me");
      if (top) top.innerHTML = avatarHTML(S.user, 26) + '<span class="txt">' + esc(S.user.name) + "</span>";
      if (S.route === "profile") loadProfile(); else render();
    }, function (e) { modal.error = e.message; errEl.textContent = e.message; });
  }

  /* ============================== старт ============================== */

  window.addEventListener("hashchange", function () { if (S.user) bootHash(false); });

  function start() {
    api("GET", "/api/me").then(function (d) {
      if (d && d.user) {
        S.user = d.user;
        startPolling();
        refreshSummary();
        loadFriendsQuiet();
        if (!location.hash || location.hash === "#/" || location.hash === "#") location.hash = "#/feed";
        bootHash(false);
      } else {
        S.route = "auth";
        render();
      }
    }, function (e) {
      app.innerHTML = '<div class="auth"><div class="auth-brand"><div class="auth-logo"><span class="logo-mark">' + LOGO_MARK + '</span><span class="auth-word">VibeLink</span></div><p class="auth-sub">Создатель — ' + esc(CREATOR) + "</p></div>" +
        '<div class="card" style="max-width:420px;padding:18px;text-align:center"><b>Сервер VibeLink не отвечает</b><p class="muted" style="margin:6px 0 10px">' + esc(e.message) + '</p><button type="button" class="btn" onclick="location.reload()">Повторить</button></div></div>';
    });
  }

  start();
})();
