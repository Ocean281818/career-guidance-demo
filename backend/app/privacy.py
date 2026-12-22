from __future__ import annotations

import re
from typing import Any


EMAIL = re.compile(r"\b[\w.+-]+@[\w.-]+\.[A-Za-z]{2,}\b")
PHONE = re.compile(r"(?<!\w)(?:\+?\d{1,3}[- ]*)?(?:\(\d{2,4}\)[- ]*)?(?:\d[- ()]*?){8,13}\d(?!\w)")


def remove_contacts(value: Any) -> Any:
    if isinstance(value, str):
        without_email = EMAIL.sub("[联系方式]", value)
        return PHONE.sub("[联系方式]", without_email)
    if isinstance(value, list):
        return [remove_contacts(item) for item in value]
    if isinstance(value, dict):
        return {key: remove_contacts(item) for key, item in value.items()}
    return value
