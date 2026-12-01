import json
from typing import Any, Dict, List, Optional, Set, Tuple

from database import DEFAULT_ASSIGNMENT_WEIGHTS, create_notification, log_audit, utc_now

PRIORITY_RANK = {"Hot": 1, "Warm": 2, "Cold": 3}


class RepUnavailableError(ValueError):
    """Raised when attempting to assign a lead to a representative who is On Leave."""


def get_assignment_weights(conn) -> Dict[str, float]:
    row = conn.execute("SELECT assignment_weights FROM scoring_config WHERE id = 1").fetchone()
    if row:
        return json.loads(row["assignment_weights"])
    return dict(DEFAULT_ASSIGNMENT_WEIGHTS)


def _normalize_weights(weights: Dict[str, float]) -> Dict[str, float]:
    total_w = sum(weights.values()) or 1.0
    return {k: v / total_w for k, v in weights.items()}


def _parse_json_list(raw: Any) -> List[str]:
    if isinstance(raw, list):
        return raw
    try:
        return json.loads(raw or "[]")
    except Exception:
        return []


def _score_rep_for_lead(
    lead: Dict[str, Any],
    rep: Dict[str, Any],
    norm_w: Dict[str, float],
) -> Dict[str, Any]:
    """Compute 6-factor XAI match score and metadata for a single (lead, rep) pair."""
    specialties = _parse_json_list(rep.get("therapeutic_specialties"))
    segments = _parse_json_list(rep.get("segment_expertise"))
    familiar = _parse_json_list(rep.get("familiar_accounts"))

    # 1. Territory / proximity
    same_territory = rep["territory"].lower() == lead["territory"].lower()
    same_region = rep["region"].lower() == lead["region"].lower()
    if same_territory:
        territory_score = 100.0
        territory_note = f"Exact city match ({rep['territory']})"
    elif same_region:
        territory_score = 65.0
        territory_note = f"Same region ({rep['region']})"
    else:
        territory_score = 25.0
        territory_note = f"Cross-region ({rep['territory']})"

    # 2. Therapeutic specialty
    if lead["therapeutic_area"] in specialties:
        ta_score = 100.0
        ta_note = f"Primary specialty in {lead['therapeutic_area']}"
    else:
        ta_score = 35.0
        ta_note = f"Adjacent therapeutic coverage ({', '.join(specialties[:2])})"

    # 3. Segment expertise
    if lead["segment"] in segments:
        seg_score = 100.0
        seg_note = f"Proven {lead['segment']} expertise"
    else:
        seg_score = 45.0
        seg_note = f"Generalist across {', '.join(segments[:2])}"

    # 4. Workload headroom & availability
    max_cap = max(1, int(rep["max_capacity"]))
    active = int(rep["active_leads"])
    headroom_ratio = max(0.0, (max_cap - active) / max_cap)
    avail = rep["availability_status"]
    avail_mult = 1.0 if avail == "Available" else (0.70 if avail == "Busy" else 0.0)
    workload_score = round(headroom_ratio * 100.0 * avail_mult, 1)
    workload_note = f"{active}/{max_cap} active leads ({avail})"

    # 5. Prior relationship
    org_lower = lead["organization_name"].lower()
    has_rel = any(acc.lower() in org_lower or org_lower in acc.lower() for acc in familiar)
    rel_score = 100.0 if has_rel else 30.0
    rel_note = "Existing account familiarity" if has_rel else "Net-new account"

    # 6. Win rate (scaled relative to 50% enterprise B2B benchmark)
    win_score = round(min(100.0, (float(rep["win_rate"]) / 0.50) * 100.0), 1)
    win_note = f"{rep['win_rate'] * 100:.0f}% historical win rate"

    factors = {
        "territory_proximity": {"raw_score": territory_score, "weight": round(norm_w.get("territory_proximity", 0), 4), "note": territory_note},
        "therapeutic_specialty": {"raw_score": ta_score, "weight": round(norm_w.get("therapeutic_specialty", 0), 4), "note": ta_note},
        "segment_expertise": {"raw_score": seg_score, "weight": round(norm_w.get("segment_expertise", 0), 4), "note": seg_note},
        "workload_headroom": {"raw_score": workload_score, "weight": round(norm_w.get("workload_headroom", 0), 4), "note": workload_note},
        "prior_relationship": {"raw_score": rel_score, "weight": round(norm_w.get("prior_relationship", 0), 4), "note": rel_note},
        "win_rate": {"raw_score": win_score, "weight": round(norm_w.get("win_rate", 0), 4), "note": win_note},
    }

    total_match = round(sum(f["raw_score"] * f["weight"] for f in factors.values()), 1)
    rationale = (
        f"{rep['name']} ({total_match}% match): {territory_note}; {ta_note}; "
        f"{workload_note}; {win_note}."
    )

    return {
        "rep_id": rep["id"],
        "name": rep["name"],
        "email": rep["email"],
        "territory": rep["territory"],
        "region": rep["region"],
        "active_leads": active,
        "max_capacity": max_cap,
        "availability_status": avail,
        "win_rate": rep["win_rate"],
        "match_score": total_match,
        "factors": factors,
        "rationale": rationale,
        "_same_territory": same_territory,
        "_same_region": same_region,
        "_utilization_pct": (active / max_cap) * 100.0,
    }


