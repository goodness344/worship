# 예배팀 공식 사이트·블로그에 새로 올라온 악보를 모아 PDF로 만들고, 드롭박스 악보 폴더에 올린다.
# 드롭박스 → (양방향 동기화) 나스 → 구글 드라이브 악보 폴더 → 사이트 '악보 찾기' 순서로 퍼진다.
#
# 파일 이름: (key)곡제목_팀이름.pdf   예) (D)나의 모든 예배는_잔치공동체.pdf  (key를 모르면 key 없이)
# 이미 악보 폴더(구글 드라이브)에 같은 곡·같은 key가 있으면 올리지 않는다.
# 한 번 처리한 글·파일은 sheets-collected.json에 적어 두고 다시 받지 않는다.
#
# 환경 변수
#   DRIVE_API_KEY            : 구글 드라이브 읽기용 (지금 악보 폴더 목록 확인, TEAM LUKE 폴더 받기)
#   DROPBOX_APP_KEY / DROPBOX_APP_SECRET / DROPBOX_REFRESH_TOKEN : 있으면 드롭박스에 올림, 없으면 '미리 보기'만
#   DROPBOX_SHEETS_PATH      : 드롭박스 안 악보 폴더 경로 (기본 /GOD IS LOVE/악보)
#   ONLY                     : 특정 팀만 (feast, teamluke, agapao), 쉼표로 여러 개
#   LIMIT                    : 한 번에 올릴 최대 곡 수 (기본 40)
import io, json, os, re, sys, html, time, urllib.parse, urllib.request

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
STATE = os.path.join(ROOT, "sheets-collected.json")
STATUS = os.path.join(ROOT, "sheets-status.json")     # 대시보드용: 드롭박스 남은 용량, 최근 들어온 악보
RECENT = []
UA = {"User-Agent": "Mozilla/5.0 (doflow worship sheets; +https://worship.bisang.co)"}
DRIVE_KEY = os.environ.get("DRIVE_API_KEY", "")
SHEETS_FOLDER = os.environ.get("SHEETS_FOLDER", "1SCPxz0E5OevYxKf4kQif1GTuvaVE_3Sc")
DBX_PATH = os.environ.get("DROPBOX_SHEETS_PATH", "/GOD IS LOVE/악보").rstrip("/")
ONLY = [s.strip() for s in os.environ.get("ONLY", "").split(",") if s.strip()]
LIMIT = int(os.environ.get("LIMIT", "40"))
MIN_FREE = 500 * 1024 * 1024

def get(url, raw=False, headers=None):
    req = urllib.request.Request(url, headers={**UA, **(headers or {})})
    with urllib.request.urlopen(req, timeout=60) as r:
        b = r.read()
    return b if raw else b.decode("utf-8", "replace")

def text(s):
    s = re.sub(r"<(script|style)[^>]*>.*?</\1>", " ", s, flags=re.S)
    s = re.sub(r"<[^>]+>", " ", s)
    return re.sub(r"\s+", " ", html.unescape(s)).strip()

KEY_RE = r"[A-G](?:b|#|♭|♯)?m?"
def norm_key(k):
    k = (k or "").strip().replace("♭", "b").replace("♯", "#")
    return k[:1].upper() + k[1:] if k else ""

def norm_title(t):
    return re.sub(r"[^0-9a-z가-힣]", "", (t or "").lower())

def safe(s):
    return re.sub(r'[\\/:*?"<>|]+', " ", s).strip()

