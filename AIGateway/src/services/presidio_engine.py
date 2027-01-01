"""
Presidio PII detection engine — lazy-loaded, in-process.

Loads spaCy model + Presidio only when first PII scan is requested.
Includes custom recognizers for EU-specific patterns (IBAN, TCKN, EU phone).
"""

import logging
import re
import time
from bisect import bisect_right
from collections.abc import Iterator
from dataclasses import dataclass
from typing import Optional

logger = logging.getLogger(__name__)

# Lazy singletons
_analyzer = None
_anonymizer = None
_initialized = False

# The spaCy model requirements.txt installs (pinned wheel). Presidio's own
# default is en_core_web_lg (~560 MB), which nothing installs, so without this
# the engine downloaded lg on its first PII scan.
SPACY_MODEL = "en_core_web_md"

# Most characters the language model reads at once. Its memory grows with the
# text, so a longer one is read in pieces.
PII_SCAN_CHARS = 20_000
# Characters two neighbouring pieces share, so the model reads a name on a cut
# with text on both sides of it.
PII_SCAN_OVERLAP = 1_000
# Longest text that is scanned: spaCy's own limit for one read. Pieces never
# reach it, and all scans share one thread, so it is enforced here.
PII_MAX_CHARS = 1_000_000
# Longest the PII scans of one request text (every rule, every template value)
# may take before it is refused. A single short text is not cut short.
# Checked between pieces, between recognizers and at the end: a step that has
# started is not cut short, but its text is still refused.
PII_SCAN_SECONDS = 30.0
# Longest one pattern may run on a text of any length before it is refused. Only
# text made for it gets there: some patterns are slow on a long unbroken run.
PII_PATTERN_SECONDS = 10.0
# The model sees only the first 100 marks of an unbroken run of 500 or more
# punctuation marks. It holds no name, and the time to split it into words grows with its square.
_PUNCTUATION_RUN = re.compile(r"((?:[^\w\s]|_){100})(?:[^\w\s]|_){400,}")

# What each type of personal data is found by. In the numbers of a tool call only those
# with a format are looked for. The language model guesses the others from the words
# around them, and a number has none: it takes 85 % of timestamps and 70 % of longer ids
# for a date, so a rule for dates would refuse most tool calls. A new type has to be
# added here; until then it is not looked for in numbers.
PII_FOUND_BY = {
    "PERSON": "language",
    "LOCATION": "language",
    "NRP": "language",
    "DATE_TIME": "language",
    "CREDIT_CARD": "format",
    "CRYPTO": "format",
    "EMAIL_ADDRESS": "format",
    "EU_PHONE": "format",
    "IBAN_CODE": "format",
    "IP_ADDRESS": "format",
    "MAC_ADDRESS": "format",
    "MEDICAL_LICENSE": "format",
    "PHONE_NUMBER": "format",
    "TR_TCKN": "format",
    "UK_NHS": "format",
    "URL": "format",
    "US_BANK_NUMBER": "format",
    "US_DRIVER_LICENSE": "format",
    "US_ITIN": "format",
    "US_PASSPORT": "format",
    "US_SSN": "format",
}
# Between numbers that are read in one run. No pattern matches across it, and to each
# it is like the end of the text. The tests compare it with runs of one number.
_NUMBER_BREAK = "\n|\n"


class PiiTextTooLong(Exception):
    """The text is over PII_MAX_CHARS, or took too long to scan."""


