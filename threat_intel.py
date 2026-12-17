"""External threat intelligence: AbuseIPDB v2 enrichment + NVIDIA NIM verdicts."""
from __future__ import annotations

import ipaddress
import time
from dataclasses import asdict, dataclass

import httpx

from config import (
    ABUSEIPDB_URL,
    IP_API_KEY,
    NVIDIA_API_KEY,
    NVIDIA_BASE_URL,
    NVIDIA_MODEL,
    log,
)

_CACHE_TTL = 15 * 60
_PUBLIC_IP_TTL = 10
_intel_cache: dict[str, tuple[float, "IPIntel"]] = {}
_geo_cache: dict[str, tuple[float, dict]] = {}
_public_ip_cache: tuple[float, str] | None = None


async def detect_public_ip() -> str | None:
    """Resolve this machine's real public IPv4/IPv6 address (cached for 5m)."""
    global _public_ip_cache
    if _public_ip_cache and time.monotonic() - _public_ip_cache[0] < _PUBLIC_IP_TTL:
        return _public_ip_cache[1]

    endpoints = (
        ("https://api4.ipify.org?format=json", True),
        ("https://api.ipify.org?format=json", True),
        ("https://ipinfo.io/ip", False),
        ("https://ifconfig.me/ip", False),
    )
    async with httpx.AsyncClient(timeout=3.5) as client:
        for url, is_json in endpoints:
            try:
                resp = await client.get(url, headers={"Accept": "application/json" if is_json else "text/plain"})
                resp.raise_for_status()
                raw = (resp.json().get("ip") if is_json else resp.text) or ""
                candidate = str(ipaddress.ip_address(raw.strip()))
                _public_ip_cache = (time.monotonic(), candidate)
                return candidate
            except (httpx.HTTPError, ValueError, TypeError) as exc:
                log.debug("Public IP lookup via %s failed: %s", url, exc)
    return None


@dataclass
class IPIntel:
    ip_address: str
    country_code: str | None = None
    isp: str | None = None
    usage_type: str | None = None
    is_tor: bool = False
    total_reports: int = 0
    abuse_confidence_score: int = 0
    source: str = "unavailable"  # "abuseipdb" | "unavailable" | "error"

    def to_dict(self) -> dict:
        return asdict(self)


async def lookup_ip(ip: str) -> IPIntel:
    """Query AbuseIPDB v2 `/check`; never raises — returns neutral data on failure."""
    cached = _intel_cache.get(ip)
    if cached and time.monotonic() - cached[0] < _CACHE_TTL:
        return cached[1]

    if not IP_API_KEY:
        return IPIntel(ip_address=ip)

    try:
        async with httpx.AsyncClient(timeout=6.0) as client:
            resp = await client.get(
                ABUSEIPDB_URL,
                headers={"Key": IP_API_KEY, "Accept": "application/json"},
                params={"ipAddress": ip, "maxAgeInDays": 90},
            )
            resp.raise_for_status()
            data = resp.json().get("data", {}) or {}
    except (httpx.HTTPError, ValueError) as exc:
        log.warning("AbuseIPDB lookup failed for %s: %s", ip, exc)
        return IPIntel(ip_address=ip, source="error")

    intel = IPIntel(
        ip_address=ip,
        country_code=data.get("countryCode"),
        isp=data.get("isp"),
        usage_type=data.get("usageType"),
        is_tor=bool(data.get("isTor", False)),
        total_reports=int(data.get("totalReports") or 0),
        abuse_confidence_score=int(data.get("abuseConfidenceScore") or 0),
        source="abuseipdb",
    )
    _intel_cache[ip] = (time.monotonic(), intel)
    return intel


_SYSTEM_PROMPT = (
    "You are a senior SOC (Security Operations Center) analyst. Given IP reputation "
    "telemetry for an authentication event, reply with EXACTLY two short lines and nothing else:\n"
    "Line 1: 'VERDICT: <threat classification and confidence>'\n"
    "Line 2: 'ACTION: <recommended response>'\n"
    "Each line must be under 140 characters. No markdown."
)


def _fallback_verdict(intel: IPIntel, context: str) -> str:
    score = intel.abuse_confidence_score
    level = "CRITICAL" if score >= 80 else "HIGH" if score >= 50 else "ELEVATED"
    tor = ", Tor exit node" if intel.is_tor else ""
    return (
        f"VERDICT: {level} risk — abuse score {score}%, {intel.total_reports} reports{tor}; {context}.\n"
        "ACTION: Keep IP blocked, review related sessions, escalate if activity persists. [heuristic fallback]"
    )


