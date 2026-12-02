// 구글 드라이브 악보 폴더를 읽어 sheets-all.json 을 만든다 (GitHub Actions에서 매일 실행)
//  - DRIVE_API_KEY : 구글 API 키 (Drive API만 허용)
//  - SHEETS_FOLDER : 악보 폴더 id (기본: NAS_Dropbox > GOD IS LOVE > 악보)
//  - 곡 이름·템포는 scripts/song-list.txt (내 곡 목록) 에서 가져와 붙임
const fs = require("fs");
const path = require("path");

const ROOT = path.join(__dirname, "..");
const FOLDER = process.env.SHEETS_FOLDER || "1SCPxz0E5OevYxKf4kQif1GTuvaVE_3Sc";
const KEY = process.env.DRIVE_API_KEY || "";
const FIXTURE = process.env.SHEETS_FIXTURE || "";   // 시험용: 파일 목록 JSON

const norm = s => String(s || "").toLowerCase().replace(/[^0-9a-z가-힣]/g, "");

// ── 내 곡 목록 → 곡 이름(띄어쓰기 있는)·템포·찬송가·태그
function loadMeta() {
  const meta = {};
  const txt = fs.readFileSync(path.join(__dirname, "song-list.txt"), "utf8");
  txt.split(/\r?\n/).forEach(line => {
    const m = line.match(/^- (.+?) — (.+)$/); if (!m) return;
    let name = m[1].trim();
    const hymn = /\[찬\]/.test(name);
    name = name.replace(/\[찬\]/g, "").replace(/\s*\([^)]*\)/g, "").replace(/\s+/g, " ").trim();
    const rest = m[2].replace(/✓/g, "").trim();
    const [tempoPart, ...tagParts] = rest.split("·").map(s => s.trim());
    const tempo = /^(빠름|중간|느림)/.test(tempoPart) ? tempoPart.match(/^(빠름|중간|느림)/)[1] : "";
    const tags = tagParts.filter(Boolean);
    const k = norm(name);
    const o = meta[k] || (meta[k] = { title: name, tempo: "", hymn: false, tags: [] });   // 같은 곡이 여러 줄이면 합침
    if (!o.tempo && tempo) o.tempo = tempo;
    o.hymn = o.hymn || hymn;
    tags.forEach(t => { if (!o.tags.includes(t)) o.tags.push(t); });
  });
  return meta;
}

// ── 파일 이름 → key, 곡, 버전
const NOTE_WORDS = { hymn: "찬송가", keyboard: "건반", band: "밴드", lead: "리드시트", leadsheet: "리드시트", score: "스코어" };
function parseName(name) {
  let base = name.replace(/(\.(pdf|jpe?g|png|gif))+$/i, "").replace(/\s*copy$/i, "").trim();
  let key = "";
  const km = base.match(/^\(\s*([A-Ga-g][#b♭♯]?m?(?:\s*[-~→]\s*[A-Ga-g][#b♭♯]?m?)?)\s*\)\s*/);
  if (km) { key = km[1].replace(/\s+/g, "").replace("♭", "b").replace("♯", "#").replace(/[-~]/, "→"); key = key[0].toUpperCase() + key.slice(1); base = base.slice(km[0].length); }
  const parts = base.split("_").map(s => s.trim()).filter(Boolean);
  let core = parts.shift() || base;
  const notes = [];
  const tail = core.match(/\(([^()]*)\)\s*$/);
  if (tail && !/^[A-G][#b]?m?$/.test(tail[1])) { notes.push(tail[1]); core = core.slice(0, tail.index).trim(); }
  core = core.replace(/\(\s*[A-Ga-g][#b]?m?\s*\)/g, "").trim();        // 메들리 안의 (A) 같은 key 표시
  const ver = core.match(/^(.*[가-힣a-z])\s*-?\s*(\d)$/i);              // 끝 숫자: 나눠진 악보·두 번째 버전
  if (ver) { core = ver[1]; notes.unshift(ver[2]); }
  const who = core.match(/^(.*[가-힣])-([가-힣]{2,})$/);                  // 끝 "-이름": 편곡·버전
  if (who) { core = who[1]; notes.unshift(who[2]); }
  parts.forEach(p => notes.push(NOTE_WORDS[p.toLowerCase()] || p));
  return { key, core, note: notes.join(" · ") };
}

async function listFiles() {
  if (FIXTURE) return JSON.parse(fs.readFileSync(FIXTURE, "utf8"));
  if (!KEY) { console.log("DRIVE_API_KEY 없음 — 건너뜀"); process.exit(0); }
  const out = [];
  let pageToken = "";
  do {
    const q = encodeURIComponent(`'${FOLDER}' in parents and trashed = false`);
    const url = `https://www.googleapis.com/drive/v3/files?q=${q}&fields=nextPageToken,files(id,name,mimeType)&pageSize=1000&key=${KEY}` + (pageToken ? `&pageToken=${pageToken}` : "");
    const r = await fetch(url);
    if (!r.ok) throw new Error(`Drive API ${r.status}: ${await r.text()}`);
    const j = await r.json();
    out.push(...(j.files || []));
    pageToken = j.nextPageToken || "";
  } while (pageToken);
  return out;
}

(async () => {
  const meta = loadMeta();
  const files = (await listFiles()).filter(f => /pdf|image/.test(f.mimeType || "") || /\.(pdf|jpe?g|png|gif)$/i.test(f.name));
  const groups = new Map();
  files.forEach(f => {
    const p = parseName(f.name);
    const pieces = p.core.split(/\s*[&+]\s*/).filter(Boolean);
    const n = norm(p.core);
    if (!n) return;
    const m = meta[n] || {};
    const title = m.title || pieces.map(x => (meta[norm(x)] || {}).title || x).join(" & ");
    const g = groups.get(n) || { t: title, n, tempo: m.tempo || "", hymn: !!m.hymn, tags: m.tags || [], f: [] };
    if (!g.f.some(x => x[0] === p.key && x[1] === p.note)) g.f.push([p.key, p.note, f.id]);   // 같은 파일이 두 번 있으면 하나만
    groups.set(n, g);
  });
  const order = k => "C Db D Eb E F Gb G Ab A Bb B".split(" ").indexOf(k.split("→")[0]);
  const songs = [...groups.values()].map(g => (g.f.sort((a, b) => order(a[0]) - order(b[0]) || a[1].localeCompare(b[1], "ko")), g))
    .sort((a, b) => a.t.localeCompare(b.t, "ko"));
  const data = { updated: new Date().toISOString().slice(0, 10), folder: FOLDER, count: songs.length, songs };
  const file = path.join(ROOT, "sheets-all.json");
  const old = fs.existsSync(file) ? JSON.parse(fs.readFileSync(file, "utf8")) : null;
  if (old && JSON.stringify(old.songs) === JSON.stringify(songs)) { console.log("변경 없음"); return; }
  fs.writeFileSync(file, JSON.stringify(data));
  console.log(`곡 ${songs.length}개, 파일 ${files.length}개`);
})().catch(e => { console.error(e.message); process.exit(1); });