def nlp_configuration() -> dict:
    """Presidio's default NLP configuration (its default.yaml: NER entity
    mapping, ignored labels, confidence) keeping only the English model,
    swapped for SPACY_MODEL. A hand-written config would drop the NER
    settings and change what PII rules detect. Raises when a Presidio upgrade
    changes the default's shape, rather than silently loading another model."""
    import copy

    from presidio_analyzer.nlp_engine import NlpEngineProvider

    # Copied so a Presidio that caches its default is never edited in place.
    config = copy.deepcopy(NlpEngineProvider().nlp_configuration)
    models = config.get("models") or []
    english = [m for m in models if isinstance(m, dict) and m.get("lang_code") == "en"]
    if (
        config.get("nlp_engine_name") != "spacy"
        or not all(isinstance(m, dict) for m in models)
        or len(english) != 1
        or not isinstance(english[0].get("model_name"), str)
    ):
        raise RuntimeError(
            "Presidio's default NLP configuration changed shape; update presidio_engine.nlp_configuration"
        )
    english[0]["model_name"] = SPACY_MODEL
    config["models"] = english
    return config


# Country code -> fewest and most digits after it, without a trunk 0.
EU_PHONE_DIGITS = {
    "30": (10, 10), "31": (7, 9), "32": (8, 9), "33": (9, 9), "34": (9, 9), "39": (8, 11), "41": (9, 9),
    "43": (7, 12), "44": (7, 10), "45": (8, 8), "46": (7, 10), "47": (8, 8), "48": (9, 9), "49": (7, 11),
    "90": (10, 10), "351": (9, 9), "353": (7, 9), "358": (5, 11),
}


def _eu_phone_regex() -> str:
    """A + and a country code, then its digits however they are grouped: with
    spaces, dots, hyphens, slashes or brackets between them, on one line.

    Many people keep the trunk 0 (+44 07911 or +44 (0)7911), which is not one of
    the country's digits; in Italy the 0 is. Digits that follow without a break
    are taken too, so the end of a longer number is never left readable."""
    between = r"[ \t\u00a0\u202f./()\u2010-\u2013-]{0,3}"
    countries = "|".join(
        rf"{code}{'' if code == '39' else f'(?:{between}0)?'}(?:{between}\d){{{fewest},{most}}}"
        for code, (fewest, most) in EU_PHONE_DIGITS.items()
    )
    return rf"\+(?:{countries})\d*"


def _get_custom_recognizers():
    """Build custom pattern recognizers for EU-specific PII."""
    from presidio_analyzer import Pattern, PatternRecognizer

    recognizers = []

    class TcknRecognizer(PatternRecognizer):
        def validate_result(self, pattern_text):
            digits = [int(c) for c in pattern_text]
            valid = (
                digits[9] == (sum(digits[0:9:2]) * 7 - sum(digits[1:8:2])) % 10
                and digits[10] == sum(digits[:10]) % 10
            )
            # None keeps the pattern score; False would drop the number.
            return True if valid else None

    # IBAN (International Bank Account Number)
    recognizers.append(
        PatternRecognizer(
            supported_entity="IBAN_CODE",
            name="iban_recognizer",
            patterns=[
                Pattern(
                    name="iban_pattern",
                    regex=r"\b[A-Z]{2}\d{2}[\s]?[\dA-Z]{4}[\s]?(?:[\dA-Z]{4}[\s]?){2,7}[\dA-Z]{1,4}\b",
                    score=0.85,
                )
            ],
            supported_language="en",
        )
    )

    # Turkish TCKN (11-digit national ID)
    recognizers.append(
        TcknRecognizer(
            supported_entity="TR_TCKN",
            name="turkish_tckn_recognizer",
            patterns=[
                Pattern(
                    name="tckn_pattern",
                    regex=r"\b[1-9]\d{10}\b",
                    score=0.6,
                )
            ],
            supported_language="en",
        )
    )

    # EU phone numbers (common formats)
    recognizers.append(
        PatternRecognizer(
            supported_entity="EU_PHONE",
            name="eu_phone_recognizer",
            patterns=[
                Pattern(
                    name="eu_phone_intl",
                    regex=_eu_phone_regex(),
                    score=0.7,
                )
            ],
            supported_language="en",
        )
    )

    return recognizers


def _check_deadline(deadline: float) -> None:
    if time.monotonic() > deadline:
        raise PiiTextTooLong("PII scan ran out of time")


