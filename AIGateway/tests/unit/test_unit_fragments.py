"""
The two readings of what the gateway does not know in a stream: as it came, and joined.
"""

from utils.fragments import readings, without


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
    for label in ("status", "provider", "content_filter_results", "obfuscation"):
        assert readings([{label: "a"}, {label: "b"}]) == ([{label: "a"}, {label: "b"}], [])
    assert readings([{"tag": {"status": "a"}}, {"tag": {"status": "b"}}]).joined == []


def test_a_providers_label_is_only_one_in_its_own_place():
    assert readings([{"tag": {"provider": "a"}}, {"tag": {"provider": "b"}}]).joined == [{"tag": {"provider": "ab"}}]


def test_known_parts_are_joined_in_their_place():
    """They are checked elsewhere, so only the joined text has them."""
    unknown = {"text": "b"}
    assert readings([unknown], [{"text": "a", "id": "i"}, unknown, {"text": "c"}]) == ([{"text": "b"}], [{"text": "abc"}])


def test_what_lies_on_a_path_is_taken_out():
    value = {"a": {"b": ["1", ["2"], 3], "c": "x"}, "b": "y"}
    assert without(value, {"a": {"b": "12"}}) == {"a": {"b": [[], 3], "c": "x"}, "b": "y"}
    assert without(value, {"b": "y"}) == {"a": value["a"]}
    assert without(value, {"a": {"c": "x"}}, "") == {"a": {"b": ["1", ["2"], 3], "c": ""}, "b": "y"}
    assert without(value, {"z": {"c": "x"}}) == value
