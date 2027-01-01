"""AdSense configuration and server-side ad/blocker context.

The publisher ID is fixed to the Fileora AdSense account but can be overridden
by the ``ad_adsense_client`` setting. Entitlements are authoritative: paid
tiers, verified subscriptions and administrators are ad-free and must never
receive the AdSense script or the ad-block probe/gate payload.
"""

from __future__ import annotations

import logging
from typing import Any

from .entitlements import entitlements

logger = logging.getLogger(__name__)

#: Fileora's production AdSense publisher account. Used whenever the admin
#: setting is empty so ad serving never silently breaks.
DEFAULT_ADSENSE_CLIENT = "ca-pub-9399625968173273"

#: Exact Auto Ads loader URL required by AdSense.
ADSENSE_LOADER_URL = (
    "https://pagead2.googlesyndication.com/pagead/js/adsbygoogle.js"
)


def adsense_loader_src(client: str = DEFAULT_ADSENSE_CLIENT) -> str:
    """Return the exact Auto Ads script ``src`` for a publisher client."""
    return f"{ADSENSE_LOADER_URL}?client={client}"


def configured_adsense_client() -> str:
    """Resolve the publisher ID from admin settings, config, then default.

    The settings table is the operator-facing source (Admin → Ads). A database
    outage or missing row must not break page rendering, so any failure falls
    back to the canonical publisher ID.
    """
    client = ""
    try:
        from .db import get_db, setting

        client = (setting(get_db(), "ad_adsense_client", "") or "").strip()
    except Exception:  # pragma: no cover - depends on database availability
        client = ""
    if not client:
        try:
            from flask import current_app

            client = str(current_app.config.get("ADSENSE_CLIENT") or "").strip()
        except Exception:  # pragma: no cover - outside request/app context
            client = ""
    return client or DEFAULT_ADSENSE_CLIENT


def ad_context(user: dict[str, Any] | None) -> dict[str, Any]:
    """Build the template context controlling ads and the blocker guard.

    Returns ``show_ads=False`` (and no publisher client) for every ad-free
    session. Anonymous visitors and free-tier accounts get Auto Ads plus the
    client-side ad-block guard.
    """
    try:
        from flask import current_app

        ent = entitlements(user, current_app)
        ad_free = bool(ent.get("adFree"))
    except Exception:
        # Entitlement resolution is read-only over the user row/config, but a
        # failure must never lock a page. Fail toward the free/guest ad
        # experience rather than suppressing ads for an unknown paid user.
        logger.debug("Ad entitlement resolution failed; defaulting to free ads", exc_info=True)
        ad_free = False

    if ad_free:
        return {
            "ad_free": True,
            "show_ads": False,
            "adsense_client": "",
            "adsense_src": "",
        }

    client = configured_adsense_client()
    return {
        "ad_free": False,
        "show_ads": True,
        "adsense_client": client,
        "adsense_src": adsense_loader_src(client),
    }
