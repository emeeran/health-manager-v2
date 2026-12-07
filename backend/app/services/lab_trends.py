"""Lab trends: group free-text lab rows into per-test numeric series.

Lab rows come from manual entry and imports, so the same test appears
under many names ("TOTAL LEUCOCYTE COUNT (TLC)", "Total WBC Count"), in
different count units (cells/cu.mm vs x10^3/µL), sometimes with the
number only in the text result ("7,050") or even in the test name
("Packed Cell Volume (PCV) 30.0%"), and often imported twice. This module
turns that into clean series:

* ``canonical_test`` maps a name to a known analyte key, else a stable
  fallback key from the normalized name;
* ``parse_value`` / ``parse_range`` read single numbers and "low – high"
  ranges from text, rejecting multi-value panel rows ("94 mg/dL • 6.1%");
* count units are converted to one display unit per analyte;
* duplicate (date, value) points collapse to one.

Nothing here guesses: a row that does not yield exactly one number is
left out of trends (it still shows in the lab list).
"""

from __future__ import annotations

import math
import re
import uuid
from dataclasses import dataclass, field
from datetime import date

# ── Known analytes ─────────────────────────────────────────────────────
# key: (display name, display unit or None, aliases, unit equivalents)
# Aliases are compared after ``_norm``. "count" analytes are converted
# from any recognised per-µL count unit into the display unit.

_COUNT_UNITS = {"x10^3/µL": 1e3, "x10^6/µL": 1e6}


@dataclass(frozen=True)
class Analyte:
    key: str
    name: str
    unit: str | None = None
    aliases: tuple[str, ...] = ()
    # Unit spellings that mean the display unit (after _norm_unit).
    same_units: tuple[str, ...] = ()


