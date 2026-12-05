"""Static integrity, privacy and credential checks for the public quiz pages."""
import base64
import hashlib
import re
import subprocess
from html.parser import HTMLParser
from pathlib import Path

PAGES = ("index.html", "openness-quiz.html", "minuchin-quiz.html")
QR_SHA = "Vyv4Qv0Z1QxbPFCzVv1aj6Rr/JyA0pm45/CTnEf9FY0="
class Document(HTMLParser):
    def __init__(self, source):
        super().__init__(convert_charrefs=True)
        self.tags = []
        self.feed(source)
    def handle_starttag(self, tag, attrs):
        self.tags.append((tag, dict(attrs)))

for name in PAGES:
    source = Path(name).read_text(encoding="utf-8")
    doc = Document(source)
    meta = [a for t,a in doc.tags if t == "meta"]
    html = next(a for t,a in doc.tags if t == "html")
    assert html.get("lang") == "he" and html.get("dir") == "rtl", name
    csp = next(a["content"] for a in meta if a.get("http-equiv","").lower() == "content-security-policy")
    directives = {x.split()[0]: x.split()[1:] for x in csp.split(";") if x.strip()}
    for key in ("default-src","connect-src","object-src","base-uri","form-action","frame-src","worker-src","script-src-attr"):
        assert directives.get(key) == ["'none'"], (name,key)
    scripts = re.findall(r"<script>(.*?)</script>", source, re.S)
    hashes = ["'sha256-"+base64.b64encode(hashlib.sha256(s.encode()).digest()).decode()+"'" for s in scripts]
    assert sorted(directives["script-src"]) == sorted(hashes or ["'none'"]), name+" CSP hash mismatch"
    assert len([1 for t,a in doc.tags if t == "script"]) == len(scripts), name
    assert any(a.get("name") == "robots" and "noindex" in a.get("content","") for a in meta), name
    assert any(a.get("name") == "referrer" and a.get("content") == "no-referrer" for a in meta), name
    ids = [a["id"] for t,a in doc.tags if "id" in a]
    assert len(ids) == len(set(ids)), name+" duplicate IDs"
    assert all(x in ids for x in ("main-content","privacy-notice","accessibility-notice")), name
    for tag, attrs in doc.tags:
        assert not any(k.startswith("on") for k in attrs), (name,tag,"inline handler")
        assert not any(str(attrs.get(k,"")).lower().startswith(("javascript:","http:","mailto:")) for k in ("href","src","action")), (name,tag,"unsafe or disallowed URL")
        if tag == "script":
            assert not attrs.get("src"), name
        if tag == "img":
            assert "alt" in attrs, name
    if name != "index.html":
        assert hashes[0] == "'sha256-"+QR_SHA+"'", name+" vendored QR library changed; verify provenance"
        assert "MIT License" in source and "Kazuhiko Arase" in source, name
        app = "\n".join(scripts[1:])
        assert not re.search(r"\b(fetch\s*\(|XMLHttpRequest|sendBeacon\s*\(|WebSocket\s*\(|localStorage|sessionStorage|indexedDB|document\.cookie|\.innerHTML\s*=)", app), name+" unexpected data or HTML API"
        assert "https://neti-ho.github.io/yo-quizzes/"+name in app, name+" canonical share URL missing"
        assert all(x in ids for x in ("progress","q","opts","next","quiz-unavailable","copy-status")), name
        assert "location.href" not in app, name
    print(name+": static checks passed")

# Scan reachable history for high-confidence credential formats; never print a credential.
patterns = [
    rb"-----BEGIN (?:RSA |EC |OPENSSH |DSA )?PRIVATE KEY-----",
    rb"\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{36,255}\b",
    rb"\bgithub_pat_[A-Za-z0-9_]{60,255}\b",
    rb"\b(?:AKIA|ASIA)[A-Z0-9]{16}\b",
    rb"\bsk-(?:proj-|svcacct-)[A-Za-z0-9_-]{35,255}\b",
]
seen = set()
for entry in subprocess.check_output(["git","rev-list","--objects","--all"], text=True).splitlines():
    oid, _, path = entry.partition(" ")
    if not path or oid in seen or Path(path).suffix.lower() in (".png",".webp",".jpg",".jpeg",".gif",".woff",".woff2",".ico",".pdf",".zip"):
        continue
    seen.add(oid)
    if subprocess.check_output(["git","cat-file","-t",oid],text=True).strip() != "blob":
        continue
    data = subprocess.check_output(["git","cat-file","blob",oid])
    assert not any(re.search(p,data) for p in patterns), "Possible credential in git object "+oid+" ("+path+"); inspect privately and rotate if confirmed"
print("Reachable history: no matches for the selected credential patterns.")
