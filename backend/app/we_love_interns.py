"""Read job titles and links from the openly licensed We Love Interns index."""
from __future__ import annotations

import re
from html.parser import HTMLParser

INDEX_URL = "https://weloveinterns.org/positions/"
LICENSE_NAME = "CC BY-SA 4.0"
LICENSE_URL = "https://creativecommons.org/licenses/by-sa/4.0/"
POSITION_ID = re.compile(r"[A-Z]{1,5}\d{1,5}[a-z]?")
CLOSED_TITLE = re.compile(r"已满|暂停|停止招聘|结束招聘|不再招|已关闭")


class _PositionIndex(HTMLParser):
    def __init__(self) -> None:
        super().__init__()
        self.positions: dict[str, str] = {}
        self.identifier = ""
        self.title: list[str] = []
        self.reading_title = False
        self.closed = False
        self.recognized = False

    def handle_starttag(self, tag, attrs):
        values = dict(attrs)
        classes = (values.get("class") or "").split()
        if "tally-open" in classes:
            self.recognized = True
        if tag == "article" and "pos" in classes:
            identifier = values.get("id") or ""
            self.identifier = identifier if POSITION_ID.fullmatch(identifier) else ""
            self.title = []
            self.reading_title = False
            self.closed = False
        elif self.identifier and tag == "h3" and not self.title:
            self.reading_title = True
        elif self.identifier and "pos-flag-full" in classes:
            self.closed = True

    def handle_data(self, data):
        if self.reading_title:
            self.title.append(data)

    def handle_endtag(self, tag):
        if tag == "h3":
            self.reading_title = False
        elif tag == "article" and self.identifier:
            title = " ".join("".join(self.title).split())
            if self.closed or CLOSED_TITLE.search(title):
                self.positions.pop(self.identifier, None)
            elif title and len(title) <= 160:
                self.positions[self.identifier] = title
            self.identifier = ""
            self.reading_title = False


def read_positions(html: str) -> dict[str, str]:
    parser = _PositionIndex()
    parser.feed(html)
    parser.close()
    if not parser.recognized:
        raise ValueError("unrecognized We Love Interns positions index")
    return parser.positions
