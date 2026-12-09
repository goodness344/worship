# 임시: 잔치공동체 글 구조 살펴보기 (악보 이미지와 key 짝 맞추는 법 확인용)
import re, urllib.request, html
UA={"User-Agent":"Mozilla/5.0 doflow-sheets"}
def get(u): return urllib.request.urlopen(urllib.request.Request(u,headers=UA),timeout=30).read().decode("utf-8","replace")
rss=get("https://feastcommunity.tistory.com/rss")
items=re.findall(r"<item>(.*?)</item>",rss,re.S)
print("items",len(items))
for it in items[:2]:
    t=html.unescape(re.search(r"<title>(.*?)</title>",it,re.S).group(1)); l=re.search(r"<link>(.*?)</link>",it).group(1)
    print("==",t,l)
    p=get(l)
    body=p[p.find('tt_article_useless_p_margin'):] if 'tt_article_useless_p_margin' in p else p
    for m in re.finditer(r'<img[^>]+>',body):
        tag=m.group(0); src=re.search(r'(?:data-url|src)="([^"]+)"',tag)
        before=re.sub(r"<[^>]+>"," ",body[max(0,m.start()-300):m.start()]); before=re.sub(r"\s+"," ",before)[-80:]
        print("IMG",(src.group(1) if src else "")[:110],"| alt=",(re.search(r'alt="([^"]*)"',tag) or [None,""])[1][:40],"| before:",before)
    # 첨부 파일
    for a in re.findall(r'href="([^"]+)"[^>]*>([^<]*\.(?:pdf|png|jpg))<',body,re.I)[:10]: print("ATT",a)
print("total rss items titles:")
for it in items: print(" -",html.unescape(re.search(r"<title>(.*?)</title>",it,re.S).group(1)))
