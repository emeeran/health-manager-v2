"""Lab trend grouping (unit-level, on real-world name/unit variants) and
the trends / condition-overview endpoints."""

import uuid
from datetime import date
from types import SimpleNamespace

import pytest

from app.services.lab_trends import (
    build_series,
    canonical_test,
    parse_range,
    parse_value,
    split_embedded_value,
    suggest_tests,
)


@pytest.mark.parametrize(
    ("name", "key"),
    [
        ("Hemoglobin", "hemoglobin"),
        ("Haemoglobin", "hemoglobin"),
        ("TOTAL LEUCOCYTE COUNT (TLC)", "wbc"),
        ("Total Leukocyte Count (WBC)", "wbc"),
        ("Total WBC Count", "wbc"),
        ("RBC COUNT", "rbc"),
        ("Red Blood Cell (RBC) Count", "rbc"),
        ("PCV", "pcv"),
        ("Packed Cell Volume (PCV)", "pcv"),
        ("R.D.W", "rdw"),
        ("Red Cell Distribution Width (RDW)", "rdw"),
        ("Mean Corpuscular Hb (MCH)", "mch"),
        ("Mean Corpuscular Hb Conc. (MCHC)", "mchc"),
        ("PLATELET COUNT", "platelets"),
        ("Platelet Count & MPV", "platelets"),
        ("NEUTROPHILS", "neutrophils_pct"),
        ("NEUTROPHILS (Absolute)", "neutrophils_abs"),
        ("Absolute Neutrophil Count", "neutrophils_abs"),
        ("ESR (Modified Westergren)", "esr"),
        ("Thyroid Stimulating Hormone (TSH)", "tsh"),
        ("25-Hydroxy Vitamin D3", "vitamin_d"),
        ("Vitamin D", "vitamin_d"),
        ("HbA1c", "hba1c"),
        ("S. Creatinine", "creatinine"),
    ],
)
def test_canonical_test(name, key):
    assert canonical_test(name)[0] == key


def test_unknown_names_group_case_insensitively():
    assert canonical_test("Urine Routine")[0] == canonical_test("urine routine")[0]
    assert canonical_test("Urine Routine")[0].startswith("other:")


def test_parse_value_and_range():
    assert parse_value("7,050") == (7050.0, None)
    assert parse_value("4.46 × 106/μL") == (4.46, "× 106/μL")
    assert parse_value("25.2%") == (25.2, "%")
    assert parse_value("94.0 mg/dL • 6.1%") is None  # panel, not one value
    assert parse_value("Normal") is None
    assert parse_range("40.0 – 50.0%") == (40.0, 50.0, "%")
    assert parse_range("4000-10000") == (4000.0, 10000.0, None)
    assert parse_range("<200") == (None, 200.0, None)
    assert parse_range("TC <200; Non-HDL <130") == (None, None, None)
    assert split_embedded_value("Packed Cell Volume (PCV) 30.0%") == (
        "Packed Cell Volume (PCV)",
        30.0,
        "%",
    )


def _lab(name, *, value=None, result=None, units=None, ref=None, low=None, high=None, day):
    return SimpleNamespace(
        id=uuid.uuid4(),
        record_id=None,
        test_name=name,
        value_num=value,
        result=result,
        units=units,
        ref_value=ref,
        ref_low_num=low,
        ref_high_num=high,
        flag=None,
        record_date=day,
    )


