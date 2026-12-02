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
  const API = ON ? CFG.url.replace(/\/$/, "") + "/rest/v1/conti_talk" : "";
  const H = ON ? { apikey: CFG.key, Authorization: "Bearer " + CFG.key, "Content-Type": "application/json" } : {};
  const NAME_KEY = "talk-name";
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

  /* 버튼 (목록 줄·다가오는 예배·상세 위쪽에 붙음) */
  function button(c) {
    if (!ON) return "";
    const k = keyOf(c), n = counts[k] || 0;
    return `<button type="button" class="talk-btn" data-talk="${esc(k)}" aria-expanded="false">${ICON}소통${n ? ` <b>${n}</b>` : ""}</button>`;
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
  }

  function listHTML(items) {
    if (!items.length) return `<p class="talk-empty">아직 소통이 없어요. 첫 글을 남겨 주세요.</p>`;
    return items.map(x => `<div class="talk-item"><span class="talk-av">${esc((x.name || "?").trim().charAt(0))}</span>
      <div><div class="talk-who">${esc(x.name)}<span>${when(x.created_at)}</span></div><p>${esc(x.body)}</p></div></div>`).join("");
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
      const r = await fetch(API + "?select=name,body,created_at&conti_key=eq." + encodeURIComponent(k) + "&order=created_at.asc", { headers: H });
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
      const r = await fetch(API, { method: "POST", headers: Object.assign({ Prefer: "return=representation" }, H),
        body: JSON.stringify({ conti_key: k, name, body }) });
      if (!r.ok) throw 0;
      const [row] = await r.json();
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
    const b = e.target.closest(".talk-btn[data-talk]");
    if (!b) return;
    e.preventDefault(); e.stopPropagation();
    const scope = b.closest(".row, .hero-card, .det-head") || document;
    const box = scope.querySelector(`.talk[data-talk-panel="${CSS.escape(b.dataset.talk)}"]`);
    if (!box) return;
    const show = box.hidden;
    box.hidden = !show; b.setAttribute("aria-expanded", String(show));
    if (show) open(b.dataset.talk, box);
  }, true);
  document.addEventListener("submit", e => {
    const f = e.target.closest(".talk-form"); if (!f) return;
    e.preventDefault(); send(f);
  });

  window.Talk = { on: ON, button, panel, loadCounts, refreshButtons };
})();
