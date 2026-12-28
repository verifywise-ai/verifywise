"""as_masking_rules: guardrail rules turned into rules that only mask stored text."""

import sys
from copy import deepcopy
from pathlib import Path

GATEWAY = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(GATEWAY / "src"))

from services.guardrail_service import as_masking_rules, mask_text


def _pii_rule():
    return {
        "id": 1,
        "name": "PII",
        "guardrail_type": "pii",
        "action": "block",
        "config": {"entities": {"EMAIL_ADDRESS": "block", "PERSON": "mask"}},
    }


def test_a_block_rule_masks_every_entity():
    (out,) = as_masking_rules([_pii_rule()])
    assert out == {
        "id": 1,
        "guardrail_type": "pii",
        "name": "PII",
        "config": {"entities": {"EMAIL_ADDRESS": "mask", "PERSON": "mask"}},
        "scope": "output",
        "action": "mask",
        "is_active": True,
    }


def test_the_given_rules_do_not_change():
    # Live traffic may be scanning with these very dicts: they can come from a cache.
    rules = [_pii_rule()]
    before = deepcopy(rules)
    as_masking_rules(rules)
    assert rules == before


def test_rules_without_a_config_and_other_types():
    rules = [
        {"id": 1, "name": "PII", "guardrail_type": "pii", "action": "block", "config": None},
        {"id": 2, "name": "Topics", "guardrail_type": "topic", "action": "block", "config": {}},
    ]
    (out,) = as_masking_rules(rules)
    assert (out["id"], out["config"]) == (1, {})

    mcp_rules = [{"id": 3, "name": "Words", "rule_type": "content_filter", "action": "block", "config": {}}]
    (out,) = as_masking_rules(mcp_rules, type_key="rule_type")
    assert (out["id"], out["guardrail_type"]) == (3, "content_filter")


def test_text_of_a_block_rule_is_masked_not_refused():
    rules = as_masking_rules([{"id": 1, "name": "Words", "guardrail_type": "content_filter", "action": "block",
                               "config": {"type": "keyword", "pattern": "falcon"}}])
    assert mask_text("project falcon starts", rules, {}) == "project [REDACTED] starts"
