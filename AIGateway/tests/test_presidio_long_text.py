"""Self-contained tests for PII scans of long text.

The language model's memory grows with the text it reads at once, so it reads a
long text in pieces; Presidio's patterns run on the whole text. These tests use
the real engine and compare with a scan where the model reads everything at
once. No live services."""

import os
import random
import sys
import time

import pytest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

import services.guardrail_service as gs  # noqa: E402
import services.presidio_engine as pe  # noqa: E402

SIZE = pe.PII_SCAN_CHARS
OVERLAP = pe.PII_SCAN_OVERLAP
CUT = SIZE - OVERLAP // 2  # where the first two pieces meet
FILLER = "The report was sent before the meeting and we discussed the budget. "


@pytest.fixture(scope="module", autouse=True)
def engine():
    if not pe.is_available() or pe._missing_spacy_models():
        pytest.skip("Presidio or its spaCy model is not installed")
    pe.warm_up()


@pytest.fixture
def reads(monkeypatch):
    """Length of every text the language model is given."""
    lengths = []
    process_text = pe._analyzer.nlp_engine.process_text

    def record(text, language):
        lengths.append(len(text))
        return process_text(text, language)

    monkeypatch.setattr(pe._analyzer.nlp_engine, "process_text", record)
    return lengths


def _place(value: str, at: int, length: int = SIZE + 3 * OVERLAP) -> str:
    """Ordinary text of `length` characters with value at `at`."""
    filler = FILLER * (length // len(FILLER) + 1)
    return filler[: at - 1] + " " + value + " " + filler[at + len(value) + 1 : length]


def _read_at_once(monkeypatch, text, entities=None):
    with monkeypatch.context() as m:
        m.setattr(pe, "PII_SCAN_CHARS", pe.PII_MAX_CHARS)
        return pe.analyze_text(text, entities)


@pytest.mark.parametrize("length", [100, SIZE])
def test_a_text_that_fits_is_read_in_one_go(reads, length):
    pe.analyze_text((FILLER * length)[:length], ["PERSON"])
    assert reads == [length]


@pytest.mark.parametrize("length", [SIZE + 1, 3 * SIZE, 5 * SIZE + 123])
def test_the_model_never_reads_a_long_text_at_once(reads, length):
    pe.analyze_text((FILLER * length)[:length], ["PERSON"])
    assert max(reads) <= SIZE
    assert sum(reads) == length + OVERLAP * (len(reads) - 1)


def test_mixed_text_gives_what_reading_it_at_once_gives(monkeypatch):
    r = random.Random(7)
    values = [
        "Maria Garcia lives in Toronto.", "Email jane.miller@example.com.", "Call (212) 555-0187.",
        "Card 4111 1111 1111 1111.", "IBAN DE89 3704 0044 0532 0130 00.", "Host 10.0.12.7 is down.",
        "My social security number is 536-22-8134.", "See https://example.com/a?b=c on 4 March 2026.",
    ]
    text = "".join(FILLER * r.randint(0, 3) + r.choice(values) + r.choice([" ", "\n"]) for _ in range(450))
    assert len(text) > 3 * SIZE
    found = pe.analyze_text(text)
    assert len(found) > 450
    assert found == _read_at_once(monkeypatch, text)


def test_a_name_is_found_once_wherever_it_falls_around_a_cut():
    sentence = "Yesterday Maria Garcia signed the contract."
    for at in [*range(CUT - 40, CUT + 10, 7), SIZE - OVERLAP - 12, SIZE - 12]:
        found = pe.analyze_text(_place(sentence, at), ["PERSON"])
        assert [(d["start"], d["text"]) for d in found] == [(at + 10, "Maria Garcia")], at


@pytest.mark.parametrize(
    "entity, value",
    [
        ("URL", "https://bucket.example.com/f?token=" + "8n2mfmpqhq970mif" * 160),
        ("EMAIL_ADDRESS", "a" * 2500 + "@example.com"),
        ("EMAIL_ADDRESS", "jane@" + "mail." * 500 + "example.com"),
    ],
)
def test_a_value_longer_than_the_overlap_is_masked_whole(entity, value):
    rule = {"id": 1, "guardrail_type": "pii", "name": "PII", "config": {"entities": {entity: "mask"}},
            "scope": "input", "action": "mask"}
    for at in range(SIZE - OVERLAP - 2400, SIZE + 1, 600):
        text = _place(value, at)
        masked = gs.mask_text(text, [rule], {})
        assert masked == text.replace(value, f"<{entity}>"), at


def test_back_to_back_numbers_stay_aligned_after_a_cut():
    card = "4111 1111 1111 1111"
    found = pe.analyze_text("Cards: " + f"{card} " * 1500, ["CREDIT_CARD"])
    assert [d["text"] for d in found] == [card] * 1500


def test_words_before_a_cut_count_as_context():
    # "social security number" raises the score of the number after it.
    near = pe.analyze_text("My social security number is 536-22-8134", ["US_SSN"])[0]["score"]
    alone = pe.analyze_text("536-22-8134", ["US_SSN"])
    assert not alone or alone[0]["score"] < near
    value = "My social security number is" + " " * 600 + "536-22-8134"
    for at in (CUT - 620, CUT - 300, CUT - 20):
        assert [d["score"] for d in pe.analyze_text(_place(value, at), ["US_SSN"])] == [near], at


@pytest.mark.parametrize("unbroken", ["x" * (3 * SIZE), " " * (3 * SIZE), "日本語" * SIZE])
def test_text_without_word_breaks_can_be_scanned(unbroken):
    # Every match looks up the word it starts in, so the words must reach the end.
    found = pe.analyze_text(unbroken + " 536-22-8134", ["US_SSN"])
    assert [d["text"] for d in found] == ["536-22-8134"]


@pytest.mark.parametrize("value", ["jane@example.com", "+33612345678"])
def test_a_value_joined_to_one_very_long_word_can_be_scanned(value):
    # The word starts in the first piece and runs through all of them.
    assert pe.analyze_text("x" * (3 * SIZE) + "=" + value, ["URL", "PHONE_NUMBER"])


PII_RULE = {"id": 1, "guardrail_type": "pii", "name": "PII", "config": {}, "scope": "input", "action": "mask"}


def _assert_refused(text, on_error):
    result = gs.scan_text(text, [PII_RULE, {**PII_RULE, "id": 2}], {"pii_on_error": on_error})
    assert result.blocked
    assert [(d.guardrail_id, d.matched_text) for d in result.detections] == [(1, "Text too long to check")]


def test_text_over_the_limit_is_refused_unread(reads):
    with pytest.raises(pe.PiiTextTooLong):
        pe.analyze_text(" " * (pe.PII_MAX_CHARS + 1), ["EMAIL_ADDRESS"])
    assert reads == []


@pytest.mark.parametrize("on_error", ["block", "allow"])
def test_text_over_the_limit_is_blocked_whatever_scan_on_error_says(on_error):
    _assert_refused(" " * (pe.PII_MAX_CHARS + 1), on_error)


@pytest.mark.parametrize("on_error", ["block", "allow"])
def test_a_scan_out_of_time_is_blocked_whatever_scan_on_error_says(monkeypatch, on_error):
    monkeypatch.setattr(pe, "PII_SCAN_SECONDS", -1.0)
    _assert_refused(_place("jane@example.com", SIZE), on_error)


def test_a_scan_out_of_time_stops_between_pieces(monkeypatch, reads):
    now = [0.0]
    monkeypatch.setattr(pe.time, "monotonic", lambda: now[0])
    process_text = pe._analyzer.nlp_engine.process_text

    def slow(text, language):
        now[0] += 20
        return process_text(text, language)

    monkeypatch.setattr(pe._analyzer.nlp_engine, "process_text", slow)
    with pytest.raises(pe.PiiTextTooLong):
        pe.analyze_text((FILLER * SIZE)[: 5 * SIZE])
    assert len(reads) == 2


def test_a_scan_out_of_time_stops_between_recognizers(monkeypatch):
    checks = []

    def check(deadline):
        checks.append(deadline)
        if len(checks) > 4:  # two pieces, then two recognizers
            raise pe.PiiTextTooLong()

    monkeypatch.setattr(pe, "_check_deadline", check)
    with pytest.raises(pe.PiiTextTooLong):
        pe.analyze_text((FILLER * SIZE)[: SIZE + 100], deadline=7.0)
    assert checks == [7.0] * 5


def test_a_text_the_model_reads_in_one_go_is_never_out_of_time():
    found = pe.analyze_text("Mail jane@example.com", ["EMAIL_ADDRESS"], deadline=0.0)
    assert [d["text"] for d in found] == ["jane@example.com"]


def test_a_scan_that_ends_late_is_refused(monkeypatch):
    # Nothing checks the time after the last recognizer has started.
    now = [0.0]
    monkeypatch.setattr(pe.time, "monotonic", lambda: now[0])
    analyze = pe._analyzer.analyze

    def late(**kwargs):
        results = analyze(**kwargs)
        now[0] = pe.PII_SCAN_SECONDS + 1
        return results

    monkeypatch.setattr(pe._analyzer, "analyze", late)
    with pytest.raises(pe.PiiTextTooLong):
        pe.analyze_text(_place("jane@example.com", SIZE))


@pytest.mark.parametrize("unit", ["::1 ", "10.0.0.1:8080 ", "=", ":", "#=", "_", "=_", "=" * 499 + "_", "[2001:db8::1]:443 "])
def test_a_short_text_is_never_slow(unit):
    started = time.process_time()
    pe.analyze_text((unit * SIZE)[:SIZE])
    assert time.process_time() - started < 20  # each takes a few seconds at most; each took minutes


@pytest.mark.parametrize("on_error", ["block", "allow"])
def test_a_pattern_out_of_time_blocks(monkeypatch, on_error):
    monkeypatch.setattr(pe, "PII_PATTERN_SECONDS", 0.05)
    _assert_refused("a." * 2500, on_error)


def test_values_next_to_a_long_run_of_punctuation_are_found():
    text = "Maria Garcia " + "=" * 3000 + "jane@example.com" + "-" * 3000 + "+33612345678"
    found = {(d["entity_type"], d["text"]) for d in pe.analyze_text(text)}
    assert {("PERSON", "Maria Garcia"), ("EMAIL_ADDRESS", "jane@example.com"), ("EU_PHONE", "+33612345678")} <= found


def test_the_caller_is_told_the_text_is_too_long():
    result = gs.scan_text(" " * (pe.PII_MAX_CHARS + 1), [PII_RULE], {})
    assert result.block_reason == "pii: text too long to check"


@pytest.mark.parametrize("on_error", ["block", "allow"])
def test_template_values_share_one_time_limit_and_stop_at_it(monkeypatch, on_error):
    calls = []

    def analyze(text, deadline, **_kwargs):
        calls.append(deadline)
        if len(calls) == 3:
            raise pe.PiiTextTooLong()
        return []

    monkeypatch.setattr(pe, "analyze_text", analyze)
    result = gs.scan_text("a b c d e f", [PII_RULE], {"pii_on_error": on_error}, within=[(0, 1), (4, 5), (8, 9)])
    assert result.blocked
    assert len(calls) == 3 and len(set(calls)) == 1


def _scans_until_blocked(monkeypatch, seconds_each, rules, text, within):
    now, calls = [0.0], []
    monkeypatch.setattr(gs.time, "monotonic", lambda: now[0])

    def analyze(text, **_kwargs):
        calls.append(text)
        now[0] += seconds_each
        return []

    monkeypatch.setattr(pe, "analyze_text", analyze)
    result = gs.scan_text(text, rules, {"pii_on_error": "allow"}, within=within)
    assert result.blocked and result.block_reason == "pii: text too long to check"
    return len(calls)


def test_many_short_template_values_cannot_pass_the_time_limit(monkeypatch):
    values = [(i, i + 1) for i in range(0, 200, 2)]
    assert _scans_until_blocked(monkeypatch, 4, [PII_RULE], "a " * 100, values) == 8  # 32 seconds


def test_many_rules_cannot_pass_the_time_limit(monkeypatch):
    rules = [{**PII_RULE, "id": i} for i in range(50)]
    assert _scans_until_blocked(monkeypatch, 4, rules, "short", None) == 8


@pytest.mark.parametrize("failing_call", [2, 3])
def test_a_template_too_long_to_check_in_context_blocks(monkeypatch, failing_call):
    # Call 1 scans the value, 2 the template without it, 3 the template with it.
    calls = []

    def analyze(text, **_kwargs):
        calls.append(text)
        if len(calls) == failing_call:
            raise pe.PiiTextTooLong()
        return []

    monkeypatch.setattr(pe, "analyze_text", analyze)
    assert gs.scan_text("mail bob now", [PII_RULE], {"pii_on_error": "allow"}, within=[(5, 8)]).blocked


def test_masking_can_be_given_more_time_than_a_request(monkeypatch):
    monkeypatch.setattr(pe, "PII_SCAN_SECONDS", -1.0)
    rule = {**PII_RULE, "config": {"entities": {"EMAIL_ADDRESS": "mask"}}, "action": "mask"}
    text = _place("jane@example.com", SIZE)
    with pytest.raises(gs.GuardrailScanError):
        gs.mask_text(text, [rule], {})
    assert "jane@example.com" not in gs.mask_text(text, [rule], {}, pii_seconds=300)


def test_a_strict_scan_out_of_time_raises(monkeypatch):
    monkeypatch.setattr(pe, "PII_SCAN_SECONDS", -1.0)
    with pytest.raises(gs.GuardrailScanError):
        gs.mask_text(_place("jane@example.com", SIZE), [PII_RULE], {})
