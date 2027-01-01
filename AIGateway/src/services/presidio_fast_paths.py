"""Faster equivalents of two Presidio steps, same results.

To drop duplicates Presidio compares every match with every other one. To find
the words near a match it searches the text from the start, then walks outwards
past every word that does not count: on a list of IPv6 addresses, where none
does, to both ends of the text for each match. A message of 3,500 characters
could take over a minute, and all scans share one thread. Written against the
pinned presidio-analyzer; the tests compare both with Presidio's own."""

from bisect import bisect_left, bisect_right

from presidio_analyzer import EntityRecognizer, RecognizerResult
from presidio_analyzer.context_aware_enhancers import LemmaContextAwareEnhancer


def remove_duplicates(results: list[RecognizerResult]) -> list[RecognizerResult]:
    """EntityRecognizer.remove_duplicates: best score first, without a result
    that lies within an earlier one of the same type."""
    results = sorted(set(results), key=lambda r: (-r.score, r.start, -(r.end - r.start)))
    starts = sorted({r.start for r in results})
    # Per type, a Fenwick tree: the furthest end among kept results by start.
    furthest: dict[str, list[int]] = {}
    kept = []
    for r in results:
        if r.score == 0:
            continue
        tree = furthest.setdefault(r.entity_type, [-1] * (len(starts) + 1))
        position = bisect_left(starts, r.start) + 1
        end, i = -1, position
        while i:
            end = max(end, tree[i])
            i &= i - 1
        if end >= r.end:
            continue
        kept.append(r)
        while position <= len(starts):
            tree[position] = max(tree[position], r.end)
            position += position & -position
    return kept


class FastContextEnhancer(LemmaContextAwareEnhancer):
    def _extract_surrounding_words(self, nlp_artifacts, word: str, start: int) -> list[str]:
        """The nearest words that count (nlp_artifacts.keywords) on each side of
        the match at start, the match's own word included on both."""
        if words_near := getattr(nlp_artifacts, "words_near", None):  # see analyze_numbers
            return words_near(start)
        words, positions = nlp_artifacts.tokens, nlp_artifacts.tokens_indices
        if not words:
            return [""]
        for index in range(max(bisect_right(positions, start) - 1, 0), len(positions)):
            if positions[index] == start or start < positions[index] + len(words[index]):
                break
        else:
            # The match itself is left out: this message is logged.
            raise ValueError(f"No word found for the match at {start}")

        counting = getattr(nlp_artifacts, "counting_words", None)
        if counting is None:  # the first match of this text
            keywords = set(nlp_artifacts.keywords)
            counting = [i for i, lemma in enumerate(nlp_artifacts.lemmas) if lemma.lower() in keywords]
            nlp_artifacts.counting_words = counting
        # One more than asked for, as Presidio does: the match's own word may count.
        before, after = bisect_right(counting, index), bisect_left(counting, index)
        near = [
            *counting[max(before - self.context_prefix_count - 1, 0) : before],
            *counting[after : after + self.context_suffix_count + 1],
        ]
        return list({nlp_artifacts.lemmas[i].lower() for i in near})


def install() -> None:
    """Make every recognizer and the engine use remove_duplicates above."""
    EntityRecognizer.remove_duplicates = staticmethod(remove_duplicates)
