/* Baki Games account: one optional sign-in shared by every game on this site.
 *
 * Accounts and saves live in Unity Gaming Services (Player Authentication with username and password, and Cloud
 * Save), called straight from the browser. The session sits in localStorage, which every page on this origin
 * shares, so signing in on the home page or inside any game signs you in everywhere.
 *
 *   Baki.user()                 -> { username, userId } or null
 *   Baki.open()                 -> Promise<user|null>  shows the account sheet (sign in, create account, signed in)
 *   Baki.signOut()
 *   Baki.load(key)              -> Promise<{ value, modified } | null>   modified is ms since 1970
 *   Baki.save(key, value)       -> Promise<true>
 *   Baki.choose(device, cloud)  -> Promise<"device"|"cloud">  asks which progress to keep; each side is
 *                                  { lines: ["$1.2M cash", ...], when: ms }
 *   Baki.publish(key, value)    -> Promise<true>  like save, but in the account's public part: any signed-in player who
 *                                  knows the userId can read it (Peak Season's friends)
 *   Baki.unpublish(prefix)      -> Promise<true>  takes every public key that starts with prefix down again
 *   Baki.peek(userId, key)      -> Promise<value|null>  reads another player's public value
 *   Baki.ask({ title, text, label, button })          -> Promise<string|null>  one line of text from the player
 *   Baki.share({ title, text, message, url })         -> Promise  a link to copy, or to hand to the phone's share sheet
 *   Baki.on(fn)                 -> fn(user) whenever the signed-in user changes (also from other tabs)
 */