def test_build_series_unifies_names_units_and_duplicates():
    labs = [
        _lab(
            "TOTAL LEUCOCYTE COUNT (TLC)",
            result="7,050",
            units="cells/cu.mm",
            ref="4000-10000",
            day=date(2025, 4, 10),
        ),
        _lab(
            "TOTAL LEUCOCYTE COUNT (TLC)",
            result="7,050",
            units="cells/cu.mm",
            ref="4000-10000",
            day=date(2025, 4, 10),
        ),  # imported twice
        _lab(
            "Total Leukocyte Count (WBC)",
            result="7.77 × 103/μL",
            units="/μL",
            ref="4.0 – 10.0 × 103/μL",
            day=date(2025, 11, 15),
        ),
        _lab(
            "Total WBC Count", value=11.2, units="x10^3/µL", low=4, high=10, day=date(2026, 8, 29)
        ),
        _lab("Lipid profile", result="Increased", day=date(2025, 11, 15)),
        _lab("Hemoglobin", value=9.2, units="g/dL", day=None),  # undated: skipped
    ]
    [wbc] = build_series(labs)
    assert wbc.key == "wbc" and wbc.unit == "x10^3/µL"
    assert [p.value for p in wbc.points] == [7.05, 7.77, 11.2]
    assert [(p.ref_low, p.ref_high) for p in wbc.points] == [(4, 10), (4, 10), (4, 10)]
    assert [p.flag for p in wbc.points] == ["normal", "normal", "high"]


def test_name_embedded_values_are_used():
    [pcv] = build_series(
        [
            _lab("PCV", value=31.0, units="%", day=date(2025, 4, 10)),
            _lab(
                "Packed Cell Volume (PCV) 30.0%",
                units="%",
                ref="40.0 – 50.0%",
                day=date(2026, 11, 14),
            ),
            _lab(
                "Hematological Parameter",
                result="Packed Cell Volume (PCV) 30.0%",
                units="%",
                day=date(2026, 11, 14),
            ),  # same reading, other import
        ]
    )
    assert [(p.date.year, p.value, p.flag) for p in pcv.points] == [
        (2025, 31.0, None),
        (2026, 30.0, "low"),
    ]


@pytest.mark.parametrize(
    ("name", "code", "expected"),
    [
        ("Type 2 diabetes", None, "hba1c"),
        ("Sugar", "E11.9", "hba1c"),
        ("Hypothyroidism", None, "tsh"),
        ("High cholesterol", None, "ldl"),
        ("Iron deficiency anaemia", None, "ferritin"),
    ],
)
def test_suggest_tests(name, code, expected):
    assert expected in suggest_tests(name, code)


def test_suggest_tests_unknown_condition():
    assert suggest_tests("Migraine", None) == []


# ── endpoints ──────────────────────────────────────────────────────────


async def _member(client) -> str:
    return (await client.post("/api/v1/members", json={"name": "Asha"})).json()["id"]


async def _lab_api(client, member_id, **body):
    resp = await client.post(f"/api/v1/members/{member_id}/labs", json=body)
    assert resp.status_code == 201, resp.text
    return resp.json()


async def test_trends_endpoint(auth_client):
    member_id = await _member(auth_client)
    await _lab_api(
        auth_client,
        member_id,
        test_name="HbA1c",
        value_num=7.8,
        units="%",
        record_date="2026-01-10",
    )
    await _lab_api(
        auth_client,
        member_id,
        test_name="Glycated Hemoglobin",
        result="7.1%",
        units="%",
        ref_value="4.0 - 5.6%",
        record_date="2026-06-10",
    )
    await _lab_api(auth_client, member_id, test_name="TSH", value_num=2.1, record_date="2026-03-01")

    series = (await auth_client.get(f"/api/v1/members/{member_id}/labs/trends")).json()
    assert [s["key"] for s in series] == ["hba1c", "tsh"]
    hba1c = series[0]
    assert [p["value"] for p in hba1c["points"]] == [7.8, 7.1]
    assert hba1c["latest"]["flag"] == "high"
    assert hba1c["change"] == pytest.approx(-0.7)
    assert hba1c["previous"]["value"] == 7.8

    only = (await auth_client.get(f"/api/v1/members/{member_id}/labs/trends?keys=tsh")).json()
    assert [s["key"] for s in only] == ["tsh"]


