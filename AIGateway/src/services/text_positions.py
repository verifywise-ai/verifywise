"""
Where each character of a text came from, so that what is found in a text with its
escapes undone, or inside a JSON string, is replaced in the text as it was sent.
Everything else comes back character for character, and JSON stays JSON.

Used by the log redaction and the scan of answers. Nothing here decides what
personal data is.
"""

import json
import re
from bisect import bisect_left, bisect_right
from collections import Counter
from enum import IntEnum
from typing import Any, Callable, Iterable, NamedTuple, Optional, Sequence

from utils.redaction import redact_secrets

MAX_ESCAPED = 3  # JSON in a string in JSON: how often a text is read with its escapes undone
LONG_NUMBER_DIGITS = 7  # shorter ones are no phone, card or id number
CONTEXT_CHARS = 64  # of a field's name, from each end
_PLAIN_KEY = re.compile(r"[A-Za-z0-9_.-]{1,64}")


# --- Characters nobody sees --------------------------------------------------

# Unicode category Cf, the variation selectors and the other characters that have
# no shape of their own (Default_Ignorable_Code_Point), and the control characters
# but tab, line feed and carriage return. In the middle of a name or a number they
# hide it from every check; between two words they can be all that keeps them
# apart. So a text with them is read with and without them.
_HIDDEN_RANGES = (
    (0x00, 0x08), (0x0B, 0x0C), (0x0E, 0x1F), (0x7F, 0x9F),
    (0x00AD, 0x00AD), (0x034F, 0x034F), (0x0600, 0x0605), (0x061C, 0x061C),
    (0x06DD, 0x06DD), (0x070F, 0x070F), (0x0890, 0x0891), (0x08E2, 0x08E2),
    (0x115F, 0x1160), (0x17B4, 0x17B5), (0x180B, 0x180F), (0x200B, 0x200F),
    (0x202A, 0x202E), (0x2060, 0x206F), (0x3164, 0x3164), (0xFE00, 0xFE0F),
    (0xFEFF, 0xFEFF), (0xFFA0, 0xFFA0), (0xFFF0, 0xFFFB), (0x110BD, 0x110BD),
    (0x110CD, 0x110CD), (0x13430, 0x1343F), (0x1BCA0, 0x1BCA3), (0x1D173, 0x1D17A),
    (0xE0000, 0xE0FFF),
)
# Enumerate code points with re.escape instead of regex ranges so adjacent
# escapes and punctuation cannot be misread as unintended character ranges.
_HIDDEN = re.compile(
    "[" + "".join(re.escape(chr(cp)) for start, end in _HIDDEN_RANGES for cp in range(start, end + 1)) + "]"
)
# One character written as an escape, behind any number of backslashes.
_ESCAPED_AT_ANY_DEPTH = re.compile(
    r"(?<!\\)(\\++)u(?:([dD][89abAB][0-9a-fA-F]{2})(\\++)u([dD][c-fC-F][0-9a-fA-F]{2})|([0-9a-fA-F]{4}))"
)
# \b and \f are read as control characters in a text that is valid JSON. In code
# and in paths they are a backslash and a letter.
_SHORT_ESCAPE = re.compile(r"(?<!\\)(\\++)[bf]")


def visible(text: str) -> str:
    """The text without the characters nobody sees. Tabs and line breaks stay."""
    return _HIDDEN.sub("", text)


def spaced(text: str) -> str:
    """The text with a space for each character nobody sees, so that every
    position stays: to the PII engine some of them are letters."""
    return _HIDDEN.sub(" ", text)


def both_readings(name: str) -> tuple[str, ...]:
    """A name as it was sent, and without the characters nobody sees."""
    return tuple(dict.fromkeys((name, visible(name))))