(function () {
  if (window.Baki) return;
  var PROJECT = "185218a0-9d0a-489c-8dc4-b7449eafa56c";
  var AUTH = "https://player-auth.services.api.unity.com/v1/";
  var SAVE = "https://cloud-save.services.api.unity.com/v1/data/projects/" + PROJECT + "/players/";
  var KEY = "baki.account";
  var listeners = [];

  // ------------------------------------------------------------------ session

  function read() { try { return JSON.parse(localStorage.getItem(KEY) || "null"); } catch (e) { return null; } }
  function write(s) {
    try { if (s) localStorage.setItem(KEY, JSON.stringify(s)); else localStorage.removeItem(KEY); } catch (e) {}
    fire();
  }
  function fire() { var u = user(); listeners.forEach(function (f) { try { f(u); } catch (e) {} }); }
  function user() { var s = read(); return s && s.userId ? { username: s.username, userId: s.userId } : null; }
  window.addEventListener("storage", function (e) { if (e.key === KEY) fire(); });

  function api(path, body, token) {
    var h = { "Content-Type": "application/json", "ProjectId": PROJECT };
    if (token) h.Authorization = "Bearer " + token;
    return fetch(AUTH + path, { method: "POST", headers: h, body: JSON.stringify(body || {}) }).then(function (r) {
      return r.text().then(function (t) {
        var j = {}; try { j = JSON.parse(t); } catch (e) {}
        if (!r.ok) { var err = new Error(j.detail || j.title || ("HTTP " + r.status)); err.status = r.status; err.title = j.title || ""; throw err; }
        return j;
      });
    });
  }
  function keep(j, username) {
    var s = { username: username || (j.user && j.user.username) || (read() || {}).username || "",
      userId: j.userId, idToken: j.idToken, sessionToken: j.sessionToken, exp: Date.now() + (j.expiresIn || 3600) * 1000 };
    write(s);
    return user();
  }

  // A valid id token, refreshed with the session token a minute before it runs out. A refused refresh signs out.
  var refreshing = null;
  function token() {
    var s = read();
    if (!s) return Promise.reject(new Error("Not signed in"));
    if (s.idToken && s.exp - Date.now() > 60000) return Promise.resolve(s);
    if (!refreshing) refreshing = api("authentication/session-token", { sessionToken: s.sessionToken }).then(function (j) {
      keep(j, s.username); return read();
    }, function (e) { if (e.status === 401 || e.status === 400) write(null); throw e; }).finally(function () { refreshing = null; });
    return refreshing;
  }

  function signIn(username, password) { return api("authentication/usernamepassword/sign-in", { username: username, password: password }).then(function (j) { return keep(j, username); }); }
  function signUp(username, password) { return api("authentication/usernamepassword/sign-up", { username: username, password: password }).then(function (j) { return keep(j, username); }); }
  function signOut() { write(null); }

  function load(key) {
    return token().then(function (s) {
      return fetch(SAVE + s.userId + "/items?keys=" + encodeURIComponent(key), { headers: { Authorization: "Bearer " + s.idToken } });
    }).then(function (r) { if (!r.ok) throw new Error("Cloud load failed (" + r.status + ")"); return r.json(); }).then(function (j) {
      var it = (j.results || []).filter(function (x) { return x.key === key; })[0];
      return it ? { value: it.value, modified: Date.parse(it.modified && it.modified.date) || 0 } : null;
    });
  }
  function save(key, value) {
    return token().then(function (s) {
      return fetch(SAVE + s.userId + "/items", { method: "POST", keepalive: JSON.stringify(value).length < 60000,
        headers: { Authorization: "Bearer " + s.idToken, "Content-Type": "application/json" }, body: JSON.stringify({ key: key, value: value }) });
    }).then(function (r) { if (!r.ok) throw new Error("Cloud save failed (" + r.status + ")"); return true; });
  }
  function publish(key, value) {
    return token().then(function (s) {
      return fetch(SAVE + s.userId + "/public/items", { method: "POST",
        headers: { Authorization: "Bearer " + s.idToken, "Content-Type": "application/json" }, body: JSON.stringify({ key: key, value: value }) });
    }).then(function (r) { if (!r.ok) throw new Error("Sharing failed (" + r.status + ")"); return true; });
  }
  function peek(id, key) {
    return token().then(function (s) {
      return fetch(SAVE + encodeURIComponent(id) + "/public/items?keys=" + encodeURIComponent(key), { headers: { Authorization: "Bearer " + s.idToken } });
    }).then(function (r) { if (r.status === 404) return {}; if (!r.ok) throw new Error("Could not read it (" + r.status + ")"); return r.json(); }).then(function (j) {
      var it = (j.results || []).filter(function (x) { return x.key === key; })[0];
      return it ? it.value : null;
    });
  }
  // every public key that starts with prefix, page after page (the list comes in pages of 20 or so)
  function unpublish(prefix) {
    return token().then(function (s) {
      var h = { Authorization: "Bearer " + s.idToken }, at = SAVE + s.userId + "/public/";
      function names(after, got, left) {
        return fetch(at + "keys" + (after ? "?after=" + encodeURIComponent(after) : ""), { headers: h }).then(function (r) { if (!r.ok) throw new Error("Could not list it (" + r.status + ")"); return r.json(); }).then(function (j) {
          var page = (j.results || []).map(function (k) { return k.key; });
          got = got.concat(page);
          return page.length && j.links && j.links.next && left > 0 ? names(page[page.length - 1], got, left - 1) : got;
        });
      }
      return names("", [], 100).then(function (all) {
        return all.filter(function (k) { return k.indexOf(prefix) === 0; }).reduce(function (p, k) {
          return p.then(function () { return fetch(at + "items/" + encodeURIComponent(k), { method: "DELETE", headers: h }); }).then(function (r) { if (!r.ok && r.status !== 404) throw new Error("Could not take it down (" + r.status + ")"); });
        }, Promise.resolve());
      });
    }).then(function () { return true; });
  }
  function deleteAccount() {
    return token().then(function (s) {
      var h = { Authorization: "Bearer " + s.idToken };
      return fetch(SAVE + s.userId + "/keys", { headers: h }).then(function (r) { return r.ok ? r.json() : { results: [] }; }).then(function (j) {
        return Promise.all((j.results || []).map(function (k) { return fetch(SAVE + s.userId + "/items/" + encodeURIComponent(k.key), { method: "DELETE", headers: h }); }));
      }).then(function () { return unpublish(""); }).then(function () {
        return fetch(AUTH + "users/" + s.userId, { method: "DELETE", headers: { Authorization: "Bearer " + s.idToken, ProjectId: PROJECT } });
      }).then(function (r) { if (!r.ok) throw new Error("Could not delete the account (" + r.status + ")"); write(null); });
    });
  }

  // ------------------------------------------------------------------ look

  var css = '' +
    '.bk{--bg:#f2f2f7;--card:#fff;--ink:#0b0b0f;--dim:#6e6e76;--line:rgba(60,60,67,.18);--pill:#e9e9ee;--blue:#0a7aff;--bad:#e5484d;--ok:#2fa84f;' +
    'color-scheme:light;font:16px/1.4 -apple-system,BlinkMacSystemFont,"SF Pro Text","Segoe UI",Roboto,Helvetica,Arial,sans-serif;color:var(--ink);' +
    'border:0;padding:0;margin:auto auto 0;width:min(460px,100vw);max-width:100vw;max-height:92vh;background:var(--card);border-radius:20px 20px 0 0;' +
    'box-shadow:0 10px 40px rgba(0,0,0,.35);overflow:auto;-webkit-font-smoothing:antialiased}' +
    '@media (prefers-color-scheme:dark){.bk{--bg:#000;--card:#1c1c1e;--ink:#f5f5f7;--dim:#9a9aa2;--line:rgba(84,84,88,.6);--pill:#2c2c2e;--blue:#0a84ff;color-scheme:dark}}' +
    '@media (min-width:600px){.bk{margin:auto;border-radius:20px}}' +
    '.bk::backdrop{background:rgba(0,0,0,.5);-webkit-backdrop-filter:blur(3px);backdrop-filter:blur(3px)}' +
    '.bk[open]{animation:bkup .3s cubic-bezier(.2,.8,.2,1)}@keyframes bkup{from{transform:translateY(40px);opacity:0}to{transform:none;opacity:1}}' +
    '@media (prefers-reduced-motion:reduce){.bk[open]{animation:none}}' +
    '.bk *{box-sizing:border-box}.bk-in{padding:22px max(22px,env(safe-area-inset-left,0px)) calc(24px + env(safe-area-inset-bottom,0px));position:relative}' +
    '.bk-x{position:absolute;top:14px;right:14px;width:30px;height:30px;border-radius:50%;border:0;background:var(--pill);color:var(--dim);font-size:20px;line-height:1;cursor:pointer}' +
    '.bk-logo{width:56px;height:56px;border-radius:14px;display:block;margin:4px 0 12px}' +
    '.bk h2{margin:0 0 4px;font-size:24px;letter-spacing:-.02em}.bk p{margin:0 0 16px;color:var(--dim);font-size:15px}' +
    '.bk label{display:block;font-size:13px;font-weight:600;color:var(--dim);margin:12px 0 6px}' +
    '.bk input{width:100%;height:46px;border-radius:12px;border:1px solid var(--line);background:var(--bg);color:var(--ink);font:inherit;font-size:17px;padding:0 14px;outline:none;transition:border-color .15s,box-shadow .15s}' +
    '.bk input:focus{border-color:var(--blue);box-shadow:0 0 0 3px color-mix(in srgb,var(--blue) 25%,transparent)}' +
    '.bk-pw{position:relative}.bk-pw input{padding-right:64px}.bk-eye{position:absolute;right:6px;top:7px;height:32px;border:0;background:none;color:var(--blue);font:inherit;font-size:14px;font-weight:600;cursor:pointer;padding:0 8px}' +
    '.bk-rules{list-style:none;margin:8px 0 0;padding:0;display:grid;grid-template-columns:1fr 1fr;gap:2px 10px;font-size:13px;color:var(--dim)}' +
    '.bk-rules li:before{content:"\\25CB";display:inline-block;width:16px;color:var(--dim)}.bk-rules li.ok{color:var(--ok)}.bk-rules li.ok:before{content:"\\2713";color:var(--ok)}' +
    '.bk-err{min-height:20px;margin:12px 0 0;color:var(--bad);font-size:14px}' +
    '.bk-btn{display:flex;align-items:center;justify-content:center;width:100%;height:50px;margin-top:10px;border:0;border-radius:14px;background:var(--blue);color:#fff;font:inherit;font-size:17px;font-weight:600;cursor:pointer;transition:transform .1s,opacity .2s}' +
    '.bk-btn:active{transform:scale(.98)}.bk-btn[disabled]{opacity:.55;cursor:default}.bk-btn.alt{background:var(--pill);color:var(--ink)}.bk-btn.bad{background:none;color:var(--bad);height:40px;font-size:15px;font-weight:500}' +
    '.bk-link{display:block;margin:14px auto 0;border:0;background:none;color:var(--blue);font:inherit;font-size:15px;cursor:pointer}' +
    '.bk-spin{width:18px;height:18px;border-radius:50%;border:2px solid rgba(255,255,255,.4);border-top-color:#fff;animation:bkspin .7s linear infinite}@keyframes bkspin{to{transform:rotate(1turn)}}' +
    '.bk-me{display:flex;align-items:center;gap:14px;margin:6px 0 16px}.bk-av{width:60px;height:60px;border-radius:50%;flex:none;display:grid;place-items:center;font-size:28px;font-weight:700;color:#fff;background:linear-gradient(135deg,#ff9a3c,#8a3ffc)}' +
    '.bk-me b{display:block;font-size:20px}.bk-me span{color:var(--dim);font-size:14px}' +
    '.bk-perks{list-style:none;margin:0 0 8px;padding:0}.bk-perks li{display:flex;gap:10px;padding:8px 0;border-top:1px solid var(--line);font-size:15px}.bk-perks li:first-child{border-top:0}' +
    '.bk-perks i{font-style:normal;width:22px;text-align:center}' +
    '.bk-pick{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin:4px 0 6px}' +
    '.bk-opt{text-align:left;border:2px solid var(--line);border-radius:16px;padding:14px;background:var(--bg);color:var(--ink);font:inherit;cursor:pointer;transition:border-color .15s,transform .1s}' +
    '.bk-opt:hover{border-color:var(--blue)}.bk-opt:active{transform:scale(.98)}.bk-opt b{display:block;font-size:16px;margin-bottom:2px}.bk-opt small{display:block;color:var(--dim);font-size:12px;margin-bottom:8px}' +
    '.bk-opt span{display:block;font-size:14px;line-height:1.5}.bk-opt em{display:block;margin-top:10px;font-style:normal;color:var(--blue);font-weight:600;font-size:14px}' +
    '.bk-toast{position:fixed;left:50%;top:calc(14px + env(safe-area-inset-top,0px));transform:translate(-50%,-20px);opacity:0;z-index:2147483647;pointer-events:none;' +
    'background:rgba(28,28,30,.92);color:#fff;font:600 14px/1 -apple-system,BlinkMacSystemFont,"Segoe UI",Roboto,sans-serif;padding:10px 16px;border-radius:999px;box-shadow:0 6px 20px rgba(0,0,0,.3);transition:transform .3s cubic-bezier(.2,.8,.2,1),opacity .3s}' +
    '.bk-toast.show{transform:translate(-50%,0);opacity:1}';

  var dlg, inner, done = null, logo = (function () {
    var s = document.currentScript && document.currentScript.src;
    return s ? s.replace(/baki-account\.js.*$/, "icons/baki-192.png") : "";
  })();

  function setup() {
    if (dlg) return;
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    dlg = document.createElement("dialog"); dlg.className = "bk"; dlg.setAttribute("aria-label", "Baki Games account");
    inner = document.createElement("div"); inner.className = "bk-in"; dlg.appendChild(inner);
    document.body.appendChild(dlg);
    // keys typed here belong to the form, not to a game running underneath
    ["keydown", "keyup", "keypress"].forEach(function (t) { dlg.addEventListener(t, function (e) { e.stopPropagation(); }); });
    dlg.addEventListener("click", function (e) { if (e.target === dlg && !dlg.dataset.locked) dlg.close(); });
    dlg.addEventListener("cancel", function (e) { if (dlg.dataset.locked) e.preventDefault(); });
    dlg.addEventListener("close", function () { var d = done; done = null; if (d) d(dlg.returnValue || null); });
  }
  function esc(s) { return String(s).replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/"/g, "&quot;"); }
  function $(sel) { return inner.querySelector(sel); }
  function show(html, locked) {
    setup();
    inner.innerHTML = (locked ? "" : '<button class="bk-x" type="button" aria-label="Close" data-x>&times;</button>') + html;
    if (locked) dlg.dataset.locked = "1"; else delete dlg.dataset.locked;
    var x = $("[data-x]"); if (x) x.onclick = function () { dlg.close(); };
    if (!dlg.open) { dlg.returnValue = ""; dlg.showModal(); }
    var f = $("input"); if (f && matchMedia("(pointer:fine)").matches) setTimeout(function () { f.focus(); }, 60);
  }
  function busy(btn, on, label) {
    btn.disabled = on;
    btn.innerHTML = on ? '<span class="bk-spin"></span>' : label;
  }

  var toastEl, toastT;
  function toast(text) {
    setup();
    if (!toastEl) { toastEl = document.createElement("div"); toastEl.className = "bk-toast"; document.body.appendChild(toastEl); }
    toastEl.textContent = text; toastEl.classList.add("show");
    clearTimeout(toastT); toastT = setTimeout(function () { toastEl.classList.remove("show"); }, 2600);
  }

  // ------------------------------------------------------------------ screens

  var RULES = [["len", "8 to 30 characters", function (p) { return p.length >= 8 && p.length <= 30; }],
    ["up", "An uppercase letter", function (p) { return /[A-Z]/.test(p); }],
    ["low", "A lowercase letter", function (p) { return /[a-z]/.test(p); }],
    ["num", "A number", function (p) { return /[0-9]/.test(p); }],
    ["sym", "A symbol, like ! or ?", function (p) { return /[^A-Za-z0-9]/.test(p); }]];
  function nameOk(n) { return /^[A-Za-z0-9._@-]{3,20}$/.test(n); }

  function friendly(e, signingUp) {
    var m = (e && e.message || "").toLowerCase();
    if (!navigator.onLine || m.indexOf("failed to fetch") >= 0 || m.indexOf("network") >= 0) return "No connection. Check the internet and try again.";
    if (m.indexOf("provider is not available") >= 0) return "Accounts are switched off for a moment. Try again later.";
    if (signingUp && (e.status === 409 || m.indexOf("exist") >= 0 || m.indexOf("taken") >= 0)) return "That username is taken. Try another one.";
    if (e.status === 400 && signingUp) return "That username or password isn't allowed. Check the rules below the password.";
    if (e.status === 401 || e.status === 404 || e.status === 400) return "Wrong username or password.";
    if (e.status === 429) return "Too many tries. Wait a minute and try again.";
    return "Something went wrong (" + (e.message || "unknown") + "). Try again.";
  }

  function pwField(id, auto) {
    return '<div class="bk-pw"><input id="' + id + '" type="password" autocomplete="' + auto + '" maxlength="30" required>' +
      '<button class="bk-eye" type="button" data-eye="' + id + '">Show</button></div>';
  }
  function wireEyes() {
    inner.querySelectorAll("[data-eye]").forEach(function (b) {
      b.onclick = function () { var i = $("#" + b.dataset.eye); var hid = i.type === "password"; i.type = hid ? "text" : "password"; b.textContent = hid ? "Hide" : "Show"; i.focus(); };
    });
  }

  function signInScreen(note) {
    show('<img class="bk-logo" src="' + logo + '" alt=""><h2>Sign in to Baki Games</h2>' +
      '<p>' + (note || "Keep your progress in every Baki Games game, on all your devices.") + '</p>' +
      '<form novalidate><label for="bk-u">Username</label><input id="bk-u" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" required>' +
      '<label for="bk-p">Password</label>' + pwField("bk-p", "current-password") +
      '<div class="bk-err" role="alert"></div><button class="bk-btn" type="submit">Sign in</button></form>' +
      '<button class="bk-link" type="button" data-new>New here? <b>Create an account</b></button>');
    wireEyes();
    $("[data-new]").onclick = function () { signUpScreen(); };
    var form = $("form"), btn = $(".bk-btn"), err = $(".bk-err");
    form.onsubmit = function (e) {
      e.preventDefault();
      var u = $("#bk-u").value.trim(), p = $("#bk-p").value;
      if (!u || !p) { err.textContent = "Enter your username and password."; return; }
      err.textContent = ""; busy(btn, true);
      signIn(u, p).then(function (usr) { dlg.returnValue = "in"; toast("Signed in as " + usr.username); dlg.close(); },
        function (x) { busy(btn, false, "Sign in"); err.textContent = friendly(x, false); });
    };
  }

  function signUpScreen() {
    show('<img class="bk-logo" src="' + logo + '" alt=""><h2>Create your account</h2>' +
      '<p>Free, no email needed. Write your password down: it can\'t be recovered.</p>' +
      '<form novalidate><label for="bk-u">Username</label><input id="bk-u" autocomplete="username" autocapitalize="none" spellcheck="false" maxlength="20" required>' +
      '<label for="bk-p">Password</label>' + pwField("bk-p", "new-password") +
      '<ul class="bk-rules">' + RULES.map(function (r) { return '<li data-r="' + r[0] + '">' + r[1] + '</li>'; }).join("") + '</ul>' +
      '<div class="bk-err" role="alert"></div><button class="bk-btn" type="submit">Create account</button></form>' +
      '<button class="bk-link" type="button" data-old>Already have an account? <b>Sign in</b></button>');
    wireEyes();
    $("[data-old]").onclick = function () { signInScreen(); };
    var pw = $("#bk-p"), form = $("form"), btn = $(".bk-btn"), err = $(".bk-err");
    pw.oninput = function () { RULES.forEach(function (r) { $('[data-r="' + r[0] + '"]').classList.toggle("ok", r[2](pw.value)); }); };
    form.onsubmit = function (e) {
      e.preventDefault();
      var u = $("#bk-u").value.trim(), p = pw.value;
      if (!nameOk(u)) { err.textContent = "Usernames are 3 to 20 letters or numbers (. _ - @ are fine too)."; return; }
      if (!RULES.every(function (r) { return r[2](p); })) { err.textContent = "The password needs every item on the list."; return; }
      err.textContent = ""; busy(btn, true);
      signUp(u, p).then(function (usr) { dlg.returnValue = "in"; toast("Welcome, " + usr.username + "!"); dlg.close(); },
        function (x) { busy(btn, false, "Create account"); err.textContent = friendly(x, true); });
    };
  }

  function meScreen() {
    var u = user();
    show('<div class="bk-me"><div class="bk-av">' + esc((u.username[0] || "?").toUpperCase()) + '</div><div><b>' + esc(u.username) + '</b><span>Baki Games account</span></div></div>' +
      '<ul class="bk-perks"><li><i>&#9729;&#65039;</i>Your progress saves to your account as you play.</li>' +
      '<li><i>&#128241;</i>Sign in on another phone or computer to carry on where you left off.</li></ul>' +
      '<button class="bk-btn alt" type="button" data-done>Done</button>' +
      '<button class="bk-btn alt" type="button" data-out>Sign out</button>' +
      '<button class="bk-btn bad" type="button" data-del>Delete account</button>');
    $("[data-done]").onclick = function () { dlg.close(); };
    $("[data-out]").onclick = function () { signOut(); dlg.returnValue = "out"; toast("Signed out"); dlg.close(); };
    $("[data-del]").onclick = function () {
      var b = this;
      if (b.dataset.sure) {
        busy(b, true); b.querySelector(".bk-spin").style.borderTopColor = "var(--bad)";
        deleteAccount().then(function () { dlg.returnValue = "out"; toast("Account deleted"); dlg.close(); },
          function (x) { busy(b, false, "Delete account"); toast(friendly(x)); });
        return;
      }
      b.dataset.sure = "1"; b.textContent = "Tap again to delete it and its saves for good";
    };
  }

  function open(note) {
    return new Promise(function (resolve) {
      setup();
      done = function () { resolve(user()); };
      if (user()) meScreen(); else signInScreen(note);
    });
  }

  function choose(device, cloud) {
    return new Promise(function (resolve) {
      function when(ms) {
        if (!ms) return "";
        var d = new Date(ms), now = new Date(), y = new Date(now); y.setDate(now.getDate() - 1);
        var t = d.toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
        if (d.toDateString() === now.toDateString()) return "Today, " + t;
        if (d.toDateString() === y.toDateString()) return "Yesterday, " + t;
        return d.toLocaleDateString([], { day: "numeric", month: "short", year: d.getFullYear() === now.getFullYear() ? undefined : "numeric" });
      }
      function card(id, title, side) {
        return '<button class="bk-opt" type="button" data-pick="' + id + '"><b>' + title + '</b><small>' + esc(when(side.when) || "&nbsp;") + '</small>' +
          (side.lines || []).map(function (l) { return '<span>' + esc(l) + '</span>'; }).join("") + '<em>Keep this</em></button>';
      }
      show('<h2>Which progress do you want?</h2><p>This device and your account have different saves. The one you don\'t pick is replaced.</p>' +
        '<div class="bk-pick">' + card("device", "This device", device) + card("cloud", "Your account", cloud) + '</div>', true);
      done = function (v) { delete dlg.dataset.locked; resolve(v === "cloud" ? "cloud" : "device"); };
      inner.querySelectorAll("[data-pick]").forEach(function (b) { b.onclick = function () { dlg.returnValue = b.dataset.pick; dlg.close(); }; });
    });
  }

  // One line of text (a friend's link, say). Null when closed.
  function ask(o) {
    return new Promise(function (resolve) {
      show('<h2>' + esc(o.title) + '</h2><p>' + esc(o.text) + '</p><form novalidate><label for="bk-a">' + esc(o.label) + '</label>' +
        '<input id="bk-a" autocomplete="off" autocapitalize="none" spellcheck="false" maxlength="300"><button class="bk-btn" type="submit">' + esc(o.button) + '</button></form>');
      var val = null;
      done = function () { resolve(val); };
      $("form").onsubmit = function (e) { e.preventDefault(); val = $("#bk-a").value.trim() || null; if (val) dlg.close(); else $("#bk-a").focus(); };
    });
  }

  function share(o) {
    return new Promise(function (resolve) {
      show('<h2>' + esc(o.title) + '</h2><p>' + esc(o.text) + '</p><label for="bk-l">Your link</label><input id="bk-l" readonly value="' + esc(o.url) + '">' +
        '<button class="bk-btn" type="button" data-copy>Copy link</button>' + (navigator.share ? '<button class="bk-btn alt" type="button" data-share>Share…</button>' : ''));
      done = function () { resolve(true); };
      var i = $("#bk-l"), c = $("[data-copy]"), s = $("[data-share]");
      i.onfocus = function () { i.select(); };
      c.onclick = function () {
        function ok() { c.textContent = "Copied!"; setTimeout(function () { c.textContent = "Copy link"; }, 1800); }
        function old() { i.focus(); i.select(); var good = false; try { good = document.execCommand("copy"); } catch (e) {} if (good) ok(); else c.textContent = "Select the link above and copy it"; }
        if (navigator.clipboard && navigator.clipboard.writeText) navigator.clipboard.writeText(o.url).then(ok, old); else old();
      };
      if (s) s.onclick = function () { navigator.share({ title: "Peak Season", text: o.message || "", url: o.url }).catch(function () {}); };
    });
  }

  window.Baki = { user: user, publish: publish, unpublish: unpublish, peek: peek, ask: ask, share: share, open: open, signOut: signOut, load: load, save: save, choose: choose, toast: toast,
    on: function (f) { listeners.push(f); } };

  // a message left by a page that reloaded itself (a game that just took the account's progress)
  try {
    var t = sessionStorage.getItem("baki.toast");
    if (t) { sessionStorage.removeItem("baki.toast"); setTimeout(function () { toast(t); }, 1500); }
  } catch (e) {}
})();