_ANALYTES: tuple[Analyte, ...] = (
    # Diabetes
    Analyte(
        "hba1c",
        "HbA1c",
        "%",
        (
            "hba1c",
            "a1c",
            "glycated hemoglobin",
            "glycosylated hemoglobin",
            "glycated haemoglobin",
            "hemoglobin a1c",
        ),
    ),
    Analyte(
        "glucose_fasting",
        "Fasting glucose",
        "mg/dL",
        (
            "fasting glucose",
            "glucose fasting",
            "fasting blood sugar",
            "fbs",
            "fasting plasma glucose",
            "fpg",
            "blood sugar fasting",
        ),
    ),
    Analyte(
        "glucose_pp",
        "Post-meal glucose",
        "mg/dL",
        (
            "ppbs",
            "post prandial blood sugar",
            "postprandial glucose",
            "glucose pp",
            "post prandial glucose",
            "pp blood sugar",
            "blood sugar pp",
        ),
    ),
    Analyte(
        "glucose_random",
        "Random glucose",
        "mg/dL",
        ("random blood sugar", "rbs", "random glucose", "glucose random"),
    ),
    # Thyroid
    Analyte(
        "tsh",
        "TSH",
        "µIU/mL",
        ("tsh", "thyroid stimulating hormone", "ultrasensitive tsh", "tsh ultrasensitive"),
        ("miu/l", "uiu/ml"),
    ),
    Analyte("ft4", "Free T4", None, ("ft4", "free t4", "free thyroxine", "t4 free")),
    Analyte("ft3", "Free T3", None, ("ft3", "free t3", "free triiodothyronine", "t3 free")),
    Analyte("t4", "Total T4", None, ("t4", "total t4", "thyroxine", "t4 total")),
    Analyte("t3", "Total T3", None, ("t3", "total t3", "triiodothyronine", "t3 total")),
    # Kidney
    Analyte(
        "creatinine",
        "Creatinine",
        "mg/dL",
        ("creatinine", "serum creatinine", "s creatinine", "creatinine serum", "cr"),
    ),
    Analyte("egfr", "eGFR", None, ("egfr", "estimated gfr", "gfr")),
    Analyte("urea", "Urea", "mg/dL", ("urea", "blood urea", "serum urea")),
    Analyte("bun", "BUN", "mg/dL", ("bun", "blood urea nitrogen")),
    Analyte("uric_acid", "Uric acid", "mg/dL", ("uric acid", "serum uric acid")),
    Analyte("potassium", "Potassium", None, ("potassium", "k", "serum potassium")),
    Analyte("sodium", "Sodium", None, ("sodium", "na", "serum sodium")),
    # Lipids
    Analyte(
        "total_cholesterol",
        "Total cholesterol",
        "mg/dL",
        ("total cholesterol", "cholesterol total", "cholesterol", "tc", "serum cholesterol"),
    ),
    Analyte(
        "ldl",
        "LDL cholesterol",
        "mg/dL",
        ("ldl", "ldl cholesterol", "ldl direct", "ldl c", "direct ldl", "cholesterol ldl"),
    ),
    Analyte(
        "hdl", "HDL cholesterol", "mg/dL", ("hdl", "hdl cholesterol", "hdl c", "cholesterol hdl")
    ),
    Analyte(
        "triglycerides",
        "Triglycerides",
        "mg/dL",
        ("triglycerides", "triglyceride", "tg", "serum triglycerides"),
    ),
    Analyte("non_hdl", "Non-HDL cholesterol", "mg/dL", ("non hdl", "non hdl cholesterol")),
    # Liver
    Analyte(
        "alt",
        "ALT (SGPT)",
        "U/L",
        ("alt", "sgpt", "alt sgpt", "sgpt alt", "alanine aminotransferase"),
    ),
    Analyte(
        "ast",
        "AST (SGOT)",
        "U/L",
        ("ast", "sgot", "ast sgot", "sgot ast", "aspartate aminotransferase"),
    ),
    Analyte("alp", "Alkaline phosphatase", "U/L", ("alp", "alkaline phosphatase")),
    Analyte(
        "bilirubin_total",
        "Total bilirubin",
        "mg/dL",
        ("total bilirubin", "bilirubin total", "bilirubin"),
    ),
    # Vitamins / iron / inflammation
    Analyte(
        "vitamin_d",
        "Vitamin D",
        "ng/mL",
        (
            "vitamin d",
            "vit d",
            "25 hydroxy vitamin d",
            "25 hydroxy vitamin d3",
            "25 oh vitamin d",
            "vitamin d3",
            "vitamin d 25 hydroxy",
            "25 oh d",
        ),
    ),
    Analyte(
        "vitamin_b12", "Vitamin B12", "pg/mL", ("vitamin b12", "b12", "vit b12", "cyanocobalamin")
    ),
    Analyte("ferritin", "Ferritin", "ng/mL", ("ferritin", "serum ferritin")),
    Analyte("iron", "Iron", "µg/dL", ("iron", "serum iron"), ("mcg/dl", "ug/dl")),
    Analyte("tibc", "TIBC", None, ("tibc", "total iron binding capacity")),
    Analyte("esr", "ESR", "mm/hr", ("esr", "erythrocyte sedimentation rate")),
    Analyte("crp", "CRP", "mg/L", ("crp", "c reactive protein", "hs crp", "hscrp")),
    # Blood count
    Analyte("hemoglobin", "Haemoglobin", "g/dL", ("hemoglobin", "haemoglobin", "hb", "hgb")),
    Analyte(
        "wbc",
        "White cells (WBC)",
        "x10^3/µL",
        (
            "wbc",
            "tlc",
            "wbc count",
            "total wbc count",
            "total leukocyte count",
            "total leucocyte count",
            "white blood cell count",
            "white blood cells",
            "leukocyte count",
            "total count",
        ),
    ),
    Analyte(
        "rbc",
        "Red cells (RBC)",
        "x10^6/µL",
        (
            "rbc",
            "rbc count",
            "red blood cell count",
            "total rbc count",
            "erythrocyte count",
            "red blood cell rbc count",
        ),
    ),
    Analyte(
        "platelets",
        "Platelets",
        "x10^3/µL",
        ("platelets", "platelet count", "plt", "platelet count mpv"),
    ),
    Analyte(
        "pcv",
        "Haematocrit (PCV)",
        "%",
        ("pcv", "packed cell volume", "hematocrit", "haematocrit", "hct"),
    ),
    Analyte("mcv", "MCV", "fL", ("mcv", "mean corpuscular volume")),
    Analyte(
        "mch",
        "MCH",
        "pg",
        (
            "mch",
            "mean corpuscular hb",
            "mean corpuscular hemoglobin",
            "mean corpuscular haemoglobin",
        ),
    ),
    # MCHC is reported as g/dL or (loosely) % with the same number.
    Analyte(
        "mchc",
        "MCHC",
        "g/dL",
        ("mchc", "mean corpuscular hb conc", "mean corpuscular hemoglobin concentration"),
        ("%",),
    ),
    Analyte("rdw", "RDW", "%", ("rdw", "rdw cv", "red cell distribution width")),
    Analyte("mpv", "MPV", "fL", ("mpv", "mean platelet volume")),
    Analyte("neutrophils_pct", "Neutrophils %", "%", ("neutrophils", "neutrophil", "polymorphs")),
    Analyte("lymphocytes_pct", "Lymphocytes %", "%", ("lymphocytes", "lymphocyte")),
    Analyte("monocytes_pct", "Monocytes %", "%", ("monocytes", "monocyte")),
    Analyte("eosinophils_pct", "Eosinophils %", "%", ("eosinophils", "eosinophil")),
    Analyte("basophils_pct", "Basophils %", "%", ("basophils", "basophil")),
    Analyte(
        "neutrophils_abs",
        "Neutrophils (absolute)",
        "x10^3/µL",
        ("absolute neutrophil count", "neutrophils absolute", "anc"),
    ),
    Analyte(
        "lymphocytes_abs",
        "Lymphocytes (absolute)",
        "x10^3/µL",
        ("absolute lymphocyte count", "lymphocytes absolute", "alc"),
    ),
    Analyte(
        "monocytes_abs",
        "Monocytes (absolute)",
        "x10^3/µL",
        ("absolute monocyte count", "monocytes absolute"),
    ),
    Analyte(
        "eosinophils_abs",
        "Eosinophils (absolute)",
        "x10^3/µL",
        ("absolute eosinophil count", "eosinophils absolute", "aec"),
    ),
    Analyte(
        "basophils_abs",
        "Basophils (absolute)",
        "x10^3/µL",
        ("absolute basophil count", "basophils absolute"),
    ),
    Analyte("nlr", "Neutrophil/lymphocyte ratio", None, ("nlr", "neutrophil lymphocyte ratio")),
)

