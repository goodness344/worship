/* 소통: 콘티마다 팀원이 짧게 남기는 글 (Supabase 저장)
 *
 * talk-config.js 에 url·key가 없으면 소통 버튼은 아예 숨김.
 * 저장 위치: Supabase 표 conti_talk (conti_key, name, body, created_at)
 * conti_key = 노트 파일 이름 (노트 이름을 바꾸면 그 콘티의 소통 글은 따라가지 않음)
 */
(function () {
  "use strict";
  const CFG = window.TALK_CONFIG || {};
  const ON = !!(CFG.url && CFG.key);
  const BASE = ON ? CFG.url.replace(/\/$/, "") + "/rest/v1" : "";
  const API = BASE + "/conti_talk";
  // 새 publishable 키(sb_...)는 apikey 머리말만, 예전 anon 키(JWT)는 Authorization도 함께
  const H = !ON ? {} : /^sb_/.test(CFG.key)
    ? { apikey: CFG.key, "Content-Type": "application/json" }
    : { apikey: CFG.key, Authorization: "Bearer " + CFG.key, "Content-Type": "application/json" };
  const NAME_KEY = "talk-name", TOKEN_KEY = "talk-token", MINE_KEY = "talk-mine", ADMIN_KEY = "talk-admin";
  const store = {
    get(k, d) { try { const v = localStorage.getItem(k); return v == null ? d : v; } catch (e) { return d; } },
    set(k, v) { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch (e) {} }
  };
  // 이 기기의 글쓴이 표시 (처음 한 번 만들어 보관)
  let token = store.get(TOKEN_KEY, "");
  if (!token) { token = (crypto.randomUUID ? crypto.randomUUID() : Array.from(crypto.getRandomValues(new Uint8Array(16)), b => b.toString(16).padStart(2, "0")).join("")); store.set(TOKEN_KEY, token); }
  const mine = new Set(JSON.parse(store.get(MINE_KEY, "[]")));
  const saveMine = () => store.set(MINE_KEY, JSON.stringify([...mine].slice(-500)));
  let adminPass = store.get(ADMIN_KEY, "");
  const LIKE_API = BASE + "/conti_like", LIKE_KEY = "talk-likes";
  const lcounts = {};     // conti_key → 좋아요 수
  const myLikes = new Set(JSON.parse(store.get(LIKE_KEY, "[]")));   // 이 기기에서 누른 콘티
  const counts = {};      // conti_key → 글 수
  const cache = {};       // conti_key → 글 목록
  let loaded = false;

  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[m]));
  // 노트 파일 이름(예: 2026-12-13 주일예배 김진승)이 기준. 없으면 날짜|예배|인도자|제목
  const keyOf = c => c.file || [c.date, c.service, c.leader, c.theme].join("|");
  const ICON = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M4 5h16v11H9l-5 4z"/></svg>';

  function when(t) {
    const d = new Date(t), now = new Date();
    const day = x => new Date(x.getFullYear(), x.getMonth(), x.getDate()).getTime();
    const diff = Math.round((day(now) - day(d)) / 864e5);
    if (diff === 0) return "오늘";
    if (diff === 1) return "어제";
    if (diff < 7) return diff + "일 전";
    return `${d.getMonth() + 1}/${d.getDate()}`;
  }

  /* 좋아요 버튼: 소통 버튼 왼쪽 (하트 + 숫자) (2026-12-20) */
  const HEART = on => `<svg viewBox="0 0 24 24" width="15" height="15" fill="${on ? "currentColor" : "none"}" stroke="currentColor" stroke-width="2" stroke-linejoin="round" aria-hidden="true"><path d="M19 14c1.49-1.46 3-3.21 3-5.5A5.5 5.5 0 0 0 16.5 3c-1.76 0-3 .5-4.5 2-1.5-1.5-2.74-2-4.5-2A5.5 5.5 0 0 0 2 8.5c0 2.3 1.5 4.05 3 5.5l7 7Z"/></svg>`;
  const likeInner = k => { const n = lcounts[k] || 0; return `${HEART(myLikes.has(k))}${n ? ` <b>${n}</b>` : ""}`; };
  function likeButton(c) {
    const k = keyOf(c), on = myLikes.has(k);
    return `<button type="button" class="talk-btn like-btn${on ? " on" : ""}" data-like="${esc(k)}" aria-pressed="${on}" aria-label="좋아요">${likeInner(k)}</button>`;
  }
  function refreshLikes(k) {
    document.querySelectorAll(".like-btn[data-like]").forEach(b => {
      if (k && b.dataset.like !== k) return;
      const on = myLikes.has(b.dataset.like);
      b.classList.toggle("on", on); b.setAttribute("aria-pressed", String(on)); b.innerHTML = likeInner(b.dataset.like);
    });
  }
  async function toggleLike(b) {
    const k = b.dataset.like, on = !myLikes.has(k);
    on ? myLikes.add(k) : myLikes.delete(k); lcounts[k] = Math.max(0, (lcounts[k] || 0) + (on ? 1 : -1));
    store.set(LIKE_KEY, JSON.stringify([...myLikes].slice(-500))); refreshLikes(k);
    try {
      const r = await fetch(BASE + "/rpc/set_like", { method: "POST", headers: H, body: JSON.stringify({ p_key: k, p_token: token, p_on: on }) });
      if (!r.ok) throw 0;
    } catch (e) {
      on ? myLikes.delete(k) : myLikes.add(k); lcounts[k] = Math.max(0, (lcounts[k] || 0) + (on ? -1 : 1));
      store.set(LIKE_KEY, JSON.stringify([...myLikes].slice(-500))); refreshLikes(k);
      if (window.toast) window.toast("지금은 눌러지지 않아요. 잠시 뒤 다시 눌러 주세요");
    }
  }

  /* 버튼 (목록 줄·다가오는 예배·상세 위쪽에 붙음) */
  function button(c) {
    if (!ON) return "";
    const k = keyOf(c), n = counts[k] || 0;
    return likeButton(c) + `<button type="button" class="talk-btn" data-talk="${esc(k)}" aria-expanded="false">${ICON}소통${n ? ` <b>${n}</b>` : ""}</button>`;
  }
  function panel(c) {
    if (!ON) return "";
    return `<div class="talk" data-talk-panel="${esc(keyOf(c))}" hidden></div>`;
  }

  function refreshButtons() {
    document.querySelectorAll(".talk-btn[data-talk]").forEach(b => {
      const n = counts[b.dataset.talk] || 0;
      b.innerHTML = `${ICON}소통${n ? ` <b>${n}</b>` : ""}`;
    });
  }

  async function loadCounts() {
    if (!ON) return;
    try {
      const r = await fetch(API + "?select=conti_key", { headers: H });
      if (!r.ok) throw 0;
      (await r.json()).forEach(x => { counts[x.conti_key] = (counts[x.conti_key] || 0) + 1; });
      loaded = true; refreshButtons();
    } catch (e) { /* 숫자만 못 보여줄 뿐, 화면은 그대로 */ }
    try {   // 좋아요: 표를 아직 안 만들었으면 좋아요 버튼을 숨김
      const r = await fetch(LIKE_API + "?select=conti_key", { headers: H });
      if (!r.ok) throw 0;
      Object.keys(lcounts).forEach(k => delete lcounts[k]);
      (await r.json()).forEach(x => { lcounts[x.conti_key] = (lcounts[x.conti_key] || 0) + 1; });
      document.documentElement.classList.remove("no-like"); refreshLikes();
    } catch (e) { document.documentElement.classList.add("no-like"); }
  }

  function listHTML(items) {
    if (!items.length) return `<p class="talk-empty">아직 소통이 없어요. 첫 글을 남겨 주세요.</p>`;
    return items.map(x => `<div class="talk-item"><span class="talk-av">${esc((x.name || "?").trim().charAt(0))}</span>
      <div><div class="talk-who">${esc(x.name)}<span>${when(x.created_at)}</span></div><p>${esc(x.body)}</p></div>
      ${(adminPass || mine.has(x.id)) ? `<button type="button" class="talk-del" data-del="${x.id}" aria-label="지우기" title="지우기">×</button>` : ""}</div>`).join("");
  }

  function formHTML() {
    let name = ""; try { name = localStorage.getItem(NAME_KEY) || ""; } catch (e) {}
    return `<form class="talk-form">
      <input name="name" maxlength="20" placeholder="이름" value="${esc(name)}" required>
      <input name="body" maxlength="500" placeholder="소통 남기기" required autocomplete="off">
      <button type="submit">등록</button>
      <p class="talk-msg" aria-live="polite"></p>
    </form>`;
  }

  async function open(k, box) {
    box.innerHTML = `<div class="talk-list"><p class="talk-empty">불러오는 중…</p></div>` + formHTML();
    try {
      const r = await fetch(API + "?select=id,name,body,created_at&conti_key=eq." + encodeURIComponent(k) + "&order=created_at.asc", { headers: H });
      if (!r.ok) throw 0;
      cache[k] = await r.json();
      counts[k] = cache[k].length; refreshButtons();
      box.querySelector(".talk-list").innerHTML = listHTML(cache[k]);
    } catch (e) {
      box.querySelector(".talk-list").innerHTML = `<p class="talk-empty">불러오지 못했어요. 잠시 뒤 다시 눌러 주세요.</p>`;
    }
  }

  async function send(form) {
    const box = form.closest(".talk"), k = box.dataset.talkPanel;
    const name = form.name.value.trim(), body = form.body.value.trim(), msg = form.querySelector(".talk-msg");
    if (!name || !body) return;
    const btn = form.querySelector("button"); btn.disabled = true; msg.textContent = "";
    try {
      const r = await fetch(API + "?select=id,name,body,created_at", { method: "POST", headers: Object.assign({ Prefer: "return=representation" }, H),
        body: JSON.stringify({ conti_key: k, name, body, owner_token: token }) });
      if (!r.ok) throw 0;
      const [row] = await r.json();
      mine.add(row.id); saveMine();
      try { localStorage.setItem(NAME_KEY, name); } catch (e) {}
      (cache[k] = cache[k] || []).push(row);
      counts[k] = cache[k].length; refreshButtons();
      box.querySelector(".talk-list").innerHTML = listHTML(cache[k]);
      form.body.value = "";
    } catch (e) {
      msg.textContent = "등록하지 못했어요. 잠시 뒤 다시 시도해 주세요.";
    } finally { btn.disabled = false; }
  }

  document.addEventListener("click", e => {
    const lb = e.target.closest(".like-btn[data-like]");
    if (lb) { e.preventDefault(); e.stopPropagation(); toggleLike(lb); return; }
    const b = e.target.closest(".talk-btn[data-talk]");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const scope = b.closest(".row, .hero-card, #detail") || document;
    const box = scope.querySelector(`.talk[data-talk-panel="${CSS.escape(b.dataset.talk)}"]`);
    if (!box) return;
    const show = box.hidden;
    box.hidden = !show; b.setAttribute("aria-expanded", String(show));
    if (show) open(b.dataset.talk, box);
  }, true);
  async function del(btn) {
    const box = btn.closest(".talk"), k = box.dataset.talkPanel, id = Number(btn.dataset.del);
    if (!confirm("이 글을 지울까요?")) return;
    btn.disabled = true;
    try {
      const r = await fetch(BASE + "/rpc/delete_talk", { method: "POST", headers: H,
        body: JSON.stringify({ p_id: id, p_token: adminPass && !mine.has(id) ? adminPass : token }) });
      if (!r.ok || !(await r.json())) throw 0;
      cache[k] = (cache[k] || []).filter(x => x.id !== id);
      mine.delete(id); saveMine();
      counts[k] = cache[k].length; refreshButtons();
      box.querySelector(".talk-list").innerHTML = listHTML(cache[k]);
    } catch (e) { btn.disabled = false; alert("지우지 못했어요. 잠시 뒤 다시 시도해 주세요."); }
  }
  document.addEventListener("click", e => {
    const d = e.target.closest(".talk-del"); if (!d) return;
    e.preventDefault(); e.stopPropagation(); del(d);
  }, true);

  /* 관리자 모드: 주소 뒤에 ?admin 을 붙여 열면 비밀번호를 물어봄 (이 기기에만 기억) */
  async function adminLogin(force) {
    if (!ON || (!force && !/[?&]admin\b/.test(location.search))) return;
    const clean = () => history.replaceState(null, "", location.pathname + location.hash);
    if (adminPass) {
      if (confirm("관리자 모드가 켜져 있어요. 끌까요?")) { adminPass = ""; store.set(ADMIN_KEY, null); alert("관리자 모드를 껐어요."); document.dispatchEvent(new Event("talk-admin")); }
      return clean();
    }
    const p = prompt("소통 관리자 비밀번호");
    if (!p) return clean();
    try {
      const r = await fetch(BASE + "/rpc/is_talk_admin", { method: "POST", headers: H, body: JSON.stringify({ p_pass: p }) });
      if (r.ok && await r.json() === true) { adminPass = p; store.set(ADMIN_KEY, p); alert("관리자 모드가 켜졌어요. 소통 글 지우기, 모든 콘티 수정·지우기가 보여요."); document.dispatchEvent(new Event("talk-admin")); }
      else alert("비밀번호가 맞지 않아요.");
    } catch (e) { alert("확인하지 못했어요. 잠시 뒤 다시 시도해 주세요."); }
    clean();
  }
  adminLogin();

  document.addEventListener("submit", e => {
    const f = e.target.closest(".talk-form"); if (!f) return;
    e.preventDefault(); send(f);
  });

  window.Talk = { on: ON, button, panel, loadCounts, refreshButtons, isAdmin: () => !!adminPass, adminPass: () => adminPass, adminLogin: () => adminLogin(true) };
})();