def _select_best_rep(
    lead: Dict[str, Any],
    rep_map: Dict[int, Dict[str, Any]],
    norm_w: Dict[str, float],
    exclude_rep_ids: Optional[Set[int]] = None,
) -> Optional[Dict[str, Any]]:
    """
    Pick the highest-scoring active (non-On Leave) representative for a lead.
    Uses 4 capacity/availability tiers so healthy-headroom Available reps are chosen first,
    falling back gracefully across regions or to Busy/at-capacity active reps before leaving a lead stranded.
    """
    excluded = exclude_rep_ids or set()
    active_pool = [
        rep for rep in rep_map.values()
        if rep["id"] not in excluded and rep["availability_status"] != "On Leave"
    ]
    if not active_pool:
        return None

    def tier_bucket(rep: Dict[str, Any]) -> int:
        cap = max(1, int(rep["max_capacity"]))
        active = int(rep["active_leads"])
        util = (active / cap) * 100.0
        avail = rep["availability_status"]
        if avail == "Available" and active < cap and util < 85.0:
            return 1
        if avail == "Available" and active < cap:
            return 2
        if avail == "Busy" and active < cap:
            return 3
        return 4

    best_tier = min(tier_bucket(r) for r in active_pool)
    tier_reps = [r for r in active_pool if tier_bucket(r) == best_tier]
    scored = [_score_rep_for_lead(lead, r, norm_w) for r in tier_reps]
    scored.sort(
        key=lambda s: (
            s["match_score"],
            1 if s["_same_territory"] else 0,
            1 if s["_same_region"] else 0,
            -s["_utilization_pct"],
            s["win_rate"],
        ),
        reverse=True,
    )
    return scored[0]


def recommend_reps_for_lead(conn, lead_id: int, top_n: int = 3) -> Optional[Dict[str, Any]]:
    lead_row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
    if not lead_row:
        return None
    lead = dict(lead_row)
    norm_w = _normalize_weights(get_assignment_weights(conn))

    reps = [dict(r) for r in conn.execute("SELECT * FROM sales_reps").fetchall()]
    excluded_on_leave = [
        {"rep_id": r["id"], "name": r["name"], "territory": r["territory"], "region": r["region"]}
        for r in reps
        if r["availability_status"] == "On Leave"
    ]

    scored_reps: List[Dict[str, Any]] = []
    for rep in reps:
        if rep["availability_status"] == "On Leave":
            continue
        entry = _score_rep_for_lead(lead, rep, norm_w)
        entry.pop("_same_territory", None)
        entry.pop("_same_region", None)
        entry.pop("_utilization_pct", None)
        scored_reps.append(entry)

    scored_reps.sort(
        key=lambda x: (
            1 if x["active_leads"] < x["max_capacity"] else 0,
            x["match_score"],
            x["win_rate"],
        ),
        reverse=True,
    )
    return {
        "lead_id": lead_id,
        "organization_name": lead["organization_name"],
        "recommendations": scored_reps[:top_n],
        "excluded_on_leave_count": len(excluded_on_leave),
        "excluded_on_leave_reps": excluded_on_leave,
    }


