// 콘티마다 곡 순서대로 드라이브 악보를 찾아 한 PDF로 합친다.
// 결과: sheets-conti/<노트 이름>.pdf  +  sheets-conti.json (사이트가 악보 버튼에 씀)
// 실행: DRIVE_API_KEY=... node scripts/build-conti-sheets.js
//
// 악보 고르는 규칙
//  1) 곡 이름(띄어쓰기·기호 무시)으로 sheets-all.json에서 찾는다
//  2) 콘티에 적힌 key(D-E처럼 올리면 시작 key)와 같은 악보를 고른다
//  3) 같은 key가 여러 개면: 곡 메모에 들어 있는 말(예: 후렴)과 같은 악보 → 설명 없는 기본 악보 → 첫 번째
//  4) 그 key 악보가 없으면 (인도자가 '악보 key: G'로 고른 key가 있으면 그것, 없으면) 가장 가까운 악보를 넣고
//     'key 다름'으로 표시 + 그 곡 첫 쪽 오른쪽 위에 "E로 연주 · 악보는 D (+2)" 도장 (FONT_KO 있을 때)
//  5) 곡을 못 찾으면 빼고 '못 찾은 곡'으로 표시
const fs = require("fs");
const path = require("path");
const { PDFDocument, rgb } = require("pdf-lib");
let fontkit = null; try { fontkit = require("@pdf-lib/fontkit"); } catch (e) {}
const FONT_KO = process.env.FONT_KO && fs.existsSync(process.env.FONT_KO) ? fs.readFileSync(process.env.FONT_KO) : null;
const os = require("os");
const { execFileSync } = require("child_process");

// 암호(복사 방지)가 걸린 PDF는 pdf-lib가 내용을 못 읽어 빈 쪽이 되므로 qpdf로 먼저 풀어 준다
function decrypt(buf) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "sheet-"));
  const a = path.join(dir, "in.pdf"), b = path.join(dir, "out.pdf");
  fs.writeFileSync(a, buf);
  try { execFileSync("qpdf", ["--decrypt", a, b], { stdio: "ignore" }); }
  catch (e) { if (e.status !== 3) throw new Error("PDF 암호 해제 실패"); }   // 3 = 경고만 있음
  const out = fs.readFileSync(b);
  fs.rmSync(dir, { recursive: true, force: true });
  return out;
}

const ROOT = path.join(__dirname, "..");
const KEY = process.env.DRIVE_API_KEY;
const OUT_DIR = path.join(ROOT, "sheets-conti");
const MAN = path.join(ROOT, "sheets-conti.json");

const norm = t => String(t || "").replace(/\(찬\)/g, "").toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
const normKey = k => String(k || "").trim().replace(/♭/g, "b").replace(/♯/g, "#").split(/\s*(?:->|=>|→|-|~)\s*/)[0];
const KEYS = "C Db D Eb E F Gb G Ab A Bb B".split(" ");
const ALIAS = { "C#": "Db", "D#": "Eb", "F#": "Gb", "G#": "Ab", "A#": "Bb" };
const idx = k => KEYS.indexOf(ALIAS[k] || k);

const vnorm = t => String(t || "").toLowerCase().replace(/\s+/g, "");
// 파일 버전 설명("찬송가 · 예수전도단")에 원하는 버전 이름이 들어 있나 (앞 글자 일부만 써도 됨)
const verHit = (f, ver) => !!ver && (f[1] || "").split(/\s*·\s*/).some(w => vnorm(w).startsWith(vnorm(ver)) || vnorm(w).includes(vnorm(ver)));

