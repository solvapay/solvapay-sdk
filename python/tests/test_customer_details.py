import pytest

from solvapay._customer_details import accepted_name, made_up_email


def test_made_up_email_is_the_first_32_hex_characters_of_sha256() -> None:
    assert made_up_email("auth0|6b20") == "user-94c507363dda587067b7ed0c58ade8dd@auto-created.local"


@pytest.mark.parametrize(
    ("name", "sent"),
    [
        ("Alex Developer", "Alex Developer"),
        ("  Ada  ", "Ada"),
        ("José Ñúñez", "José Ñúñez"),
        ("李小龙", "李小龙"),
        ("O'Brien-Smith (Ops)", "O'Brien-Smith (Ops)"),
        ("x" * 100, "x" * 100),
    ],
)
def test_names_the_api_takes_are_sent_trimmed(name: str, sent: str) -> None:
    assert accepted_name(name) == sent


@pytest.mark.parametrize(
    "name", ["alex@example.com", "ada_l", "Hi!", "a|b", "x" * 101, "😀" * 51, "   ", "", None]
)
def test_other_names_are_left_out(name: str | None) -> None:
    assert accepted_name(name) is None


def test_a_lone_surrogate_is_refused_not_raised() -> None:
    assert accepted_name("Bob\ud800") is None
    assert made_up_email("auth0|\ud800").endswith("@auto-created.local")
