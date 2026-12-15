"""The details the SDK sends when it creates a customer for a merchant's user.

- With no email, the customer gets one made up from the user id: the same
  address every time for the same id, so the API's unique email index also
  covers two first calls at once, and an id with characters an address can't
  hold (``auth0|…``) still gives a valid one.
- A name is sent only when the API would accept it. Identity providers often
  set the name to the email address or a username; the API takes letters,
  numbers, spaces and ``. , ' " & / ( ) + : -``, up to 100 characters. Another
  name is left out, with a warning, and the customer is created without one.

Same rules as TypeScript's ``customer-details.ts``; the conformance case
``customer-details-from-sign-in`` keeps them in step.
"""

from __future__ import annotations

import hashlib
import logging
import unicodedata

logger = logging.getLogger("solvapay")

_MADE_UP_EMAIL_DOMAIN = "auto-created.local"
_NAME_PUNCTUATION = frozenset(" .,'\"&/()+:-")
_NAME_MAX_LENGTH = 100


def made_up_email(user_id: str) -> str:
    """``user-<first 32 hex characters of sha256(id)>@auto-created.local``."""
    digest = hashlib.sha256(user_id.encode("utf-8")).hexdigest()
    return f"user-{digest[:32]}@{_MADE_UP_EMAIL_DOMAIN}"


def accepted_name(name: str | None) -> str | None:
    """The name trimmed, or None when there is none or the API would refuse it."""
    trimmed = (name or "").strip()
    if not trimmed:
        return None
    # The API counts length in UTF-16 code units, as JavaScript does.
    if len(trimmed.encode("utf-16-le")) // 2 > _NAME_MAX_LENGTH:
        return None
    for char in trimmed:
        if char in _NAME_PUNCTUATION or unicodedata.category(char)[0] in ("L", "N"):
            continue
        return None
    return trimmed


def name_to_send(name: str | None, user_id: str) -> str | None:
    """``accepted_name``, with a warning when a name is left out."""
    accepted = accepted_name(name)
    if (name or "").strip() and accepted is None:
        logger.warning(
            "Creating customer for %s without a name: SolvaPay takes letters, numbers, "
            "spaces and . , ' \" & / ( ) + : - (up to 100 characters)",
            user_id,
        )
    return accepted