def field_name(key: Any) -> tuple[str, ...]:
    """The name of a field, cut when it is long. With characters nobody sees in it
    also without them, as either can be the one that says what the value is."""
    if not isinstance(key, str) or not visible(key):
        return ()
    return tuple(
        name if len(name) <= 2 * CONTEXT_CHARS else f"{name[:CONTEXT_CHARS]} {name[-CONTEXT_CHARS:]}"
        for name in both_readings(key)
    )


def _from_pair(high: str, low: str) -> str:
    return chr(0x10000 + ((int(high, 16) - 0xD800) << 10) + int(low, 16) - 0xDC00)


# --- Keys --------------------------------------------------------------------


def digits_in(text: str) -> int:
    return sum(c.isdigit() for c in text)


def is_plain_key(key: Any) -> bool:
    """A field name rather than data. Digits count wherever they are, so that
    536-90-4399 is not one; nor is a name without a letter, such as 10.1.2.3."""
    if not isinstance(key, str):
        return key is None or isinstance(key, (bool, int, float)) and digits_in(str(key)) < LONG_NUMBER_DIGITS
    return (
        _PLAIN_KEY.fullmatch(key) is not None
        and digits_in(key) < LONG_NUMBER_DIGITS
        and (key.isdigit() or any(c.isalpha() for c in key))
        and redact_secrets(key) == key
    )


def unique_names(names: list[tuple[Any, bool]]) -> list[Any]:
    """The names, numbered where one that was changed (True) is taken already."""
    taken = {name for name, changed in names if not changed}
    last: Counter = Counter()
    unique = []
    for name, changed in names:
        new = name
        if changed:
            while new in taken:
                last[name] = max(last[name], 1) + 1
                new = f"{name} {last[name]}"
            taken.add(new)
        unique.append(new)
    return unique


class Named(IntEnum):
    """What the name of a field says about the value under it."""

    NO = 0
    IF_IT_LOOKS_LIKE_ONE = 1  # "key" and "sort_key" name many things
    IF_IT_HAS_A_DIGIT = 2  # or looks like one: "Unexpected token: identifier"
    UNLESS_A_NUMBER = 3  # max_token: 100
    ALWAYS = 4  # it is a secret, whatever it looks like


# Looks like a credential to every pattern that asks for that.
_PROBE = "Aa1Aa1Aa1Aa1Aa1Aa1"
_CAMEL_CASE = re.compile(r"(?<=[a-z0-9])(?=[A-Z])|(?<=[A-Z])(?=[A-Z][a-z])")
_NOT_IN_A_NAME = re.compile(r"[^a-z0-9]+")
_ALWAYS_A_SECRET = re.compile(
    r"(?:passwords?|passwd|pwd|(?:api|secret|access|private|ssh|signing|encryption|master|license|tls)_?keys?"
    r"|(?:^|_)authorization)$"
)
_KEYBOARD = r"(?:hot|shift|ctrl|alt|meta|tab|enter|esc|escape|space|arrow)"
_HARMLESS_KEY = re.compile(
    r"^(?:(?:sort|primary|foreign|partition|cache|public|idempotency|object|row|group)_?)?key$"
    rf"|(?:^|_){_KEYBOARD}_key$"  # event.shiftKey
)
# Words that only end like one.
_NO_KEY = re.compile(
    r"(?:^|_)(?:monkey|donkey|turkey|hockey|jockey|whiskey|lackey|flunkey|turnkey|hokey|pokey|okey|mickey|mikey|dickey|hickey"
    rf"|{_KEYBOARD}key)$"
)
_COUNTS_TOKENS = re.compile(r"(?:^|_)(?:max|min|num|n|total|count|limit|input|output|prompt|completion)_token$")
_NUMBER = re.compile(r"[+-]?\d[\d_]*(?:\.\d+)?")
# To its END line, or to the end of the text when that is cut off.
PRIVATE_KEY = re.compile(
    r"-----BEGIN [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----"
    r"(?:.*?-----END [A-Z0-9 ]{0,40}PRIVATE KEY(?: BLOCK)?-----|.*)",
    re.DOTALL,
)
# A value in a list or an object: a string, or what stands between the separators.
_IN_BRACKETS = re.compile(
    r"(\\{0,8}+[\"'`])((?:(?!\1).)*+)(?:\1)?|((?:[^\s,;\[\]{}\"'`\\]|\\(?!\\{0,8}+[\"'`]))++)", re.DOTALL
)
_NOT_IN_A_TOKEN = re.compile(r"[^A-Za-z0-9._~+/=-]")
# reports/q3.csv: words, each with a short number at most, and a file extension.
_FILE_NAME = re.compile(r"/?[A-Z]?[a-z]{0,19}\d{0,8}(?:[/._-][A-Z]?[a-z]{0,19}\d{0,8})*\.[a-z]{2,4}\d?")
_ISO_TIME = r"(?:\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:[.,]\d{1,9})?)?|\d{8}T\d{6})(?:Z|[+-]\d\d:?\d\d)?"
# Up to the end of the word, which can be the end of a sentence as well.
_A_TIME = re.compile(_ISO_TIME + r"[.:!?)\]}>]{0,8}(?![^\s,;&\"'`\\])")
_AROUND_A_WORD = "\"'`()[]{}<>\\"
_AFTER_A_WORD = _AROUND_A_WORD + ".,:;!?"


