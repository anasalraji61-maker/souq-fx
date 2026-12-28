#!/usr/bin/env python3
"""S3 smoke + persistence check for the single MATRIX Docker image (run from CI).

    python3 scripts/docker_smoke.py before http://127.0.0.1:8110 /tmp/matrix_smoke.json
    docker restart matrix-ci
    python3 scripts/docker_smoke.py after  http://127.0.0.1:8110 /tmp/matrix_smoke.json

before: /api/health, / (built web), /legal/privacy.html; registers an account, creates a price
        alert, reads it back; writes the account + token to the state file.
after:  (container restarted) health again; the pre-restart token still authenticates; a fresh
        login works; the alert is still listed; the web and legal page are still served.
Exit code 0 = all checks passed, 1 = a clear FAIL line is printed.
"""
from __future__ import annotations

import json
import sys
import time
import urllib.error
import urllib.request
import uuid


def req(method: str, url: str, body=None, token: str | None = None, timeout: int = 25):
    data = None
    headers = {"Accept": "application/json", "User-Agent": "matrix-docker-smoke/1"}
    if body is not None:
        data = json.dumps(body).encode("utf-8")
        headers["Content-Type"] = "application/json"
    if token:
        headers["Authorization"] = "Bearer " + token
    r = urllib.request.Request(url, data=data, headers=headers, method=method)
    try:
        with urllib.request.urlopen(r, timeout=timeout) as resp:
            raw = resp.read()
            status = resp.status
            ctype = resp.headers.get("Content-Type", "")
    except urllib.error.HTTPError as e:
        raw = e.read()
        status = e.code
        ctype = e.headers.get("Content-Type", "")
    text = raw.decode("utf-8", "replace")
    parsed = None
    if "json" in ctype or text.lstrip().startswith(("{", "[")):
        try:
            parsed = json.loads(text)
        except ValueError:
            parsed = None
    return status, text, parsed


def check(cond: bool, msg: str) -> None:
    if not cond:
        print("FAIL: " + msg, flush=True)
        raise SystemExit(1)
    print("ok - " + msg, flush=True)


def wait_health(base: str, attempts: int = 45):
    last = None
    for _ in range(attempts):
        try:
            status, text, parsed = req("GET", base + "/api/health", timeout=6)
            if status == 200 and isinstance(parsed, dict) and parsed.get("status") == "ok":
                return parsed
            last = "%s %s" % (status, text[:160])
        except Exception as exc:  # noqa: BLE001 - report any connection error then retry
            last = repr(exc)
        time.sleep(2)
    check(False, "health not ready at %s/api/health (last: %s)" % (base, last))


def check_static(base: str) -> None:
    status, text, _ = req("GET", base + "/")
    check(status == 200, "GET / -> 200 (got %s)" % status)
    check('<div id="root"' in text or "id=\"root\"" in text, "GET / serves the built SPA index (root div present)")
    check(len(text) > 400, "GET / html looks complete (%d chars)" % len(text))

    status, text, _ = req("GET", base + "/legal/privacy.html")
    check(status == 200, "GET /legal/privacy.html -> 200 (got %s)" % status)
    check(("سياسة الخصوصية" in text) or ("Privacy Policy" in text), "GET /legal/privacy.html serves the privacy page")
    check("<html" in text.lower(), "GET /legal/privacy.html is html")

    status, text, _ = req("GET", base + "/legal/delete-account.html")
    check(status == 200 and ("حذف" in text or "Delete" in text), "GET /legal/delete-account.html serves the delete page")


def before(base: str, state_path: str) -> None:
    health = wait_health(base)
    check(health.get("db") is True, "health: db=true")
    check_static(base)

    suffix = uuid.uuid4().hex[:10]
    user = {
        "username": "smoke_" + suffix,
        "email": "smoke_%s@example.com" % suffix,
        "password": "SmokePass1234",
    }
    status, text, parsed = req("POST", base + "/api/auth/register", user)
    check(status == 200 and isinstance(parsed, dict) and bool(parsed.get("token")), "register -> 200 + token (got %s: %s)" % (status, text[:180]))
    token = parsed["token"]
    note = "docker-smoke-" + suffix
    alert = {"symbol": "EURUSD", "condition": "above", "price": 1.2345, "note": note}
    status, text, parsed = req("POST", base + "/api/alerts", alert, token=token)
    check(status == 200 and isinstance(parsed, dict) and parsed.get("ok") is True, "create alert -> 200 ok (got %s: %s)" % (status, text[:180]))

    status, text, parsed = req("GET", base + "/api/alerts", token=token)
    alerts = (parsed or {}).get("alerts") if isinstance(parsed, dict) else None
    check(status == 200 and isinstance(alerts, list) and any(a.get("note") == note and a.get("symbol") == "EURUSD" for a in alerts), "alert listed after create")

    with open(state_path, "w", encoding="utf-8") as fh:
        json.dump({"user": user, "token": token, "note": note}, fh)
    print("BEFORE OK -> state saved to %s" % state_path, flush=True)


def after(base: str, state_path: str) -> None:
    with open(state_path, "r", encoding="utf-8") as fh:
        state = json.load(fh)
    wait_health(base)
    check_static(base)

    # 1) the token issued before the restart must still resolve to the same account (sessions persisted)
    status, text, parsed = req("GET", base + "/api/auth/me", token=state["token"])
    check(status == 200 and isinstance(parsed, dict) and parsed.get("username") == state["user"]["username"], "pre-restart token still authenticates after restart (got %s: %s)" % (status, text[:160]))

    # 2) a fresh login must work (account row persisted, password hash intact)
    status, text, parsed = req("POST", base + "/api/auth/login", {"username": state["user"]["username"], "password": state["user"]["password"]})
    check(status == 200 and isinstance(parsed, dict) and bool(parsed.get("token")), "login after restart -> 200 + token (got %s: %s)" % (status, text[:180]))
    token2 = parsed["token"]

    # 3) the alert must survive the restart
    status, text, parsed = req("GET", base + "/api/alerts", token=token2)
    alerts = (parsed or {}).get("alerts") if isinstance(parsed, dict) else None
    check(status == 200 and isinstance(alerts, list) and any(a.get("note") == state["note"] and a.get("symbol") == "EURUSD" for a in alerts), "alert survived container restart (data on the persistent volume)")
    print("AFTER OK -> account + token + alert persisted across restart", flush=True)


def main() -> int:
    if len(sys.argv) != 4 or sys.argv[1] not in ("before", "after"):
        print("usage: docker_smoke.py before|after BASE_URL STATE_JSON", file=sys.stderr)
        return 2
    phase, base, state_path = sys.argv[1], sys.argv[2].rstrip("/"), sys.argv[3]
    try:
        if phase == "before":
            before(base, state_path)
        else:
            after(base, state_path)
    except SystemExit:
        raise
    except Exception as exc:  # noqa: BLE001
        print("FAIL: unexpected error: %r" % (exc,), flush=True)
        return 1
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