// 연주 key - 악보 key (반음, -6~+6)
function semi(want, have) { const a = idx(normKey(want)), b = idx(normKey(have)); if (a < 0 || b < 0) return null; let d = (a - b + 12) % 12; if (d > 6) d -= 12; return d; }
function pick(files, wantKey, memo, ver, sheetKey) {
  const want = normKey(wantKey);
  const sameKey = f => normKey(f[0]) === want || (idx(normKey(f[0])) >= 0 && idx(normKey(f[0])) === idx(want));
  const same = files.filter(sameKey);
  const verAll = ver ? files.filter(f => verHit(f, ver)) : [];
  // 1) 원하는 버전 + 같은 key
  const vk = verAll.find(sameKey);
  if (vk) return { file: vk, keyOk: true, verOk: true };
  const pool = same.length ? same : files;
  // 2) 같은 key 안에서: 메모에 든 말과 같은 버전 → 설명 없는 기본 악보 → 첫 번째
  const byMemo = memo ? pool.find(f => f[1] && f[1].split(/\s*·\s*/).some(w => w && memo.includes(w))) : null;
  let f = byMemo || pool.find(f => !f[1]) || pool[0];
  if (!same.length) {
    // 3) 그 key 악보가 없음: 원하는 버전이 있으면 그 버전(key 다름), 없으면 가장 가까운 key
    if (verAll.length) return { file: verAll[0], keyOk: false, verOk: true };
    // 인도자가 고른 다른 key 악보
    const sk = sheetKey ? files.filter(x => idx(normKey(x[0])) >= 0 && idx(normKey(x[0])) === idx(normKey(sheetKey))) : [];
    if (sk.length) return { file: sk.find(x => !x[1]) || sk[0], keyOk: false, verOk: !ver };
    if (idx(want) >= 0) {
      const dist = x => { const d = Math.abs(idx(normKey(x[0])) - idx(want)); return Math.min(d, 12 - d); };
      f = [...files].sort((a, b) => dist(a) - dist(b))[0];
    }
  }
  return { file: f, keyOk: !!same.length, verOk: !ver };
}

// key가 다른 악보 쪽 오른쪽 위 주황 도장
function stamp(page, font, text) {
  const { width, height } = page.getSize();
  const size = Math.max(10, Math.min(14, width / 45));
  const tw = font.widthOfTextAtSize(text, size), pad = size * 0.55;
  const w = tw + pad * 2, h = size + pad * 2, x = width - w - 14, y = height - h - 14;
  page.drawRectangle({ x, y, width: w, height: h, color: rgb(1, 0.957, 0.902), borderColor: rgb(0.71, 0.4, 0.11), borderWidth: 1.2, opacity: 0.95 });
  page.drawText(text, { x: x + pad, y: y + pad + size * 0.12, size, font, color: rgb(0.71, 0.4, 0.11) });
}

