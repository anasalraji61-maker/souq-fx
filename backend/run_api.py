import ipaddress
import os
import sys

import uvicorn

# Env var (M2): comma-separated IPs/CIDRs of the reverse proxies whose X-Forwarded-For we trust.
FORWARDED_ALLOW_IPS_ENV = "MATRIX_FORWARDED_ALLOW_IPS"
DEFAULT_FORWARDED_ALLOW_IPS = "127.0.0.1"


def _is_wildcard_proxy(entry: str) -> bool:
    """True for entries that trust every proxy: ``*``, or ANY IP network with prefix length 0.

    ``ipaddress`` normalises alternative spellings to the same /0 network, so ``0.0.0.0/0``,
    ``0.0.0.0/00``, ``0.0.0.0/0.0.0.0``, ``0:0:0:0:0:0:0:0/0`` and ``::/0`` are all refused.
    """
    if entry == "*":
        return True
    try:
        return ipaddress.ip_network(entry, strict=False).prefixlen == 0
    except ValueError:
        return False


def forwarded_allow_ips_from_env() -> str:
    """Trusted proxy list for uvicorn's X-Forwarded-For handling.

    Rate limits, registration limits and the daily IP quotas all key on the real client IP
    (``request.client.host``). Behind a reverse proxy that is the proxy's IP unless uvicorn trusts
    its ``X-Forwarded-For`` header:
      * default ``127.0.0.1`` - a Caddy/nginx on the same machine (the VPS setup);
      * on a PaaS (Railway / Render / Fly...) set this to the platform proxy's address/range (or put
        Caddy on the same host), otherwise every visitor shares one IP;
      * wildcard trust is refused - ``*`` or ANY network with prefix length 0 (``0.0.0.0/0``,
        ``::/0``, ``0.0.0.0/00``, ``0:0:0:0:0:0:0:0/0`` ...; normalised via ipaddress) trusts every
        proxy, which lets any client spoof ``X-Forwarded-For`` and bypass every per-IP limit. We
        print a clear warning and fall back to ``127.0.0.1`` instead.
    """
    raw = (os.getenv(FORWARDED_ALLOW_IPS_ENV) or "").strip() or DEFAULT_FORWARDED_ALLOW_IPS
    entries = [p.strip() for p in raw.split(",") if p.strip()]
    if not entries:
        return DEFAULT_FORWARDED_ALLOW_IPS
    wildcards = [p for p in entries if _is_wildcard_proxy(p)]
    if wildcards:
        print(
            f"[run_api] WARNING: {FORWARDED_ALLOW_IPS_ENV}={','.join(wildcards)} is refused - trusting "
            "every proxy (wildcard: *, or a /0 network such as 0.0.0.0/0 or ::/0) lets any client spoof "
            "X-Forwarded-For and "
            "bypass the per-IP rate/quota limits. "
            f"Falling back to {DEFAULT_FORWARDED_ALLOW_IPS} (set explicit proxy IPs/CIDRs instead).",
            file=sys.stderr,
            flush=True,
        )
        return DEFAULT_FORWARDED_ALLOW_IPS
    return ",".join(entries)


def main() -> None:
    try:
        workers = max(1, int(os.getenv("MATRIX_WORKERS", "1") or 1))
    except ValueError:
        workers = 1
    uvicorn.run(
        "main:app",
        host="0.0.0.0",
        port=8110,
        reload=False,
        workers=workers,
        # Trust X-Forwarded-For only from the configured reverse proxy: the real visitor IP feeds
        # the 600/min limiter, registration/forgot limits and the layered daily IP caps (F3).
        proxy_headers=True,
        forwarded_allow_ips=forwarded_allow_ips_from_env(),
        timeout_keep_alive=15,
    )


if __name__ == "__main__":
    main()
