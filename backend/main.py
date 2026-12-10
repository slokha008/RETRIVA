import sys
from datetime import datetime, timezone
from pathlib import Path
from typing import Any, Dict, List, Optional

from fastapi import FastAPI, HTTPException, Query
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel

_BACKEND_DIR = str(Path(__file__).resolve().parent)
if _BACKEND_DIR not in sys.path:
    sys.path.insert(0, _BACKEND_DIR)

from database import supabase
from matching import compute_report_match, extract_ai_attributes

MATCH_THRESHOLD = 30.0

app = FastAPI(
    title="RETRIVA API",
    description="Universal Recovery Network",
    version="1.1.0",
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=[
    "http://localhost:5173",
    "http://127.0.0.1:5173",
    "http://localhost:4173",
    "http://127.0.0.1:4173",
    "https://retrivafrontend.vercel.app",
],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)


class ReportStatusUpdate(BaseModel):
    status: str


class MatchStatusUpdate(BaseModel):
    status: str


class ClaimRequest(BaseModel):
    claimant_name: Optional[str] = None
    claimant_contact: str
    ownership_proof: str


def sanitize_report(report: Dict[str, Any], locations_by_id: Optional[Dict[str, Dict[str, Any]]] = None) -> Dict[str, Any]:
    """Return a public-safe report object enriched with location text."""
    ai_attrs = report.get("ai_attributes") or {}
    loc_obj = locations_by_id.get(report.get("location_id")) if (locations_by_id and report.get("location_id")) else None

    location_name = (
        (loc_obj.get("name") if loc_obj else None)
        or ai_attrs.get("location_text")
        or ""
    )
    city = (
        (loc_obj.get("city") if loc_obj else None)
        or ai_attrs.get("city")
        or ""
    )

    clean = {k: v for k, v in report.items() if k != "private_details"}
    clean["location_name"] = location_name
    clean["city"] = city
    clean["has_contact_info"] = bool((report.get("private_details") or {}).get("contact_hint"))
    return clean


def fetch_locations_map() -> Dict[str, Dict[str, Any]]:
    resp = supabase.table("locations").select("id, name, city, address, latitude, longitude").execute()
    return {row["id"]: row for row in (resp.data or []) if row.get("id")}


def matches_search_query(report: Dict[str, Any], query: str) -> bool:
    if not query:
        return True
    q = query.strip().lower()
    haystack = " ".join(
        str(v or "")
        for v in [
            report.get("item_name"),
            report.get("category"),
            report.get("brand"),
            report.get("color"),
            report.get("description"),
            report.get("location_name"),
            report.get("city"),
            " ".join((report.get("ai_attributes") or {}).get("keywords") or []),
        ]
    ).lower()
    terms = [t for t in q.split() if t]
    return all(term in haystack for term in terms)


def sync_matches_for_report(new_report: Dict[str, Any], locations_by_id: Optional[Dict[str, Dict[str, Any]]] = None) -> List[Dict[str, Any]]:
    """Compare a newly created report against open opposite-type reports and persist candidate matches."""
    report_type = new_report.get("report_type")
    opposite_type = "found" if report_type == "lost" else "lost"

    opp_resp = (
        supabase.table("reports")
        .select("*")
        .eq("report_type", opposite_type)
        .eq("status", "open")
        .execute()
    )
    opposites = opp_resp.data or []
    if not opposites:
        return []

    if locations_by_id is None:
        locations_by_id = fetch_locations_map()

    new_enriched = sanitize_report(new_report, locations_by_id)
    created_or_updated: List[Dict[str, Any]] = []

    for opp in opposites:
        opp_enriched = sanitize_report(opp, locations_by_id)
        lost_item = new_enriched if report_type == "lost" else opp_enriched
        found_item = opp_enriched if report_type == "lost" else new_enriched

        result = compute_report_match(lost_item, found_item)
        if result["match_score"] < MATCH_THRESHOLD:
            continue

        existing_resp = (
            supabase.table("matches")
            .select("*")
            .eq("lost_report_id", lost_item["id"])
            .eq("found_report_id", found_item["id"])
            .execute()
        )
        existing_rows = existing_resp.data or []

        payload = {
            "lost_report_id": lost_item["id"],
            "found_report_id": found_item["id"],
            "match_score": result["match_score"],
            "match_explanation": result["match_explanation"],
            "match_attributes": result["match_attributes"],
        }

        if existing_rows:
            existing = existing_rows[0]
            if existing.get("status") == "rejected":
                continue
            upd = supabase.table("matches").update(payload).eq("id", existing["id"]).execute()
            if upd.data:
                created_or_updated.append(upd.data[0])
        else:
            payload["status"] = "suggested"
            ins = supabase.table("matches").insert(payload).execute()
            if ins.data:
                created_or_updated.append(ins.data[0])

    created_or_updated.sort(key=lambda m: float(m.get("match_score") or 0), reverse=True)
    return created_or_updated


