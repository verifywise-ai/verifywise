"""The EU phone rule finds European numbers as people write them, whole: a
number found only in part would leave its last digits readable after masking.
Runs the rule through Presidio's own matching. No spaCy model is loaded. No live
services."""

import os
import sys

import phonenumbers
import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from services.presidio_engine import EU_PHONE_DIGITS, _get_custom_recognizers  # noqa: E402

RULE = next(r for r in _get_custom_recognizers() if r.supported_entities == ["EU_PHONE"])
LANDLINE, MOBILE = phonenumbers.PhoneNumberType.FIXED_LINE, phonenumbers.PhoneNumberType.MOBILE


def _find(text):
    return [text[r.start:r.end] for r in RULE.analyze(text, ["EU_PHONE"])]


@pytest.mark.parametrize(
    "number",
    [
        "+49 30 123 4567", "+49 (0)30 1234567", "+49 (30) 1234567", "+49-30-1234567", "+49 30/1234567",
        "+49 30 / 1234567", "+49 30 - 1234567", "+49 30 \u2013 1234567", "+49\u201130\u20111234567",
        "+33 6 12 34 56 78", "+33 (0)6 12 34 56 78", "+33.6.12.34.56.78", "+33612345678", "+33\u00a01 42 68 53 00",
        "+44 20 7946 0958", "+44 (0)20 7946 0958", "+44 7911 123456", "+34 91 123 45 67", "+39 06 1234 5678",
        "+31 20 123 4567", "+32 470 12 34 56", "+43 660 1234567", "+41 44 668 18 00", "+90 (532) 555 01 23",
        "+48 22 123 45 67", "+46 70 123 45 67", "+47 22 12 34 56", "+45 32 12 34 56", "+358 40 123 4567",
        # The trunk 0 kept, with and without brackets.
        "+4407911123456", "+44 07911 123456", "+44 (020) 7946 0958", "+33 06 12 34 56 78", "+330612345678",
        "+31 0612345678", "+90 0532 555 01 23",
        # Longer than most.
        "+498912345678901", "+49 89 1234567890", "+44 800 1111", "+358 9 1234",
    ],
)
def test_a_number_is_found_whole(number):
    assert _find(f"Call {number}, please") == [number]


@pytest.mark.parametrize("code", EU_PHONE_DIGITS)
@pytest.mark.parametrize("kind", [LANDLINE, MOBILE])
@pytest.mark.parametrize("form", ["E164", "INTERNATIONAL", "with 0", "with (0)"])
def test_example_numbers_of_every_country_are_found_whole(code, kind, form):
    region = phonenumbers.region_code_for_country_code(int(code))
    example = phonenumbers.example_number_for_type(region, kind)
    if form.startswith("with"):
        if code == "39":
            pytest.skip("Italian numbers have no trunk 0")
        zero = form.removeprefix("with ")
        number = phonenumbers.format_number(example, phonenumbers.PhoneNumberFormat.INTERNATIONAL)
        number = number.replace(" ", f" {zero}", 1)
    else:
        number = phonenumbers.format_number(example, getattr(phonenumbers.PhoneNumberFormat, form))
    assert _find(number) == [number]


@pytest.mark.parametrize(
    "text, found",
    [
        ("+33 6 12 34 56 78 12 rue de Rivoli", ["+33 6 12 34 56 78"]),
        ("+47 912 34 567 for 8 people", ["+47 912 34 567"]),
        ("+49 30 1234567\n2026 report", ["+49 30 1234567"]),
        ("+44 is the code", []),
        ("up +33 12 this year", []),
        ("+1 212 555 0187", []),
        ("0049301234567", []),
    ],
)
def test_what_is_not_part_of_a_number_is_left_alone(text, found):
    assert _find(text) == found