def _stop_at_deadline(recognizer) -> None:
    """Make recognizer raise PiiTextTooLong instead of starting on a text whose
    time is up. _nlp_artifacts sets the deadline, for long texts only."""
    analyze = recognizer.analyze

    def analyze_in_time(text, entities, nlp_artifacts=None):
        deadline = getattr(nlp_artifacts, "deadline", None)
        if deadline is not None:
            _check_deadline(deadline)
        return analyze(text=text, entities=entities, nlp_artifacts=nlp_artifacts)

    recognizer.analyze = analyze_in_time


class _TimedPattern:
    """A compiled pattern that raises PiiTextTooLong when it runs too long.
    Presidio would log it and go on, so the text would pass partly checked.
    (Its own IBAN recognizer compiles its pattern itself and is not covered.)"""

    def __init__(self, compiled):
        self._compiled = compiled

    def finditer(self, text, **_presidio_timeout):
        try:
            yield from self._compiled.finditer(text, timeout=PII_PATTERN_SECONDS)
        except TimeoutError:
            raise PiiTextTooLong(f"A PII pattern ran longer than {PII_PATTERN_SECONDS:.0f} seconds") from None


def _time_patterns(recognizer) -> None:
    """Compile recognizer's patterns as Presidio does on first use, timed."""
    import regex

    for pattern in getattr(recognizer, "patterns", None) or []:
        pattern.compiled_with_flags = recognizer.global_regex_flags
        pattern.compiled_regex = _TimedPattern(regex.compile(pattern.regex, flags=recognizer.global_regex_flags))


def _ensure_initialized():
    """Lazy-load Presidio analyzer and anonymizer on first use."""
    global _analyzer, _anonymizer, _initialized

    if _initialized:
        return

    try:
        from presidio_analyzer import AnalyzerEngine
        from presidio_analyzer.nlp_engine import NlpEngineProvider
        from presidio_anonymizer import AnonymizerEngine

        from services import presidio_fast_paths

        logger.info(f"Loading Presidio engine with {SPACY_MODEL}...")
        nlp_engine = NlpEngineProvider(nlp_configuration=nlp_configuration()).create_engine()
        presidio_fast_paths.install()
        _analyzer = AnalyzerEngine(
            nlp_engine=nlp_engine, context_aware_enhancer=presidio_fast_paths.FastContextEnhancer()
        )

        # Add custom EU recognizers
        for recognizer in _get_custom_recognizers():
            _analyzer.registry.add_recognizer(recognizer)
            logger.info(f"Registered custom recognizer: {recognizer.name}")
        for recognizer in _analyzer.registry.recognizers:
            _stop_at_deadline(recognizer)
            _time_patterns(recognizer)

        _anonymizer = AnonymizerEngine()
        _initialized = True
        logger.info("Presidio engine initialized successfully")
    except ImportError as e:
        logger.error(f"Presidio not installed: {e}")
        raise RuntimeError(
            "Presidio is not installed. Install AIGateway/requirements.txt as the Dockerfile does "
            "(presidio-anonymizer with --no-deps, to keep cryptography>=50)"
        ) from e
    except Exception as e:
        logger.error(f"Failed to initialize Presidio: {e}")
        raise


def _pieces(length: int) -> Iterator[tuple[int, int]]:
    """(start, end) of the overlapping pieces that together cover a text."""
    start = 0
    while True:
        end = min(start + PII_SCAN_CHARS, length)
        yield start, end
        if end == length:
            return
        start = end - PII_SCAN_OVERLAP


@dataclass(frozen=True)
class _Entity:
    """The parts of a spaCy Span that Presidio reads. A Span would keep its
    whole Doc in memory."""

    label_: str
    start_char: int
    end_char: int
    text: str