@app.get("/")
def home():
    return {
        "message": "Welcome to RETRIVA",
        "platform": "Universal Recovery Network",
        "status": "online",
    }


@app.get("/health")
def health():
    try:
        supabase.table("reports").select("id").limit(1).execute()
        return {
            "status": "healthy",
            "database": "connected",
        }
    except Exception as error:
        return {
            "status": "error",
            "database": "connection failed",
            "detail": str(error),
        }


@app.get("/reports")
def get_reports(
    report_type: Optional[str] = Query(default=None, description="Filter by lost or found"),
    category: Optional[str] = Query(default=None, description="Filter by category"),
    search: Optional[str] = Query(default=None, description="Search term"),
    status: str = Query(default="open", description="Filter by status or 'all'"),
):
    try:
        query = supabase.table("reports").select("*").order("created_at", desc=True)

        if report_type and report_type.lower() in ("lost", "found"):
            query = query.eq("report_type", report_type.lower())
        if status and status.lower() != "all":
            query = query.eq("status", status.lower())
        if category and category.lower() not in ("all", "all items"):
            query = query.eq("category", category)

        response = query.execute()
        locations_map = fetch_locations_map()
        reports = [sanitize_report(r, locations_map) for r in (response.data or [])]

        if search and search.strip():
            reports = [r for r in reports if matches_search_query(r, search)]

        return {
            "status": "success",
            "count": len(reports),
            "reports": reports,
        }
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.get("/reports/found")
def get_found_reports(
    category: Optional[str] = None,
    search: Optional[str] = None,
):
    return get_reports(report_type="found", category=category, search=search, status="open")


@app.get("/reports/lost")
def get_lost_reports(
    category: Optional[str] = None,
    search: Optional[str] = None,
):
    return get_reports(report_type="lost", category=category, search=search, status="open")


@app.get("/reports/{report_id}")
def get_report_by_id(report_id: str):
    try:
        resp = supabase.table("reports").select("*").eq("id", report_id).execute()
        if not resp.data:
            raise HTTPException(status_code=404, detail="Report not found")
        locations_map = fetch_locations_map()
        return {
            "status": "success",
            "report": sanitize_report(resp.data[0], locations_map),
        }
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.post("/reports")
def create_report(payload: dict):
    try:
        report_type = (payload.get("report_type") or "").strip().lower()
        item_name = (payload.get("item_name") or "").strip()

        if report_type not in ["lost", "found"]:
            raise HTTPException(status_code=400, detail="Report type must be 'lost' or 'found'")

        if not item_name:
            raise HTTPException(status_code=400, detail="Item name is required")

        lat_val = payload.get("latitude")
        lon_val = payload.get("longitude")
        try:
            latitude = float(lat_val) if lat_val not in (None, "") else None
            longitude = float(lon_val) if lon_val not in (None, "") else None
        except (TypeError, ValueError):
            raise HTTPException(status_code=400, detail="Latitude and longitude must be valid numbers")

        location_name = (payload.get("location_name") or "").strip()
        city = (payload.get("city") or "").strip()
        location_id = payload.get("location_id")

        if not location_id and (location_name or city):
            loc_insert = {
                "name": location_name or city,
                "city": city or None,
                "latitude": latitude,
                "longitude": longitude,
            }
            loc_resp = supabase.table("locations").insert(loc_insert).execute()
            if loc_resp.data:
                location_id = loc_resp.data[0]["id"]

        incident_time = payload.get("incident_time") or payload.get("incident_date") or None
        if isinstance(incident_time, str) and len(incident_time.strip()) == 10:
            incident_time = f"{incident_time.strip()}T12:00:00+00:00"
        elif not incident_time:
            incident_time = None

        private_details = dict(payload.get("private_details") or {})
        contact_hint = (payload.get("contact_hint") or "").strip()
        if contact_hint:
            private_details["contact_hint"] = contact_hint
        reporter_name = (payload.get("reporter_name") or "").strip()
        if reporter_name:
            private_details["reporter_name"] = reporter_name

        ai_attributes = extract_ai_attributes(payload)

        report_data = {
            "report_type": report_type,
            "item_name": item_name,
            "category": (payload.get("category") or "Other").strip() or "Other",
            "brand": (payload.get("brand") or "").strip() or None,
            "color": (payload.get("color") or "").strip() or None,
            "description": (payload.get("description") or "").strip() or None,
            "location_id": location_id,
            "latitude": latitude,
            "longitude": longitude,
            "incident_time": incident_time,
            "private_details": private_details,
            "ai_attributes": ai_attributes,
            "status": "open",
        }

        response = supabase.table("reports").insert(report_data).execute()
        created_report = response.data[0] if response.data else None

        locations_map = fetch_locations_map()
        matched_records: List[Dict[str, Any]] = []
        if created_report:
            matched_records = sync_matches_for_report(created_report, locations_map)

        return {
            "status": "success",
            "message": "Report submitted successfully",
            "report": sanitize_report(created_report, locations_map) if created_report else None,
            "matches_found": len(matched_records),
            "matches": matched_records,
        }

    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.patch("/reports/{report_id}/status")
