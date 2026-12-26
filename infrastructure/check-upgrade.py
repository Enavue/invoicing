"""Verify the synthetic data file after installer actions, without creating a missing DB."""
import sqlite3
import sys
from pathlib import Path

path = Path(sys.argv[1]).resolve(strict=True)
with sqlite3.connect(path.as_uri() + "?mode=ro", uri=True) as db:
    if db.execute("PRAGMA integrity_check").fetchone() != ("ok",):
        raise SystemExit("Damaged workspace")
    if db.execute("PRAGMA foreign_key_check").fetchone():
        raise SystemExit("Broken relationships")
    row = db.execute("SELECT count(*),sum(total) FROM document WHERE status='Issued'").fetchone()
    if row != (10, 22480000):
        raise SystemExit(f"Unexpected invoice fixture {row}")
    if db.execute("SELECT count(*) FROM payment").fetchone() != (9,):
        raise SystemExit("Unexpected receipts")
print("Verified ten issued invoices and nine receipts")