ANALYTES: dict[str, Analyte] = {a.key: a for a in _ANALYTES}
_ALIAS: dict[str, str] = {}
for _a in _ANALYTES:
    for _alias in (_a.key.replace("_", " "), *_a.aliases):
        _ALIAS.setdefault(_alias, _a.key)


def _norm(text: str) -> str:
    text = text.lower().replace("µ", "u").replace("μ", "u").replace(".", "")
    text = re.sub(r"[^a-z0-9]+", " ", text)
    return re.sub(r"\s+", " ", text).strip()


def canonical_test(name: str) -> tuple[str, str]:
    """(key, display name). Known analytes get their canonical key; other
    names get ``other:<normalized name>`` so spelling/case variants still
    group together."""
    full = _norm(name)
    candidates = [full]
    candidates += [_norm(p) for p in re.findall(r"\(([^)]*)\)", name)]
    candidates.append(_norm(re.sub(r"\([^)]*\)", " ", name)))
    for candidate in candidates:
        if candidate in _ALIAS:
            key = _ALIAS[candidate]
            return key, ANALYTES[key].name
    return f"other:{full}", name.strip()


# ── Value / unit / range parsing ───────────────────────────────────────

_NUM = r"[<>≤≥]?\s*\d[\d,]*(?:\.\d+)?"
_EXP_UNIT = re.compile(r"^[x×]\s*10\s*\^?\s*([36])\b")


