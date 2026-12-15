/* 콘티 노트 형식 (옵시디언 마크다운) ↔ 사이트 데이터
 *
 * 노트 모양
 * ---
 * share: true
 * date: 2026-12-13
 * service: 주일예배
 * leader: 김진승
 * title: "받은 은혜, 흘려보내는 삶"
 * subtitle: "은혜를 나누는 것은 선택이 아니라 사명입니다"
 * message: 에베소서 2:10
 * sheet: "https://..."
 * playlist: "https://..."
 * team: "건반 나의영, 신디 김지수, 드럼·음향 윤지훈, 영상·자막 최미옥, 기타 박○○, 싱어 이○○, 싱어 정○○"
 * ---
 *
 * (예전 노트의 theme·text, 본문 맨 위 "# 제목" 줄도 그대로 읽음)
 *
 * ## 말씀 본문   (예전 이름 "묵상 말씀"도 읽음)
 * (구절)
 *
 * ## 찬양 흐름
 * 1. 나 같은 죄인 살리신 (찬) | G
 *     - 멘트·팀 메모
 * - [나눔] 다니엘기도회 간증
 *     - 메모
 * 2. 나의 가장 낮은 마음 | D→E
 *
 * ## 묵상 나눔
 * (자유롭게)
 *
 * ## 함께 드리는 기도
 * (기도문)
 *
 * 브라우저에서는 window.ContiFormat, Node에서는 require()로 씀.
 */