# ───────── 지금 악보 폴더(구글 드라이브)에 있는 곡: (제목, key) ─────────
def existing():
    have = set()
    if not DRIVE_KEY:
        print("DRIVE_API_KEY 없음 — 중복 확인 없이 진행")
        return have
    token = ""
    while True:
        q = urllib.parse.quote(f"'{SHEETS_FOLDER}' in parents and trashed = false")
        u = f"https://www.googleapis.com/drive/v3/files?q={q}&fields=nextPageToken,files(name)&pageSize=1000&key={DRIVE_KEY}" + (f"&pageToken={token}" if token else "")
        j = json.loads(get(u))
        for f in j.get("files", []):
            name = re.sub(r"\.(pdf|jpe?g|png|gif)$", "", f["name"], flags=re.I)
            km = re.match(r"^\(\s*(" + KEY_RE + r")[^)]*\)\s*", name)
            key = norm_key(km.group(1)) if km else ""
            if km: name = name[km.end():]
            core = re.sub(r"\([^)]*\)", "", name.split("_")[0])
            core = re.sub(r"[-\s]*\d$", "", core)
            have.add((norm_title(core), key))
        token = j.get("nextPageToken", "")
        if not token: break
    print(f"악보 폴더: {len(have)}개 (곡·key)")
    return have

def already(have, title, key):
    t = norm_title(title)
    if not t: return True
    if key: return (t, key) in have
    return any(h[0] == t for h in have)   # key를 모르면 같은 제목이 하나라도 있으면 건너뜀

# ───────── 이미지 여러 장 → PDF 한 개 ─────────
def images_to_pdf(blobs):
    from PIL import Image
    pages = []
    for b in blobs:
        im = Image.open(io.BytesIO(b))
        if im.mode in ("RGBA", "LA", "P"):
            bg = Image.new("RGB", im.size, "white")
            im = im.convert("RGBA"); bg.paste(im, mask=im.split()[-1]); im = bg
        else:
            im = im.convert("RGB")
        if im.width > 2000:   # 용량 줄이기
            im = im.resize((2000, round(im.height * 2000 / im.width)))
        pages.append(im)
    out = io.BytesIO()
    pages[0].save(out, "PDF", save_all=True, append_images=pages[1:], resolution=200, quality=85)
    return out.getvalue()

# ───────── 잔치공동체 (티스토리) ─────────
# 글 제목: "곡 악보(A, C, D, G Key)". 본문: 원곡 key 악보 이미지 → "C키 악보" → 이미지 → "D키 악보" → 이미지 …
def src_feast(state):
    team = "잔치공동체"
    seen = set(state.setdefault("feast", []))
    rss = get("https://feastcommunity.tistory.com/rss")
    latest = max([int(x) for x in re.findall(r"feastcommunity\.tistory\.com/(\d+)", rss)] or [0])
    for n in range(latest, 0, -1):
        if str(n) in seen: continue
        try:
            p = get(f"https://feastcommunity.tistory.com/{n}")
        except Exception:
            state["feast"].append(str(n)); continue
        t = re.search(r"<title>(.*?)</title>", p, re.S)
        title = html.unescape(t.group(1)).split("::")[0].strip() if t else ""
        if "악보" not in title:
            state["feast"].append(str(n)); continue
        km = re.search(r"\(([^()]*?)\s*(?:key|Key|KEY|키)?\s*\)", title)
        keys = [norm_key(k) for k in re.findall(KEY_RE, km.group(1))] if km else []
        song = re.sub(r"\([^()]*\)", "", title).replace("악보", "").strip(" -·")
        a = p.find('<div class="tt_article_useless_p_margin'); b = p.find('<div class="another_category')
        body = p[a:b if b > a else a + 300000] if a >= 0 else p
        imgs = re.findall(r'<img[^>]+?(?:data-url|src)="(https://blog\.kakaocdn\.net/[^"]+)"', body)
        segs = re.split(r"<img[^>]+>", body)
        # 이미지 앞 글자에서 'C키 악보' 같은 표시를 찾아 이미지를 key별로 묶기
        groups, cur = [], None
        for i, url in enumerate(imgs):
            lab = re.search(r"(" + KEY_RE + r")\s*(?:키|key|Key|KEY)", text(segs[i])) if i > 0 else None
            if lab or cur is None:
                cur = {"key": norm_key(lab.group(1)) if lab else "", "imgs": []}; groups.append(cur)
            cur["imgs"].append(url)
        if groups and not groups[0]["key"]:
            left = [k for k in keys if k not in [g["key"] for g in groups]]
            if len(groups) == 1 and len(keys) > 1:
                groups[0]["key"] = ""     # 표시가 없어 key별로 못 나눔 → 한 파일로, key 없이
                groups[0]["note"] = "·".join(keys)
            elif len(left) == 1:
                groups[0]["key"] = left[0]
        for g in groups:
            yield {"src": "feast", "id": str(n), "team": team, "title": song, "key": g["key"], "note": g.get("note", ""),
                   "make": (lambda urls=g["imgs"]: images_to_pdf([get(u, raw=True) for u in urls]))}

