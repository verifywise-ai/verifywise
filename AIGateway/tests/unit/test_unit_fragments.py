"""
The two readings of what the gateway does not know in a stream: as it came, and joined.
"""

from utils.fragments import Mixed, Part
from utils.fragments import readings as _readings
from utils.fragments import without


def readings(parts, among=None):
    """Of parts without a kind: what came, and what was joined."""
    came, joined, mixed = _readings([Part(part) for part in parts], among)
    assert not mixed
    return came, joined


def test_each_string_as_it_came_and_all_of_a_path_joined():
    assert readings([{"text": "ab"}, {"text": "cd"}, {"text": "ab"}]) == ([{"text": "ab"}, {"text": "cd"}], [{"text": "abcdab"}])


def test_equal_strings_are_joined_too():
    assert readings([{"text": "ab"}, {"text": "ab"}]) == ([{"text": "ab"}], [{"text": "abab"}])


def test_one_string_needs_no_joining():
    assert readings([{"text": "ab", "n": 1, "none": None, "no": True}, {"text": ""}]) == ([{"text": "ab"}], [])


def test_a_path_is_the_names_of_the_keys():
    parts = [{"a": {"b": ["1", ["2"]]}, "b": "x"}, {"a": [{"b": "3"}]}]
    assert readings(parts) == (
        [{"a": {"b": "1"}}, {"a": {"b": "2"}}, {"a": {"b": "3"}}, {"b": "x"}], [{"a": {"b": "123"}}],
    )


def test_values_of_other_types_change_nothing():
    assert readings([{"a": "1"}, {"a": 7}, {"a": {"c": "x"}}, {"a": "2"}]) == (
        [{"a": "1"}, {"a": "2"}, {"a": {"c": "x"}}], [{"a": "12"}],
    )


def test_labels_that_come_whole_are_not_joined():
    for label in ("status", "provider", "content_filter_results", "vertex_ai_safety_ratings", "obfuscation"):
        assert readings([{label: "a"}, {label: "b"}]) == ([{label: "a"}, {label: "b"}], [])
    assert readings([{"tag": {"status": "a"}}, {"tag": {"status": "b"}}])[1] == []


def test_a_providers_label_is_only_one_in_its_own_place():
    assert readings([{"tag": {"provider": "a"}}, {"tag": {"provider": "b"}}])[1] == [{"tag": {"provider": "ab"}}]


def test_a_joined_text_tells_where_it_is_known():
    """What is known is checked elsewhere, so only the joined text has it."""
    unknown = Part({"text": "bb"}, "new")
    known = [Part({"text": text, "id": "i"}, "text", known=True) for text in ("a", "c", "d")]
    assert _readings([unknown], [known[0], unknown, *known[1:]]) == ([{"text": "bb"}], [], [Mixed({"text": "abbcd"}, True, (1, 3))])
    assert _readings([unknown], [unknown, known[0]]).mixed == [Mixed({"text": "bba"}, False, (2,))]


def test_what_a_client_can_tell_apart_is_joined_by_itself_too():
    parts = [Part({"text": "a"}, "x"), Part({"text": "1"}, "y"), Part({"text": "b"}, "x"), Part({"text": "2"}, "y")]
    assert _readings(parts).joined == [{"text": "a1b2"}, {"text": "ab"}, {"text": "12"}]
    entries = [{"in": [{"index": 0, "text": one}, {"index": 1, "text": two}]} for one, two in ("a1", "b2")]
    assert readings(entries)[1] == [{"in": {"text": text}} for text in ("a1b2", "ab", "12")]


def test_what_lies_on_a_path_is_taken_out():
    value = {"a": {"b": ["1", ["2"], 3], "c": "x"}, "b": "y"}
    assert without(value, {"a": {"b": "12"}}) == {"a": {"b": [[], 3], "c": "x"}, "b": "y"}
    assert without(value, {"b": "y"}) == {"a": value["a"]}
    assert without(value, {"a": {"c": "x"}}, "") == {"a": {"b": ["1", ["2"], 3], "c": ""}, "b": "y"}
    assert without(value, {"z": {"c": "x"}}) == value


def test_only_the_strings_that_hold_a_text_are_taken_out():
    assert without({"a": ["xy", "x"], "b": "xy"}, {"a": "xy"}, holding=True) == {"a": ["x"], "b": "xy"}
