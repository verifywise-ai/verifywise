"""Unit tests for the positions of a text's characters (services/text_positions.py)."""

import json
import random
import re

import pytest

from services.text_positions import MAX_ESCAPED, Json, Masked, Reading, is_plain_key, names_a_secret, unique_names

PLACEHOLDERS = re.compile(r"(?:<PERSON>|\[redacted\])+")


def _parts(text):
    """What each value and key of a JSON text is, in the order of the text."""
    return [text[box.start : box.end] for box in Json.of(text, PLACEHOLDERS).boxes]


def _replace(text, pattern, new="<PERSON>", unescape=0, **options):
    masked = Masked(text, PLACEHOLDERS)
    for _ in range(unescape):
        assert masked.unescape()
    masked.replace([(*m.span(), new) for m in re.finditer(pattern, masked.reading.text)], **options)
    return masked.result()


def test_a_reading_knows_where_its_characters_came_from():
    reading = Reading.of("ab cd ef").replaced([(3, 5, "xyz")])
    assert reading.text == "ab xyz ef"
    assert [reading.origin(i, i + 1) for i in (0, 3, 5, 7)] == [(0, 1), (3, 5), (3, 5), (6, 7)]
    assert reading.cut(3, 9).origin(0, 6) == (3, 8)
    assert reading.find(6, 8) == (7, 9)
    # A second round still counts in the first text.
    assert reading.replaced([(0, 6, "")]).origin(0, 3) == (5, 8)


@pytest.mark.parametrize("text, undone", [
    (r"a\nb\t\"\\\/", 'a\nb\t"\\/'), (r"\u00e9\ud83d\ude00", "\u00e9\U0001f600"), (r"\ud83d!", "\ufffd!"),
    (r"C:\dir \x41 \u12", None), ("plain", None),
])
def test_escapes_are_undone_once(text, undone):
    reading = Reading.of(text).unescaped()
    assert (reading and reading.text) == undone
    if reading:
        assert reading.origin(0, len(reading.text)) == (0, len(text))


def test_a_placeholder_is_not_read_as_an_escape():
    assert Reading.of(r"\nX").unescaped(re.compile(r"\\nX")) is None


def test_the_parts_of_json():
    assert _parts('{"a": [1, "b c", true, null, ""], "d e": -2.5e3}') == ["a", "1", "b c", "", "d e", "-2.5e3"]
    assert _parts(json.dumps({"x": json.dumps({"y": "z"})})) == ["x", "y", "z"]
    for text in ("plain", '"text"', "12", '{"a": 1', "{a: 1}", "[" * 100_000):
        assert Json.of(text, PLACEHOLDERS) is None


def test_strings_in_strings_are_read_to_a_depth():
    text = '{"v": "w"}'
    for depth in range(MAX_ESCAPED + 1):
        read = "w" in _parts(text)
        assert read == (depth < MAX_ESCAPED)
        text = json.dumps({"v": text})


def test_what_stands_under_the_key_of_a_secret():
    text = '{"password": {"a b": [1, "x"], "c": "<PERSON>"}, "d": 2, "secret": "y", "e": "z"}'
    boxes = Json.of(text, PLACEHOLDERS).boxes
    assert [text[b.start : b.end] for b in boxes if b.secret] == ["a b", "1", "x", "y"]
    assert [text[b.start : b.end] for b in boxes if b.plain_key] == ["password", "c", "d", "secret", "e"]
    assert Masked(text, PLACEHOLDERS).result() == (
        '{"password": {"[redacted]": ["[redacted]", "[redacted]"], "c": "<PERSON>"}, "d": 2, "secret": "[redacted]", "e": "z"}'
    )


def test_a_match_in_an_unescaped_text_is_cut_out_of_the_text_as_sent():
    assert _replace(r"a\nJ\u0061ne\tb", "Jane", unescape=1) == r"a\n<PERSON>\tb"
    assert _replace('{"a":  "J\\u0061ne\\n"}', "Jane", unescape=1) == '{"a":  "<PERSON>\\n"}'


