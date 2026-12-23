"""Compare a class's aggregate learning signals with traceable job samples."""

from __future__ import annotations

import unicodedata


def skill_key(name: str) -> str:
    return " ".join(unicodedata.normalize("NFKC", name).casefold().split())


def skill_comparison(classroom: dict, market: dict) -> list[dict]:
    rows: dict[str, dict] = {}
    for gap in classroom["gaps"]:
        key = skill_key(gap["name"])
        rows.setdefault(key, {"name": gap["name"]})["gap"] = {
            field: gap[field] for field in ("below", "unknown", "total")
        }
    for desired in classroom["learning_interests"]["skills"]:
        key = skill_key(desired["name"])
        row = rows.setdefault(key, {"name": desired["name"]})
        row["interested"] = desired["count"]

    required = {skill_key(item["name"]): item["count"] for item in market["skills"]}
    mentions = {skill_key(item["name"]): item["count"] for item in market["skill_mentions"]}
    items = [
        {
            "name": row["name"], "gap": row.get("gap"), "interested": row.get("interested", 0),
            "verified_required": required.get(key), "synced_mentions": mentions.get(key),
        }
        for key, row in rows.items()
    ]
    # Observed gaps come first, followed by skills needing assessment and class interest.
    return sorted(items, key=lambda row: (
        -(row["gap"] or {}).get("below", 0),
        -(row["gap"] or {}).get("unknown", 0),
        -row["interested"],
        row["name"],
    ))
