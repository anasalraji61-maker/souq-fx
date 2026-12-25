"""Launch wave 1 — L2 cost guards for the expensive routes + the default API rate limit.

Covers:
- API_RATE_LIMIT_PER_MIN default is 600 (not "no limit"), still overridable by env.
- `/api/academy/tts`: independent daily counter; cached audio (ElevenLabs or local Piper) is served
  WITHOUT consuming the counter; over the cap -> 429; text longer than 5000 chars -> 422.
- `/api/academy/interrupt`: independent daily counter; unknown lecture (404) is not counted; over
  the cap -> 429.
- The two counters are independent; owner priority is account -> install id -> client IP.
"""
from __future__ import annotations

import hashlib
import uuid

import pytest
from fastapi.testclient import TestClient

import academy_progress
import api_hardening
import db
import main
import plans
from academy_data import ACADEMY_SCHOOLS


@pytest.fixture()
def client(tmp_path, monkeypatch):
    """Test client on a temporary database (never the real backend DB)."""
    from core import db_conn

    path = tmp_path / "test_limits.db"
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
    """Local Piper path only: no network; writes a real cache file at the same digest the route reads."""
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


# ── default rate limit ────────────────────────────────────────────────────────────────────────


def test_default_api_rate_limit_is_600_and_env_still_overrides(monkeypatch):
    monkeypatch.delenv("API_RATE_LIMIT_PER_MIN", raising=False)
    assert api_hardening.DEFAULT_RATE_LIMIT_PER_MIN == 600
    assert api_hardening.limit_from_env() == 600
    monkeypatch.setenv("API_RATE_LIMIT_PER_MIN", "42")
    assert api_hardening.limit_from_env() == 42


# ── /api/academy/tts ──────────────────────────────────────────────────────────────────────────


