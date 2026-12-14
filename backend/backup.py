"""Save the whole database to one file, or load such a file into an empty database.

    python backup.py save backups/today.bak
    python backup.py load backups/today.bak

With HIRING_SECRET_KEY set the file is encrypted. It holds candidate data either way: never commit it.
"""
import base64
import json
import sys
from pathlib import Path

from sqlalchemy import LargeBinary, func, insert, select

from app.db import Base, engine
from app.vault import MARK, seal, unseal


def save(path: str) -> int:
    tables, total = {}, 0
    with engine.connect() as conn:
        for table in Base.metadata.sorted_tables:
            blobs = [c.name for c in table.columns if isinstance(c.type, LargeBinary)]
            rows = [dict(r) for r in conn.execute(select(table)).mappings()]
            for row in rows:
                for name in blobs:
                    row[name] = base64.b64encode(row[name]).decode()
            tables[table.name] = rows
            total += len(rows)
    out = Path(path)
    out.parent.mkdir(parents=True, exist_ok=True)
    out.write_text(seal(json.dumps(tables)), encoding="utf-8")
    return total


def load(path: str) -> int:
    text = Path(path).read_text(encoding="utf-8")
    if text.startswith(MARK):
        text = unseal(text)
        if not text:
            raise SystemExit("This file is encrypted: set the HIRING_SECRET_KEY it was saved with.")
    tables, total = json.loads(text), 0
    with engine.begin() as conn:  # all or nothing
        for table in Base.metadata.sorted_tables:
            if conn.scalar(select(func.count()).select_from(table)):
                raise SystemExit(f"The table {table.name} is not empty. Load into a new database only.")
        for table in Base.metadata.sorted_tables:
            rows = tables.get(table.name, [])
            for name in [c.name for c in table.columns if isinstance(c.type, LargeBinary)]:
                for row in rows:
                    row[name] = base64.b64decode(row[name])
            if rows:
                conn.execute(insert(table), rows)
                total += len(rows)
    return total


if __name__ == "__main__":
    if len(sys.argv) != 3 or sys.argv[1] not in ("save", "load"):
        sys.exit(__doc__)
    count = (save if sys.argv[1] == "save" else load)(sys.argv[2])
    print(f"{'Saved' if sys.argv[1] == 'save' else 'Loaded'} {count} rows.")
