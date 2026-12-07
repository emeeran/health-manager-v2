"""Normalize a record's structured clinical_data payload."""

# Sections whose entries must be structured objects; free-text found here is
# advice mis-filed into the wrong section and is moved to "advice".
_OBJECT_SECTIONS = ("medications", "imaging", "screenings", "labs", "vitals")


def normalize_clinical_data(data: dict) -> dict:
    """Keep extracted sections homogeneous.

    Extractors sometimes drop diet/lifestyle/follow-up instructions into
    "medications" as bare strings (they aren't medicines), or omit sections
    entirely. This moves string entries of object-typed sections into
    "advice" and drops empty lists so the record page renders cleanly.
    """
    changed: dict = {}
    misplaced: list[str] = []
    for key, value in data.items():
        if key in _OBJECT_SECTIONS and isinstance(value, list):
            objects = [entry for entry in value if isinstance(entry, dict)]
            strings = [entry for entry in value if isinstance(entry, str)]
            if objects:
                changed[key] = objects
            misplaced.extend(strings)
        elif isinstance(value, list):
            if value:
                changed[key] = value
        else:
            changed[key] = value
    if misplaced:
        advice = changed.get("advice")
        advice_list = list(advice) if isinstance(advice, list) else []
        changed["advice"] = [*advice_list, *misplaced]
    return changed