def test_json_stays_json_when_a_match_crosses_its_borders():
    assert _replace('{"a": "x Jane", "b": "Doe y"}', "Jane.*Doe") == '{"a": "x <PERSON>", "b": "<PERSON> y"}'
    assert _replace('{"a": 12345, "b": 6}', "234") == '{"a": "<PERSON>", "b": 6}'
    assert _replace(r'{"a": "Jane\n"}', r"Jane\\") == '{"a": "<PERSON>"}'
    inner = json.dumps({"a": "x"})
    assert json.loads(json.loads(_replace(json.dumps({"i": inner}), "x", 'q"q'))["i"]) == {"a": 'q"q'}


def test_plain_keys_change_only_when_asked():
    assert _replace('{"Jane": "Jane"}', "Jane") == '{"Jane": "<PERSON>"}'
    assert _replace('{"Jane": "Jane"}', "Jane", plain_keys=True) == '{"<PERSON>": "<PERSON>"}'
    assert Masked('{"a": {"b c": 1}}', PLACEHOLDERS).plain_keys() == [(2, 3)]


def test_keys_that_become_the_same_are_numbered():
    assert _replace('{"a b": 1, "c b": 2, "<PERSON>": {"a b": 3}}', "[ac] b") == (
        '{"<PERSON> 2": 1, "<PERSON> 3": 2, "<PERSON>": {"<PERSON>": 3}}'
    )
    assert unique_names([("x", True), ("x", False), ("x", True), ("y", True)]) == ["x 2", "x", "x 3", "y"]


def test_a_later_and_larger_replacement_covers_an_earlier_one():
    masked = Masked("call Jane Doe now", PLACEHOLDERS)
    masked.replace([(5, 9, "<A>")])
    masked.replace([(5, 12, "<B>")])
    assert masked.reading.text == "call <B> now" == masked.result()


def test_random_json_stays_as_sent_or_stays_json():
    rng = random.Random(5)
    pieces = ["Jane", " ", '"', "\\", "\n", "\u00e9", "\U0001f600", "{", "]", ",", "7", "a"]

    def value(depth):
        kind = rng.randrange(5) if depth < 3 else 0
        if kind == 1:
            return [value(depth + 1) for _ in range(rng.randrange(4))]
        if kind == 2:
            return {"".join(rng.choices(pieces, k=3)): value(depth + 1) for _ in range(rng.randrange(4))}
        if kind == 3:
            return json.dumps(value(depth + 1), ensure_ascii=rng.random() < 0.5)
        return rng.choice([1, -2.5, None, True, "".join(rng.choices(pieces, k=5))])

    for _ in range(500):
        text = json.dumps([value(0)], ensure_ascii=rng.random() < 0.5)
        masked = Masked(text, PLACEHOLDERS)
        assert masked.result() == text
        masked.unescape()
        masked.replace([(*m.span(), "<PERSON>") for m in re.finditer(r"Jane.?|7", masked.reading.text)], plain_keys=True)
        json.loads(masked.result())
        if "Jane" not in text and "7" not in text:
            assert masked.result() == text


@pytest.mark.parametrize("key, plain", [
    ("user_id", True), ("a.b-c", True), ("12", True), (3, True), (None, True), ("Jane Doe", False),
    ("536-90-4399", False), ("10.1.2.3", False), (2125550123, False), ("", False), (("a",), False),
])
def test_plain_keys(key, plain):
    assert is_plain_key(key) is plain


@pytest.mark.parametrize("key, secret", [
    ("password", True), ("db_password", True), ("api-key", True), ("token", True), ("x" * 300 + "_secret", True),
    ("max_tokens", False), ("monkey", False), ("note", False), ("", False),
])
def test_the_names_of_secrets(key, secret):
    assert names_a_secret(key) is secret
