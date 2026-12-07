"""The generated models read enum values this SDK version does not list yet."""

from __future__ import annotations

import pytest
from pydantic import TypeAdapter, ValidationError

from solvapay._generated import models

OPTION = {"amount": 125000, "currency": "SEK", "accounts": [], "reference": {"scheme": "none"}}


def test_a_new_payment_option_type_is_read_as_a_string() -> None:
    option = models.SdkInvoicePaymentOption.model_validate({**OPTION, "type": "mobile_wallet"})
    assert option.type == "mobile_wallet"


def test_a_listed_value_still_reads() -> None:
    option = models.SdkInvoicePaymentOption.model_validate({**OPTION, "type": "bank_transfer"})
    assert option.type == "bank_transfer"


def test_a_new_webhook_event_type_is_read_as_a_string() -> None:
    assert models.WebhookEventType.model_validate("invoice.refunded").root == "invoice.refunded"


def test_agent_answers_stay_strict() -> None:
    # TypeScript refuses a value these answers do not list; so does every language.
    with pytest.raises(ValidationError):
        models.Result.model_validate({"callRef": "call_1", "result": "new_result"})
    with pytest.raises(ValidationError):
        models.AuthorizeCallResponseDto.model_validate(
            {"status": "refused", "callRef": "call_1", "message": "No", "reason": "new_reason"}
        )


def test_a_union_member_enum_stays_strict() -> None:
    # telephone is a pattern or the empty string: the empty-string member must not open.
    with pytest.raises(ValidationError):
        models.CreateCustomerRequest.model_validate({"email": "a@b.co", "telephone": "12"})


def test_union_members_told_apart_by_a_reason_still_are() -> None:
    # Both Skipped members have debited: false; only the reason tells them apart.
    answer = models.UsageRecordResponse.model_fields["credit_debit"].annotation
    skipped = TypeAdapter(answer).validate_python({"debited": False, "reason": "record_failed"})
    assert isinstance(skipped, models.CostDebitSkippedResponse)


def test_union_members_are_still_told_apart_by_their_status() -> None:
    # The status picks the member, so it stays strict: an unknown one matches none.
    with pytest.raises(ValidationError):
        models.AuthorizeCallResponseDto.model_validate(
            {"status": "paused", "callRef": "call_1", "message": "No", "reason": "deny"}
        )