def _to_float(text: str) -> float | None:
    text = re.sub(r"[<>≤≥\s]", "", text).replace(",", "")
    try:
        return float(text)
    except ValueError:
        return None


def _unit_ok(rest: str) -> bool:
    """A unit tail: no further numbers except a 10^3 / 10^6 multiplier."""
    rest = rest.strip()
    rest = _EXP_UNIT.sub("", rest)
    return not re.search(r"\d", rest) and not re.search(r"[•;]", rest)


def parse_value(text: str | None) -> tuple[float, str | None] | None:
    """'7,050' → (7050, None); '4.46 × 106/μL' → (4.46, '× 106/μL').
    Anything with more than one number (panels, ranges) → None."""
    if not text:
        return None
    m = re.fullmatch(rf"\s*({_NUM})\s*(.*?)\s*", text)
    if not m or not _unit_ok(m.group(2)):
        return None
    value = _to_float(m.group(1))
    if value is None:
        return None
    return value, (m.group(2) or None)


def parse_range(text: str | None) -> tuple[float | None, float | None, str | None]:
    """'40.0 – 50.0%' → (40, 50, '%'); '<200' → (None, 200, None)."""
    if not text:
        return None, None, None
    m = re.fullmatch(rf"\s*({_NUM})\s*(?:-|–|—|to)\s*({_NUM})\s*(.*?)\s*", text)
    if m and _unit_ok(m.group(3)):
        return _to_float(m.group(1)), _to_float(m.group(2)), m.group(3) or None
    m = re.fullmatch(rf"\s*(<|≤|>|≥)\s*({_NUM})\s*(.*?)\s*", text)
    if m and _unit_ok(m.group(3)):
        bound = _to_float(m.group(2))
        if m.group(1) in "<≤":
            return None, bound, m.group(3) or None
        return bound, None, m.group(3) or None
    return None, None, None


def split_embedded_value(name: str) -> tuple[str, float, str | None] | None:
    """'Packed Cell Volume (PCV) 30.0%' → ('Packed Cell Volume (PCV)', 30.0, '%').

    Only the first number may start the value: a panel such as
    'Total Cholesterol / Non-HDL 267.4 mg/dL • 220.4 mg/dL' yields nothing
    rather than its last number."""
    m = re.search(r"\s(?=[<>≤≥]?\d)", name)
    if not m:
        return None
    head = name[: m.start()].strip()
    parsed = parse_value(name[m.end() :])
    if head and re.search(r"[A-Za-z]", head) and parsed:
        return head, parsed[0], parsed[1]
    return None


def _norm_unit(unit: str | None) -> str:
    if not unit:
        return ""
    u = unit.lower().replace("µ", "u").replace("μ", "u").replace("×", "x").replace(" ", "")
    u = u.replace("cu.mm", "ul").replace("cumm", "ul").replace("mm3", "ul").replace("cells/", "/")
    u = re.sub(r"x10\^?3", "x10^3", u)
    u = re.sub(r"x10\^?6", "x10^6", u)
    u = u.replace("million/", "x10^6/").replace("lakhs/", "x10^5/").replace("lakh/", "x10^5/")
    u = u.replace("thousand/", "x10^3/")
    return u


def _count_multiplier(unit: str | None) -> float | None:
    """Cells-per-µL multiplier for a count unit, else None."""
    u = _norm_unit(unit)
    m = re.fullmatch(r"(?:x10\^(\d))?/ul", u)
    if not m:
        return None
    return 10.0 ** int(m.group(1)) if m.group(1) else 1.0


