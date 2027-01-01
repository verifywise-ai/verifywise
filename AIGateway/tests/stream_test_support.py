"""Where a string that nobody knows can lie in a chunk of a chat completion, for tests."""

import json


def chunk(*choices, **fields):
    return f"data: {json.dumps({'id': 'c1', 'created': 5, 'model': 'm', 'choices': list(choices), **fields})}\n\n"


def delta(index=0, finish=None, **delta):
    return {"index": index, "finish_reason": finish, "delta": delta}


def labelled(at, **labels):
    """A chunk with the labels where LiteLLM passes them on: chunk, choice or delta."""
    choice = delta(content="a ")
    {"chunk": {}, "choice": choice, "delta": choice["delta"]}[at].update(labels)
    return chunk(choice, **(labels if at == "chunk" else {}))


def _in_a_call(**call):
    return lambda part: chunk(delta(tool_calls=[{"index": 0, "id": "t", "type": "function", **{
        key: {value: part} if value else part for key, value in call.items()
    }}]))


def _in_an_entry(field, key="note", **entry):
    return lambda part: chunk(delta(**{field: [{**entry, key: part}]}))


UNKNOWN = {
    **{at: lambda part, at=at: labelled(at, tag=part) for at in ("chunk", "choice", "delta")},
    "an object": lambda part: labelled("delta", tag={"text": part}),
    "a list": lambda part: labelled("delta", tag=[part]),
    "objects in a list": lambda part: labelled("delta", tag=[{"text": part}]),
    "a name": lambda part: labelled("delta", name=part),
    "content beside the choices": lambda part: labelled("chunk", content=part),
    "a field of the provider": lambda part: labelled("delta", provider_specific_fields={"tag": part}),
    "a tool call": _in_a_call(tag=None),
    "a function": _in_a_call(function="tag"),
    "a custom tool": _in_a_call(custom="tag"),
    "a field of the provider in a call": _in_a_call(provider_specific_fields="tag"),
    "a legacy function call": lambda part: chunk(delta(function_call={"tag": part})),
    "an id in a function": _in_a_call(function="x_id"),
    "an id in a custom tool": _in_a_call(custom="x_id"),
    "an id in a legacy function call": lambda part: chunk(delta(function_call={"x_id": part})),
    "entries with an index": lambda part: labelled("delta", tag=[{"index": 0, "text": part}, {"index": 1, "text": "a "}]),
    "a block of the content": _in_an_entry("content", type="text", index=0, text="a"),
    "an object in a block": lambda part: chunk(delta(content=[{"type": "text", "index": 0, "text": "a", "tag": {"text": part}}])),
    "a thinking block": _in_an_entry("thinking_blocks", type="thinking", thinking="a"),
    "a reasoning detail": _in_an_entry("reasoning_details", type="reasoning.text", index=0, text="a"),
    "what made a call": _in_a_call(caller="note"),
    "beside a transcript": lambda part: chunk(delta(audio={"id": "a", "note": part})),
}

# Lists that come whole each time, so a text in them does not come in pieces
SNAPSHOTS = {
    "an annotation": _in_an_entry("annotations", type="url_citation"),
    "annotations with an index": lambda part: chunk(delta(annotations=[
        {"type": "url_citation", "index": 0, "note": part}, {"type": "url_citation", "index": 1, "note": "a "}])),
    "a result of a tool": _in_an_entry("tool_results", type="bash_code_execution_tool_result"),
    "a tool call of the provider": _in_an_entry("server_tool_calls", id="s", type="function"),
    "a web search": _in_an_entry("web_search_calls", id="w", type="web_search_call"),
    "the title of an annotation": _in_an_entry("annotations", "title", type="url_citation"),
    "the status of a web search": _in_an_entry("web_search_calls", "status", id="w", type="web_search_call"),
    "the output of a tool": lambda part: chunk(delta(tool_results=[
        {"type": "bash_code_execution_tool_result", "content": {"stdout": part, "lines": [part]}}])),
}


def inside(key):
    """Chunks with a string under this key in each known object or list that streams in pieces."""
    return {
        "content": _in_an_entry("content", key, type="text", index=0),
        "thinking_blocks": _in_an_entry("thinking_blocks", key, type="thinking"),
        "an image among the thinking": _in_an_entry("thinking_blocks", key, type="image", index=0),
        "reasoning_details": _in_an_entry("reasoning_details", key, type="reasoning.text", index=0),
        "caller": _in_a_call(caller=key),
        "reasoning_items": _in_an_entry("reasoning_items", key, type="text", index=0),
        "deeper": lambda part: chunk(delta(content=[{"type": "text", "index": 0, "source": {"type": "image", key: part}}])),
    }


def random_pieces(random, word):
    """A text with the word cut in two or three, or the whole word beside other pieces."""
    if random.random() < 0.5:
        parts = ["x"] * random.choice([1, 2])
        parts.insert(random.randint(0, len(parts)), word)
        return parts
    text = random.choice(["", "a "]) + word + random.choice(["", " b"])
    cuts = sorted(random.sample(range(1, len(text)), random.choice([1, 2])))
    return [text[a:b] for a, b in zip([0, *cuts], [*cuts, len(text)])]
