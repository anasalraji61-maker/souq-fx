"""F3 (Claude review) — closing the L2 quota bypass with extra daily layers.

The per-owner cap alone (account / X-Install-Id / IP) can be reset by sending a fresh
X-Install-Id or registering a new account. Three layers now guard /api/ai/ask,
/api/academy/interrupt and /api/academy/tts:
  1. owner  — existing counter (plan limit / HARD_CAP / env),
  2. IP     — one daily ceiling per real client IP, independent of the header/account,
  3. global — one server-wide daily total per route (env-tunable).
Rotating X-Install-Id must reach 429 at the IP layer; a third owner on another IP reaches the global
layer; cached TTS audio stays free and is not counted in any layer.
"""
from __future__ import annotations

import hashlib
import uuid

import pytest
from fastapi.testclient import TestClient

import academy_progress
import db
import main
import plans
from academy_data import ACADEMY_SCHOOLS


@pytest.fixture()
def client(tmp_path, monkeypatch):
    from core import db_conn

    path = tmp_path / "test_f3_quota.db"
    assert "souq-fx" not in str(path), f"Test DB must be outside repo: {path}"
    monkeypatch.setattr(db_conn, "DB_PATH", path)
    monkeypatch.setattr(db, "DB_PATH", path)
    monkeypatch.setattr(db, "_PBKDF2_ITERATIONS", 1_000)
    db.init_db()
    return TestClient(main.app, raise_server_exceptions=False)


def _install() -> tuple[str, dict[str, str]]:
    ident = "inst-" + uuid.uuid4().hex
    return ident, {"X-Install-Id": ident}


def _fake_local_tts(monkeypatch, cache_dir, written):
    monkeypatch.setattr(main.tts, "configured", lambda: False)
    monkeypatch.setattr(main.local_tts, "available", lambda lang: True)
    monkeypatch.setattr(main.tts, "CACHE_DIR", cache_dir)

    def fake_synth(text: str, target_dir):
        clean = text.strip()
        lang = main.local_tts.language_of(clean)
        digest = hashlib.sha256(f"piper|{main.local_tts.VOICES[lang]}|{clean}".encode("utf-8")).hexdigest()[:32]
        out = target_dir / f"{digest}.mp3"
        out.write_bytes(b"ID3-fake-audio")
        written.append(out)
        return out

    monkeypatch.setattr(main.local_tts, "synthesize", fake_synth)


def _interrupt_body() -> dict:
    school = ACADEMY_SCHOOLS[0]
    lecture_id = academy_progress.course_lecture_ids(school["id"])[0]
    return {"school_id": school["id"], "lecture_id": lecture_id, "question": "ما هو مؤشر RSI؟"}


# ── /api/academy/tts: rotating X-Install-Id reaches the per-IP layer ────────────────────────────