def _nlp_artifacts(text: str, language: str, deadline: float):
    """What Presidio's nlp_engine.process_text returns for text, with the model
    reading at most PII_SCAN_CHARS at a time.

    Two pieces meet in the middle of the part they share. An entity across that
    point is taken from both: Presidio drops one that equals or lies within the
    other, and masking joins two that overlap. The words cover the text without
    a gap: Presidio looks up the one at each match. They are plain strings, so
    Presidio's log_decision_process (off here) would not work on a long text."""
    from presidio_analyzer.nlp_engine import NlpArtifacts

    half = PII_SCAN_OVERLAP // 2
    entities, scores = [], []
    words, positions, lemmas = [], [], []
    covered = 0  # where the last word taken ends
    for start, end in _pieces(len(text)):
        lower = start + half if start else 0
        upper = end - half if end < len(text) else end
        _check_deadline(deadline)
        piece = _analyzer.nlp_engine.process_text(text[start:end], language)
        for entity, score in zip(piece.entities, piece.scores):
            entity_start, entity_end = entity.start_char + start, entity.end_char + start
            if entity_end > lower and entity_start < upper:
                entities.append(_Entity(entity.label_, entity_start, entity_end, entity.text))
                scores.append(score)
        for token, position, lemma in zip(piece.tokens, piece.tokens_indices, piece.lemmas):
            word_start, word_end = max(position + start, covered), position + start + len(token)
            if word_end > covered and word_start < upper:
                words.append(text[word_start:word_end])
                positions.append(word_start)
                lemmas.append(lemma)
                covered = word_end
    artifacts = NlpArtifacts(
        entities=entities,
        tokens=words,
        tokens_indices=positions,
        lemmas=lemmas,
        nlp_engine=_analyzer.nlp_engine,
        language=language,
        scores=scores,
    )
    artifacts.deadline = deadline
    return artifacts


def analyze_text(
    text: str,
    entities: Optional[list[str]] = None,
    language: str = "en",
    score_thresholds: Optional[dict[str, float]] = None,
    deadline: Optional[float] = None,
    context: Optional[list[str]] = None,
) -> list[dict]:
    """
    Analyze text for PII entities. context: words that count as if they stood
    next to every match, such as the name of the field the text comes from.

    Returns list of detections:
    [{ "entity_type": "EMAIL_ADDRESS", "start": 10, "end": 25, "score": 0.95, "text": "john@example.com" }]

    Raises PiiTextTooLong for a text over PII_MAX_CHARS characters, and for one of
    several pieces that is not done at the deadline (time.monotonic;
    PII_SCAN_SECONDS from now when not given).
    """
    if len(text) > PII_MAX_CHARS:
        raise PiiTextTooLong(f"Text of {len(text)} characters is too long to scan (limit {PII_MAX_CHARS})")
    _ensure_initialized()
    if deadline is None:
        deadline = time.monotonic() + PII_SCAN_SECONDS

    long = len(text) > PII_SCAN_CHARS
    # Same length, so every position stays the same.
    model_text = _PUNCTUATION_RUN.sub(lambda run: run[1].ljust(len(run[0])), text)
    if long:
        nlp_artifacts = _nlp_artifacts(model_text, language, deadline)
    elif model_text != text:
        nlp_artifacts = _analyzer.nlp_engine.process_text(model_text, language)
    else:
        nlp_artifacts = None  # Presidio runs the model itself

    # Only the language model reads a long text in pieces. The patterns and the
    # search for nearby words run on the whole text, so no pattern match is cut.
    results = _analyzer.analyze(
        text=text,
        entities=entities,
        language=language,
        nlp_artifacts=nlp_artifacts,
        context=context,
    )
    if long:
        _check_deadline(deadline)  # the last recognizer and the steps after it
    return _detections(results, text, score_thresholds)