def _plain_name(name: str) -> str:
    """db-password2 as db_password."""
    return _NOT_IN_A_NAME.sub("_", name.lower()).strip("_").rstrip("0123456789").rstrip("_")


def _names(key: str) -> tuple[str, str]:
    """A key split at its capitals, and as it is: dbPassword is db_password, and
    passWord is password."""
    key = key[-CONTEXT_CHARS:]
    return _plain_name(_CAMEL_CASE.sub("_", key)), _plain_name(key)


def names_a_secret(key: str) -> Named:
    """What the key alone says; the stricter answer for the ways to read it."""
    return max(map(_name_says, _names(key)))


def _name_says(name: str) -> Named:
    if _NO_KEY.search(name):
        return Named.NO
    if _HARMLESS_KEY.search(name):
        return Named.IF_IT_LOOKS_LIKE_ONE
    if _COUNTS_TOKENS.search(name):
        return Named.UNLESS_A_NUMBER
    if _ALWAYS_A_SECRET.search(name) or name.endswith("key"):
        return Named.ALWAYS
    return Named.NO if redact_secrets(f"{name}: {_PROBE}").endswith(_PROBE) else Named.ALWAYS


def names_an_authorization(key: str) -> bool:
    return any(re.search(r"(?:^|_)authorization$", name) for name in _names(key))


def names_some_key(key: str) -> bool:
    """Whether the key ends in "key" but does not say what kind of secret it is:
    webhook_key, not api_key. In event.key === "Enter" it is none."""
    names = _names(key)
    return any(name.endswith("key") for name in names) and not any(map(_ALWAYS_A_SECRET.search, names))


def is_no_secret(text: str, start: int, end: int) -> bool:
    """Whether what looks like a credential to the shared patterns is a file name
    or the beginning of a time."""
    name = text[start:end].rstrip(_AFTER_A_WORD)
    start += len(name) - len(name.lstrip("="))  # key == 2026-12-24T10:00:00Z
    return _FILE_NAME.fullmatch(name) is not None or _A_TIME.match(text, start) is not None


def looks_like_a_secret(value: str) -> bool:
    """Whether any word of the value looks like a credential to the shared
    patterns, or it holds a private key. A file name or a time is none:
    reports/q3.csv has a digit and is long enough."""
    if PRIVATE_KEY.search(value):
        return True
    for word in value.split():
        bare = word.lstrip(_AROUND_A_WORD).rstrip(_AFTER_A_WORD)
        if _FILE_NAME.fullmatch(bare) or _A_TIME.fullmatch(bare):
            continue
        # Those patterns stop at a character that is not usual in a token.
        labelled = f"key: {_NOT_IN_A_TOKEN.sub('_', word)}"
        if redact_secrets(labelled) != labelled:
            return True
    return False