def update_report_status(report_id: str, body: ReportStatusUpdate):
    new_status = body.status.strip().lower()
    if new_status not in ("open", "matched", "recovered", "closed"):
        raise HTTPException(status_code=400, detail="Status must be open, matched, recovered, or closed")
    try:
        resp = supabase.table("reports").update({"status": new_status}).eq("id", report_id).execute()
        if not resp.data:
            raise HTTPException(status_code=404, detail="Report not found")
        locations_map = fetch_locations_map()
        return {
            "status": "success",
            "report": sanitize_report(resp.data[0], locations_map),
        }
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.get("/matches")
def get_matches(
    report_id: Optional[str] = Query(default=None, description="Filter matches for a specific report ID"),
    status: Optional[str] = Query(default=None, description="Filter by match status"),
    min_score: float = Query(default=0.0, ge=0.0, le=100.0),
):
    try:
        query = supabase.table("matches").select("*").order("match_score", desc=True)
        if status and status.lower() != "all":
            query = query.eq("status", status.lower())
        if min_score > 0:
            query = query.gte("match_score", min_score)

        matches_resp = query.execute()
        raw_matches = matches_resp.data or []

        if report_id:
            raw_matches = [
                m for m in raw_matches
                if m.get("lost_report_id") == report_id or m.get("found_report_id") == report_id
            ]

        if not raw_matches:
            return {"status": "success", "count": 0, "matches": []}

        reports_resp = supabase.table("reports").select("*").execute()
        locations_map = fetch_locations_map()
        reports_by_id = {
            r["id"]: sanitize_report(r, locations_map)
            for r in (reports_resp.data or [])
        }

        enriched_matches = []
        for m in raw_matches:
            lost_rep = reports_by_id.get(m.get("lost_report_id"))
            found_rep = reports_by_id.get(m.get("found_report_id"))
            if not lost_rep or not found_rep:
                continue
            enriched_matches.append({
                **m,
                "lost_report": lost_rep,
                "found_report": found_rep,
            })

        return {
            "status": "success",
            "count": len(enriched_matches),
            "matches": enriched_matches,
        }
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.post("/matches/recompute")
def recompute_all_matches():
    try:
        reports_resp = supabase.table("reports").select("*").eq("status", "open").execute()
        open_reports = reports_resp.data or []
        locations_map = fetch_locations_map()

        lost_reports = [sanitize_report(r, locations_map) for r in open_reports if r.get("report_type") == "lost"]
        found_reports = [sanitize_report(r, locations_map) for r in open_reports if r.get("report_type") == "found"]

        existing_resp = supabase.table("matches").select("*").execute()
        existing_map = {
            (m.get("lost_report_id"), m.get("found_report_id")): m
            for m in (existing_resp.data or [])
        }

        created = 0
        updated = 0
        for lost_item in lost_reports:
            for found_item in found_reports:
                result = compute_report_match(lost_item, found_item)
                key = (lost_item["id"], found_item["id"])
                existing = existing_map.get(key)

                if result["match_score"] < MATCH_THRESHOLD:
                    continue

                payload = {
                    "lost_report_id": lost_item["id"],
                    "found_report_id": found_item["id"],
                    "match_score": result["match_score"],
                    "match_explanation": result["match_explanation"],
                    "match_attributes": result["match_attributes"],
                }

                if existing:
                    if existing.get("status") == "rejected":
                        continue
                    supabase.table("matches").update(payload).eq("id", existing["id"]).execute()
                    updated += 1
                else:
                    payload["status"] = "suggested"
                    supabase.table("matches").insert(payload).execute()
                    created += 1

        return {
            "status": "success",
            "lost_count": len(lost_reports),
            "found_count": len(found_reports),
            "matches_created": created,
            "matches_updated": updated,
        }
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.patch("/matches/{match_id}")
def update_match_status(match_id: str, body: MatchStatusUpdate):
    new_status = body.status.strip().lower()
    if new_status not in ("suggested", "accepted", "verified", "rejected"):
        raise HTTPException(status_code=400, detail="Match status must be suggested, accepted, verified, or rejected")
    try:
        resp = supabase.table("matches").update({"status": new_status}).eq("id", match_id).execute()
        if not resp.data:
            raise HTTPException(status_code=404, detail="Match not found")

        match_row = resp.data[0]
        if new_status == "verified":
            # Mark both linked reports as recovered when ownership match is verified
            if match_row.get("lost_report_id"):
                supabase.table("reports").update({"status": "recovered"}).eq("id", match_row["lost_report_id"]).execute()
            if match_row.get("found_report_id"):
                supabase.table("reports").update({"status": "recovered"}).eq("id", match_row["found_report_id"]).execute()

        return {
            "status": "success",
            "match": match_row,
        }
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.post("/matches/{match_id}/claim")
def submit_match_claim(match_id: str, body: ClaimRequest):
    if not body.claimant_contact.strip() or not body.ownership_proof.strip():
        raise HTTPException(status_code=400, detail="Contact info and ownership proof are required")
    try:
        match_resp = supabase.table("matches").select("*").eq("id", match_id).execute()
        if not match_resp.data:
            raise HTTPException(status_code=404, detail="Match not found")

        verification_payload = {
            "match_id": match_id,
            "questions": {"prompt": "Describe unique identifiers or contents to verify ownership"},
            "answers": {
                "claimant_name": (body.claimant_name or "").strip() or "Community Member",
                "claimant_contact": body.claimant_contact.strip(),
                "ownership_proof": body.ownership_proof.strip(),
                "submitted_at": datetime.now(timezone.utc).isoformat(),
            },
            "status": "pending",
        }
        ver_resp = supabase.table("verification_requests").insert(verification_payload).execute()
        upd_resp = supabase.table("matches").update({"status": "accepted"}).eq("id", match_id).execute()

        return {
            "status": "success",
            "message": "Verification claim submitted",
            "match": upd_resp.data[0] if upd_resp.data else match_resp.data[0],
            "verification_request": ver_resp.data[0] if ver_resp.data else None,
        }
    except HTTPException:
        raise
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))


