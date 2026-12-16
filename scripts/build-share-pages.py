# 콘티마다 카톡·문자 공유용 미리보기 페이지와 이미지를 만든다.
#   c/<날짜>/index.html : 미리보기 정보(og:title·description·image) + 바로 그 콘티 화면(/#c-…)으로 이동
#   c/<날짜>/og.png     : 1200×630 미리보기 그림 (초록 바탕, 날짜·제목·곡 목록)
# 실행: FONT_KO=고운돋움.ttf FONT_EN=Montserrat.ttf python3 scripts/build-share-pages.py
import json, os, re, shutil, hashlib, html, datetime
from PIL import Image, ImageDraw, ImageFont

ROOT = os.path.join(os.path.dirname(__file__), "..")
OUT = os.path.join(ROOT, "c")
SITE = "https://worship.bisang.co"
KO = os.environ.get("FONT_KO", "GowunDodum-Regular.ttf")
EN = os.environ.get("FONT_EN", "Montserrat.ttf")
VER = "v5"   # 그림 모양을 바꾸면 올려서 전부 다시 만들기
DATE_PX = int(os.environ.get("DATE_PX", "50"))   # 날짜 글씨 크기

GREEN, CREAM, GOLD, SOFT = (46, 90, 69), (243, 241, 230), (232, 196, 107), (200, 214, 204)

def wday(d):
    return "월화수목금토일"[datetime.date.fromisoformat(d).weekday()]

def fmt(d):
    y, m, dd = d.split("-")
    return f"{int(m)}. {int(dd)} ({wday(d)})"

def wrap(draw, text, font, width, max_lines):
    words, lines, cur = text.split(" "), [], ""
    for w in words:
        t = (cur + " " + w).strip()
        if draw.textlength(t, font=font) <= width: cur = t
        else:
            if cur: lines.append(cur)
            cur = w
    if cur: lines.append(cur)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        while draw.textlength(lines[-1] + "…", font=font) > width and lines[-1]:
            lines[-1] = lines[-1][:-1]
        lines[-1] += "…"
    return lines

def wrap_items(draw, items, font, width, max_lines):
    """곡 이름이 중간에 끊기지 않게 곡 단위로 줄바꿈 ('·'는 줄 끝에 남기지 않음)"""
    lines, cur = [], ""
    for it in items:
        t = it if not cur else cur + "  ·  " + it
        if draw.textlength(t, font=font) <= width: cur = t
        else:
            if cur: lines.append(cur)
            cur = it if draw.textlength(it, font=font) <= width else wrap(draw, it, font, width, 1)[0]
    if cur: lines.append(cur)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
        while draw.textlength(lines[-1] + "  …", font=font) > width and lines[-1]:
            lines[-1] = lines[-1][:-1]
        lines[-1] += "  …"
    return lines