def is_secret(named: Named, value: str, placeholders: re.Pattern, in_brackets: bool = False) -> bool:
    """Whether a value goes, by what the names above it say. in_brackets: it is a
    list or an object in a text, and goes when any value in it does."""
    if named is Named.NO or is_only_placeholders(value, placeholders):
        return False
    if named is Named.ALWAYS:
        return True
    if in_brackets:
        parts = (m[3] or m[2] for m in _IN_BRACKETS.finditer(placeholders.sub(" ", value)))
        return any(is_secret(named, part, placeholders) for part in parts if any(c.isalnum() for c in part))
    if named is Named.UNLESS_A_NUMBER:
        return _NUMBER.fullmatch(value.strip().rstrip(_AFTER_A_WORD)) is None
    return named is Named.IF_IT_HAS_A_DIGIT and digits_in(value) > 0 or looks_like_a_secret(value)


def is_only_placeholders(text: str, placeholders: re.Pattern) -> bool:
    return placeholders.fullmatch(text.strip()) is not None


# --- Positions ---------------------------------------------------------------


class Reading:
    """A text as it reads after some replacements, or with its escapes undone,
    and where each character came from: the one at i stands for
    [starts[i], ends[i]) of the text the reading began with."""

    def __init__(self, text: str, starts: Sequence[int], ends: Sequence[int]):
        self.text, self.starts, self.ends = text, starts, ends

    @classmethod
    def of(cls, text: str) -> "Reading":
        return cls(text, range(len(text)), range(1, len(text) + 1))

    @classmethod
    def as_sent(cls, text: str) -> "Reading":
        """The text with the characters nobody sees; the positions are those in
        the text without them, where each of them takes no place."""
        starts: list[int] = []
        ends: list[int] = []
        pos = 0
        for match in _HIDDEN.finditer(text):
            shown = match.start() - len(starts)
            starts.extend(range(pos, pos + shown))
            ends.extend(range(pos + 1, pos + shown + 1))
            pos += shown
            starts.append(pos)
            ends.append(pos)
        shown = len(text) - len(starts)
        return cls(text, [*starts, *range(pos, pos + shown)], [*ends, *range(pos + 1, pos + shown + 1)])

    def find(self, start: int, end: int) -> tuple[int, int]:
        """Where a part of the text the reading began with is now."""
        return bisect_left(self.starts, start), bisect_left(self.starts, end)

    def cut(self, start: int, end: int) -> "Reading":
        return Reading(self.text[start:end], self.starts[start:end], self.ends[start:end])

    def origin(self, start: int, end: int) -> tuple[int, int]:
        return self.starts[start], self.ends[end - 1]

    def replaced(self, spans: list[tuple[int, int, str]]) -> "Reading":
        """With each (start, end, new text) in place. Spans are in order, not
        empty and do not overlap."""
        parts: list[str] = []
        starts: list[int] = []
        ends: list[int] = []
        pos = 0
        for start, end, new in [*spans, (len(self.text), len(self.text), "")]:
            parts += self.text[pos:start], new
            starts.extend(self.starts[pos:start])
            ends.extend(self.ends[pos:start])
            if new:
                came_from = self.origin(start, end)
                starts.extend([came_from[0]] * len(new))
                ends.extend([came_from[1]] * len(new))
            pos = end
        return Reading("".join(parts), starts, ends)

    def unescaped(
        self, placeholders: Optional[re.Pattern] = None, read: Optional[Callable[[re.Match], str]] = None
    ) -> Optional["Reading"]:
        """With the escapes undone, valid JSON or not; None when there are none.
        read: what an escape stands for, _unescape_visible when not given."""
        read = read or _unescape_visible
        spans = [(m.start(), m.end(), read(m)) for m in _escapes(self.text, placeholders)]
        return self.replaced(spans) if spans else None

    def without_hidden(self, placeholders: re.Pattern, as_json: Optional["Json"]) -> "Reading":
        """Without the escapes of characters nobody sees, those in JSON inside a
        string too. as_json: the text as JSON, when it is. They go before the
        first check: next to a name they can hide a part of it, and the rest is
        no name any more."""
        if "\\" not in self.text:
            return self
        hidden = _hidden_escapes(self.text, placeholders)
        if as_json:
            hidden = sorted([*hidden, *as_json.short_escapes(self)])
        return self.replaced([(*span, "") for span in hidden]) if hidden else self