def assign_rep_to_lead(
    conn,
    lead_id: int,
    rep_id: int,
    rationale: Optional[str] = None,
    actor_role: str = "Sales Manager",
) -> Optional[Dict[str, Any]]:
    lead_row = conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone()
    rep_row = conn.execute("SELECT * FROM sales_reps WHERE id = ?", (rep_id,)).fetchone()
    if not lead_row or not rep_row:
        return None

    if rep_row["availability_status"] == "On Leave":
        msg = f"Cannot assign {lead_row['organization_name']} to {rep_row['name']} — representative is currently On Leave."
        log_audit(
            conn,
            actor_role,
            "LEAD_ASSIGNMENT_BLOCKED",
            "lead",
            lead_id,
            "BLOCKED",
            msg,
        )
        create_notification(
            conn,
            "Assignment Blocked (Rep On Leave)",
            msg,
            "assignment",
            lead_id,
        )
        conn.commit()
        raise RepUnavailableError(msg)

    old_rep_id = lead_row["assigned_rep_id"]
    if old_rep_id and old_rep_id != rep_id:
        conn.execute(
            "UPDATE sales_reps SET active_leads = MAX(0, active_leads - 1) WHERE id = ?",
            (old_rep_id,),
        )
    if old_rep_id != rep_id:
        conn.execute(
            "UPDATE sales_reps SET active_leads = active_leads + 1 WHERE id = ?",
            (rep_id,),
        )

    final_rationale = rationale or f"Assigned to {rep_row['name']} ({rep_row['territory']}) via Smart Rep Matcher."
    new_stage = "Qualified" if lead_row["stage"] == "New" else lead_row["stage"]

    conn.execute(
        """
        UPDATE leads
        SET assigned_rep_id = ?, assignment_rationale = ?, stage = ?, updated_at = ?
        WHERE id = ?
        """,
        (rep_id, final_rationale, new_stage, utc_now(), lead_id),
    )

    create_notification(
        conn,
        "Lead Assigned",
        f"{lead_row['organization_name']} assigned to {rep_row['name']} ({rep_row['territory']}).",
        "assignment",
        lead_id,
    )
    log_audit(
        conn,
        actor_role,
        "LEAD_ASSIGNED",
        "lead",
        lead_id,
        "ALLOWED",
        f"Assigned {lead_row['organization_name']} to {rep_row['name']} (rep_id={rep_id}).",
    )
    conn.commit()
    return dict(conn.execute("SELECT * FROM leads WHERE id = ?", (lead_id,)).fetchone())


