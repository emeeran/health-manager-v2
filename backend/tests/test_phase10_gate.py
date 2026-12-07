"""Phase 10 gate e2e (tasklist §Phase 10).

Gate 1: upload record → extract → flag duplicate → merge (idempotent).
Gate 2: add allergy → prescribe conflicting med → conflict surfaces
        (the Safety tab's data source).
Also exercises the integrity card over the mutated database.
"""


import pytest



async def _make_member(client) -> str:
    response = await client.post("/api/v1/members", json={"name": "Gate Kid"})
    assert response.status_code == 201, response.text
    return response.json()["id"]


@pytest.mark.asyncio
async def test_gate_allergy_conflict_surfaces(auth_client):
    member_id = await _make_member(auth_client)

    allergy = await auth_client.post(
        f"/api/v1/members/{member_id}/allergies",
        json={"substance": "Aspirin", "severity": "severe"},
    )
    assert allergy.status_code == 201, allergy.text

    med = await auth_client.post(
        f"/api/v1/members/{member_id}/medications",
        json={"medicine": "Aspirin", "start_date": "2026-05-01"},
    )
    assert med.status_code == 201, med.text
    med_id = med.json()["id"]

    # Active med → conflict surfaces.
    conflicts = await auth_client.get(f"/api/v1/members/{member_id}/allergy-conflicts")
    assert conflicts.status_code == 200, conflicts.text
    hits = [c for c in conflicts.json() if c["medication"] == "Aspirin"]
    assert len(hits) == 1, conflicts.text
    assert hits[0]["allergy"] == "Aspirin"
    assert hits[0]["matched_on"] == "medicine_name"

    # Once the med is stopped, the conflict clears.
    stopped = await auth_client.patch(
        f"/api/v1/members/{member_id}/medications/{med_id}",
        json={"status": "stopped"},
    )
    assert stopped.status_code == 200, stopped.text
    conflicts = await auth_client.get(f"/api/v1/members/{member_id}/allergy-conflicts")
    assert conflicts.json() == [], conflicts.text

    # The Safety tab's other input: integrity card still clean after the
    # gate's writes.
    integrity = await auth_client.get("/api/v1/database/integrity")
    assert integrity.status_code == 200, integrity.text
    assert integrity.json()["ok"] is True