def _hidden_escapes(text: str, placeholders: Optional[re.Pattern] = None) -> list[tuple[int, int]]:
    """Where characters nobody sees are written as \\u escapes, at any depth."""
    spans = []
    for match in not_on(placeholders, text, _ESCAPED_AT_ANY_DEPTH.finditer(text)):
        before, high, between, low, code = match.groups()
        # The escape itself takes 1, 2, 4... of the backslashes, by its depth;
        # the ones before are backslashes of the text.
        depth = len(before) & -len(before)
        if high and len(between) != depth:
            continue
        if _HIDDEN.match(_from_pair(high, low) if high else chr(int(code, 16))):
            spans.append((match.end(1) - depth, match.end()))
    return spans


_ESCAPE = re.compile(
    r"\\(?:u([dD][89abAB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})|u([0-9a-fA-F]{4})|([\"\\/bfnrt]))"
)
_ESCAPED = {"b": "\b", "f": "\f", "n": "\n", "r": "\r", "t": "\t"}


def unescape(match: re.Match) -> str:
    high, low, code, letter = match.groups()
    if high:
        return _from_pair(high, low)
    if code:
        char = chr(int(code, 16))
        # Half a pair is no character, and the engine cannot read it.
        return "\ufffd" if "\ud800" <= char <= "\udfff" else char
    return _ESCAPED.get(letter, letter)


def _unescape_visible(match: re.Match) -> str:
    return unescape(match) if match[4] else visible(unescape(match))


def _unescape_visible_json(match: re.Match) -> str:
    """In JSON, where \\b and \\f are characters nobody sees as well."""
    return visible(unescape(match))


def _escapes(text: str, placeholders: Optional[re.Pattern]) -> list[re.Match]:
    if "\\" not in text:
        return []
    return not_on(placeholders, text, _ESCAPE.finditer(text))


def not_on(placeholders: Optional[re.Pattern], text: str, matches: Iterable[re.Match]) -> list[re.Match]:
    """The matches that do not start on a placeholder."""
    taken = [m.span() for m in placeholders.finditer(text)] if placeholders else []
    starts = [start for start, _ in taken]

    def on_placeholder(match: re.Match) -> bool:
        i = bisect_right(starts, match.start()) - 1
        return i >= 0 and match.start() < taken[i][1]

    return [m for m in matches if not on_placeholder(m)]


class Box(NamedTuple):
    """A part of a JSON text that may change: what is in a string, a number, or
    all of a list or an object under the key of a secret."""

    start: int
    end: int
    depth: int  # how many strings it lies in
    quoted: bool = True  # it lies in quotes already
    secret: bool = False  # all of it goes
    plain_key: bool = False  # only the organization's own rules change it

    def written(self, new: str) -> str:
        new = json.dumps(new, ensure_ascii=False)
        if self.quoted:
            new = new[1:-1]
        for _ in range(self.depth):
            new = json.dumps(new, ensure_ascii=False)[1:-1]
        return new


_JSON_TOKEN = re.compile(r'"((?:[^"\\]++|\\.)*+)"(\s*:)?|[{}\[\]]|-?\d[\d.eE+-]*', re.DOTALL)