@app.get("/activity")
def get_network_activity():
    try:
        reports_resp = supabase.table("reports").select("*").order("created_at", desc=True).limit(20).execute()
        matches_resp = supabase.table("matches").select("*").order("created_at", desc=True).limit(20).execute()
        locations_map = fetch_locations_map()

        all_reports = [sanitize_report(r, locations_map) for r in (reports_resp.data or [])]
        all_matches = matches_resp.data or []

        # Also fetch accurate counts
        count_reports_resp = supabase.table("reports").select("id, report_type, status").execute()
        count_rows = count_reports_resp.data or []

        lost_open = sum(1 for r in count_rows if r.get("report_type") == "lost" and r.get("status") == "open")
        found_open = sum(1 for r in count_rows if r.get("report_type") == "found" and r.get("status") == "open")
        recovered_count = sum(1 for r in count_rows if r.get("status") == "recovered")
        active_matches = sum(1 for m in all_matches if m.get("status") != "rejected")

        return {
            "status": "success",
            "stats": {
                "total_reports": len(count_rows),
                "lost_open": lost_open,
                "found_open": found_open,
                "recovered_count": recovered_count,
                "active_matches": active_matches,
            },
            "recent_reports": all_reports[:6],
        }
    except Exception as error:
        raise HTTPException(status_code=500, detail=str(error))
