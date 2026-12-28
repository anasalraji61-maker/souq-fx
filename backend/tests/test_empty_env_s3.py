"""S3-fix — an empty .env (copied from .env.example) must mean the documented defaults.

The docker-compose setup passes every key of a `.env` copied from `.env.example` to the container as
an EMPTY string (`env_file: .env`). Several modules used `int(os.getenv("X", "default"))`, so `""`
crashed at import (`TWELVE_DATA_STALE_MAX`, `MATRIX_PORT`, `REDIS_PORT`, `REDIS_DB`) or silently
cancelled a default (`ELEVENLABS_MODEL_ID`, `MATRIX_PIPER_VOICE_AR/EN`, `OPENROUTER_MODEL`, `REDIS_HOST`).

This test imports the app in a SEPARATE process with every `.env.example` key set to "" and asserts
that the import succeeds and the defaults are in effect.
"""
from __future__ import annotations

import json
import os
import re
import subprocess
import sys
from pathlib import Path

BACKEND_DIR = Path(__file__).resolve().parent.parent
REPO_ROOT = BACKEND_DIR.parent
EXAMPLE = REPO_ROOT / ".env.example"
KEY_RE = re.compile(r"^([A-Za-z_][A-Za-z0-9_]*)=")

PROBE = r"""
import json
import main, cache, twelve_data, local_tts, elevenlabs_tts, openrouter_ai, ops, api_hardening, run_api
print(json.dumps({
  "api_port": main.API_PORT,
  "stale_max": twelve_data.STALE_MAX_SEC,
  "redis_host": cache.CacheManager.REDIS_HOST,
  "redis_port": cache.CacheManager.REDIS_PORT,
  "redis_db": cache.CacheManager.REDIS_DB,
  "voices": local_tts.VOICES,
  "el_model": elevenlabs_tts.status()["model_id"],
  "or_model": openrouter_ai._model(),
  "or_default": openrouter_ai.DEFAULT_MODEL,
  "backup_keep": ops._keep(),
  "backup_every": ops._every_seconds(),
  "rate_limit": api_hardening.limit_from_env(),
  "forwarded": run_api.forwarded_allow_ips_from_env(),
}))
"""


def _example_keys() -> list[str]:
    keys: list[str] = []
    for line in EXAMPLE.read_text(encoding="utf-8").splitlines():
        m = KEY_RE.match(line)
        if m:
            keys.append(m.group(1))
    return keys


def _clean_env() -> dict[str, str]:
    """Env exactly like `env_file: .env` where .env is a copy of .env.example: those keys are "".

    Keys of a local dev .env are blanked too, so the test behaves the same on a developer machine
    (where dotenv would otherwise fill them) and in CI (where there is no .env at all).
    """
    env = dict(os.environ)
    keys = set(_example_keys())
    local = REPO_ROOT / ".env"
    if local.is_file():
        for line in local.read_text(encoding="utf-8", errors="replace").splitlines():
            m = KEY_RE.match(line)
            if m:
                keys.add(m.group(1))
    for key in keys:
        env[key] = ""
    return env


def test_import_main_with_all_env_example_keys_empty():
    keys = _example_keys()
    assert len(keys) > 40, "expected the .env.example contract to be read"
    proc = subprocess.run(
        [sys.executable, "-c", PROBE],
        cwd=str(BACKEND_DIR),
        env=_clean_env(),
        capture_output=True,
        text=True,
        timeout=180,
    )
    assert proc.returncode == 0, "import failed with empty .env values:\n" + proc.stderr[-2500:]
    line = proc.stdout.strip().splitlines()[-1]
    data = json.loads(line)

    assert data["api_port"] == 8100, "MATRIX_PORT='' must fall back to 8100 (was ValueError)"
    assert data["stale_max"] == 900, "TWELVE_DATA_STALE_MAX='' must fall back to 900 (was ValueError)"
    assert data["redis_host"] == "localhost", "REDIS_HOST='' must not cancel the localhost default"
    assert data["redis_port"] == 6379, "REDIS_PORT='' must fall back to 6379 (was ValueError)"
    assert data["redis_db"] == 0, "REDIS_DB='' must fall back to 0 (was ValueError)"
    assert data["voices"] == {"ar": "ar_JO-kareem-medium", "en": "en_US-lessac-medium"}, "empty Piper voice names must keep the built-in defaults"
    assert data["el_model"] == "eleven_multilingual_v2", "ELEVENLABS_MODEL_ID='' must keep the default model"
    assert data["or_model"] == data["or_default"], "OPENROUTER_MODEL='' must keep DEFAULT_MODEL"
    assert data["backup_keep"] == 14, "MATRIX_BACKUP_KEEP='' must keep the default 14"
    assert abs(data["backup_every"] - 24 * 3600) < 1, "MATRIX_BACKUP_EVERY_H='' must keep the default 24h"
    assert data["rate_limit"] == 600, "API_RATE_LIMIT_PER_MIN='' must keep the default 600"
    assert data["forwarded"] == "127.0.0.1", "MATRIX_FORWARDED_ALLOW_IPS='' must keep the default proxy trust"


def test_empty_env_does_not_break_env_example_contract():
    """Sanity: the example file still declares empty values only (names, no secrets)."""
    values = []
    for line in EXAMPLE.read_text(encoding="utf-8").splitlines():
        m = KEY_RE.match(line)
        if m:
            values.append(line.split("=", 1)[1].strip())
    assert values and all(v == "" for v in values), ".env.example values must stay empty"