(function (root) {
  "use strict";

  const FIELDS = ["date", "service", "leader", "title", "subtitle", "message", "sheet", "playlist", "team"];
  const SEC = { verse: "말씀 본문", flow: "찬양 흐름", meditation: "묵상 나눔", prayer: "함께 드리는 기도" };

  // YAML 값: 특수문자가 있으면 큰따옴표(JSON 문자열)로
  const yamlVal = v => {
    v = String(v == null ? "" : v).replace(/\r?\n/g, " ").trim();
    if (v === "") return '""';
    return /^[\w가-힣.\-→ ]+$/.test(v) && !/^(true|false|null|yes|no)$/i.test(v) && !/^\d+$/.test(v) ? v : JSON.stringify(v);
  };
  const unYaml = v => {
    v = v.trim();
    if (v.startsWith('"')) { try { return JSON.parse(v); } catch (e) { return v.slice(1, -1); } }
    if (v.startsWith("'") && v.endsWith("'")) return v.slice(1, -1).replace(/''/g, "'");
    return v;
  };
  const normKey = k => String(k || "").trim().replace(/\s*(->|=>|~|-)\s*/g, "→");
  const isHymn = f => /^찬송가/.test(f.kind || "");

  // 섬김이: [[역할, 이름], …]  ↔  "건반 나의영, 기타 박○○, 싱어 이○○, 싱어 정○○"
  const ROLES = ["건반", "신디", "드럼·음향", "영상·자막", "기타", "싱어"];   // 고정 멤버 먼저, 기타·싱어는 뒤 (예전 노트의 "보컬"도 싱어로 읽음)
  const roleOf = r => {
    r = String(r || "").replace(/\s+/g, "");
    if (/^(건반|피아노|키보드)$/.test(r)) return "건반";
    if (/^신디/.test(r)) return "신디";
    if (/기타$/.test(r)) return "기타";
    if (/^드럼|음향/.test(r)) return "드럼·음향";
    if (/영상|자막|ppt/i.test(r)) return "영상·자막";
    if (/^(보컬|싱어|보컬싱어|싱어보컬)$/.test(r)) return "싱어";
    return r;
  };
  function parseTeam(str) {
    const out = [];
    String(str || "").split(/[,，\n]/).forEach(item => {
      const m = item.trim().match(/^(영상\s*[·/&]?\s*자막|드럼\s*[·/&]?\s*음향|(?:어쿠스틱|일렉)\s*기타|싱어\s*[·/]?\s*보컬|보컬\s*[·/]?\s*싱어|\S+)\s+(.+)$/);
      if (!m) return;
      const role = roleOf(m[1]);
      m[2].split(/[\s/]+/).map(x => x.trim()).filter(Boolean).forEach(n => out.push([role, n]));
    });
    const rank = r => { const i = ROLES.indexOf(r); return i < 0 ? 99 : i; };
    return out.map((x, i) => [x, i]).sort((a, b) => rank(a[0][0]) - rank(b[0][0]) || a[1] - b[1]).map(x => x[0]);
  }
  const teamStr = team => (team || []).filter(x => x && x[0] && x[1]).map(x => `${x[0]} ${x[1]}`).join(", ");

  /* 사이트 데이터 → 노트 마크다운 */
  function toNote(c) {
    const fm = ["---", "share: true"];
    const vals = {
      date: c.date, service: c.service, leader: c.leader, title: c.theme,
      subtitle: c.subtitle, message: c.mainText, sheet: c.sheet, playlist: c.playlist, team: teamStr(c.team)
    };
    FIELDS.forEach(k => { if (vals[k]) fm.push(`${k}: ${k === "date" ? vals[k] : yamlVal(vals[k])}`); });
    fm.push("---", "");
    const out = fm;

    out.push(`## ${SEC.verse}`, c.verse || "", "");

    out.push(`## ${SEC.flow}`);
    let n = 0;
    (c.flow || []).forEach(f => {
      if (!f.title && f.type === "song") return;
      if (f.type === "song") {
        n++;
        const key = f.key && f.key !== "확인 필요" ? ` - ${normKey(f.key)}` : "";
        out.push(`${n}. ${f.title}${isHymn(f) ? " (찬)" : ""}${key}${f.ver ? ` @${f.ver}` : ""}`);
        (f.files || []).forEach(u => out.push(`악보: ${u}`));
        if (f.sheetKey) out.push(`악보 key: ${normKey(f.sheetKey)}`);   // 맞는 key 악보가 없을 때 인도자가 고른 다른 key 악보
      } else {
        out.push(f.label || "나눔");
        if (f.title) out.push(f.title);
      }
      String(f.note || "").split(/\r?\n/).map(s => s.trim()).filter(Boolean).forEach(s => out.push(s));
    });
    out.push("");

    out.push(`## ${SEC.meditation}`, c.meditation || "", "");
    out.push(`## ${SEC.prayer}`, c.prayer || "", "");
    return out.join("\n").replace(/\n{3,}/g, "\n\n").trimEnd() + "\n";
  }

  /* 노트 마크다운 → 사이트 데이터 (id는 빌드할 때 붙임) */
  function parseNote(md) {
    md = String(md).replace(/\r\n?/g, "\n").replace(/^﻿/, "");
    const c = { flow: [], refs: [] };
    let body = md;
    // 속성 블록(--- … ---). 붙여 넣다 두 번 겹친 경우도 이어서 읽고, 뒤 블록 값이 우선 (빈 값은 무시)
    let m;
    while ((m = body.match(/^\s*---\n([\s\S]*?)\n---\n?/))) {
      body = body.slice(m[0].length);
      m[1].split("\n").forEach(line => {
        const kv = line.match(/^([A-Za-z_][\w-]*)\s*:\s*(.*)$/);
        if (kv) { const v = unYaml(kv[2]); if (v !== "" || !(("fm_" + kv[1]) in c)) c["fm_" + kv[1]] = v; }
      });
    }
    c.date = String(c.fm_date || "").slice(0, 10);
    c.service = c.fm_service || "주일예배";
    c.leader = c.fm_leader || "";
    c.theme = c.fm_title || c.fm_theme || "";
    c.subtitle = c.fm_subtitle || "";
    c.mainText = c.fm_message || c.fm_text || "";
    c.sheet = c.fm_sheet || "";
    c.playlist = c.fm_playlist || "";
    c.team = parseTeam(c.fm_team);
    c.share = String(c.fm_share).toLowerCase() === "true";
    Object.keys(c).filter(k => k.startsWith("fm_")).forEach(k => delete c[k]);

    // 섹션 나누기
    const secs = {}; let cur = null; const h1 = [];
    body.split("\n").forEach(line => {
      const h = line.match(/^##\s+(.+?)\s*$/);
      if (h) { cur = h[1]; secs[cur] = []; return; }
      if (!cur) { const t = line.match(/^#\s+(.+)$/); if (t) h1.push(t[1].trim()); return; }
      secs[cur].push(line);
    });
    const text = name => (secs[name] || []).join("\n").trim();
    if (!c.theme && h1.length) c.theme = h1[0];
    c.verse = text(SEC.verse) || text("묵상 말씀");
    c.meditation = text(SEC.meditation);
    c.prayer = text(SEC.prayer);

    // 찬양 흐름 읽기
    //  곡:   1. 은혜 - D   /  2. 곡 (찬) - D-E   (예전 모양 "| D"도 읽음)
    //  메모: 곡 아래 줄에 그냥 쓰기 (앞에 "- "가 있어도 됨)
    //  나눔·기도: "나눔" 또는 "나눔:"만 쓰고 다음 줄부터 내용 (한 줄에 "나눔: 내용"도 됨)
    //            예전 모양 "- [나눔] 내용"도 읽음
    const KEY = "[A-Ga-g][#b♯♭]?m?(?:\\s*(?:→|->|=>|~|-)\\s*[A-Ga-g][#b♯♭]?m?)?";
    const keyRe = new RegExp("\\s*[-|]\\s*(" + KEY + ")\\s*$");
    const addNote = (it, t) => { if (t) it.note = it.note ? it.note + "\n" + t : t; };
    let last = null;
    (secs[SEC.flow] || []).forEach(line => {
      if (!line.trim() || /^\s*%%.*%%\s*$/.test(line)) return;
      const song = line.match(/^\s*\d+[.)]\s*(.+)$/);
      if (song) {
        let t = song[1], key = "", ver = "";
        // 악보 버전(팀): "시선 - E @램넌트워십" 또는 "시선 @램넌트워십 - E" → 화면에는 안 보이고 합친 악보 고를 때만 씀
        const vm = t.match(new RegExp("\\s+@\\s*([^@]+?)(\\s*[-|]\\s*" + KEY + ")?\\s*$"));
        if (vm) { ver = vm[1].trim(); t = t.slice(0, vm.index) + (vm[2] || ""); }
        t = t.replace(/\s*[-|]\s*(미정|모름|확인\s*필요|\?+)\s*$/, "");   // key 미정은 비워 둠
        const km = t.match(keyRe);
        if (km) { key = normKey(km[1]); t = t.slice(0, km.index); }
        else { const bar = t.lastIndexOf("|"); if (bar >= 0) { key = normKey(t.slice(bar + 1)); t = t.slice(0, bar); } }
        t = t.trim();
        let kind = "워십";
        if (/\(찬\)\s*$/.test(t)) { kind = "찬송가"; t = t.replace(/\s*\(찬\)\s*$/, ""); }
        last = { type: "song", title: t.trim(), kind, key: key || "확인 필요", note: "" };
        if (ver) last.ver = ver;
        c.flow.push(last); return;
      }
      const mo = line.match(/^\s*[-*]\s*\[([^\]]+)\]\s*(.*)$/)
              || line.match(/^\s*(?:[-*]\s*)?(나눔|기도)\s*(?::\s*(.*))?$/);
      if (mo) { last = { type: "moment", label: mo[1].trim(), title: (mo[2] || "").trim(), note: "" }; c.flow.push(last); return; }
      if (!last) return;
      const up = line.match(/^\s*악보\s*[:：]\s*(https?:\/\/\S+)\s*$/);
      if (up && last.type === "song") { (last.files = last.files || []).push(up[1]); return; }
      const sk = line.match(/^\s*악보\s*key\s*[:：]\s*([A-Ga-g][#b♯♭]?m?)\s*$/i);
      if (sk && last.type === "song") { last.sheetKey = normKey(sk[1]); return; }
      const t = line.trim().replace(/^[-*]\s*/, "");
      if (last.type === "moment" && !last.title) last.title = t; else addNote(last, t);
    });
    return c;
  }

  /* 노트 여러 개 → 정렬된 목록 + id (같은 날 여러 예배면 -2, -3) */
  function buildList(notes) {
    const list = notes.map(n => { if (typeof n === "string") return parseNote(n); const c = parseNote(n.text); if (n.file) c.file = n.file; return c; }).filter(c => /^\d{4}-\d{2}-\d{2}$/.test(c.date));
    list.sort((a, b) => a.date.localeCompare(b.date) || a.service.localeCompare(b.service, "ko"));
    const seen = {};
    list.forEach(c => {
      const base = "c-" + c.date.replace(/-/g, "");
      seen[base] = (seen[base] || 0) + 1;
      c.id = seen[base] === 1 ? base : `${base}-${seen[base]}`;
    });
    return list;
  }

  const api = { toNote, parseNote, buildList, parseTeam, teamStr, ROLES };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.ContiFormat = api;
})(typeof window !== "undefined" ? window : this);
