# 임시: 드롭박스 최상위와 /Dropbox 폴더 안 살펴보기 (이름만)
import os, json, urllib.request, urllib.parse
k,s,r=(os.environ[x] for x in ("DROPBOX_APP_KEY","DROPBOX_APP_SECRET","DROPBOX_REFRESH_TOKEN"))
tok=json.loads(urllib.request.urlopen(urllib.request.Request("https://api.dropboxapi.com/oauth2/token",data=urllib.parse.urlencode({"grant_type":"refresh_token","refresh_token":r,"client_id":k,"client_secret":s}).encode())).read())["access_token"]
def ls(p):
    try:
        req=urllib.request.Request("https://api.dropboxapi.com/2/files/list_folder",data=json.dumps({"path":p,"limit":200}).encode(),headers={"Authorization":"Bearer "+tok,"Content-Type":"application/json"})
        j=json.loads(urllib.request.urlopen(req).read()); return [("📁 " if e[".tag"]=="folder" else "   ")+e["name"] for e in j["entries"]]
    except Exception as e: return ["(없음) "+str(e)[:80]]
for p in ("", "/Dropbox", "/Dropbox/GOD IS LOVE", "/GOD IS LOVE"):
    print("==", p or "/"); [print("  ",x) for x in ls(p)[:40]]
req=urllib.request.Request("https://api.dropboxapi.com/2/files/search_v2",data=json.dumps({"query":"나의 모든 예배는","options":{"max_results":20}}).encode(),headers={"Authorization":"Bearer "+tok,"Content-Type":"application/json"})
for m in json.loads(urllib.request.urlopen(req).read())["matches"]: print("FOUND", m["metadata"]["metadata"]["path_display"])