async def test_condition_overview_and_tracked_tests(auth_client):
    member_id = await _member(auth_client)
    base = f"/api/v1/members/{member_id}"
    await _lab_api(
        auth_client,
        member_id,
        test_name="HbA1c",
        value_num=7.8,
        units="%",
        record_date="2026-01-10",
    )
    await _lab_api(
        auth_client,
        member_id,
        test_name="Hemoglobin",
        value_num=13.0,
        units="g/dL",
        record_date="2026-01-10",
    )
    condition = (
        await auth_client.post(
            f"{base}/conditions", json={"name": "Type 2 diabetes", "status": "chronic"}
        )
    ).json()
    assert condition["tracked_labs"][:2] == ["hba1c", "glucose_fasting"]
    assert condition["tracked_labs_custom"] is False

    record = (
        await auth_client.post(
            f"{base}/records", json={"record_type": "doctor_visit", "record_date": "2026-01-11"}
        )
    ).json()
    await auth_client.post(f"{base}/conditions/{condition['id']}/records/{record['id']}")
    med = (
        await auth_client.post(
            f"{base}/medications", json={"medicine": "Metformin", "dosage": "500 mg"}
        )
    ).json()
    await auth_client.post(f"{base}/conditions/{condition['id']}/medications/{med['id']}")
    future = "2099-01-01T09:00:00Z"
    await auth_client.post(
        f"{base}/appointments", json={"title": "Diabetes review", "scheduled_at": future}
    )

    overview = (await auth_client.get(f"{base}/conditions/{condition['id']}/overview")).json()
    assert [r["id"] for r in overview["records"]] == [record["id"]]
    assert [m["medicine"] for m in overview["medications"]] == ["Metformin"]
    assert [s["key"] for s in overview["lab_trends"]] == ["hba1c"]
    tracked = {t["key"]: t["has_data"] for t in overview["tracked_labs"]}
    assert tracked["hba1c"] is True and tracked["glucose_fasting"] is False
    assert {a["key"] for a in overview["available_labs"]} == {"hba1c", "hemoglobin"}
    assert [a["title"] for a in overview["upcoming_appointments"]] == ["Diabetes review"]

    # Choosing tests replaces the suggestions; null restores them.
    chosen = await auth_client.patch(
        f"{base}/conditions/{condition['id']}", json={"tracked_labs": ["hemoglobin", "hemoglobin"]}
    )
    assert chosen.json()["tracked_labs"] == ["hemoglobin"]
    assert chosen.json()["tracked_labs_custom"] is True
    overview = (await auth_client.get(f"{base}/conditions/{condition['id']}/overview")).json()
    assert [s["key"] for s in overview["lab_trends"]] == ["hemoglobin"]
    reset = await auth_client.patch(
        f"{base}/conditions/{condition['id']}", json={"tracked_labs": None}
    )
    assert reset.json()["tracked_labs_custom"] is False


async def test_overview_is_member_scoped(auth_client):
    member_id = await _member(auth_client)
    other = await _member(auth_client)
    condition = (
        await auth_client.post(f"/api/v1/members/{member_id}/conditions", json={"name": "x"})
    ).json()
    resp = await auth_client.get(f"/api/v1/members/{other}/conditions/{condition['id']}/overview")
    assert resp.status_code == 404


def test_panel_names_do_not_yield_a_value():
    assert split_embedded_value("Total Cholesterol / Non-HDL 267.4 mg/dL • 220.4 mg/dL") is None
    assert (
        build_series(
            [_lab("Total Cholesterol / Non-HDL 267.4 mg/dL • 220.4 mg/dL", day=date(2026, 1, 1))]
        )
        == []
    )


def test_reference_range_uses_its_own_unit():
    [plt] = build_series(
        [
            _lab(
                "Platelet Count & MPV 309,000 /cu.mm",
                units="/cu.mm",
                ref="150 – 400 × 103/μL",
                low=150,
                high=400,
                day=date(2026, 11, 14),
            ),
        ]
    )
    point = plt.points[0]
    assert (point.value, point.ref_low, point.ref_high, point.flag) == (309, 150, 400, "normal")


def test_unitless_reference_in_display_unit_is_not_rescaled():
    [wbc] = build_series(
        [_lab("TLC", result="7,050", units="/cu.mm", ref="4.0 - 10.0", day=date(2026, 1, 1))]
    )
    assert (wbc.points[0].ref_low, wbc.points[0].ref_high, wbc.points[0].flag) == (4, 10, "normal")
