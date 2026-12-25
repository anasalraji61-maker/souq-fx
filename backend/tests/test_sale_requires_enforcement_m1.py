"""M1 (Claude review): no sale without the plans app.

The purchase surfaces must stay closed while ``plan_enforcement`` is off (otherwise a buyer pays
for a plan whose limits are not applied — every account is treated as unlimited). Defaults and
prices are unchanged: ``plan_enforcement`` still defaults to "0" and PRICES_USD stays the same.
"""
from __future__ import annotations

import pytest
from fastapi.testclient import TestClient

import db
import main
import plans


@pytest.fixture()
def client(tmp_path, monkeypatch):
    from core import db_conn

    path = tmp_path / "test_m1_sale.db"
    assert "souq-fx" not in str(path), f"Test DB must be outside repo: {path}"
    monkeypatch.setattr(db_conn, "DB_PATH", path)
    monkeypatch.setattr(db, "DB_PATH", path)
    monkeypatch.setattr(db, "_PBKDF2_ITERATIONS", 1_000)
    monkeypatch.setattr(plans, "_migrated_for", None)
    # keys ARE configured: the only thing that must keep the sale closed is plan_enforcement=0
    monkeypatch.setenv("REVENUECAT_WEBHOOK_SECRET", "rc-secret-m1")
    monkeypatch.setenv("REVENUECAT_IOS_KEY", "appl_public")
    monkeypatch.setenv("REVENUECAT_ANDROID_KEY", "goog_public")
    monkeypatch.setenv("STRIPE_SECRET_KEY", "sk_test_dummy")
    monkeypatch.setenv("STRIPE_WEBHOOK_SECRET", "whsec_test_m1")
    db.init_db()
    return TestClient(main.app, raise_server_exceptions=False)


def test_default_enforcement_is_still_off_and_prices_unchanged(client):
    assert plans.get_setting("plan_enforcement", "0") == "0"
    assert plans.enforcement_on() is False
    assert plans.PRICES_USD == {"free": 0, "basic": 10, "pro": 15, "vip": 20}
    assert plans.LIMITS["free"]["ai_daily"] == 5 and plans.LIMITS["pro"]["ai_daily"] == 100


def test_mobile_billing_enabled_only_when_enforcement_on(client):
    # keys configured + enforcement off -> the app must not show/allow the purchase flow
    assert plans.enforcement_on() is False
    assert client.get("/api/billing/mobile-config").json()["enabled"] is False

    plans.set_setting("plan_enforcement", "1")
    cfg = client.get("/api/billing/mobile-config").json()
    assert cfg["enabled"] is True
    assert cfg["ios_key"] == "appl_public" and cfg["android_key"] == "goog_public"
    assert cfg["products"]["pro"] == "matrix_pro_monthly"

    plans.set_setting("plan_enforcement", "0")
    assert client.get("/api/billing/mobile-config").json()["enabled"] is False


def test_stripe_config_and_checkout_only_when_enforcement_on(client):
    # keys are configured (fixture) yet enforcement is off -> nothing offered / sold
    cfg0 = client.get("/api/billing/config").json()
    assert cfg0["enabled"] is False and cfg0["test_mode"] is None
    r0 = client.post("/api/billing/checkout", json={"plan": "pro"})
    assert r0.status_code == 503 and r0.json()["detail"] == "billing_unavailable"

    plans.set_setting("plan_enforcement", "1")
    cfg1 = client.get("/api/billing/config").json()
    assert cfg1["enabled"] is True and cfg1["test_mode"] is True
    # with enforcement on the checkout passes the sale gate and reaches the login check (401)
    r1 = client.post("/api/billing/checkout", json={"plan": "pro"})
    assert r1.status_code == 401 and r1.json()["detail"] == "login_required"

    plans.set_setting("plan_enforcement", "0")
    assert client.get("/api/billing/config").json()["enabled"] is False
    assert client.post("/api/billing/checkout", json={"plan": "pro"}).status_code == 503
