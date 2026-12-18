"""CSV fields for downloads, matching Servers/utils/csv.utils.ts.

Every field is quoted with quotes doubled (RFC 4180), lines end in CRLF, and
text a spreadsheet could run as a formula gets a leading ' (CSV injection).
"""

import json
import re
from datetime import date, datetime
from typing import Any

# Byte-order mark so spreadsheet apps read the file as UTF-8.
CSV_BOM = "﻿"

_FORMULA_START = re.compile(r"[=+\-@\t\r]")
# Text a spreadsheet reads as a plain value, not a formula: a signed number
# such as "-5" or "+1.5", or a lone "-" / "+".
_PLAIN_VALUE = re.compile(r"[+-]?(\d+(\.\d+)?)?")


def _looks_like_formula(text: str) -> bool:
    return bool(_FORMULA_START.match(text)) and not _PLAIN_VALUE.fullmatch(text)


def csv_field(value: Any) -> str:
    """One CSV field: quoted, quotes doubled, formula-looking text prefixed with '."""
    if value is None:
        return '""'
    if isinstance(value, (datetime, date)):
        text = value.isoformat()
    elif isinstance(value, bool):
        text = "true" if value else "false"
    elif isinstance(value, (dict, list)):
        text = json.dumps(value, separators=(",", ":"), ensure_ascii=False, default=str)
    else:
        text = str(value)
    if isinstance(value, (str, dict, list)) and _looks_like_formula(text):
        text = "'" + text
    return '"' + text.replace('"', '""') + '"'


def csv_row(values: list) -> str:
    """One CSV line, RFC 4180 line ending."""
    return ",".join(csv_field(v) for v in values) + "\r\n"