def _detections(results: list, text: str, score_thresholds: Optional[dict[str, float]]) -> list[dict]:
    """The results that reach the threshold of their type, as analyze_text returns them."""
    global_threshold = (score_thresholds or {}).get("ALL", 0.0)

    detections = []
    for result in results:
        # Apply score thresholds
        entity_threshold = (score_thresholds or {}).get(
            result.entity_type, global_threshold
        )
        if result.score < entity_threshold:
            continue

        detections.append(
            {
                "entity_type": result.entity_type,
                "start": result.start,
                "end": result.end,
                "score": round(result.score, 3),
                "text": text[result.start : result.end],
            }
        )

    return detections


def analyze_numbers(
    numbers: list[tuple[str, tuple[str, ...]]],
    entities: Optional[list[str]] = None,
    language: str = "en",
    score_thresholds: Optional[dict[str, float]] = None,
    deadline: Optional[float] = None,
) -> list[dict]:
    """What analyze_text finds in each of these numbers, (digits, context), for the
    types with a format (PII_FOUND_BY). start and end are those in the number, and
    "number" is its place in the list.

    Many are read in one run, without the language model. Raises PiiTextTooLong when
    they are not done at the deadline, see analyze_text."""
    from presidio_analyzer.nlp_engine import NlpArtifacts

    _ensure_initialized()
    if deadline is None:
        deadline = time.monotonic() + PII_SCAN_SECONDS
    known = entities or _analyzer.get_supported_entities(language)
    entities = [entity for entity in known if PII_FOUND_BY.get(entity) == "format"]
    if not entities:
        return []

    detections = []
    first = 0
    while first < len(numbers):
        starts, size, end = [], 0, first
        while end < len(numbers) and (not starts or size < PII_SCAN_CHARS):
            starts.append(size)
            size += len(numbers[end][0]) + len(_NUMBER_BREAK)
            end += 1
        text = _NUMBER_BREAK.join(digits for digits, _ in numbers[first:end])

        def at(position: int) -> int:
            return bisect_right(starts, position) - 1

        artifacts = NlpArtifacts(
            entities=[], tokens=[], tokens_indices=[], lemmas=[], nlp_engine=_analyzer.nlp_engine, language=language,
        )
        artifacts.deadline = deadline
        # Each number has its own context only, not the numbers beside it.
        artifacts.words_near = lambda start: list(numbers[first + at(start)][1])
        results = _analyzer.analyze(text=text, entities=entities, language=language, nlp_artifacts=artifacts)
        _check_deadline(deadline)
        for found in _detections(results, text, score_thresholds):
            place = at(found["start"])
            detections.append({
                **found, "number": first + place,
                "start": found["start"] - starts[place], "end": found["end"] - starts[place],
            })
        first = end
    return detections


def supported_entities(language: str = "en") -> list[str]:
    """Entity types the engine has a recognizer for. Loads the engine."""
    _ensure_initialized()
    return _analyzer.get_supported_entities(language)


def is_available() -> bool:
    """Check if Presidio can be loaded (without actually loading it)."""
    try:
        import presidio_analyzer  # noqa: F401
        import presidio_anonymizer  # noqa: F401

        return True
    except ImportError:
        return False


def _missing_spacy_models() -> list[str]:
    """spaCy models the engine's NLP configuration needs that are not installed."""
    import spacy.util

    return [m["model_name"] for m in nlp_configuration()["models"] if not spacy.util.is_package(m["model_name"])]


def warm_up() -> bool:
    """Load the engine now so the first PII scan does not wait for it.

    Skips (returns False) when Presidio or its spaCy model is not installed:
    Presidio would download a missing model, and a startup preload must not
    pull hundreds of MB on every start. The lazy path in analyze_text still
    loads (or downloads) it, or raises its clear error, on the first PII scan.
    Other load errors are raised to the caller.
    """
    if _initialized:
        return True
    if not is_available():
        logger.info("Presidio is not installed; skipping PII engine preload")
        return False
    missing = _missing_spacy_models()
    if missing:
        logger.info(f"spaCy model {', '.join(missing)} not installed; PII engine will load on first PII scan")
        return False
    _ensure_initialized()
    return True
