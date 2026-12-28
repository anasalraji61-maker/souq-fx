"""S5 — full user journey against the API (runs in CI with the rest of the backend tests).

register → login → custom watchlist → price alert → delete account → the old token is rejected,
login no longer works, and the personal rows are gone / anonymised. This is the sequence a real
user walks through in the app; it complements the per-route tests by asserting the whole chain on
one account.
"""
from __future__ import annotations

import sqlite3

import pytest
from fastapi.testclient import TestClient

import db
import main
from core import db_conn


@pytest.fixture()
def client(tmp_path, monkeypatch):
    path = tmp_path / "journey.db"
    monkeypatch.setattr(db_conn, "DB_PATH", path)
    monkeypatch.setattr(db, "DB_PATH", path)
    monkeypatch.setattr(db, "_PBKDF2_ITERATIONS", 1_000)
    db.init_db()
    c = TestClient(main.app, raise_server_exceptions=False)
    return c, path


def _auth(token: str) -> dict[str, str]:
    return {"Authorization": "Bearer " + token}


def test_full_user_journey_register_login_watchlist_alert_delete(client):
    c, path = client
    user = {"username": "journey_u", "email": "journey_u@x.co", "password": "pass1234"}
    original_username, original_email, password = user["username"], user["email"], user["password"]

    # 1) register — the returned token works right away
    r = c.post("/api/auth/register", json=user)
    assert r.status_code == 200, r.text
    token = r.json()["token"]
    assert token
    r = c.get("/api/auth/me", headers=_auth(token))
    assert r.status_code == 200, r.text
    assert r.json()["username"] == original_username

    # 2) login — a fresh session token works too
    r = c.post("/api/auth/login", json={"username": original_username, "password": password})
    assert r.status_code == 200, r.text
    login_token = r.json()["token"]
    assert login_token and login_token != token
    h = _auth(login_token)
    r = c.get("/api/auth/me", headers=h)
    assert r.status_code == 200 and r.json()["username"] == original_username

    # 3) custom watchlist — add one symbol, it is listed
    r = c.post("/api/watchlist/custom", json={"symbol": "USDJPY"}, headers=h)
    assert r.status_code == 200, r.text
    assert "USDJPY" in r.json()["symbols"]
    r = c.get("/api/watchlist/custom", headers=h)
    assert r.status_code == 200
    assert "USDJPY" in r.json()["symbols"]

    # 4) price alert — create one, it is listed with its note
    alert = {"symbol": "EURUSD", "condition": "above", "price": 1.2345, "note": "journey alert"}
    r = c.post("/api/alerts", json=alert, headers=h)
    assert r.status_code == 200, r.text
    assert r.json().get("ok") is True
    alert_id = r.json()["alert"]["id"]
    r = c.get("/api/alerts", headers=h)
    assert r.status_code == 200
    alerts = r.json()["alerts"]
    assert any(a["id"] == alert_id and a["symbol"] == "EURUSD" and a["note"] == "journey alert" for a in alerts)

    # DB rows exist before deletion (account, two sessions, one alert, one watchlist row)
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    try:
        row = con.execute("SELECT id FROM users WHERE username=?", (original_username,)).fetchone()
        assert row is not None
        uid = int(row["id"])
        assert con.execute("SELECT COUNT(*) FROM sessions WHERE user_id=?", (uid,)).fetchone()[0] >= 2
        assert con.execute("SELECT COUNT(*) FROM alerts WHERE user_id=?", (uid,)).fetchone()[0] == 1
        assert con.execute("SELECT COUNT(*) FROM watchlist WHERE user_id=?", (uid,)).fetchone()[0] == 1
    finally:
        con.close()

    # 5) delete the account from inside the app (App Store 5.1.1(v) route)
    r = c.delete("/api/auth/account", headers=h)
    assert r.status_code == 200, r.text
    assert r.json() == {"ok": True}

    # 6) the old tokens are rejected; the account can no longer sign in
    for old in (token, login_token):
        r = c.get("/api/auth/me", headers=_auth(old))
        assert r.status_code == 401, "old token must be rejected after account deletion"
    # authenticated routes refuse a deleted account's bearer token outright (401, not a guest view)
    r = c.get("/api/alerts", headers=h)
    assert r.status_code == 401, "deleted account's token must be rejected on /api/alerts"
    r = c.get("/api/watchlist/custom", headers=h)
    assert r.status_code == 401, "deleted account's token must be rejected on /api/watchlist/custom"
    r = c.post("/api/auth/login", json={"username": original_username, "password": password})
    assert r.status_code == 401, "deleted account must not log in by username"
    r = c.post("/api/auth/login", json={"email": original_email, "password": password})
    assert r.status_code == 401, "deleted account must not log in by email"

    # 7) personal data is gone from the database: rows deleted, users row anonymised (kept only as a
    #    non-loginable placeholder for referral/commission integrity — documented in db.delete_user_account)
    con = sqlite3.connect(path)
    con.row_factory = sqlite3.Row
    try:
        row = con.execute("SELECT username, email, password_hash FROM users WHERE id=?", (uid,)).fetchone()
        assert row is not None
        assert row["username"].startswith("deleted_user_"), "username must be anonymised"
        assert original_username not in (row["username"] or "")
        assert row["email"] is None, "email must be erased"
        assert original_username not in (row["password_hash"] or "")
        assert con.execute("SELECT COUNT(*) FROM users WHERE username=?", (original_username,)).fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM users WHERE email=?", (original_email,)).fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM sessions WHERE user_id=?", (uid,)).fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM alerts WHERE user_id=?", (uid,)).fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM alerts WHERE note=?", ("journey alert",)).fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM watchlist WHERE user_id=?", (uid,)).fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM watchlist WHERE symbol=? AND user_id=?", ("USDJPY", uid)).fetchone()[0] == 0
    finally:
        con.close()