// 인도자가 올린 악보(Supabase 공개 저장소)만 받음
async function downloadUrl(u) {
  if (!/^https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/conti-sheets\//.test(u)) throw new Error("허용되지 않은 주소");
  const r = await fetch(u);
  if (!r.ok) throw new Error(`다운로드 실패 ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function download(id) {
  const r = await fetch(`https://www.googleapis.com/drive/v3/files/${id}?alt=media&key=${KEY}`);
  if (!r.ok) throw new Error(`다운로드 실패 ${r.status}`);
  return Buffer.from(await r.arrayBuffer());
}

async function addFile(doc, buf) {
  const head = buf.subarray(0, 8).toString("binary");
  if (head.startsWith("%PDF")) {
    let src = await PDFDocument.load(buf, { ignoreEncryption: true });
    if (src.isEncrypted) src = await PDFDocument.load(decrypt(buf));
    const pages = await doc.copyPages(src, src.getPageIndices());
    pages.forEach(p => doc.addPage(p));
    return;
  }
  let img;
  if (buf[0] === 0xff && buf[1] === 0xd8) img = await doc.embedJpg(buf);
  else if (head.startsWith("\x89PNG")) img = await doc.embedPng(buf);
  else throw new Error("지원하지 않는 파일 형식");
  // A4 세로에 맞춰 넣기 (여백 18pt)
  const W = 595.28, H = 841.89, M = 18;
  const s = Math.min((W - 2 * M) / img.width, (H - 2 * M) / img.height);
  const w = img.width * s, h = img.height * s;
  doc.addPage([W, H]).drawImage(img, { x: (W - w) / 2, y: H - M - h, width: w, height: h });
}

(async () => {
  if (!KEY) { console.log("DRIVE_API_KEY 없음 — 건너뜀"); return; }
  const contis = JSON.parse(fs.readFileSync(path.join(ROOT, "contis.json"), "utf8"));
  const all = JSON.parse(fs.readFileSync(path.join(ROOT, "sheets-all.json"), "utf8"));
  const byN = new Map(all.songs.map(g => [g.n, g]));
  const old = fs.existsSync(MAN) ? JSON.parse(fs.readFileSync(MAN, "utf8")) : {};
  const man = {};
  fs.mkdirSync(OUT_DIR, { recursive: true });

  // 곡마다 마지막으로 고른 버전 기억 (@버전을 안 적으면 예전 콘티에서 고른 버전을 씀)
  const byDate = [...contis].sort((a, b) => String(a.date).localeCompare(String(b.date)));
  const lastVer = new Map();
  byDate.forEach(c => c.flow.forEach(f => { if (f.type === "song" && f.ver) lastVer.set(norm(f.title), f.ver); }));

  for (const c of contis) {
    if (!c.file) continue;
    const songs = c.flow.filter(f => f.type === "song");
    const plan = songs.map(s => {
      // 인도자가 콘티 입력에서 직접 올린 악보가 있으면 그 파일들을 올린 순서대로 (자동 악보 대신)
      if (s.files && s.files.length) return { t: s.title, key: s.key || "", own: s.files.slice(), keyOk: true, verOk: true };
      const g = byN.get(norm(s.title));
      if (!g || !g.f.length) return { t: s.title, key: s.key || "", missing: true };
      const ver = s.ver || lastVer.get(norm(s.title)) || "";
      const { file, keyOk, verOk } = pick(g.f, s.key, s.note || "", ver, s.sheetKey);
      // 기억으로 고른 버전이 없으면 조용히 넘어감, 직접 적은 버전이 없으면 안내
      return { t: s.title, key: s.key || "", ver: s.ver || "", id: file[2], used: file[0], note: file[1] || "", keyOk, verOk: s.ver ? verOk : true };
    });
    const sig = (FONT_KO && fontkit ? "v5:" : "v4:") + plan.map(p => p.own ? p.own.join("+") : (p.id || "-")).join(",");
    const pdf = c.file + ".pdf";
    const prev = old[c.file];
    if (!plan.some(p => p.id || p.own)) { console.log(`· ${c.file}: 찾은 악보 없음`); continue; }
    const songsOf = pl => pl.map(({ t, key, ver, used, note, keyOk, verOk, missing, own }) => ({ t, key, ver, used: own ? "내 악보" : used, note, keyOk, verOk, missing, own: own ? own.length : undefined }));
    if (prev && prev.sig === sig && fs.existsSync(path.join(OUT_DIR, pdf))) {
      // 같은 악보 파일이면 PDF는 그대로, 곡 안내(곡명·key·버전)는 지금 콘티 내용으로 새로 씀 — 오타를 고치면 안내도 고쳐지게 (2026-12-15)
      const songs = songsOf(plan);
      songs.forEach((x, i) => { const q = (prev.songs || [])[i]; if (q && q.missing && !x.missing && plan[i].id) x.missing = true; });
      man[c.file] = { ...prev, songs };
      continue;
    }

    const doc = await PDFDocument.create();
    doc.setTitle(`${c.date} ${c.theme || c.service} 악보`);
    let ko = null;
    if (FONT_KO && fontkit) { doc.registerFontkit(fontkit); ko = await doc.embedFont(FONT_KO); }   // 워크플로가 도장 글자만 남긴 작은 글꼴을 줌 (subset 옵션은 한글이 깨짐)
    for (const p of plan) {
      if (p.own) {
        for (const u of p.own) {
          try { await addFile(doc, await downloadUrl(u)); }
          catch (e) { p.missing = true; p.err = e.message; }
        }
        continue;
      }
      if (!p.id) continue;
      const first = doc.getPageCount();
      try { await addFile(doc, await download(p.id)); }
      catch (e) { p.missing = true; p.err = e.message; delete p.id; continue; }
      const d = p.key ? semi(p.key, p.used) : null;
      if (ko && !p.keyOk && d) stamp(doc.getPage(first), ko, `${normKey(p.key)}로 연주 · 악보는 ${normKey(p.used)} (${d > 0 ? "+" : ""}${d})`);
    }
    if (!doc.getPageCount()) { console.log(`· ${c.file}: 합칠 페이지 없음`); continue; }
    fs.writeFileSync(path.join(OUT_DIR, pdf), await doc.save());
    man[c.file] = { pdf, sig, songs: songsOf(plan) };
    const miss = plan.filter(p => p.missing).map(p => p.t);
    console.log(`✓ ${pdf} (${doc.getPageCount()}쪽)` + (miss.length ? ` — 못 찾은 곡: ${miss.join(", ")}` : ""));
  }

  // 지워진 콘티의 PDF 정리
  fs.readdirSync(OUT_DIR).filter(f => f.endsWith(".pdf") && !Object.values(man).some(m => m.pdf === f))
    .forEach(f => { fs.unlinkSync(path.join(OUT_DIR, f)); console.log(`- 지움: ${f}`); });
  fs.writeFileSync(MAN, JSON.stringify(man, null, 2) + "\n");
})().catch(e => { console.error(e.message); process.exit(1); });