class Json:
    """Where the values and keys of a JSON text are, those of JSON inside its
    strings too."""

    def __init__(self, placeholders: re.Pattern, as_sent: Optional[Reading]) -> None:
        self._placeholders = placeholders
        self._as_sent = as_sent
        self.boxes: list[Box] = []  # in the order of the text
        self.objects: list[list[Box]] = []  # the keys of each object

    @classmethod
    def of(cls, text: str, placeholders: re.Pattern, as_sent: Optional[Reading] = None) -> Optional["Json"]:
        """as_sent: the text with the characters nobody sees, when it has any. What
        a key or a value says is judged by both."""
        found = cls(placeholders, as_sent)
        return found if found._read(Reading.of(text), 0) else None

    def _read(self, reading: Reading, depth: int) -> bool:
        text = reading.text
        if text.lstrip()[:1] not in ("{", "["):
            return False
        try:
            json.loads(text, strict=False)
        except (ValueError, RecursionError):
            return False
        open_objects: list[tuple[list[Box], Named]] = [([], Named.NO)]  # keys, and what the names above say
        named = Named.NO  # what the key before this value says
        hidden, start = 0, 0  # in a list or object that goes as a whole: how deep, and where it began
        for token in _JSON_TOKEN.finditer(text):
            if hidden:
                hidden += (token[0] in ("{", "[")) - (token[0] in ("}", "]"))
                if not hidden and text[start + 1 : token.start()].strip():
                    self.boxes.append(Box(*reading.origin(start, token.end()), depth, quoted=False, secret=True))
                continue
            keys, above = open_objects[-1]
            if token[0] in ("{", "["):
                if named is Named.ALWAYS:
                    hidden, start = 1, token.start()
                else:
                    open_objects.append(([], max(above, named)))
                    self.objects.append(open_objects[-1][0])
            elif token[0] in ("}", "]"):
                open_objects.pop()
            elif token[1] is None:
                secret = is_secret(max(above, named), token[0], self._placeholders)
                self.boxes.append(Box(*reading.origin(*token.span()), depth, quoted=False, secret=secret))
            elif token[2]:
                key = Box(*self._inside(reading, token), depth, plain_key=is_plain_key(token[1]))
                keys.append(key)
                self.boxes.append(key)
                name = self._unescaped(reading, token).text
                named = max(map(names_a_secret, self._both(name, key, depth)))
                continue
            else:
                self._read_string(reading, token, depth, max(above, named))
            named = Named.NO
        return True

    @staticmethod
    def _inside(reading: Reading, token: re.Match) -> tuple[int, int]:
        """Where a string is without its quotes."""
        start, end = token.span(1)
        return reading.starts[start], reading.starts[end]

    @staticmethod
    def _unescaped(reading: Reading, token: re.Match) -> Reading:
        inner = reading.cut(*token.span(1))
        return inner.unescaped(read=_unescape_visible_json) or inner

    def short_escapes(self, reading: Reading) -> list[tuple[int, int]]:
        """Where a reading of the text has \\b or \\f as an escape: in a string, behind
        as many backslashes as the strings around it ask for."""
        spans, box_starts = [], [box.start for box in self.boxes]
        for match in _SHORT_ESCAPE.finditer(reading.text):
            start = reading.starts[match.start()]
            i = bisect_right(box_starts, start) - 1
            if i < 0 or start >= self.boxes[i].end:
                continue
            # 1 in a string, 2 in a string in it, then 4... More are a backslash of
            # what is written there, and then a letter.
            depth = len(match[1]) & -len(match[1])
            if depth <= 1 << self.boxes[i].depth:
                spans.append((match.end(1) - depth, match.end()))
        return spans

    def _both(self, text: str, box: Box, depth: int) -> list[str]:
        """What is in a string, and the same as it was sent when that differs."""
        if self._as_sent is None:
            return [text]
        sent = self._as_sent.cut(*self._as_sent.find(box.start, box.end))
        for _ in range(depth + 1):
            sent = sent.unescaped(read=unescape) or sent
        return [text] if sent.text == text else [text, sent.text]

    def _read_string(self, reading: Reading, token: re.Match, depth: int, named: Named) -> None:
        value = self._unescaped(reading, token)
        box = Box(*self._inside(reading, token), depth)
        secret = named is not Named.NO and any(
            is_secret(named, text, self._placeholders) for text in self._both(value.text, box, depth)
        )
        # As deep as the escapes are undone: a text with more of them is left out.
        if not secret and depth < MAX_ESCAPED and self._read(value, depth + 1):
            return  # what is in it has boxes of its own
        self.boxes.append(box._replace(secret=secret))