def auto_assign_priority_leads(
    conn,
    priority_tiers: Optional[List[str]] = None,
    min_score: Optional[float] = None,
    dry_run: bool = False,
    actor_role: str = "Sales Manager",
    rep_map_override: Optional[Dict[int, Dict[str, Any]]] = None,
    commit: bool = True,
) -> Dict[str, Any]:
    """Assign unassigned open high-priority leads to the best active representatives."""
    tiers = [t for t in (priority_tiers or ["Hot"]) if t]
    if not tiers:
        tiers = ["Hot"]

    norm_w = _normalize_weights(get_assignment_weights(conn))
    if rep_map_override is not None:
        rep_map = rep_map_override
    else:
        reps = [dict(r) for r in conn.execute("SELECT * FROM sales_reps ORDER BY id ASC").fetchall()]
        rep_map = {r["id"]: dict(r) for r in reps}

    placeholders = ",".join("?" for _ in tiers)
    query = f"""
        SELECT * FROM leads
        WHERE assigned_rep_id IS NULL
          AND stage NOT IN ('Closed Won', 'Closed Lost')
          AND priority_tier IN ({placeholders})
    """
    params: List[Any] = list(tiers)
    if min_score is not None:
        query += " AND conversion_score >= ?"
        params.append(float(min_score))
    query += " ORDER BY conversion_score DESC, estimated_value_lakhs DESC, id ASC"

    pending_leads = [dict(r) for r in conn.execute(query, params).fetchall()]
    assignments: List[Dict[str, Any]] = []
    unassigned_remaining = 0

    for lead in pending_leads:
        best = _select_best_rep(lead, rep_map, norm_w)
        if not best:
            unassigned_remaining += 1
            continue

        target = rep_map[best["rep_id"]]
        before_util = round((target["active_leads"] / max(1, target["max_capacity"])) * 100.0, 1)
        after_active = target["active_leads"] + 1
        after_util = round((after_active / max(1, target["max_capacity"])) * 100.0, 1)
        new_stage = "Qualified" if lead["stage"] == "New" else lead["stage"]
        rationale = (
            f"Auto-assigned {lead['priority_tier']}-priority lead (score {lead['conversion_score']}) "
            f"to {target['name']} ({best['match_score']}% match: {target['territory']} / "
            f"{lead['therapeutic_area']}, load {after_active}/{target['max_capacity']})."
        )

        assignments.append(
            {
                "lead_id": lead["id"],
                "organization_name": lead["organization_name"],
                "priority_tier": lead["priority_tier"],
                "conversion_score": lead["conversion_score"],
                "estimated_value_lakhs": lead["estimated_value_lakhs"],
                "territory": lead["territory"],
                "therapeutic_area": lead["therapeutic_area"],
                "stage_before": lead["stage"],
                "stage_after": new_stage,
                "to_rep_id": target["id"],
                "to_rep_name": target["name"],
                "to_rep_territory": target["territory"],
                "to_utilization_before_pct": before_util,
                "to_utilization_after_pct": after_util,
                "match_score": best["match_score"],
                "rationale": rationale,
            }
        )

        target["active_leads"] = after_active

        if not dry_run:
            conn.execute(
                "UPDATE sales_reps SET active_leads = active_leads + 1 WHERE id = ?",
                (target["id"],),
            )
            conn.execute(
                """
                UPDATE leads
                SET assigned_rep_id = ?, assignment_rationale = ?, stage = ?, updated_at = ?
                WHERE id = ?
                """,
                (target["id"], rationale, new_stage, utc_now(), lead["id"]),
            )
            log_audit(
                conn,
                actor_role,
                "HIGH_PRIORITY_LEAD_AUTO_ASSIGNED",
                "lead",
                lead["id"],
                "ALLOWED",
                rationale,
            )
            create_notification(
                conn,
                "High-Priority Lead Assigned",
                f"{lead['organization_name']} ({lead['priority_tier']}, {lead['conversion_score']}/100) assigned to {target['name']}.",
                "assignment",
                lead["id"],
            )

    if not dry_run and assignments and commit:
        conn.commit()

    on_leave_excluded = [r["name"] for r in rep_map.values() if r["availability_status"] == "On Leave"]
    return {
        "dry_run": dry_run,
        "priority_tiers": tiers,
        "candidate_leads_count": len(pending_leads),
        "assigned_count": len(assignments),
        "remaining_unassigned_count": unassigned_remaining,
        "on_leave_reps_excluded": on_leave_excluded,
        "assignments": assignments,
    }