def test_tts_rotating_install_ids_hit_ip_layer_429(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY", "100")  # owner cap generous: only the IP layer can stop rotation
    monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY_PER_IP", "2")
    written: list = []
    _fake_local_tts(monkeypatch, tmp_path, written)

    results = []
    for i in range(3):
        ident, headers = _install()
        r = client.post("/api/academy/tts", json={"text": f"درس جديد مختلف رقم {i}"}, headers=headers)
        results.append((r.status_code, r, ident))
    assert [s for s, _, _ in results] == [200, 200, 429], [(s, r.text[:120]) for s, r, _ in results]
    detail = results[2][1].json()["detail"]
    assert detail["limit"] == "academy_tts_daily"
    assert detail["scope"] == "ip" and detail["max"] == 2

    # Three different owners were tried; the IP layer counts only the two allowed calls.
    assert plans.route_used_today("academy_tts_daily", "ip|testclient") == 2
    assert plans.route_used_today("academy_tts_daily", f"k{results[0][2]}") == 1
    assert plans.route_used_today("academy_tts_daily", f"k{results[2][2]}") == 0  # blocked owner not counted
    assert len(written) == 2  # no synthesis for the blocked attempt


def test_cached_tts_audio_is_free_for_ip_and_global_layers(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY", "100")
    monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY_PER_IP", "100")
    monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY_GLOBAL", "1")
    written: list = []
    _fake_local_tts(monkeypatch, tmp_path, written)

    _, h1 = _install()
    r1 = client.post("/api/academy/tts", json={"text": "نص مخزّن للاختبار"}, headers=h1)
    assert r1.status_code == 200, r1.text
    # Different install id, same text -> cached response: free, not counted in the IP/global layers.
    _, h2 = _install()
    r2 = client.post("/api/academy/tts", json={"text": "نص مخزّن للاختبار"}, headers=h2)
    assert r2.status_code == 200, r2.text
    assert r2.json().get("cached") is True
    assert plans.route_used_today("academy_tts_daily", "ip|testclient") == 1
    assert plans.route_used_today("academy_tts_daily", "*") == 1
    assert len(written) == 1
    # A NEW text from another install is over the server-wide daily total of 1 -> 429 (global scope).
    _, h3 = _install()
    r3 = client.post("/api/academy/tts", json={"text": "نص جديد ثانٍ"}, headers=h3)
    assert r3.status_code == 429
    detail = r3.json()["detail"]
    assert detail["scope"] == "global" and detail["max"] == 1 and detail["limit"] == "academy_tts_daily"
    assert plans.route_used_today("academy_tts_daily", "*") == 1
    assert len(written) == 1


# ── /api/academy/interrupt ──────────────────────────────────────────────────────────────────────


def test_interrupt_rotating_install_ids_hit_ip_layer_429(client, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_INTERRUPT_DAILY", "100")
    monkeypatch.setenv("MATRIX_ACADEMY_INTERRUPT_DAILY_PER_IP", "2")
    monkeypatch.setattr(main.openrouter_ai, "configured", lambda: False)

    codes = []
    last = None
    for _ in range(3):
        _, headers = _install()
        last = client.post("/api/academy/interrupt", json=_interrupt_body(), headers=headers)
        codes.append(last.status_code)
    assert codes == [200, 200, 429], codes
    detail = last.json()["detail"]
    assert detail["scope"] == "ip" and detail["max"] == 2 and detail["limit"] == "academy_interrupt_daily"
    assert plans.route_used_today("academy_interrupt_daily", "ip|testclient") == 2


def test_global_cap_blocks_third_owner_on_same_ip(client, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_INTERRUPT_DAILY", "100")
    monkeypatch.setenv("MATRIX_ACADEMY_INTERRUPT_DAILY_PER_IP", "100")
    monkeypatch.setenv("MATRIX_ACADEMY_INTERRUPT_DAILY_GLOBAL", "2")
    monkeypatch.setattr(main.openrouter_ai, "configured", lambda: False)

    codes = []
    last = None
    for _ in range(3):
        _, headers = _install()
        last = client.post("/api/academy/interrupt", json=_interrupt_body(), headers=headers)
        codes.append(last.status_code)
    assert codes == [200, 200, 429], codes
    detail = last.json()["detail"]
    assert detail["scope"] == "global" and detail["max"] == 2 and detail["limit"] == "academy_interrupt_daily"
    assert plans.route_used_today("academy_interrupt_daily", "*") == 2


# ── /api/ai/ask ─────────────────────────────────────────────────────────────────────────────────


def test_ai_ask_rotating_install_ids_hit_ip_layer_429(client, monkeypatch):
    monkeypatch.setenv("MATRIX_AI_DAILY_PER_IP", "2")
    body = {"question": "ما هو مؤشر RSI؟", "symbol": "EURUSD"}
    codes = []
    last = None
    for _ in range(3):
        _, headers = _install()
        last = client.post("/api/ai/ask", json=body, headers=headers)
        codes.append(last.status_code)
    assert codes == [200, 200, 429], codes
    detail = last.json()["detail"]
    assert detail["limit"] == "ai_daily" and detail["scope"] == "ip" and detail["max"] == 2
    assert plans.route_used_today("ai_daily", "ip|testclient") == 2


# ── layer mechanics (plans.route_take) ──────────────────────────────────────────────────────────


def test_global_layer_counts_across_ips_and_never_counts_blocked(client):
    monkeypatch = pytest.MonkeyPatch()
    try:
        monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY", "100")
        monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY_PER_IP", "100")
        monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY_GLOBAL", "2")
        kind = "academy_tts_daily"
        a1, _u1, s1, _m1 = plans.route_take(kind, "kAAA", ip="10.0.0.1")
        a2, _u2, s2, _m2 = plans.route_take(kind, "kBBB", ip="10.0.0.2")
        a3, _u3, s3, m3 = plans.route_take(kind, "kCCC", ip="10.0.0.3")
        assert (a1, s1) == (True, "")
        assert (a2, s2) == (True, "")
        assert (a3, s3, m3) == (False, "global", 2)
        assert plans.route_used_today(kind, "*") == 2
        assert plans.route_used_today(kind, "kCCC") == 0  # blocked call never counted
        assert plans.route_used_today(kind, "ip|10.0.0.3") == 0
        # third IP is not blocked by the IP layer (its own counter is 0) — the global layer did it
        assert plans.route_used_today(kind, "ip|10.0.0.1") == 1
        assert plans.route_used_today(kind, "ip|10.0.0.2") == 1
    finally:
        monkeypatch.undo()


def test_ip_layer_is_independent_of_owner_header_and_counts_per_ip(client):
    monkeypatch = pytest.MonkeyPatch()
    try:
        monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY", "100")
        monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY_PER_IP", "1")
        monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY_GLOBAL", "100")
        kind = "academy_tts_daily"
        assert plans.route_take(kind, "kONE", ip="10.0.0.1")[0] is True
        a2, _u2, s2, m2 = plans.route_take(kind, "kTWO", ip="10.0.0.1")  # new owner, same IP
        assert (a2, s2, m2) == (False, "ip", 1)
        # a different IP with a new owner still passes (IP counters are per IP)
        assert plans.route_take(kind, "kTHREE", ip="10.0.0.2")[0] is True
        assert plans.route_used_today(kind, "ip|10.0.0.1") == 1
        assert plans.route_used_today(kind, "ip|10.0.0.2") == 1
    finally:
        monkeypatch.undo()



# ── P2: AI daily usage lives in route_usage only (legacy helpers removed) ───────────────────────


def test_ai_daily_counter_lives_in_route_usage_only(client):
    ident, headers = _install()
    r1 = client.post("/api/ai/ask", json={"question": "ما هو مؤشر RSI؟", "symbol": "EURUSD"}, headers=headers)
    assert r1.status_code == 200, r1.text
    assert plans.route_used_today("ai_daily", f"k{ident}") == 1
    r2 = client.post("/api/ai/ask", json={"question": "ما هو مؤشر RSI؟", "symbol": "EURUSD"}, headers=headers)
    assert r2.status_code == 200, r2.text
    assert plans.route_used_today("ai_daily", f"k{ident}") == 2
    # legacy helpers/table are gone — nothing can read a stale 0 anymore
    assert not hasattr(plans, "ai_take") and not hasattr(plans, "ai_used_today")
