// contis/ 폴더의 노트(.md)를 읽어 사이트가 쓰는 contis.json을 만든다.
// 실행: node scripts/build-contis.js
const fs = require("fs");
const path = require("path");
const { buildList } = require("../conti-format.js");

const root = path.join(__dirname, "..");
const dir = path.join(root, "contis");
const files = fs.existsSync(dir) ? fs.readdirSync(dir).filter(f => f.toLowerCase().endsWith(".md")) : [];
const notes = files.map(f => ({ text: fs.readFileSync(path.join(dir, f), "utf8"), file: f.replace(/\.md$/i, "") }));
const list = buildList(notes);

const skipped = files.length - list.length;
fs.writeFileSync(path.join(root, "contis.json"), JSON.stringify(list, null, 2) + "\n");
console.log(`contis.json: 콘티 ${list.length}개` + (skipped ? ` (날짜가 없어 건너뛴 노트 ${skipped}개)` : ""));
