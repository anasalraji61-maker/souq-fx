"""S4 — restore a gzip backup into a NEW database path, verify SQLite integrity + account + alert.

The backup is taken from a live database that contains a registered account and a price alert.
``ops.restore_backup`` decompresses to a temp file, runs ``PRAGMA integrity_check``, then atomically
moves the copy to the destination. The restored copy must be *usable*: pointing the app at it lets
the same password log in and lists the same alert. Failures must never touch an existing target.
"""
from __future__ import annotations

import gzip
import hashlib
import os
import sqlite3
import subprocess
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

import db
import main
import ops
from core import db_conn

BACKEND_DIR = Path(__file__).resolve().parent.parent
CLI = BACKEND_DIR / "restore_backup.py"


@pytest.fixture()
def env(tmp_path, monkeypatch):
    live = tmp_path / "live.db"
    monkeypatch.setattr(db_conn, "DB_PATH", live)
    monkeypatch.setattr(db, "DB_PATH", live)
    monkeypatch.setattr(db, "_PBKDF2_ITERATIONS", 1_000)
    bk = tmp_path / "bk"
    monkeypatch.setenv("MATRIX_BACKUP_DIR", str(bk))
    db.init_db()
    return {"tmp": tmp_path, "live": live, "bk": bk}


def _seed_account_and_alert(client):
    r = client.post(
        "/api/auth/register",
        json={"username": "restore_u", "email": "restore_u@x.co", "password": "pass1234"},
    )
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    r = client.post(
        "/api/alerts",
        json={"symbol": "EURUSD", "condition": "above", "price": 1.2345, "note": "restore-me"},
        headers={"Authorization": f"Bearer {token}"},
    )
    assert r.status_code == 200, r.text
    return token


def _point_db_at(monkeypatch, path: Path):
    monkeypatch.setattr(db_conn, "DB_PATH", path)
    monkeypatch.setattr(db, "DB_PATH", path)


def test_backup_with_account_and_alert_restores_to_new_path(env, monkeypatch):
    client = TestClient(main.app, raise_server_exceptions=False)
    old_token = _seed_account_and_alert(client)

    info = ops.backup_now()
    name = info["name"]
    src = env["bk"] / name
    src_hash = hashlib.sha256(src.read_bytes()).hexdigest()

    dest = env["tmp"] / "restored" / "restored.db"
    res = ops.restore_backup(name, dest)  # by backup name, new path, no overwrite

    assert res["integrity"] == "ok"
    assert res["users"] == 1 and res["alerts"] == 1
    assert res["path"] == str(dest) and res["bytes"] == dest.stat().st_size
    assert dest.is_file()
    assert hashlib.sha256(src.read_bytes()).hexdigest() == src_hash  # the .gz backup is untouched

    # raw SQLite checks on the restored file
    c = sqlite3.connect(dest)
    try:
        assert c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert c.execute("SELECT username FROM users").fetchone()[0] == "restore_u"
        assert c.execute("SELECT symbol, condition, price, note FROM alerts").fetchone() == (
            "EURUSD",
            "above",
            1.2345,
            "restore-me",
        )
    finally:
        c.close()

    # the restored copy is a WORKING database: the app pointed at it logs in and lists the alert
    _point_db_at(monkeypatch, dest)
    client2 = TestClient(main.app, raise_server_exceptions=False)
    r = client2.get("/api/auth/me", headers={"Authorization": f"Bearer {old_token}"})
    assert r.status_code == 200, r.text
    assert r.json()["username"] == "restore_u"
    r = client2.post("/api/auth/login", json={"username": "restore_u", "password": "pass1234"})
    assert r.status_code == 200, r.text
    token2 = r.json()["token"]
    r = client2.get("/api/alerts", headers={"Authorization": f"Bearer {token2}"})
    assert r.status_code == 200, r.text
    alerts = r.json()["alerts"]
    assert any(a["symbol"] == "EURUSD" and a["note"] == "restore-me" for a in alerts)


