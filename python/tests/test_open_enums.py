"""The generated models read enum values this SDK version does not list yet."""

from __future__ import annotations

import pytest
from pydantic import ValidationError

from solvapay._generated import models

OPTION = {"amount": 125000, "currency": "SEK", "accounts": [], "reference": {"scheme": "none"}}


def test_a_new_payment_option_type_is_read_as_a_string() -> None:
    option = models.SdkInvoicePaymentOption.model_validate({**OPTION, "type": "mobile_wallet"})
    assert option.type == "mobile_wallet"


def test_a_listed_value_still_reads() -> None:
    option = models.SdkInvoicePaymentOption.model_validate({**OPTION, "type": "bank_transfer"})
    assert option.type == "bank_transfer"


def test_a_new_refusal_reason_keeps_the_refused_member() -> None:
    answer = models.AuthorizeCallResponseDto.model_validate(
        {"status": "refused", "callRef": "call_1", "message": "No", "reason": "new_reason"}
    )
    assert isinstance(answer.root, models.AuthorizeCallResponseDto2)
    assert answer.root.reason == "new_reason"


def test_union_members_are_still_told_apart_by_their_status() -> None:
    # The status picks the member, so it stays strict: an unknown one matches none.
    with pytest.raises(ValidationError):
        models.AuthorizeCallResponseDto.model_validate(
            {"status": "paused", "callRef": "call_1", "message": "No", "reason": "deny"}
        )