def convert(key: str, value: float, unit: str | None) -> tuple[float, str | None]:
    """Convert into the analyte's display unit where that is safe."""
    analyte = ANALYTES.get(key)
    if analyte is None or analyte.unit is None:
        return value, unit
    target = analyte.unit
    if target in _COUNT_UNITS:
        mult = _count_multiplier(unit)
        if mult is not None:
            return value * mult / _COUNT_UNITS[target], target
        if not unit:
            return value, target
        return value, unit
    norm = _norm_unit(unit)
    if not norm or norm == _norm_unit(target) or norm in analyte.same_units:
        return value, target
    return value, unit


# ── Series ─────────────────────────────────────────────────────────────


@dataclass
class TrendPoint:
    date: date
    value: float
    flag: str | None
    ref_low: float | None
    ref_high: float | None
    lab_id: uuid.UUID
    record_id: uuid.UUID | None


@dataclass
class TrendSeries:
    key: str
    name: str
    unit: str | None
    points: list[TrendPoint] = field(default_factory=list)


def _flag(value: float, low: float | None, high: float | None, stored: str | None) -> str | None:
    if stored in ("low", "normal", "high"):
        return stored
    if low is not None and value < low:
        return "low"
    if high is not None and value > high:
        return "high"
    if low is not None or high is not None:
        return "normal"
    return None


def _extract(lab) -> tuple[str, str, float, str | None] | None:
    """(key, name, value, unit) for one lab row, or None if not numeric."""
    name = lab.test_name or ""
    value: float | None = lab.value_num
    unit: str | None = lab.units
    if value is None:
        parsed = parse_value(lab.result)
        if parsed:
            value, unit = parsed[0], parsed[1] or unit
    embedded = split_embedded_value(name)
    if embedded:
        name = embedded[0]
        if value is None:
            value, unit = embedded[1], embedded[2] or unit
    key, display = canonical_test(name)
    if key.startswith("other:") and lab.result:
        # "Hematological Parameter" + result "Hemoglobin (Hb) 9.2 g/dL"
        inner = split_embedded_value(lab.result)
        if inner:
            inner_key, inner_display = canonical_test(inner[0])
            if not inner_key.startswith("other:"):
                key, display = inner_key, inner_display
                if value is None:
                    value, unit = inner[1], inner[2] or unit
    if value is None or not lab.record_date:
        return None
    return key, display, value, unit


def _reference(lab, key: str, value: float, value_unit: str | None):
    """Reference range in the series' display unit.

    The range text carries its own unit ('4.0 – 10.0 × 103/μL') that can
    differ from the value's ('7,050 /cu.mm'); without one it is assumed to
    share the value's unit. If the converted range is still orders of
    magnitude away from the value, the unconverted numbers are used —
    labs routinely print ranges in the display unit without saying so."""
    text_low, text_high, text_unit = parse_range(lab.ref_value)
    low = lab.ref_low_num if lab.ref_low_num is not None else text_low
    high = lab.ref_high_num if lab.ref_high_num is not None else text_high
    if low is None and high is None:
        return None, None
    unit = text_unit or value_unit
    converted = (
        convert(key, low, unit)[0] if low is not None else None,
        convert(key, high, unit)[0] if high is not None else None,
    )

    def distance(pair) -> float:
        bounds = [b for b in pair if b is not None and b > 0]
        if not bounds or value <= 0:
            return 0.0
        mid = sum(bounds) / len(bounds)
        return abs(math.log10(value / mid))

    raw = (low, high)
    return converted if distance(converted) <= distance(raw) + 1 else raw


