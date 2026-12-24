"""The faster steps must give what the installed Presidio's own give. No spaCy
model is loaded. No live services."""

import importlib.util
import os
import random
import sys
import time
from types import SimpleNamespace

import presidio_analyzer.entity_recognizer as original_module
import pytest
from presidio_analyzer import RecognizerResult
from presidio_analyzer.context_aware_enhancers import LemmaContextAwareEnhancer

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "src"))

from services import presidio_fast_paths as fast  # noqa: E402


@pytest.fixture(scope="module")
def original_remove_duplicates():
    """Presidio's own, from a fresh copy of its module: install() may have run."""
    spec = importlib.util.spec_from_file_location("presidio_original", original_module.__file__)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module.EntityRecognizer.remove_duplicates


def _values(results):
    return [(r.score, r.start, r.end, r.entity_type) for r in results]


def test_remove_duplicates_gives_what_presidio_gives(original_remove_duplicates):
    assert original_remove_duplicates is not fast.remove_duplicates
    r = random.Random(11)
    for _ in range(5000):
        results = []
        for _ in range(r.randint(0, 9)):
            start = r.randint(0, 12)
            results.append(RecognizerResult(r.choice("AB"), start, start + r.randint(1, 8), r.choice([0, 0.4, 0.85, 1])))
        # Results equal in score and place but not in type come in any order from both.
        new, old = _values(fast.remove_duplicates(results)), _values(original_remove_duplicates(results))
        assert sorted(new) == sorted(old)
        assert [v[:3] for v in new] == [v[:3] for v in old]


def test_the_words_near_a_match_are_the_ones_presidio_finds():
    r = random.Random(12)
    theirs, ours = LemmaContextAwareEnhancer(), fast.FastContextEnhancer()
    theirs.context_suffix_count = ours.context_suffix_count = 2  # 0 by default

    def outcome(enhancer, artifacts, start):
        try:
            return sorted(enhancer._extract_surrounding_words(nlp_artifacts=artifacts, word="w", start=start))
        except ValueError:
            return "not found"

    for _ in range(5000):
        end, words, positions = 0, [], []
        for _ in range(r.randint(0, 14)):
            end += r.randint(0, 2)
            word = r.choice(["Card", "phone", "a:b", "x", "the", "Yy"])
            words.append(word)
            positions.append(end)
            end += len(word)
        # "a:b" and "the" are lemmas that never count, as in Presidio's keywords.
        keywords = [w.lower() for w in words if w not in ("a:b", "the")]
        artifacts = SimpleNamespace(tokens=words, tokens_indices=positions, lemmas=words, keywords=keywords)
        start = r.randint(0, end + 1)
        expected = outcome(theirs, artifacts, start)
        assert outcome(ours, artifacts, start) == expected


def test_many_matches_take_time_in_step_with_their_number():
    results = [RecognizerResult("IP_ADDRESS", i * 10, i * 10 + 8, 0.6) for i in range(50_000)]
    started = time.process_time()
    assert len(fast.remove_duplicates(results)) == 50_000
    assert time.process_time() - started < 20  # about 0.5 s; comparing every pair takes many minutes