def image(c, path):
    W, H, P = 1200, 630, 80
    im = Image.new("RGB", (W, H), GREEN)
    d = ImageDraw.Draw(im)
    f_date, f_title, f_song = ImageFont.truetype(KO, DATE_PX), ImageFont.truetype(KO, 84), ImageFont.truetype(KO, 46)
    f_brand_ko, f_brand = ImageFont.truetype(KO, 26), ImageFont.truetype(EN, 40)
    try: f_brand.set_variation_by_axes([700])
    except Exception: pass
    y = 80
    title = c.get("theme") or c["service"]
    top = f"{fmt(c['date'])}  {c['service']}" if c.get("theme") else fmt(c["date"])
    d.text((P, y), top, font=f_date, fill=GOLD); y += int(DATE_PX * 1.95)
    # 제목은 한 줄만: 길면 글씨를 조금 줄여 보고(84→68px), 그래도 넘치면 뒤를 잘라 '…' (곡 목록 글씨가 작아지지 않게, 2026-12-16)
    for px in range(84, 67, -2):
        f_title = ImageFont.truetype(KO, px)
        if d.textlength(title, font=f_title) <= W - 2 * P: break
    line = title
    while d.textlength(line, font=f_title) > W - 2 * P:
        line = line.rstrip("…")[:-1].rstrip() + "…"
    d.text((P, y + (84 - px) // 2), line, font=f_title, fill=CREAM, stroke_width=1, stroke_fill=CREAM); y += 104
    y += 14
    songs = [f["title"] for f in c["flow"] if f["type"] == "song"]
    if songs:   # 곡은 한 줄에 하나씩. 남은 높이에 맞춰 글자 크기를 정함 (최대 46px)
        if len(songs) > 6: songs = songs[:5] + [f"외 {len(songs) - 5}곡"]
        step = min(62, (H - 92 - y) / len(songs))
        fs = ImageFont.truetype(KO, max(28, int(step * 0.74)))
        for t in songs:
            line = t if d.textlength("·  " + t, font=fs) <= W - 2 * P - 260 else wrap(d, t, fs, W - 2 * P - 300, 1)[0]
            d.text((P, y), "·  " + line, font=fs, fill=SOFT); y += step
    # 오른쪽 아래 이름표
    bw = d.textlength("doFlow", font=f_brand)
    d.text((W - P - bw, H - 78), "doFlow", font=f_brand, fill=CREAM)
    kw = d.textlength("온교회 찬양팀", font=f_brand_ko)
    d.text((W - P - bw - 18 - kw, H - 68), "온교회 찬양팀", font=f_brand_ko, fill=SOFT)
    im.save(path, optimize=True)

def page(c, key):
    songs = [f for f in c["flow"] if f["type"] == "song"]
    title = f"{fmt(c['date'])} {c['service']}" + (f" · {c['theme']}" if c.get("theme") else "")
    desc = " · ".join(x for x in [f"인도 {c['leader']}" if c.get("leader") else "", f"{len(songs)}곡" if songs else "", c.get("mainText", "")] if x)
    target = f"/#{c['id']}"
    e = html.escape
    return f"""<!doctype html>
<html lang="ko"><head><meta charset="utf-8">
<title>{e(title)} · doFlow</title>
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta property="og:type" content="website">
<meta property="og:site_name" content="온교회 찬양팀 doFlow">
<meta property="og:title" content="{e(title)}">
<meta property="og:description" content="{e(desc)}">
<meta property="og:image" content="{SITE}/c/{key}/og.png?{VER}">
<meta property="og:image:width" content="1200"><meta property="og:image:height" content="630">
<meta property="og:url" content="{SITE}/c/{key}/">
<meta name="twitter:card" content="summary_large_image">
<meta http-equiv="refresh" content="0;url={target}">
<script>location.replace("{target}");</script>
</head><body><a href="{target}">콘티 열기</a></body></html>
"""

def main():
    contis = json.load(open(os.path.join(ROOT, "contis.json"), encoding="utf-8"))
    os.makedirs(OUT, exist_ok=True)
    keep = set()
    for c in contis:
        key = re.sub(r"^c-", "", c["id"])
        if not re.fullmatch(r"[\w-]+", key): continue
        keep.add(key)
        folder = os.path.join(OUT, key); os.makedirs(folder, exist_ok=True)
        sig = hashlib.sha1(json.dumps([VER, c["date"], c["service"], c.get("theme"), c.get("leader"), c.get("mainText"),
                                       [f["title"] for f in c["flow"] if f["type"] == "song"]], ensure_ascii=False).encode()).hexdigest()
        sigf = os.path.join(folder, ".sig")
        if os.path.exists(sigf) and open(sigf).read() == sig and os.path.exists(os.path.join(folder, "og.png")):
            continue
        image(c, os.path.join(folder, "og.png"))
        open(os.path.join(folder, "index.html"), "w", encoding="utf-8").write(page(c, key))
        open(sigf, "w").write(sig)
        print("✓", key)
    for name in os.listdir(OUT):
        if name not in keep and os.path.isdir(os.path.join(OUT, name)):
            shutil.rmtree(os.path.join(OUT, name)); print("- 지움", name)

main()
