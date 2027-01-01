"""Unit tests for the positions of a text's characters (services/text_positions.py)."""

import json
import random
import re
import sys
import time
import unicodedata

import pytest

from services import text_positions
from services.text_positions import (
    MAX_ESCAPED, Json, Masked, Named, Reading, is_plain_key, looks_like_a_secret, names_a_secret, unique_names,
    visible,
)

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
    for depth in range(MAX_ESCAPED + 2):
        read = "w" in _parts(text)
        assert read == (depth <= MAX_ESCAPED)
        text = json.dumps({"v": text})


def test_what_stands_under_the_key_of_a_secret():
    text = '{"password": {"a b": [1, "x"], "c": "<PERSON>"}, "d": 2, "secret": "y", "token": "<PERSON>", "pwd": [], "e": "z"}'
    boxes = Json.of(text, PLACEHOLDERS).boxes
    assert [text[b.start : b.end] for b in boxes if b.secret] == ['{"a b": [1, "x"], "c": "<PERSON>"}', "y"]
    assert [text[b.start : b.end] for b in boxes if b.plain_key] == ["password", "d", "secret", "token", "pwd", "e"]
    assert Masked(text, PLACEHOLDERS).result() == (
        '{"password": "[redacted]", "d": 2, "secret": "[redacted]", "token": "<PERSON>", "pwd": [], "e": "z"}'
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


@pytest.mark.parametrize("key, named", [
    *((key, Named.ALWAYS) for key in (
        "password", "db_password", "dbPassword", "DBPassword", "userpassword", "passwords", "password2", "passwd", "pwd",
        "authorization", "Proxy-Authorization", "secret", "client_secret", "clientSecret", "token", "access_token", "refreshToken",
        "api_key", "apiKey", "API_KEY", "x-api-key", "openaiApiKey", "secret_key", "secretKey", "aws_secret_access_key",
        "accessKey", "private-key", "privateKey", "--password", "x" * 300 + "_secret",
        # Any other key, however it is written.
        "ssh_key", "sshKey", "SSH-KEY", "signing_key", "signingKey", "encryption_key", "master_key", "masterkey", "license_key",
        "tls_key", "tlskey", "ssh_keys", "tls.key", "webhook_key2", "x" * 300 + "_key",
        # A capital in the wrong place hides nothing.
        "passWord", "PassWord", "PassWd", "db_passWord", "pAssword", "apIKey",
        # Without a separator too.
        "webhookkey", "DEPLOYKEY", "webhookkey2", "passkey", "x.deploykey", "my_monkeykey",
    )),
    *((key, Named.UNLESS_A_NUMBER) for key in ("max_token", "maxToken", "num_token", "num-token", "min_token", "total_token", "input_token")),
    *((key, Named.IF_IT_LOOKS_LIKE_ONE) for key in (
        "key", "Key", "key2", "sort_key", "sortKey", "sort-key", "SORT_KEY", "primary-key", "foreign_key", "partitionKey", "cache_key",
        "public_key", "publicKey", "Idempotency-Key", "object_key", "row_key", "groupKey",
        "sortkey", "PRIMARYKEY", "hot_key", "hotKey", "event.shiftKey", "ctrlKey",
    )),
    *((key, Named.NO) for key in (
        "max_tokens", "num_tokens", "token_count", "token_limit", "keys", "monkey", "keyboard", "author", "password_hint", "note", "",
        "Monkey", "turkey", "hockey", "whiskey", "donkey", "jockey", "brass_monkey", "hotkey", "event.shiftkey", "CTRLKEY",
    )),
])
def test_the_names_of_secrets(key, named):
    assert names_a_secret(key) is named


@pytest.mark.parametrize("value, looks", [
    ("abc123def456xx", True), ("AbCdEfGhIjKl", True), ("eyJhbGciOi.eyJzdWIi.abc1", True), ("created_at", False), ("two words", False),
    ("reports/q3.csv", False), ("/data/2026/Report-12.json", False), ("a9x8b7c6d5e4.json", True), ("", False),
    # All of it counts, not only how it begins.
    ("ab$abc123def456", True), ("two abc123def456xx words", True), ("a!b#c1d%e2f&g3", True), ("a!b#c1", False),
    ("see reports/2026/q3.csv or created_at", False), ("-----BEGIN EC PRIVATE KEY-----\nabc", True), ("-----BEGIN PRIVATE", False),
    # Ordinary, also at the end of a sentence; what goes on after it is not.
    ("reports/q3.csv.", False), ("(see reports/2026/q3.csv),", False), ("2026-12-24T10:00:00Z", False), ("2026-12-24T10:00:00.123+01:00.", False),
    ("20261224T100000Z", False), ("2026-12-24T10:00:00Zab", True), ("2026-12-24T10:00:00Z.ab1", True), ("reports/q3.csv=ab", True),
])
def test_what_looks_like_a_secret(value, looks):
    assert looks_like_a_secret(value) is looks


def test_every_format_character_is_hidden_and_no_visible_one():
    kept = [c for c in map(chr, range(sys.maxunicode + 1)) if visible(c) == c]
    hidden = set(map(chr, range(sys.maxunicode + 1))) - set(kept)
    assert not [c for c in kept if unicodedata.category(c) == "Cf"]
    assert {"\x00", *map(chr, range(0xFE00, 0xFE10)), *map(chr, range(0xE0100, 0xE01F0)), "\u180b", "\u034f"} <= hidden
    # Besides those: characters that have no shape of their own, and unassigned ones among them.
    others = {c for c in hidden if unicodedata.category(c) not in ("Cf", "Cn", "Cc")}
    assert all("VARIATION SELECTOR" in unicodedata.name(c) or c in "\u034f\u115f\u1160\u17b4\u17b5\u3164\uffa0" for c in others)
    assert not hidden & set("\t\n\r \xa0\u2028\u3000")
    assert [c for c in kept if unicodedata.category(c) == "Cc"] == ["\t", "\n", "\r"]


@pytest.mark.parametrize("depth", [1, 2, 3])
@pytest.mark.parametrize("char", ["\u200b", "\ufeff", "\x00", "\U000e0101", "\U000e0041"])
def test_an_escaped_hidden_character_is_not_read(depth, char):
    text = f'a \\"{char}b\\{char}é\U0001f600'
    plain = text.replace(char, "")
    for _ in range(depth):
        text, plain = json.dumps(text), json.dumps(plain)
    masked = Masked(text, PLACEHOLDERS)
    assert masked.reading.text == plain
    assert masked.result() == text
    assert masked.reading.origin(0, len(plain)) == (0, len(text))


CODE = [  # \b and \f in them are a backslash and a letter
    r"""{"cmd": "re.compile(r'\\bfoo\\b')"}""", r"C:\projects\boston\frontend\berlin\france",
    r"\\fileserver\britney\finance", r"re.compile(r'\bfoo\b')", r'{"cut off": "\bfoo',
    r'{"in": "{\"re\": \"\\\\bfoo\\\\f\"}"}', r'{"in": "no JSON: \\bfoo"}', r'["\\\\bfoo", "\\n\\f"]',
]


@pytest.mark.parametrize("text", CODE)
def test_a_backslash_before_b_or_f_in_code_stays(text):
    masked = Masked(text, PLACEHOLDERS)
    assert masked.reading.text == masked.result() == text
    assert not masked.read_as_sent()


@pytest.mark.parametrize("escape", [r"\b", r"\f"])
def test_what_is_a_backspace_or_a_form_feed_in_json_is_not_read(escape):
    inner = '{"b": "Ja~ne", "re": "' + "\\" + escape + 'x", "both": "' + "\\\\" + '~"}'
    text = inner
    for _ in range(MAX_ESCAPED):
        masked = Masked(text.replace("~", escape), PLACEHOLDERS)
        assert masked.reading.text == text.replace("~", "")
        assert masked.result() == text.replace("~", escape)
        assert masked.read_as_sent()
        # The same inside a string of JSON.
        text = json.dumps({"in": text})
        escape = json.dumps(escape)[1:-1]


def test_hidden_escapes_take_no_long_time():
    text = "\\" * 200_000 + "u200b" + "\\udb40" * 20_000
    assert Masked(text, PLACEHOLDERS).result() == text


def test_the_hidden_characters_are_those_of_the_ranges_and_found_fast():
    """One by one in the pattern, a text of 1 MB took 2.5 seconds."""
    listed = {code for start, end in text_positions._HIDDEN_RANGES for code in range(start, end + 1)}
    assert {code for code in range(sys.maxunicode + 1) if not visible(chr(code))} == listed
    text = "a\\b " * 50_000

    def seconds():
        began = time.perf_counter()
        visible(text)
        return time.perf_counter() - began

    assert min(seconds() for _ in range(5)) < 0.1