def test_account_deletion_does_not_touch_other_users(client):
    """Two accounts: deleting one must not reject/erase the other (scoping check)."""
    c, path = client
    a = {"username": "journey_a", "email": "journey_a@x.co", "password": "pass1234"}
    b = {"username": "journey_b", "email": "journey_b@x.co", "password": "pass1234"}
    ra = c.post("/api/auth/register", json=a)
    rb = c.post("/api/auth/register", json=b)
    assert ra.status_code == 200 and rb.status_code == 200
    ta, tb = ra.json()["token"], rb.json()["token"]
    for token, note in ((ta, "alert-a"), (tb, "alert-b")):
        r = c.post("/api/alerts", json={"symbol": "EURUSD", "condition": "above", "price": 1.1, "note": note}, headers=_auth(token))
        assert r.status_code == 200, r.text
        r = c.post("/api/watchlist/custom", json={"symbol": "GBPUSD"}, headers=_auth(token))
        assert r.status_code == 200, r.text

    r = c.delete("/api/auth/account", headers=_auth(ta))
    assert r.status_code == 200

    # A is gone; B's token, alert and watchlist are intact
    assert c.get("/api/auth/me", headers=_auth(ta)).status_code == 401
    r = c.get("/api/auth/me", headers=_auth(tb))
    assert r.status_code == 200 and r.json()["username"] == "journey_b"
    r = c.get("/api/alerts", headers=_auth(tb))
    assert any(x["note"] == "alert-b" for x in r.json()["alerts"])
    assert all(x["note"] != "alert-a" for x in r.json()["alerts"])
    r = c.get("/api/watchlist/custom", headers=_auth(tb))
    assert "GBPUSD" in r.json()["symbols"]

    con = sqlite3.connect(path)
    try:
        assert con.execute("SELECT COUNT(*) FROM alerts WHERE note='alert-b'").fetchone()[0] == 1
        assert con.execute("SELECT COUNT(*) FROM alerts WHERE note='alert-a'").fetchone()[0] == 0
        assert con.execute("SELECT COUNT(*) FROM watchlist WHERE symbol='GBPUSD'").fetchone()[0] == 1
        assert con.execute("SELECT COUNT(*) FROM users WHERE username='journey_b'").fetchone()[0] == 1
    finally:
        con.close()