def _normalise_two_lines(text: str) -> str:
    lines = [ln.strip(" *-#`\t") for ln in text.strip().splitlines() if ln.strip()]
    return "\n".join(lines[:2])[:400]


async def generate_threat_verdict(intel: IPIntel, context: str) -> str:
    """Ask NVIDIA NIM (Llama 3.1 8B) for a concise 2-line SOC verdict."""
    if not NVIDIA_API_KEY:
        return _fallback_verdict(intel, context)

    user_prompt = (
        f"Event: {context}\n"
        f"IP: {intel.ip_address}\n"
        f"Country: {intel.country_code or 'unknown'}\n"
        f"ISP: {intel.isp or 'unknown'}\n"
        f"Usage type: {intel.usage_type or 'unknown'}\n"
        f"Tor exit node: {intel.is_tor}\n"
        f"AbuseIPDB reports (90d): {intel.total_reports}\n"
        f"Abuse confidence score: {intel.abuse_confidence_score}/100"
    )
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            resp = await client.post(
                f"{NVIDIA_BASE_URL}/chat/completions",
                headers={
                    "Authorization": f"Bearer {NVIDIA_API_KEY}",
                    "Accept": "application/json",
                },
                json={
                    "model": NVIDIA_MODEL,
                    "messages": [
                        {"role": "system", "content": _SYSTEM_PROMPT},
                        {"role": "user", "content": user_prompt},
                    ],
                    "temperature": 0.2,
                    "top_p": 0.7,
                    "max_tokens": 200,
                    "chat_template_kwargs": {"enable_thinking": False},
                },
            )
            resp.raise_for_status()
            content = resp.json()["choices"][0]["message"]["content"]
            verdict = _normalise_two_lines(content or "")
            return verdict or _fallback_verdict(intel, context)
    except (httpx.HTTPError, KeyError, IndexError, ValueError) as exc:
        log.warning("NVIDIA NIM verdict failed for %s: %s", intel.ip_address, exc)
        return _fallback_verdict(intel, context)


def _format_dms(deg: float | None, is_lat: bool) -> str | None:
    if deg is None:
        return None
    hemi = ("N" if deg >= 0 else "S") if is_lat else ("E" if deg >= 0 else "W")
    val = abs(deg)
    d = int(val)
    m_float = (val - d) * 60
    m = int(m_float)
    s = (m_float - m) * 60
    return f"{deg:.4f} ({d}° {m}′ {s:.2f}″ {hemi})"


async def lookup_ip_geo(ip: str) -> dict:
    """Fetch geolocation, ASN, hostname, and coordinates for the admin map."""
    cached = _geo_cache.get(ip)
    if cached and time.monotonic() - cached[0] < _CACHE_TTL:
        return cached[1]

    addr = ipaddress.ip_address(ip)
    expanded = addr.exploded if addr.version == 6 else None
    result = {
        "ip_address": str(addr),
        "expanded_ip": expanded,
        "hostname": None,
        "asn": None,
        "isp": None,
        "services": None,
        "country": None,
        "country_code": None,
        "region": None,
        "city": None,
        "lat": None,
        "lon": None,
        "lat_dms": None,
        "lon_dms": None,
    }

    try:
        async with httpx.AsyncClient(timeout=5.0) as client:
            resp = await client.get(
                f"http://ip-api.com/json/{addr}",
                params={"fields": "status,country,countryCode,regionName,city,lat,lon,isp,as,reverse,query"},
            )
            resp.raise_for_status()
            data = resp.json()
            if data.get("status") == "success":
                as_raw = (data.get("as") or "").strip()
                asn = as_raw.split()[0].lstrip("AS") if as_raw.upper().startswith("AS") else (as_raw or None)
                lat = data.get("lat")
                lon = data.get("lon")
                result.update(
                    {
                        "hostname": data.get("reverse") or None,
                        "asn": asn,
                        "isp": data.get("isp") or None,
                        "country": data.get("country") or None,
                        "country_code": data.get("countryCode") or None,
                        "region": data.get("regionName") or None,
                        "city": data.get("city") or None,
                        "lat": lat,
                        "lon": lon,
                        "lat_dms": _format_dms(lat, True),
                        "lon_dms": _format_dms(lon, False),
                    }
                )
                _geo_cache[ip] = (time.monotonic(), result)
    except (httpx.HTTPError, ValueError) as exc:
        log.warning("Geo lookup failed for %s: %s", ip, exc)

    return result