def test_restore_refuses_existing_dest_without_overwrite(env):
    client = TestClient(main.app, raise_server_exceptions=False)
    _seed_account_and_alert(client)
    name = ops.backup_now()["name"]

    dest = env["tmp"] / "existing.db"
    dest.write_bytes(b"do-not-touch")
    with pytest.raises(FileExistsError):
        ops.restore_backup(name, dest)
    assert dest.read_bytes() == b"do-not-touch"  # existing target untouched
    assert not (env["tmp"] / "existing.db.restore-part").exists()


def test_restore_overwrite_replaces_db_and_clears_stale_wal(env):
    client = TestClient(main.app, raise_server_exceptions=False)
    _seed_account_and_alert(client)
    name = ops.backup_now()["name"]

    dest = env["tmp"] / "live-again.db"
    dest.write_bytes(b"old database bytes")
    dest.with_name("live-again.db-wal").write_bytes(b"stale wal from the old database")
    dest.with_name("live-again.db-shm").write_bytes(b"stale shm")

    res = ops.restore_backup(name, dest, overwrite=True)
    assert res["integrity"] == "ok" and res["users"] == 1 and res["alerts"] == 1
    assert not dest.with_name("live-again.db-wal").exists()
    assert not dest.with_name("live-again.db-shm").exists()
    c = sqlite3.connect(dest)
    try:
        assert c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert c.execute("SELECT username FROM users").fetchone()[0] == "restore_u"
    finally:
        c.close()


def test_restore_corrupt_or_missing_backup_leaves_dest_untouched(env):
    dest = env["tmp"] / "never-created.db"

    # not a SQLite database inside a valid gzip
    bad = env["tmp"] / "matrix-20260101-000000.db.gz"
    with gzip.open(bad, "wb") as fh:
        fh.write(b"this is not a sqlite database at all" * 10)
    with pytest.raises(Exception):
        ops.restore_backup(str(bad), dest)
    assert not dest.exists()
    assert not (env["tmp"] / "never-created.db.restore-part").exists()

    # a plain text file that is not gzip at all
    notgz = env["tmp"] / "not-gzip.db.gz"
    notgz.write_bytes(b"plain bytes")
    with pytest.raises(Exception):
        ops.restore_backup(str(notgz), dest)
    assert not dest.exists()
    assert not (env["tmp"] / "never-created.db.restore-part").exists()

    # missing source
    with pytest.raises(FileNotFoundError):
        ops.restore_backup("matrix-19990101-000000.db.gz", dest)
    assert not dest.exists()

    # path traversal via a backup NAME is rejected (looked up only inside the backup dir)
    with pytest.raises(FileNotFoundError):
        ops.restore_backup("../live.db.gz", dest)


def test_restore_cli_exits_0_and_reports_integrity(env, tmp_path):
    client = TestClient(main.app, raise_server_exceptions=False)
    _seed_account_and_alert(client)
    name = ops.backup_now()["name"]

    dest = tmp_path / "cli-restored" / "matrix.db"
    env2 = dict(os.environ)
    env2["MATRIX_DB_PATH"] = str(env["live"])
    env2["MATRIX_BACKUP_DIR"] = str(env["bk"])
    proc = subprocess.run(
        [sys.executable, str(CLI), "--backup", name, "--dest", str(dest)],
        cwd=str(BACKEND_DIR),
        env=env2,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert proc.returncode == 0, proc.stderr
    assert '"integrity": "ok"' in proc.stdout
    assert '"users": 1' in proc.stdout and '"alerts": 1' in proc.stdout
    assert dest.is_file()
    c = sqlite3.connect(dest)
    try:
        assert c.execute("PRAGMA integrity_check").fetchone()[0] == "ok"
        assert c.execute("SELECT username FROM users").fetchone()[0] == "restore_u"
    finally:
        c.close()

    # overwriting an existing dest without --overwrite must fail clearly (non-zero, dest untouched)
    before = dest.read_bytes()
    proc2 = subprocess.run(
        [sys.executable, str(CLI), "--backup", name, "--dest", str(dest)],
        cwd=str(BACKEND_DIR),
        env=env2,
        capture_output=True,
        text=True,
        timeout=60,
    )
    assert proc2.returncode == 1
    assert "FAILED" in proc2.stderr
    assert dest.read_bytes() == before
