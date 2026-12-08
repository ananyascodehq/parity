"""Add a content hash to every js/css link before publishing, so a browser can never mix old and new files.

Usage: python tools/stamp.py [site folder]. Edits the files in place: run it on the copy being published, not in the repo."""
import hashlib, re, sys
from pathlib import Path

site = Path(sys.argv[1] if len(sys.argv) > 1 else "site")
code = sorted([*site.glob("js/*.js"), *site.glob("css/*.css")])
v = hashlib.sha256(b"".join(f.read_bytes() for f in code)).hexdigest()[:10]

def stamp(path, pattern):
    text, n = re.subn(pattern, rf"\g<1>?v={v}\g<2>", path.read_bytes().decode("utf-8"))
    path.write_bytes(text.encode("utf-8"))
    return n

links = stamp(site / "index.html", r'((?:href|src)="(?:css|js)/[\w.-]+\.(?:css|js))(")')
imports = sum(stamp(f, r"(from '\./[\w.-]+\.js)(')") for f in site.glob("js/*.js"))
if not links or not imports:
    sys.exit("stamp: found nothing to stamp, the links must have changed shape")
print(f"stamped {links} links and {imports} imports with {v}")