def handle_reps_on_leave(
    conn,
    rep_ids: Optional[List[int]] = None,
    reassign_tiers: Optional[List[str]] = None,
    assign_unassigned_priority_tiers: Optional[List[str]] = None,
    dry_run: bool = False,
    actor_role: str = "Sales Manager",
) -> Dict[str, Any]:
    """
    Mark specified reps On Leave (if given), reassign all open leads of On Leave reps
    (prioritizing Hot leads first) to suitable active reps, and optionally auto-assign
    unassigned high-priority leads to remaining active reps.
    """
    norm_w = _normalize_weights(get_assignment_weights(conn))
    reps = [dict(r) for r in conn.execute("SELECT * FROM sales_reps ORDER BY id ASC").fetchall()]
    rep_map: Dict[int, Dict[str, Any]] = {r["id"]: dict(r) for r in reps}

    requested_ids = list(dict.fromkeys(rep_ids or []))
    for rid in requested_ids:
        if rid not in rep_map:
            raise LookupError(f"Sales Rep id={rid} not found")

    newly_marked_ids: List[int] = []
    for rid in requested_ids:
        if rep_map[rid]["availability_status"] != "On Leave":
            newly_marked_ids.append(rid)
        rep_map[rid]["availability_status"] = "On Leave"

    on_leave_ids = [r["id"] for r in rep_map.values() if r["availability_status"] == "On Leave"]
    on_leave_set = set(on_leave_ids)

    if not dry_run and newly_marked_ids:
        for rid in newly_marked_ids:
            rep = rep_map[rid]
            conn.execute(
                "UPDATE sales_reps SET availability_status = 'On Leave' WHERE id = ?",
                (rid,),
            )
            log_audit(
                conn,
                actor_role,
                "REP_MARKED_ON_LEAVE",
                "sales_rep",
                rid,
                "INFO",
                f"Marked {rep['name']} ({rep['territory']}) as On Leave; initiating lead continuity handoff.",
            )
            create_notification(
                conn,
                "Representative On Leave",
                f"{rep['name']} ({rep['territory']}) is now On Leave. Active leads are being reassigned.",
                "assignment",
                None,
            )

    tiers_to_move = reassign_tiers if reassign_tiers is not None else ["Hot", "Warm", "Cold"]
    reassigned_leads: List[Dict[str, Any]] = []
    unassigned_handoff_remaining = 0

    if on_leave_ids and tiers_to_move:
        rep_placeholders = ",".join("?" for _ in on_leave_ids)
        tier_placeholders = ",".join("?" for _ in tiers_to_move)
        open_leave_leads = [
            dict(r)
            for r in conn.execute(
                f"""
                SELECT * FROM leads
                WHERE assigned_rep_id IN ({rep_placeholders})
                  AND stage NOT IN ('Closed Won', 'Closed Lost')
                  AND priority_tier IN ({tier_placeholders})
                ORDER BY
                  CASE priority_tier WHEN 'Hot' THEN 1 WHEN 'Warm' THEN 2 ELSE 3 END ASC,
                  conversion_score DESC,
                  estimated_value_lakhs DESC,
                  id ASC
                """,
                (*on_leave_ids, *tiers_to_move),
            ).fetchall()
        ]

        for lead in open_leave_leads:
            src_rep_id = lead["assigned_rep_id"]
            src_rep = rep_map[src_rep_id]
            best = _select_best_rep(lead, rep_map, norm_w, exclude_rep_ids=on_leave_set)
            if not best:
                unassigned_handoff_remaining += 1
                continue

            target = rep_map[best["rep_id"]]
            to_before_util = round((target["active_leads"] / max(1, target["max_capacity"])) * 100.0, 1)
            to_after_active = target["active_leads"] + 1
            to_after_util = round((to_after_active / max(1, target["max_capacity"])) * 100.0, 1)

            cross_region_note = (
                f" (cross-region backup from {src_rep['territory']} to {target['territory']})"
                if target["region"].lower() != lead["region"].lower()
                else ""
            )
            rationale = (
                f"Leave handoff from {src_rep['name']} (On Leave) to {target['name']} "
                f"({best['match_score']}% match{cross_region_note}; {target['territory']} / "
                f"{lead['therapeutic_area']}, load {to_after_active}/{target['max_capacity']})."
            )

            reassigned_leads.append(
                {
                    "lead_id": lead["id"],
                    "organization_name": lead["organization_name"],
                    "priority_tier": lead["priority_tier"],
                    "conversion_score": lead["conversion_score"],
                    "estimated_value_lakhs": lead["estimated_value_lakhs"],
                    "territory": lead["territory"],
                    "therapeutic_area": lead["therapeutic_area"],
                    "stage": lead["stage"],
                    "from_rep_id": src_rep["id"],
                    "from_rep_name": src_rep["name"],
                    "from_rep_territory": src_rep["territory"],
                    "to_rep_id": target["id"],
                    "to_rep_name": target["name"],
                    "to_rep_territory": target["territory"],
                    "to_utilization_before_pct": to_before_util,
                    "to_utilization_after_pct": to_after_util,
                    "match_score": best["match_score"],
                    "rationale": rationale,
                }
            )

            src_rep["active_leads"] = max(0, src_rep["active_leads"] - 1)
            target["active_leads"] = to_after_active

            if not dry_run:
                conn.execute(
                    "UPDATE sales_reps SET active_leads = MAX(0, active_leads - 1) WHERE id = ?",
                    (src_rep["id"],),
                )
                conn.execute(
                    "UPDATE sales_reps SET active_leads = active_leads + 1 WHERE id = ?",
                    (target["id"],),
                )
                conn.execute(
                    "UPDATE leads SET assigned_rep_id = ?, assignment_rationale = ?, updated_at = ? WHERE id = ?",
                    (target["id"], rationale, utc_now(), lead["id"]),
                )
                log_audit(
                    conn,
                    actor_role,
                    "LEAVE_HANDOFF_REASSIGNED",
                    "lead",
                    lead["id"],
                    "ALLOWED",
                    rationale,
                )
                create_notification(
                    conn,
                    "Leave Continuity Handoff",
                    f"{lead['organization_name']} ({lead['priority_tier']}) reassigned from {src_rep['name']} to {target['name']}.",
                    "assignment",
                    lead["id"],
                )

    auto_assign_res = {"assigned_count": 0, "remaining_unassigned_count": 0, "assignments": []}
    unassigned_tiers = (
        assign_unassigned_priority_tiers
        if assign_unassigned_priority_tiers is not None
        else ["Hot"]
    )
    if unassigned_tiers:
        auto_assign_res = auto_assign_priority_leads(
            conn,
            priority_tiers=unassigned_tiers,
            dry_run=dry_run,
            actor_role=actor_role,
            rep_map_override=rep_map,
            commit=False,
        )

    if not dry_run and (newly_marked_ids or reassigned_leads or auto_assign_res["assigned_count"] > 0):
        conn.commit()

    moves_by_src: Dict[int, int] = {}
    for m in reassigned_leads:
        moves_by_src[m["from_rep_id"]] = moves_by_src.get(m["from_rep_id"], 0) + 1

    on_leave_reps_summary = [
        {
            "id": rep_map[rid]["id"],
            "name": rep_map[rid]["name"],
            "territory": rep_map[rid]["territory"],
            "region": rep_map[rid]["region"],
            "open_leads_moved": moves_by_src.get(rid, 0),
            "remaining_active_leads": rep_map[rid]["active_leads"],
        }
        for rid in on_leave_ids
    ]

    reassigned_hot_count = sum(1 for m in reassigned_leads if m["priority_tier"] == "Hot")
    unassigned_hot_remaining = conn.execute(
        """
        SELECT COUNT(*) FROM leads
        WHERE assigned_rep_id IS NULL
          AND priority_tier = 'Hot'
          AND stage NOT IN ('Closed Won', 'Closed Lost')
        """
    ).fetchone()[0]
    if dry_run:
        hot_assigned_in_sim = sum(1 for a in auto_assign_res["assignments"] if a["priority_tier"] == "Hot")
        unassigned_hot_remaining = max(0, unassigned_hot_remaining - hot_assigned_in_sim)

    action_word = "Planned" if dry_run else "Executed"
    summary_message = (
        f"{action_word} continuity dispatch across {len(on_leave_reps_summary)} On Leave rep(s): "
        f"{len(reassigned_leads)} active lead(s) handed off ({reassigned_hot_count} Hot), "
        f"and {auto_assign_res['assigned_count']} unassigned high-priority lead(s) assigned."
    )

    return {
        "dry_run": dry_run,
        "on_leave_reps_count": len(on_leave_reps_summary),
        "on_leave_reps": on_leave_reps_summary,
        "reassigned_count": len(reassigned_leads),
        "reassigned_hot_count": reassigned_hot_count,
        "reassigned_leads": reassigned_leads,
        "auto_assigned_count": auto_assign_res["assigned_count"],
        "auto_assigned_leads": auto_assign_res["assignments"],
        "unassigned_handoff_remaining": unassigned_handoff_remaining,
        "unassigned_hot_remaining": unassigned_hot_remaining,
        "summary_message": summary_message,
    }