# ───────── TEAM LUKE (구글 드라이브 공유 폴더, PDF) ─────────
def src_teamluke(state):
    team = "TEAM LUKE"
    if not DRIVE_KEY: print("TEAM LUKE: DRIVE_API_KEY 없음 — 건너뜀"); return
    seen = set(state.setdefault("teamluke", []))
    q = urllib.parse.quote("'1I5wL4ZQT7CDu5yG28YjMrkqPxMSrcSva' in parents and trashed = false")
    j = json.loads(get(f"https://www.googleapis.com/drive/v3/files?q={q}&fields=files(id,name,mimeType)&pageSize=1000&key={DRIVE_KEY}"))
    for f in j.get("files", []):
        if f["id"] in seen or "pdf" not in f.get("mimeType", ""): continue
        name = re.sub(r"\.pdf$", "", f["name"], flags=re.I)
        note = ""
        m = re.search(r"\(([^()]*)\)\s*$", name)
        if m: note = m.group(1); name = name[:m.start()].strip()
        yield {"src": "teamluke", "id": f["id"], "team": team, "title": name, "key": "", "note": note,
               "make": (lambda fid=f["id"]: get(f"https://www.googleapis.com/drive/v3/files/{fid}?alt=media&key={DRIVE_KEY}", raw=True))}

# ───────── 아가파오워십 (아임웹 게시판) ─────────
def src_agapao(state):
    team = "아가파오워십"
    seen = set(state.setdefault("agapao", []))
    found = []
    for page in range(1, 8):
        try:
            p = get(f"https://agapaoworship.com/music/?page={page}")
        except Exception:
            break
        idxs = re.findall(r"bmode=view&(?:amp;)?idx=(\d+)", p)
        new = [i for i in dict.fromkeys(idxs) if i not in found]
        if not new: break
        found += new
    for idx in found:
        if idx in seen: continue
        try:
            p = get(f"https://agapaoworship.com/music/?bmode=view&idx={idx}&t=board")
        except Exception:
            continue
        t = re.search(r"<title>(.*?)</title>", p, re.S)
        title = html.unescape(t.group(1)).strip() if t else ""
        head = re.search(r"\[([^\]]*)\]\s*([^:<|]+)", title)
        if not head or "악보" not in head.group(1):
            state["agapao"].append(idx); continue
        song = head.group(2).strip()
        song = re.split(r"\s*/\s*", song)[0].strip()       # "주 예수 내 산 소망 / Living Hope" → 앞쪽
        imgs = list(dict.fromkeys(re.findall(r'https://cdn\.imweb\.me/upload/[^"\'\s)]+?\.(?:png|jpe?g)', p)))
        imgs = [u for u in imgs if "thumbnail" not in u]
        if not imgs:
            state["agapao"].append(idx); continue
        km = re.search(r"(" + KEY_RE + r")\s*(?:key|Key|키)", text(p)[:4000])
        yield {"src": "agapao", "id": idx, "team": team, "title": song, "key": norm_key(km.group(1)) if km else "", "note": "",
               "make": (lambda urls=imgs: images_to_pdf([get(u, raw=True) for u in urls]))}

SOURCES = {"feast": src_feast, "teamluke": src_teamluke, "agapao": src_agapao}

