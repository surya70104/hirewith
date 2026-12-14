"""Turn the live app's encrypted backup into data/db.json and resume files, ready for import_json.py.

    git clone <the private data repo> live-backup
    set HIRING_BACKUP_KEY in the environment (the same value the live app has)
    python from_backup.py live-backup live-data
    python import_json.py live-data/db.json

The output is real candidate data: keep it out of git and delete it once imported.
"""
import base64
import hashlib
import json
import os
import sys
from pathlib import Path

from cryptography.exceptions import InvalidTag
from cryptography.hazmat.primitives.ciphers.aead import AESGCM


def decrypt(blob: bytes, password: str) -> bytes:
    """server.js writes iv (12) + tag (16) + data, with a key from scrypt."""
    key = hashlib.scrypt(password.encode(), salt=b"whhoohh-hiring-backup", n=2**14, r=8, p=1, dklen=32)
    return AESGCM(key).decrypt(blob[:12], blob[28:] + blob[12:28], None)


def main(source: str, target: str, password: str) -> tuple[int, int]:
    src, out = Path(source), Path(target)
    text = decrypt((src / "db.enc").read_bytes(), password).decode("utf-8")
    people = json.loads(text).get("candidates", [])
    (out / "resumes").mkdir(parents=True, exist_ok=True)
    (out / "db.json").write_text(text, encoding="utf-8")
    found = 0
    for file in sorted((src / "resumes").glob("*.enc")):
        if not file.stem.replace("_", "").isalnum():
            continue
        (out / "resumes" / file.stem).write_bytes(base64.b64decode(decrypt(file.read_bytes(), password)))
        found += 1
    return len(people), found


if __name__ == "__main__":
    key = os.environ.get("HIRING_BACKUP_KEY", "")
    if len(sys.argv) != 3 or not key:
        sys.exit(__doc__)
    try:
        candidates, resumes = main(sys.argv[1], sys.argv[2], key)
    except InvalidTag:
        sys.exit("HIRING_BACKUP_KEY does not match this backup.")
    print(f"Wrote {sys.argv[2]}: {candidates} candidates, {resumes} resume files.")
