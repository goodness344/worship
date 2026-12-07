// 백업: 소통 글(Supabase conti_talk)과 인도자가 올린 악보(Supabase 저장소)를 저장소의 backup/ 폴더에 복사한다.
// 콘티 자체(contis/*.md, contis.json)는 이미 GitHub에 버전별로 남아 있어서 따로 복사하지 않는다.
// 주 1회 Actions(backup.yml)에서 실행. 바뀐 게 없으면 커밋하지 않음.
const fs = require("fs"), path = require("path");
const ROOT = path.join(__dirname, "..");
const OUT = path.join(ROOT, "backup");
const cfgTxt = fs.readFileSync(path.join(ROOT, "talk-config.js"), "utf8");
const url = (cfgTxt.match(/url:\s*"([^"]+)"/) || [])[1], key = (cfgTxt.match(/key:\s*"([^"]+)"/) || [])[1];
if (!url || !key) { console.log("소통 설정이 없어 건너뜀"); process.exit(0); }
const H = key.startsWith("sb_") ? { apikey: key } : { apikey: key, Authorization: "Bearer " + key };

(async () => {
  fs.mkdirSync(path.join(OUT, "sheets"), { recursive: true });
  // 1) 소통 글 전체
  const r = await fetch(`${url}/rest/v1/conti_talk?select=id,conti_key,name,body,created_at&order=created_at.asc`, { headers: H });
  if (!r.ok) throw new Error("소통 글 읽기 실패 " + r.status);
  const rows = await r.json();
  fs.writeFileSync(path.join(OUT, "talk.json"), JSON.stringify(rows, null, 1) + "\n");
  console.log(`소통 글 ${rows.length}개`);
  // 2) 인도자가 올린 악보: 콘티 노트의 '악보: URL' 줄 (우리 Supabase 저장소 주소만)
  const re = new RegExp("^\\s*악보\\s*[:：]\\s*(" + url.replace(/[.]/g, "\\.") + "/storage/v1/object/public/conti-sheets/(\\S+))\\s*$", "gm");
  const dir = path.join(ROOT, "contis"); let n = 0, got = 0;
  for (const f of fs.readdirSync(dir).filter(f => f.endsWith(".md"))) {
    const md = fs.readFileSync(path.join(dir, f), "utf8"); let m;
    while ((m = re.exec(md))) {
      n++;
      const rel = decodeURIComponent(m[2]), dest = path.join(OUT, "sheets", rel);
      if (fs.existsSync(dest)) continue;
      const res = await fetch(m[1]);
      if (!res.ok) { console.log("못 받음:", rel, res.status); continue; }
      fs.mkdirSync(path.dirname(dest), { recursive: true });
      fs.writeFileSync(dest, Buffer.from(await res.arrayBuffer())); got++;
    }
  }
  console.log(`올린 악보 ${n}개 중 새로 받은 것 ${got}개`);
})().catch(e => { console.error(e.message); process.exit(1); });
