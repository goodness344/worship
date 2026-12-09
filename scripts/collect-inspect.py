import re, urllib.request, html
UA={"User-Agent":"Mozilla/5.0 doflow-sheets"}
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=30).read().decode("utf-8","replace")
def txt(s): s=re.sub(r"<(script|style)[^>]*>.*?</\1>"," ",s,flags=re.S); s=re.sub(r"<[^>]+>"," ",s); return re.sub(r"\s+"," ",html.unescape(s)).strip()
for n in (48,40,30,12):
    try: p=get(f"https://feastcommunity.tistory.com/{n}")
    except Exception as e: print(n,"ERR",e); continue
    t=re.search(r"<title>(.*?)</title>",p,re.S); print("=====",n,html.unescape(t.group(1)) if t else "")
    a=p.find('<div class="tt_article_useless_p_margin'); b=p.find('<div class="another_category') 
    body=p[a:b if b>a else a+200000]
    parts=re.split(r'<img[^>]+>',body)
    print("imgs",len(parts)-1)
    for i,seg in enumerate(parts): print(f" [{i}]",txt(seg)[:160])
    print(" files:",re.findall(r'href="(https?://[^"]+)"[^>]*>\s*([^<]{0,60}\.(?:pdf|png|jpe?g))',body,re.I)[:6])