# ───────── 드롭박스 ─────────
class Dropbox:
    def __init__(self):
        k, s, r = (os.environ.get(x, "") for x in ("DROPBOX_APP_KEY", "DROPBOX_APP_SECRET", "DROPBOX_REFRESH_TOKEN"))
        self.ok = bool(k and s and r)
        if not self.ok: return
        data = urllib.parse.urlencode({"grant_type": "refresh_token", "refresh_token": r, "client_id": k, "client_secret": s}).encode()
        tok = json.loads(urllib.request.urlopen(urllib.request.Request("https://api.dropboxapi.com/oauth2/token", data=data), timeout=30).read())
        self.h = {"Authorization": "Bearer " + tok["access_token"]}
    def api(self, ep, body):
        req = urllib.request.Request("https://api.dropboxapi.com/2/" + ep, data=json.dumps(body).encode() if body is not None else b"null",
                                     headers={**self.h, "Content-Type": "application/json"})
        return json.loads(urllib.request.urlopen(req, timeout=60).read())
    def free(self):
        u = self.api("users/get_space_usage", None)
        alloc = u.get("allocation", {}).get("allocated", 0)
        return alloc - u.get("used", 0)
    def names(self):
        out, j = set(), self.api("files/list_folder", {"path": DBX_PATH, "limit": 2000})
        while True:
            out |= {e["name"] for e in j.get("entries", [])}
            if not j.get("has_more"): break
            j = self.api("files/list_folder/continue", {"cursor": j["cursor"]})
        return out
    def entries(self):
        out, j = [], self.api("files/list_folder", {"path": DBX_PATH, "limit": 2000})
        while True:
            out += [e for e in j.get("entries", []) if e.get(".tag") == "file"]
            if not j.get("has_more"): break
            j = self.api("files/list_folder/continue", {"cursor": j["cursor"]})
        return out
    def download(self, path):
        req = urllib.request.Request("https://content.dropboxapi.com/2/files/download", data=b"",
                                     headers={**self.h, "Dropbox-API-Arg": json.dumps({"path": path}, ensure_ascii=True), "Content-Type": "text/plain"})
        return urllib.request.urlopen(req, timeout=120).read()
    def move(self, src, dst):
        self.api("files/move_v2", {"from_path": src, "to_path": dst, "autorename": True})
    def upload(self, name, data):
        arg = json.dumps({"path": f"{DBX_PATH}/{name}", "mode": "add", "autorename": False}, ensure_ascii=True)
        req = urllib.request.Request("https://content.dropboxapi.com/2/files/upload", data=data,
                                     headers={**self.h, "Dropbox-API-Arg": arg, "Content-Type": "application/octet-stream"})
        urllib.request.urlopen(req, timeout=120).read()

# ───────── 직접 올린 악보 이미지 → PDF ─────────
# 나스(→드롭박스) 악보 폴더에 '(D)곡제목_팀.jpg' 또는 '(D)곡제목_팀-1.jpg, -2.jpg'로 올린 이미지를
# 같은 이름끼리 한 PDF로 묶어 '(D)곡제목_팀.pdf'로 만들고, 원본 이미지는 '악보/원본 이미지' 폴더로 옮긴다.
# 예전부터 있던 이미지는 건드리지 않도록 CONVERT_SINCE(기본 2026-12-09 23:00 KST) 뒤에 올라온 것만.
CONVERT_SINCE = os.environ.get("CONVERT_SINCE", "2026-12-09T14:00:00Z")
def convert_images(dbx):
    imgs = [e for e in dbx.entries() if re.search(r"\.(jpe?g|png)$", e["name"], re.I) and e.get("server_modified", "") >= CONVERT_SINCE]
    if not imgs:
        print("변환할 새 이미지 없음"); return 0
    groups = {}
    for e in imgs:
        base = re.sub(r"\.(jpe?g|png)$", "", e["name"], flags=re.I).strip()
        m = re.match(r"^(.*?)\s*-\s*(\d{1,2})$", base)
        key, page = (m.group(1).strip(), int(m.group(2))) if m else (base, 0)
        groups.setdefault(key, []).append((page, e))
    names = {e["name"].lower() for e in dbx.entries()}
    n = 0
    for base, pages in groups.items():
        pages.sort(key=lambda x: x[0])
        pdf = base + ".pdf"
        if pdf.lower() in names:
            pdf = base + " (이미지 변환).pdf"
        try:
            data = images_to_pdf([dbx.download(e["path_lower"]) for _, e in pages])
            dbx.upload(pdf, data)
            for _, e in pages:
                dbx.move(e["path_display"], f"{DBX_PATH}/원본 이미지/{e['name']}")
            print(f"변환: {', '.join(e['name'] for _, e in pages)} → {pdf} ({len(data)//1024}KB)")
            RECENT.append(pdf)
            n += 1
        except Exception as ex:
            print(f"::warning::{base} 변환 실패: {ex}")
    return n

