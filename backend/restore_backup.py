#!/usr/bin/env python3
"""MATRIX — استعادة نسخة احتياطية (.db.gz) إلى ملف قاعدة بعد التحقق من سلامتها (S4).

الاستخدام (من مجلد backend/ أو داخل الحاوية):
    python restore_backup.py --backup matrix-YYYYMMDD-HHMMSS.db.gz --dest /data/matrix.db --overwrite
    python restore_backup.py --backup /data/backups/<name>.db.gz --dest /data/check.db   # مسار جديد أولًا للتأكد

⚠️ أوقف التطبيق قبل الاستبدال فوق قاعدة حيّة:
    docker compose stop app
    docker compose run --rm --no-deps app python restore_backup.py --backup /data/backups/<name>.db.gz --dest /data/matrix.db --overwrite
    docker compose start app
لا تستبدل قاعدة والخادم يعمل. النسخة .gz تُقرأ فقط ولا تُعدَّل.
"""
from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

import ops  # noqa: E402


def main() -> int:
    ap = argparse.ArgumentParser(
        description="MATRIX backup restore — decompress, PRAGMA integrity_check, then atomic swap (S4)"
    )
    ap.add_argument("--backup", required=True, help="backup name in the backup dir (matrix-YYYYMMDD-HHMMSS.db.gz) or a path to a .db.gz file")
    ap.add_argument("--dest", required=True, help="target database file (new path, or an existing path together with --overwrite)")
    ap.add_argument("--overwrite", action="store_true", help="replace an existing dest (STOP the app first!)")
    args = ap.parse_args()
    try:
        info = ops.restore_backup(args.backup, args.dest, overwrite=args.overwrite)
    except Exception as exc:  # noqa: BLE001 - operator script: print a clear reason, exit 1
        print("[restore] FAILED: %s: %s" % (type(exc).__name__, exc), file=sys.stderr)
        return 1
    print(json.dumps({"ok": True, "restored": info}, ensure_ascii=False, indent=2))
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
