// 사이트에서 등록한 콘티(Supabase conti_entry)를 contis/*.md 노트로 저장한다. (2026-12-14)
//  · 사이트가 원본: 같은 이름의 노트가 있으면 Supabase 내용으로 덮어씀
//  · 관리자가 지운 콘티(deleted)는 노트도 지움
//  · 바뀐 게 있으면 GITHUB_OUTPUT 에 changed=1
// 실행: node scripts/sync-contis.js   (talk-config.js 의 공개 주소·키로 읽기만 함)
const fs = require("fs");
const path = require("path");

const root = path.join(__dirname, "..");
const dir = path.join(root, "contis");
const cfgSrc = fs.readFileSync(path.join(root, "talk-config.js"), "utf8");
const url = (cfgSrc.match(/url:\s*"([^"]+)"/) || [])[1];
const key = (cfgSrc.match(/key:\s*"([^"]+)"/) || [])[1];

const safe = k => /^\d{4}-\d{2}-\d{2} [^/\\#?%*:|"<>]+$/.test(k) && !k.includes("..") && k.length <= 80;

(async () => {
  if (!url || !key) { console.log("Supabase 설정 없음"); return; }
  const r = await fetch(`${url}/rest/v1/conti_entry?select=key,note,deleted,updated_at&order=key`, { headers: { apikey: key } });
  if (!r.ok) {
    // 아직 표를 만들기 전이면 조용히 넘어감
    console.log(`conti_entry 읽기 실패 (${r.status}) — 건너뜀`);
    return;
  }
  const rows = await r.json();
  fs.mkdirSync(dir, { recursive: true });
  let written = 0, removed = 0;
  for (const row of rows) {
    if (!safe(row.key)) { console.log(`이름이 이상해서 건너뜀: ${row.key}`); continue; }
    const file = path.join(dir, row.key + ".md");
    if (row.deleted) {
      if (fs.existsSync(file)) { fs.unlinkSync(file); removed++; console.log(`지움: ${row.key}`); }
      continue;
    }
    const text = String(row.note || "").replace(/\r\n?/g, "\n");
    const old = fs.existsSync(file) ? fs.readFileSync(file, "utf8") : null;
    if (old !== text) { fs.writeFileSync(file, text); written++; console.log(`${old === null ? "새로" : "고침"}: ${row.key}`); }
  }
  console.log(`사이트 콘티 ${rows.length}개 확인 — 저장 ${written}, 삭제 ${removed}`);
  if ((written || removed) && process.env.GITHUB_OUTPUT) fs.appendFileSync(process.env.GITHUB_OUTPUT, "changed=1\n");
})().catch(e => { console.log("Supabase에 연결하지 못해 이번엔 건너뜀:", e.message); });   // 다음 실행 때 다시 시도