def main():
    state = json.load(open(STATE, encoding="utf-8")) if os.path.exists(STATE) else {}
    have = existing()
    dbx = Dropbox()
    dbx_names = set()
    free = None
    if dbx.ok:
        free = dbx.free()
        print(f"드롭박스 남은 용량: {free/1024/1024:.0f}MB")
        if free < MIN_FREE:
            print("::warning::드롭박스 남은 용량이 500MB보다 적어서 올리지 않아요."); return 0
        if os.environ.get("CONVERT", "1") == "1":
            convert_images(dbx)
        if os.environ.get("CONVERT_ONLY") == "1":
            write_status(free); return 0
        dbx_names = {n.lower() for n in dbx.names()}
    else:
        miss = [x for x in ("DROPBOX_APP_KEY", "DROPBOX_APP_SECRET", "DROPBOX_REFRESH_TOKEN") if not os.environ.get(x)]
        print("드롭박스 설정 없음 — 올리지 않고 무엇을 올릴지만 보여줘요 (미리 보기). 비어 있는 비밀값: " + ", ".join(miss))
    done, planned = 0, []
    for name, fn in SOURCES.items():
        if ONLY and name not in ONLY: continue
        try:
            for it in fn(state):
                if done >= LIMIT: break
                title = safe(it["title"])
                fname = (f"({it['key']})" if it["key"] else "") + title + (f"_{safe(it['note'])}" if it.get("note") else "") + f"_{it['team']}.pdf"
                if already(have, title, it["key"]) or fname.lower() in dbx_names:
                    state[it["src"]] = sorted(set(state.get(it["src"], [])) | {it["id"]}, key=str)
                    continue
                planned.append(fname)
                if not dbx.ok:
                    continue
                try:
                    data = it["make"]()
                    dbx.upload(fname, data)
                    have.add((norm_title(title), it["key"])); dbx_names.add(fname.lower())
                    print(f"올림: {fname} ({len(data)//1024}KB)")
                    RECENT.append(fname)
                    done += 1
                    time.sleep(1)
                except Exception as e:
                    print(f"::warning::{fname} 실패: {e}")
                    continue
                state[it["src"]] = sorted(set(state.get(it["src"], [])) | {it["id"]}, key=str)
        except Exception as e:
            print(f"::warning::{name} 읽기 실패: {e}")
    print(f"\n올릴 악보 {len(planned)}개" + ("" if dbx.ok else " (미리 보기)") + ":")
    for f in planned: print("  ·", f)
    if dbx.ok:
        json.dump(state, open(STATE, "w", encoding="utf-8"), ensure_ascii=False, indent=1)
        write_status(free)
    return 0

def write_status(free):
    old = json.load(open(STATUS, encoding="utf-8")) if os.path.exists(STATUS) else {}
    recent = (list(reversed(RECENT)) + old.get("recent", []))[:30]
    new = {"checked": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()), "free_mb": round(free / 1024 / 1024) if free is not None else old.get("free_mb"), "recent": recent}
    json.dump(new, open(STATUS, "w", encoding="utf-8"), ensure_ascii=False, indent=1)

if __name__ == "__main__":
    sys.exit(main())