def build_series(labs) -> list[TrendSeries]:
    """Group lab rows into per-test series, newest series first."""
    series: dict[tuple[str, str | None], TrendSeries] = {}
    for lab in labs:
        extracted = _extract(lab)
        if extracted is None:
            continue
        key, display, raw_value, raw_unit = extracted
        value, unit = convert(key, raw_value, raw_unit)
        low, high = _reference(lab, key, value, raw_unit)
        bucket = series.setdefault((key, unit), TrendSeries(key=key, name=display, unit=unit))
        bucket.points.append(
            TrendPoint(
                date=lab.record_date,
                value=round(value, 4),
                flag=_flag(value, low, high, lab.flag if lab.value_num is not None else None),
                ref_low=low,
                ref_high=high,
                lab_id=lab.id,
                record_id=lab.record_id,
            )
        )
    out = []
    for bucket in series.values():
        seen: set[tuple[date, float]] = set()
        unique = []
        for point in sorted(bucket.points, key=lambda p: (p.date, p.ref_low is None)):
            marker = (point.date, point.value)
            if marker in seen:
                continue
            seen.add(marker)
            unique.append(point)
        bucket.points = unique
        out.append(bucket)
    out.sort(key=lambda s: (s.points[-1].date, s.name), reverse=True)
    return out


# ── Condition → suggested tests ────────────────────────────────────────

_SUGGESTIONS: tuple[tuple[str, tuple[str, ...], tuple[str, ...]], ...] = (
    # (name pattern, ICD-10 prefixes, analyte keys)
    (
        r"diabet|prediabet|hyperglyc|insulin resist",
        ("E10", "E11", "E13", "R73"),
        ("hba1c", "glucose_fasting", "glucose_pp", "creatinine", "ldl"),
    ),
    (
        r"thyro|hashimoto|graves",
        ("E00", "E01", "E02", "E03", "E04", "E05", "E06"),
        ("tsh", "ft4", "t3"),
    ),
    (
        r"hypertens|blood pressure",
        ("I10", "I11", "I12", "I13", "I15"),
        ("creatinine", "potassium", "sodium", "egfr"),
    ),
    (
        r"cholesterol|lipid",
        ("E78",),
        ("ldl", "hdl", "total_cholesterol", "triglycerides", "non_hdl"),
    ),
    (
        r"an(a)?emi|thalass",
        ("D50", "D51", "D52", "D53", "D55", "D56", "D57", "D58", "D59", "D61", "D62", "D63", "D64"),
        ("hemoglobin", "ferritin", "mcv", "rdw", "iron", "vitamin_b12"),
    ),
    (
        r"kidney|renal|ckd|nephr",
        ("N03", "N04", "N05", "N18", "N19"),
        ("creatinine", "egfr", "urea", "potassium", "uric_acid"),
    ),
    (r"vitamin d|vit d", ("E55",), ("vitamin_d",)),
    (r"b12", ("E53",), ("vitamin_b12", "hemoglobin", "mcv")),
    (
        r"liver|hepat|fatty",
        ("K70", "K71", "K72", "K73", "K74", "K75", "K76", "K77", "B18"),
        ("alt", "ast", "alp", "bilirubin_total"),
    ),
    (r"gout|uric", ("M10", "E79"), ("uric_acid", "creatinine")),
    (r"arthrit|lupus|inflamm", ("M05", "M06", "M32"), ("esr", "crp", "hemoglobin")),
)


def suggest_tests(name: str, icd10_code: str | None) -> list[str]:
    """Commonly monitored tests for a condition (ordered, de-duplicated)."""
    lowered = name.lower()
    code = (icd10_code or "").upper().replace(".", "")
    keys: list[str] = []
    for pattern, prefixes, analytes in _SUGGESTIONS:
        if re.search(pattern, lowered) or (code and code.startswith(prefixes)):
            keys.extend(k for k in analytes if k not in keys)
    return keys


def analyte_name(key: str) -> str:
    """Display name for a key (known analytes only; others keep their own)."""
    analyte = ANALYTES.get(key)
    return analyte.name if analyte else key.removeprefix("other:")