def test_tts_daily_cap_429_and_cached_audio_not_counted(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY", "2")
    written: list = []
    _fake_local_tts(monkeypatch, tmp_path, written)
    ident, headers = _install()
    owner = f"k{ident}"

    r1 = client.post("/api/academy/tts", json={"text": "مرحباً بكم في الدرس الأول"}, headers=headers)
    assert r1.status_code == 200, r1.text
    assert r1.json()["ok"] is True and r1.json()["provider"] == "local" and "cached" not in r1.json()
    r2 = client.post("/api/academy/tts", json={"text": "مرحباً بكم في الدرس الثاني"}, headers=headers)
    assert r2.status_code == 200, r2.text
    assert plans.route_used_today("academy_tts_daily", owner) == 2

    # Replaying cached audio: 200, flagged cached, NO new synthesis and NO counter increment.
    r3 = client.post("/api/academy/tts", json={"text": "مرحباً بكم في الدرس الأول"}, headers=headers)
    assert r3.status_code == 200, r3.text
    assert r3.json().get("cached") is True
    assert plans.route_used_today("academy_tts_daily", owner) == 2
    assert len(written) == 2

    # A third NEW text is over the cap -> 429 naming this route's own limit.
    r4 = client.post("/api/academy/tts", json={"text": "مرحباً بكم في الدرس الثالث"}, headers=headers)
    assert r4.status_code == 429
    detail = r4.json()["detail"]
    assert detail["limit"] == "academy_tts_daily" and detail["max"] == 2
    assert plans.route_used_today("academy_tts_daily", owner) == 2


def test_tts_cached_elevenlabs_audio_is_free(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY", "1")
    cached_file = tmp_path / "0123456789abcdef0123456789abcdef.mp3"
    cached_file.write_bytes(b"ID3-cached")
    monkeypatch.setattr(main.tts, "configured", lambda: True)
    monkeypatch.setattr(main.tts, "cached", lambda text, voice_id=None: cached_file)
    monkeypatch.setattr(main.tts, "resolve_voice_id", lambda: "voice1234567890")
    ident, headers = _install()

    r = client.post("/api/academy/tts", json={"text": "نص محفوظ مسبقاً"}, headers=headers)
    assert r.status_code == 200, r.text
    body = r.json()
    assert body["cached"] is True and body["provider"] == "elevenlabs"
    assert body["voice_id"] == "voice1234567890"
    assert body["audio_url"] == "/api/academy/audio/0123456789abcdef0123456789abcdef"
    # Nothing consumed: the user can still synthesize a new text today (cap is 1).
    assert plans.route_used_today("academy_tts_daily", f"k{ident}") == 0


def test_tts_text_too_long_is_rejected_without_consuming_quota(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY", "5")
    written: list = []
    _fake_local_tts(monkeypatch, tmp_path, written)
    ident, headers = _install()
    r = client.post("/api/academy/tts", json={"text": "x" * 5001}, headers=headers)
    assert r.status_code == 422
    assert plans.route_used_today("academy_tts_daily", f"k{ident}") == 0
    assert written == []


# ── /api/academy/interrupt ────────────────────────────────────────────────────────────────────


def test_interrupt_daily_cap_and_unknown_lecture_not_counted(client, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_INTERRUPT_DAILY", "2")
    monkeypatch.setattr(main.openrouter_ai, "configured", lambda: False)
    ident, headers = _install()
    owner = f"k{ident}"
    body = _interrupt_body()

    # Unknown lecture -> 404 and the daily counter must stay untouched.
    bad = dict(body, lecture_id="definitely-not-a-lecture")
    r0 = client.post("/api/academy/interrupt", json=bad, headers=headers)
    assert r0.status_code == 404
    assert plans.route_used_today("academy_interrupt_daily", owner) == 0

    r1 = client.post("/api/academy/interrupt", json=body, headers=headers)
    assert r1.status_code == 200, r1.text
    r2 = client.post("/api/academy/interrupt", json=body, headers=headers)
    assert r2.status_code == 200, r2.text
    assert plans.route_used_today("academy_interrupt_daily", owner) == 2

    r3 = client.post("/api/academy/interrupt", json=body, headers=headers)
    assert r3.status_code == 429
    detail = r3.json()["detail"]
    assert detail["limit"] == "academy_interrupt_daily" and detail["max"] == 2
    assert plans.route_used_today("academy_interrupt_daily", owner) == 2


def test_tts_and_interrupt_counters_are_independent(client, tmp_path, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_TTS_DAILY", "1")
    monkeypatch.setenv("MATRIX_ACADEMY_INTERRUPT_DAILY", "1")
    monkeypatch.setattr(main.openrouter_ai, "configured", lambda: False)
    written: list = []
    _fake_local_tts(monkeypatch, tmp_path, written)
    ident, headers = _install()
    owner = f"k{ident}"

    assert client.post("/api/academy/tts", json={"text": "نص جديد أول"}, headers=headers).status_code == 200
    # The TTS cap is used up, but the interruption route has its own counter and still passes.
    r_int = client.post("/api/academy/interrupt", json=_interrupt_body(), headers=headers)
    assert r_int.status_code == 200, r_int.text
    assert plans.route_used_today("academy_tts_daily", owner) == 1
    assert plans.route_used_today("academy_interrupt_daily", owner) == 1
    # Both caps are now reached independently.
    assert client.post("/api/academy/tts", json={"text": "نص جديد ثان"}, headers=headers).status_code == 429
    assert client.post("/api/academy/interrupt", json=_interrupt_body(), headers=headers).status_code == 429


def test_interrupt_owner_prefers_account_over_install(client, monkeypatch):
    monkeypatch.setenv("MATRIX_ACADEMY_INTERRUPT_DAILY", "2")
    monkeypatch.setattr(main.openrouter_ai, "configured", lambda: False)
    name = "ql" + uuid.uuid4().hex[:10]
    reg = client.post(
        "/api/auth/register",
        json={"username": name, "email": f"{name}@example.com", "password": "secret1234", "role": "trader"},
        headers={"X-Install-Id": "inst-" + uuid.uuid4().hex},
    )
    assert reg.status_code == 200, reg.text
    d = reg.json()
    headers = {"Authorization": "Bearer " + d["token"], "X-Install-Id": "inst-" + uuid.uuid4().hex}
    r = client.post("/api/academy/interrupt", json=_interrupt_body(), headers=headers)
    assert r.status_code == 200, r.text
    assert plans.route_used_today("academy_interrupt_daily", f"u{d['user_id']}") == 1
    # Not charged to the install id when the request is authenticated.
    assert plans.route_used_today("academy_interrupt_daily", f"k{headers['X-Install-Id']}") == 0