def rebalance_overloaded_territories(
    conn,
    threshold_pct: int = 85,
    dry_run: bool = False,
    actor_role: str = "Sales Manager",
) -> Dict[str, Any]:
    """
    Identify On Leave reps with open leads and reps above threshold_pct capacity,
    and move active leads to suitable active specialists using 6-factor scoring.
    """
    norm_w = _normalize_weights(get_assignment_weights(conn))
    reps = [dict(r) for r in conn.execute("SELECT * FROM sales_reps ORDER BY id ASC").fetchall()]
    rep_map = {r["id"]: dict(r) for r in reps}

    on_leave_reps = [r for r in reps if r["availability_status"] == "On Leave"]
    overloaded = [
        r for r in reps
        if r["availability_status"] != "On Leave"
        and (r["active_leads"] / max(1, r["max_capacity"])) * 100.0 > threshold_pct
    ]

    moves: List[Dict[str, Any]] = []

    def _move_lead(lead: Dict[str, Any], src_rep: Dict[str, Any], reason_type: str) -> bool:
        best = _select_best_rep(lead, rep_map, norm_w, exclude_rep_ids={src_rep["id"]})
        if not best:
            return False

        target = rep_map[best["rep_id"]]
        from_util = round((rep_map[src_rep["id"]]["active_leads"] / max(1, src_rep["max_capacity"])) * 100.0, 1)
        to_util = round((target["active_leads"] / max(1, target["max_capacity"])) * 100.0, 1)
        if reason_type == "on_leave":
            rationale = (
                f"Auto-reassigned from {src_rep['name']} (On Leave) to {target['name']} "
                f"({best['match_score']}% match, {to_util}% load, {target['territory']} / {lead['therapeutic_area']})."
            )
        else:
            rationale = (
                f"Auto-rebalanced from {src_rep['name']} ({from_util}% load) to {target['name']} "
                f"({to_util}% load, {target['territory']} / {lead['therapeutic_area']} specialist)."
            )

        moves.append(
            {
                "lead_id": lead["id"],
                "organization_name": lead["organization_name"],
                "priority_tier": lead["priority_tier"],
                "conversion_score": lead["conversion_score"],
                "territory": lead["territory"],
                "therapeutic_area": lead["therapeutic_area"],
                "stage": lead["stage"],
                "reason_type": reason_type,
                "from_rep_id": src_rep["id"],
                "from_rep_name": src_rep["name"],
                "from_utilization_pct": from_util,
                "to_rep_id": target["id"],
                "to_rep_name": target["name"],
                "to_utilization_pct": to_util,
                "match_score": best["match_score"],
                "rationale": rationale,
            }
        )

        rep_map[src_rep["id"]]["active_leads"] = max(0, rep_map[src_rep["id"]]["active_leads"] - 1)
        rep_map[target["id"]]["active_leads"] += 1

        if not dry_run:
            conn.execute(
                "UPDATE sales_reps SET active_leads = MAX(0, active_leads - 1) WHERE id = ?",
                (src_rep["id"],),
            )
            conn.execute(
                "UPDATE sales_reps SET active_leads = active_leads + 1 WHERE id = ?",
                (target["id"],),
            )
            conn.execute(
                "UPDATE leads SET assigned_rep_id = ?, assignment_rationale = ?, updated_at = ? WHERE id = ?",
                (target["id"], rationale, utc_now(), lead["id"]),
            )
            log_audit(
                conn,
                actor_role,
                "LEAVE_HANDOFF_REASSIGNED" if reason_type == "on_leave" else "WORKLOAD_REBALANCED",
                "lead",
                lead["id"],
                "ALLOWED",
                rationale,
            )
            create_notification(
                conn,
                "Leave Continuity Handoff" if reason_type == "on_leave" else "Territory Rebalanced",
                f"{lead['organization_name']} moved from {src_rep['name']} to {target['name']}.",
                "assignment",
                lead["id"],
            )
        return True

    # 1. Always hand off open leads of On Leave reps first (Hot -> Warm -> Cold)
    for src_rep in on_leave_reps:
        src_leads = [
            dict(r)
            for r in conn.execute(
                """
                SELECT * FROM leads
                WHERE assigned_rep_id = ?
                  AND stage NOT IN ('Closed Won', 'Closed Lost')
                ORDER BY
                  CASE priority_tier WHEN 'Hot' THEN 1 WHEN 'Warm' THEN 2 ELSE 3 END ASC,
                  conversion_score DESC
                """,
                (src_rep["id"],),
            ).fetchall()
        ]
        for lead in src_leads:
            _move_lead(lead, src_rep, "on_leave")

    # 2. Rebalance overloaded active reps down to <= threshold_pct
    for src_rep in overloaded:
        src_leads = [
            dict(r)
            for r in conn.execute(
                """
                SELECT * FROM leads
                WHERE assigned_rep_id = ?
                  AND stage NOT IN ('Closed Won', 'Closed Lost')
                ORDER BY days_in_stage DESC, conversion_score DESC
                """,
                (src_rep["id"],),
            ).fetchall()
        ]
        while (rep_map[src_rep["id"]]["active_leads"] / max(1, src_rep["max_capacity"])) * 100.0 > threshold_pct and src_leads:
            lead = src_leads.pop(0)
            if not _move_lead(lead, src_rep, "overloaded"):
                break

    if not dry_run and moves:
        conn.commit()

    return {
        "dry_run": dry_run,
        "threshold_pct": threshold_pct,
        "on_leave_reps_count": len(on_leave_reps),
        "overloaded_reps_count": len(overloaded),
        "moves_count": len(moves),
        "moves": moves,
    }
