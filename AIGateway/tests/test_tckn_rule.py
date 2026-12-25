"""A Turkish identity number with correct check digits is found at any score
threshold; another 11-digit number only at a low one. No live services."""

import os
import sys

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import services.presidio_engine as pe  # noqa: E402

RULE = next(r for r in pe._get_custom_recognizers() if r.supported_entities == ["TR_TCKN"])


def _score(number):
    [hit] = RULE.analyze(f"TC: {number}", ["TR_TCKN"])
    return hit.score


@pytest.mark.parametrize("number", ["10000000146", "12345678950"])
def test_a_valid_number_has_the_full_score(number):
    assert _score(number) == 1.0


@pytest.mark.parametrize("number", ["12345678901", "10000000147", "10000000156"])
def test_a_number_that_fails_the_check_digits_keeps_the_pattern_score(number):
    assert _score(number) == 0.6


@pytest.mark.parametrize("threshold", [0.6, 0.7, 0.8])
def test_the_scan_blocks_a_valid_number_at_every_shipped_threshold(threshold):
    if not pe.is_available() or pe._missing_spacy_models():
        pytest.skip("Presidio or its spaCy model is not installed")

    def found(number):
        hits = pe.analyze_text(f"TC: {number}", ["TR_TCKN"], score_thresholds={"ALL": threshold})
        return [h["text"] for h in hits]

    assert found("10000000146") == ["10000000146"]
    assert found("12345678901") == ([] if threshold > 0.6 else ["12345678901"])
