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
from collections.abc import Awaitable, Callable

logger = logging.getLogger("solvapay")

_MADE_UP_EMAIL_DOMAIN = "auto-created.local"
_NAME_PUNCTUATION = frozenset(" .,'\"&/()+:-")
_NAME_MAX_LENGTH = 100


def made_up_email(user_id: str, unique: int | None = None) -> str:
    """``user-<first 32 hex characters of sha256(id)>@auto-created.local``.

    With a ``unique`` number (the clock in ms), ``user-<hex>.<unique>@…``: for the
    one case where another user's customer holds the plain address.
    """
    digest = hashlib.sha256(user_id.encode("utf-8", "surrogatepass")).hexdigest()
    local = f"user-{digest[:32]}" if unique is None else f"user-{digest[:32]}.{unique}"
    return f"{local}@{_MADE_UP_EMAIL_DOMAIN}"


def accepted_name(name: str | None) -> str | None:
    """The name trimmed, or None when there is none or the API would refuse it."""
    trimmed = (name or "").strip()
    if not trimmed:
        return None
    # The API counts length in UTF-16 code units, as JavaScript does.
    if len(trimmed.encode("utf-16-le", "surrogatepass")) // 2 > _NAME_MAX_LENGTH:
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


async def resolve_made_up_email(
    key: str,
    *,
    has_external_ref: bool,
    create_first: bool,
    now_ms: Callable[[], int],
    create: Callable[[str], Awaitable[str]],
    is_conflict: Callable[[Exception], bool],
    find_by_email: Callable[[str], Awaitable[tuple[str, str | None] | None]],
    link: Callable[[str], Awaitable[None]],
) -> str | None:
    """Resolves a create conflict with the made-up email for ``key`` (the user id).

    Only the made-up email is linked this way: nobody else can claim it, while an
    email from a sign-in may be unverified, and linking by it would hand this user
    another person's customer.

    - ``create_first`` (a given email conflicted): create with the made-up email.
    - A customer already holding the made-up email with no user id, or this one, is
      this user's; ``link`` gives it the user id when there is one and it has none.
    - One linked to another user keeps the address: create once with a unique
      made-up address instead.

    None when no customer holds the made-up email.
    """
    email = made_up_email(key)
    if create_first:
        try:
            return await create(email)
        except Exception as error:
            if not is_conflict(error):
                raise
    holder = await find_by_email(email)
    if holder is None:
        return None
    reference, holder_external_ref = holder
    if not holder_external_ref or holder_external_ref == key:
        if has_external_ref and not holder_external_ref:
            await link(reference)
        return reference
    return await create(made_up_email(key, now_ms()))
