from collections import defaultdict
from typing import Any, Dict, List, Optional, Tuple

STAGES_ORDER = ["New", "Qualified", "Proposal", "Negotiation", "Closed Won", "Closed Lost"]


def get_analytics_overview(
    conn, role: str = "Sales Manager", rep_id: Optional[int] = None
) -> Dict[str, Any]:
    if role == "Sales Representative" and rep_id is not None:
        leads = [
            dict(r)
            for r in conn.execute("SELECT * FROM leads WHERE assigned_rep_id = ?", (rep_id,)).fetchall()
        ]
    else:
        leads = [dict(r) for r in conn.execute("SELECT * FROM leads").fetchall()]
    reps = [dict(r) for r in conn.execute("SELECT * FROM sales_reps").fetchall()]

    total_leads = len(leads)
    hot_leads = sum(1 for l in leads if l["priority_tier"] == "Hot")
    open_leads = [l for l in leads if l["stage"] not in ("Closed Won", "Closed Lost")]
    pipeline_value = round(sum(float(l["estimated_value_lakhs"]) for l in leads), 1)
    open_pipeline_value = round(sum(float(l["estimated_value_lakhs"]) for l in open_leads), 1)
    weighted_value = round(
        sum(float(l["estimated_value_lakhs"]) * (float(l["conversion_score"]) / 100.0) for l in open_leads),
        1,
    )
    avg_score = round(
        sum(float(l["conversion_score"]) for l in leads) / total_leads, 1
    ) if total_leads else 0.0

    won_count = sum(1 for l in leads if l["stage"] == "Closed Won")
    lost_count = sum(1 for l in leads if l["stage"] == "Closed Lost")
    closed_count = won_count + lost_count
    conversion_rate = round((won_count / closed_count) * 100.0, 1) if closed_count else 0.0

    stalled_deals = [
        {
            "id": l["id"],
            "organization_name": l["organization_name"],
            "territory": l["territory"],
            "stage": l["stage"],
            "days_in_stage": l["days_in_stage"],
            "estimated_value_lakhs": l["estimated_value_lakhs"],
            "assigned_rep_id": l["assigned_rep_id"],
            "priority_tier": l["priority_tier"],
        }
        for l in leads
        if int(l["days_in_stage"]) >= 10 and l["stage"] not in ("Closed Won", "Closed Lost")
    ]
    stalled_deals.sort(key=lambda x: x["days_in_stage"], reverse=True)

    opted_in_count = sum(1 for l in leads if l["consent_status"] == "Opted-In")
    opted_in_rate = round((opted_in_count / total_leads) * 100.0, 1) if total_leads else 0.0

    # Funnel
    stage_map = {s: {"stage": s, "count": 0, "value_lakhs": 0.0} for s in STAGES_ORDER}
    for l in leads:
        st = l["stage"]
        if st not in stage_map:
            stage_map[st] = {"stage": st, "count": 0, "value_lakhs": 0.0}
        stage_map[st]["count"] += 1
        stage_map[st]["value_lakhs"] = round(
            stage_map[st]["value_lakhs"] + float(l["estimated_value_lakhs"]), 1
        )
    funnel = list(stage_map.values())

    # Territories
    terr_agg: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"count": 0, "value_lakhs": 0.0, "score_sum": 0.0})
    for l in leads:
        t = l["territory"]
        terr_agg[t]["count"] += 1
        terr_agg[t]["value_lakhs"] += float(l["estimated_value_lakhs"])
        terr_agg[t]["score_sum"] += float(l["conversion_score"])

    territories = [
        {
            "territory": t,
            "count": d["count"],
            "value_lakhs": round(d["value_lakhs"], 1),
            "avg_score": round(d["score_sum"] / d["count"], 1) if d["count"] else 0.0,
        }
        for t, d in sorted(terr_agg.items(), key=lambda x: x[1]["value_lakhs"], reverse=True)
    ]

    # Rep workload
    rep_workload = [
        {
            "id": r["id"],
            "name": r["name"],
            "territory": r["territory"],
            "active_leads": r["active_leads"],
            "max_capacity": r["max_capacity"],
            "utilization_pct": round((r["active_leads"] / max(1, r["max_capacity"])) * 100.0, 1),
            "win_rate": r["win_rate"],
            "availability_status": r["availability_status"],
        }
        for r in reps
    ]

    # Source effectiveness
    src_agg: Dict[str, Dict[str, Any]] = defaultdict(lambda: {"count": 0, "score_sum": 0.0, "won_count": 0})
    for l in leads:
        s = l["source_channel"]
        src_agg[s]["count"] += 1
        src_agg[s]["score_sum"] += float(l["conversion_score"])
        if l["stage"] == "Closed Won":
            src_agg[s]["won_count"] += 1

    sources = [
        {
            "source_channel": s,
            "count": d["count"],
            "avg_score": round(d["score_sum"] / d["count"], 1) if d["count"] else 0.0,
            "won_count": d["won_count"],
        }
        for s, d in sorted(src_agg.items(), key=lambda x: x[1]["count"], reverse=True)
    ]

    return {
        "kpis": {
            "total_leads": total_leads,
            "hot_leads": hot_leads,
            "pipeline_value_lakhs": pipeline_value,
            "open_pipeline_value_lakhs": open_pipeline_value,
            "weighted_pipeline_lakhs": weighted_value,
            "conversion_forecast_lakhs": weighted_value,
            "avg_conversion_score": avg_score,
            "conversion_rate": conversion_rate,
            "closed_won_count": won_count,
            "closed_lost_count": lost_count,
            "stalled_deals_count": len(stalled_deals),
            "opted_in_rate": opted_in_rate,
        },
        "funnel": funnel,
        "territories": territories,
        "rep_workload": rep_workload,
        "sources": sources,
        "stalled_deals": stalled_deals,
    }