class Masked:
    """A text and what is replaced in it. Everything that is not replaced comes
    back as it was sent, character for character, but for the characters nobody
    sees. It is read without them first; see read_as_sent."""

    def __init__(self, text: str, placeholders: re.Pattern):
        self._text = visible(text)
        self._placeholders = placeholders
        self._edits: list[tuple[int, int, bool, Optional[Box], str]] = []
        self._with_hidden = False  # which of the two readings this is
        self._json = Json.of(self._text, placeholders)
        self.reading = without = Reading.of(self._text).without_hidden(placeholders, self._json)
        self._as_sent = Reading.as_sent(text) if text != self._text or without.text != text else None
        if self._json and self._as_sent:
            self._json = Json.of(self._text, placeholders, self._as_sent)
        self.is_json = self._json is not None
        if self._json and any(box.secret for box in self._json.boxes):
            self.reading = Reading.of(self._text)
            self._place_secrets()
            self.reading = self.reading.without_hidden(placeholders, self._json)

    def _place_secrets(self) -> None:
        if self._json:
            secret = [box for box in self._json.boxes if box.secret and box.start < box.end]
            self._place([(*self.reading.find(box.start, box.end), box, "[redacted]") for box in secret])

    def read_as_sent(self) -> bool:
        """Start again with the text as it was sent; False when it holds no
        character nobody sees. What was found before stays."""
        if self._as_sent is None:
            return False
        self.reading, self._with_hidden = self._as_sent, True
        self._place_secrets()
        return True

    def unescape(self) -> bool:
        reading = self.reading.unescaped(self._placeholders, unescape if self._with_hidden else None)
        if reading is None:
            return False
        self.reading = reading
        return True

    def for_engine(self) -> str:
        """The current reading as the PII engine gets it."""
        return spaced(self.reading.text) if self._with_hidden else self.reading.text

    def plain_keys(self) -> list[tuple[int, int]]:
        """Where the plain keys are in the current reading."""
        return [self.reading.find(b.start, b.end) for b in self._json.boxes if b.plain_key] if self._json else []

    def strings(self) -> list[tuple[int, int]]:
        """Where the strings of JSON are in the current reading, in order."""
        return [self.reading.find(b.start, b.end) for b in self._json.boxes if b.quoted] if self._json else []

    def replace(self, spans: list[tuple[int, int, str]], plain_keys: bool = False) -> None:
        """Replace parts of the current reading; in order, not overlapping.
        plain_keys: also what lies on a plain key of JSON."""
        if self._with_hidden:
            spans = [self._trimmed(*span) for span in spans]
        if spans:
            self._place(self._in_boxes(spans, plain_keys) if self._json else [(s, e, None, new) for s, e, new in spans])

    def _trimmed(self, start: int, end: int, new: str) -> tuple[int, int, str]:
        """Without characters nobody sees at its ends, which the engine takes for a
        part of a name. One written as an escape stays in the text."""
        found = self.reading.text[start:end]
        hidden = sorted([*(m.span() for m in _HIDDEN.finditer(found)), *_hidden_escapes(found)])
        first, last = 0, len(found)
        for span in hidden:
            if span[0] == first:
                first = span[1]
        for span in reversed(hidden):
            if span[1] == last:
                last = span[0]
        return (start + first, start + last, new) if first < last else (start, end, new)

    def _place(self, placed: list[tuple[int, int, Optional[Box], str]]) -> None:
        if not placed:
            return
        for start, end, box, new in placed:
            self._edits.append((*self.reading.origin(start, end), self._with_hidden, box, new))
        self.reading = self.reading.replaced([(start, end, new) for start, end, _, new in placed])

    def _in_boxes(self, spans: list[tuple[int, int, str]], plain_keys: bool) -> list[tuple[int, int, Box, str]]:
        """The spans cut at the borders of the values, so that JSON stays JSON:
        whole numbers, whole escapes, and never a quote or comma."""
        text = self.reading.text
        boxes = [(*self.reading.find(b.start, b.end), b) for b in self._json.boxes if plain_keys or not b.plain_key]
        box_starts = [b[0] for b in boxes]
        escapes = [m.span() for m in _escapes(text, self._placeholders)]
        escape_starts = [e[0] for e in escapes]

        def widened(start: int, end: int) -> tuple[int, int]:
            i = bisect_right(escape_starts, start) - 1
            if i >= 0 and start < escapes[i][1]:
                start = escapes[i][0]
            i = bisect_left(escape_starts, end) - 1
            if i >= 0 and end < escapes[i][1]:
                end = escapes[i][1]
            return start, end

        placed: list[tuple[int, int, Box, str]] = []
        for start, end, new in spans:
            start, end = widened(start, end)
            i = max(0, bisect_right(box_starts, start) - 1)
            while i < len(boxes) and boxes[i][0] < end:
                box_start, box_end, box = boxes[i]
                i += 1
                a, b = max(start, box_start), min(end, box_end)
                if a >= b or ((a, b) != (start, end) and not any(c.isalnum() for c in text[a:b])):
                    continue
                if not box.quoted:
                    a, b = box_start, box_end
                if placed and a < placed[-1][1]:
                    first = placed[-1]
                    placed[-1] = (first[0], max(b, first[1]), first[2], first[3])
                else:
                    placed.append((a, b, box, new))
        return placed

    def result(self) -> str:
        if not self._edits:
            return self._text
        # In one reading a later replacement covers an earlier one completely or not
        # at all. Those of the two readings can overlap in part, and then go as one;
        # of two for the same place that of the text without hidden characters stays.
        order = sorted(range(len(self._edits)), key=lambda i: (self._edits[i][0], -self._edits[i][1], self._edits[i][2], -i))
        kept: list[tuple[int, int, str]] = []
        for i in order:
            start, end, _, box, new = self._edits[i]
            if kept and start < kept[-1][1]:
                kept[-1] = (kept[-1][0], max(end, kept[-1][1]), kept[-1][2])
            else:
                kept.append((start, end, box.written(new) if box else new))
        if self._json:
            kept = sorted([*kept, *self._key_numbers(kept)], key=lambda edit: edit[:2])
        parts, pos = [], 0
        for start, end, new in kept:
            parts += self._text[pos:start], new
            pos = end
        parts.append(self._text[pos:])
        return "".join(parts)

    def _key_numbers(self, edits: list[tuple[int, int, str]]) -> list[tuple[int, int, str]]:
        """What to add to keys that became the same in one object."""
        starts = [edit[0] for edit in edits]
        added = []
        for keys in self._json.objects:
            names: list[tuple[str, bool]] = []
            for key in keys:
                parts, pos = [], key.start
                for start, end, new in edits[bisect_left(starts, key.start) : bisect_left(starts, key.end)]:
                    parts += self._text[pos:start], new
                    pos = end
                names.append(("".join([*parts, self._text[pos : key.end]]), bool(parts)))
            if any(changed for _, changed in names):
                for key, (name, _), unique in zip(keys, names, unique_names(names)):
                    if unique != name:
                        added.append((key.end, key.end, unique[len(name) :]))
        return added
