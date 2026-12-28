"""M2 (Claude review): forwarded_allow_ips comes from the environment.

default 127.0.0.1 (Caddy/nginx on the same host), an explicit proxy list is honoured, and '*' is
refused with a clear warning (trusting every proxy lets a client spoof X-Forwarded-For and bypass
every per-IP rate/quota limit).
"""
from __future__ import annotations

import pytest

import run_api


def test_default_is_localhost_when_env_absent(monkeypatch):
    monkeypatch.delenv("MATRIX_FORWARDED_ALLOW_IPS", raising=False)
    assert run_api.forwarded_allow_ips_from_env() == "127.0.0.1"


def test_blank_env_falls_back_to_localhost(monkeypatch):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "  ,   ")
    assert run_api.forwarded_allow_ips_from_env() == "127.0.0.1"


def test_env_list_is_honoured(monkeypatch):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "10.0.0.0/8, 172.16.0.0/12, 127.0.0.1")
    assert run_api.forwarded_allow_ips_from_env() == "10.0.0.0/8,172.16.0.0/12,127.0.0.1"


def test_single_platform_proxy_ip_is_honoured(monkeypatch):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "100.64.0.10")
    assert run_api.forwarded_allow_ips_from_env() == "100.64.0.10"


def test_wildcard_is_refused_with_warning(monkeypatch, capsys):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "*")
    assert run_api.forwarded_allow_ips_from_env() == "127.0.0.1"
    err = capsys.readouterr().err
    assert "WARNING" in err and "refused" in err and "X-Forwarded-For" in err


def test_wildcard_among_entries_is_refused(monkeypatch, capsys):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "10.0.0.1, *")
    assert run_api.forwarded_allow_ips_from_env() == "127.0.0.1"
    err = capsys.readouterr().err
    assert "WARNING" in err and "refused" in err


def test_star_only_matches_exactly(monkeypatch):
    # A CIDR like 10.0.0.0/8 is not a wildcard and is passed through unchanged.
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "10.0.0.0/8")
    assert run_api.forwarded_allow_ips_from_env() == "10.0.0.0/8"



# P3: wildcard-equivalent CIDR entries are refused exactly like '*'

def test_ipv4_default_route_wildcard_is_refused(monkeypatch, capsys):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "0.0.0.0/0")
    assert run_api.forwarded_allow_ips_from_env() == "127.0.0.1"
    err = capsys.readouterr().err
    assert "WARNING" in err and "0.0.0.0/0" in err and "refused" in err


def test_ipv6_default_route_wildcard_is_refused(monkeypatch, capsys):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "::/0")
    assert run_api.forwarded_allow_ips_from_env() == "127.0.0.1"
    err = capsys.readouterr().err
    assert "WARNING" in err and "::/0" in err and "refused" in err


def test_wildcard_cidr_inside_a_list_refuses_the_whole_list(monkeypatch, capsys):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "10.0.0.1, 0.0.0.0/0")
    assert run_api.forwarded_allow_ips_from_env() == "127.0.0.1"
    assert "WARNING" in capsys.readouterr().err



# Claude P3 follow-up: any network with prefix length 0 is a wildcard, in any spelling (via ipaddress)

@pytest.mark.parametrize("value", ["0.0.0.0/00", "0.0.0.0/0.0.0.0", "0:0:0:0:0:0:0:0/0", "0.0.0.0/0", "::/0"])
def test_any_zero_prefix_network_is_refused(monkeypatch, capsys, value):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", value)
    assert run_api.forwarded_allow_ips_from_env() == "127.0.0.1"
    assert "WARNING" in capsys.readouterr().err


def test_zero_prefix_network_inside_a_list_refuses_the_whole_list(monkeypatch, capsys):
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "10.0.0.1, 0:0:0:0:0:0:0:0/0")
    assert run_api.forwarded_allow_ips_from_env() == "127.0.0.1"
    assert "WARNING" in capsys.readouterr().err


def test_other_networks_are_not_mistaken_for_wildcards(monkeypatch):
    for value in ["10.0.0.0/8", "172.16.0.0/12", "192.168.1.0/24", "::1", "100.64.0.10", "fd00::/8"]:
        monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", value)
        assert run_api.forwarded_allow_ips_from_env() == value


def test_invalid_entry_is_not_treated_as_wildcard(monkeypatch):
    # not an IP/CIDR and not '*': passed through unchanged (uvicorn ignores what it cannot parse)
    monkeypatch.setenv("MATRIX_FORWARDED_ALLOW_IPS", "not-an-ip")
    assert run_api.forwarded_allow_ips_from_env() == "not-an-ip"
