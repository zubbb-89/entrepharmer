import json
import os
from pathlib import Path
from typing import Any, Dict, List, Optional, Tuple

import numpy as np
import pandas as pd
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import accuracy_score, f1_score, precision_score, recall_score, roc_auc_score
from sklearn.model_selection import train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import StandardScaler

from database import DEFAULT_SCORING_WEIGHTS, ROOT_DIR, utc_now

DATA_DIR = ROOT_DIR / "data"
HISTORICAL_CSV_PATH = DATA_DIR / "historical_pharma_leads.csv"

SEGMENT_MAP = {
    "Hospital": 1.0,
    "Research Institution": 0.92,
    "Diagnostic Lab": 0.85,
    "Specialty Clinic": 0.80,
    "Pharmacy Chain": 0.75,
    "Distributor": 0.65,
}

THERAPEUTIC_DEMAND_MAP = {
    "Oncology": 0.95,
    "Biologics": 0.90,
    "Immunology": 0.84,
    "Diagnostics": 0.82,
    "Cardiology": 0.78,
    "Generics": 0.62,
}

SOURCE_SCORE_MAP = {
    "Referral": 0.92,
    "Conference": 0.84,
    "Partner": 0.82,
    "Web Form": 0.72,
    "Email Inquiry": 0.68,
    "Cold Outreach": 0.45,
}

FEATURE_COLUMNS = [
    "estimated_value_lakhs",
    "org_size_beds",
    "urgency_score",
    "engagement_score",
    "decision_maker_level",
    "consent_opted_in",
    "segment_score",
    "therapeutic_score",
    "source_score",
]


def generate_historical_dataset(num_rows: int = 500) -> pd.DataFrame:
    DATA_DIR.mkdir(parents=True, exist_ok=True)
    rng = np.random.default_rng(42)

    segments = list(SEGMENT_MAP.keys())
    therapeutics = list(THERAPEUTIC_DEMAND_MAP.keys())
    sources = list(SOURCE_SCORE_MAP.keys())

    rows = []
    for _ in range(num_rows):
        seg = rng.choice(segments, p=[0.35, 0.12, 0.18, 0.13, 0.12, 0.10])
        ta = rng.choice(therapeutics, p=[0.25, 0.15, 0.12, 0.18, 0.18, 0.12])
        src = rng.choice(sources, p=[0.18, 0.22, 0.14, 0.22, 0.14, 0.10])

        val = float(np.round(rng.uniform(12.0, 130.0), 1))
        beds = int(rng.integers(40, 900))
        urg = float(np.round(rng.uniform(0.25, 0.98), 2))
        eng = float(np.round(rng.uniform(0.20, 0.98), 2))
        dm = int(rng.choice([1, 2, 3], p=[0.20, 0.40, 0.40]))
        consent = int(rng.choice([0, 1], p=[0.35, 0.65]))
        days_since = int(rng.integers(1, 30))

        seg_s = SEGMENT_MAP[seg]
        ta_s = THERAPEUTIC_DEMAND_MAP[ta]
        src_s = SOURCE_SCORE_MAP[src]

        logit = (
            -10.8
            + 0.028 * val
            + 0.0018 * beds
            + 3.2 * urg
            + 3.2 * eng
            + 0.85 * dm
            + 1.1 * consent
            + 1.0 * seg_s
            + 0.9 * ta_s
            + 1.1 * src_s
            - 0.03 * days_since
            + rng.normal(0, 1.25)
        )
        prob = 1.0 / (1.0 + np.exp(-logit))
        converted = int(prob >= 0.50)

        rows.append(
            {
                "segment": seg,
                "therapeutic_area": ta,
                "source_channel": src,
                "estimated_value_lakhs": val,
                "org_size_beds": beds,
                "urgency_score": urg,
                "engagement_score": eng,
                "decision_maker_level": dm,
                "consent_opted_in": consent,
                "days_since_inquiry": days_since,
                "converted": converted,
            }
        )

    df = pd.DataFrame(rows)
    df.to_csv(HISTORICAL_CSV_PATH, index=False)
    return df


def _prepare_features(df: pd.DataFrame) -> pd.DataFrame:
    out = pd.DataFrame()
    out["estimated_value_lakhs"] = df["estimated_value_lakhs"].astype(float)
    out["org_size_beds"] = df["org_size_beds"].astype(float)
    out["urgency_score"] = df["urgency_score"].astype(float)
    out["engagement_score"] = df["engagement_score"].astype(float)
    out["decision_maker_level"] = df["decision_maker_level"].astype(float)
    out["consent_opted_in"] = df["consent_opted_in"].astype(float)
    out["segment_score"] = df["segment"].map(SEGMENT_MAP).fillna(0.70)
    out["therapeutic_score"] = df["therapeutic_area"].map(THERAPEUTIC_DEMAND_MAP).fillna(0.70)
    out["source_score"] = df["source_channel"].map(SOURCE_SCORE_MAP).fillna(0.65)
    return out[FEATURE_COLUMNS]


class PharmaMLEngine:
    def __init__(self) -> None:
        self.pipeline: Optional[Pipeline] = None
        self.metrics: Dict[str, Any] = {}
        self.train()

    def train(self) -> Dict[str, Any]:
        if HISTORICAL_CSV_PATH.exists():
            df = pd.read_csv(HISTORICAL_CSV_PATH)
        else:
            df = generate_historical_dataset(500)

        X = _prepare_features(df)
        y = df["converted"].astype(int)

        X_train, X_test, y_train, y_test = train_test_split(
            X, y, test_size=0.2, random_state=42, stratify=y
        )

        pipeline = Pipeline(
            [
                ("scaler", StandardScaler()),
                ("clf", LogisticRegression(C=0.4, max_iter=1000, random_state=42)),
            ]
        )
        pipeline.fit(X_train, y_train)

        y_pred = pipeline.predict(X_test)
        y_prob = pipeline.predict_proba(X_test)[:, 1]

        clf = pipeline.named_steps["clf"]
        coefs = np.abs(clf.coef_[0])
        total_coef = float(coefs.sum()) or 1.0
        feature_importances = [
            {"feature": col, "importance": round(float(c / total_coef), 4)}
            for col, c in sorted(zip(FEATURE_COLUMNS, coefs), key=lambda x: x[1], reverse=True)
        ]

        self.pipeline = pipeline
        self.metrics = {
            "model_type": "LogisticRegression (StandardScaler Pipeline)",
            "dataset_path": str(HISTORICAL_CSV_PATH.relative_to(ROOT_DIR)).replace("\\", "/"),
            "training_samples": int(len(X_train)),
            "test_samples": int(len(X_test)),
            "total_samples": int(len(df)),
            "positive_rate": round(float(y.mean()), 4),
            "accuracy": round(float(accuracy_score(y_test, y_pred)), 4),
            "roc_auc": round(float(roc_auc_score(y_test, y_prob)), 4),
            "precision": round(float(precision_score(y_test, y_pred, zero_division=0)), 4),
            "recall": round(float(recall_score(y_test, y_pred, zero_division=0)), 4),
            "f1": round(float(f1_score(y_test, y_pred, zero_division=0)), 4),
            "feature_importances": feature_importances,
            "trained_at": utc_now(),
        }
        return self.metrics

    def predict_probability(self, lead: Dict[str, Any]) -> float:
        if self.pipeline is None:
            self.train()
        row = pd.DataFrame(
            [
                {
                    "estimated_value_lakhs": float(lead.get("estimated_value_lakhs", 25.0)),
                    "org_size_beds": float(lead.get("org_size_beds", 200)),
                    "urgency_score": float(lead.get("urgency_score", 0.6)),
                    "engagement_score": float(lead.get("engagement_score", 0.6)),
                    "decision_maker_level": float(lead.get("decision_maker_level", 2)),
                    "consent_opted_in": 1.0 if lead.get("consent_status") == "Opted-In" else 0.0,
                    "segment": lead.get("segment", "Hospital"),
                    "therapeutic_area": lead.get("therapeutic_area", "Oncology"),
                    "source_channel": lead.get("source_channel", "Web Form"),
                }
            ]
        )
        X = _prepare_features(row)
        prob = float(self.pipeline.predict_proba(X)[0, 1])
        return round(prob, 4)

    def score_lead(
        self, lead: Dict[str, Any], weights: Optional[Dict[str, float]] = None
    ) -> Tuple[float, float, str, Dict[str, Any]]:
        w = dict(DEFAULT_SCORING_WEIGHTS)
        if weights:
            w.update(weights)
        total_w = sum(w.values()) or 1.0
        norm_w = {k: v / total_w for k, v in w.items()}

        ml_prob = self.predict_probability(lead)
        val = float(lead.get("estimated_value_lakhs", 25.0))
        ta = lead.get("therapeutic_area", "Oncology")
        dm = int(lead.get("decision_maker_level", 2))
        urg = float(lead.get("urgency_score", 0.6))
        eng = float(lead.get("engagement_score", 0.6))
        seg = lead.get("segment", "Hospital")
        consent = lead.get("consent_status", "Pending")

        raw_factors = {
            "ml_propensity": round(ml_prob * 100.0, 1),
            "deal_value_fit": round(min(100.0, (val / 115.0) * 100.0), 1),
            "therapeutic_demand": round(THERAPEUTIC_DEMAND_MAP.get(ta, 0.70) * 100.0, 1),
            "decision_maker_authority": round({1: 30.0, 2: 64.0, 3: 94.0}.get(dm, 60.0), 1),
            "engagement_urgency": round(((urg * 0.55) + (eng * 0.45)) * 100.0, 1),
            "segment_fit": round(SEGMENT_MAP.get(seg, 0.72) * 100.0, 1),
            "compliance_readiness": 100.0 if consent == "Opted-In" else (55.0 if consent == "Transactional-Only" else (35.0 if consent == "Pending" else 10.0)),
        }

        reasons = {
            "ml_propensity": f"ML model predicts {ml_prob * 100:.1f}% conversion likelihood",
            "deal_value_fit": f"Estimated deal value ₹{val:.1f}L against enterprise benchmark",
            "therapeutic_demand": f"{ta} therapeutic portfolio strategic priority",
            "decision_maker_authority": f"Decision-maker authority level {dm}/3 ({lead.get('contact_role', 'Stakeholder')})",
            "engagement_urgency": f"Urgency {urg:.2f} & engagement {eng:.2f} signals",
            "segment_fit": f"{seg} commercial segment fit",
            "compliance_readiness": f"Consent status: {consent}",
        }

        breakdown: Dict[str, Any] = {}
        total_score = 0.0
        for key, raw_val in raw_factors.items():
            weight = norm_w.get(key, 0.0)
            contrib = round(raw_val * weight, 2)
            total_score += contrib
            breakdown[key] = {
                "raw_score": raw_val,
                "weight": round(weight, 4),
                "contribution": contrib,
                "reason": reasons[key],
            }

        final_score = round(min(99.5, max(5.0, total_score)), 1)
        tier = "Hot" if final_score >= 75.0 else ("Warm" if final_score >= 45.0 else "Cold")
        return final_score, ml_prob, tier, breakdown


ml_engine = PharmaMLEngine()


def get_scoring_weights(conn) -> Dict[str, float]:
    row = conn.execute("SELECT scoring_weights FROM scoring_config WHERE id = 1").fetchone()
    if row:
        return json.loads(row["scoring_weights"])
    return dict(DEFAULT_SCORING_WEIGHTS)


def rescore_all_leads(conn) -> int:
    weights = get_scoring_weights(conn)
    rows = conn.execute("SELECT * FROM leads").fetchall()
    updated = 0
    for r in rows:
        lead_dict = dict(r)
        score, prob, tier, breakdown = ml_engine.score_lead(lead_dict, weights)
        conn.execute(
            """
            UPDATE leads
            SET conversion_score = ?, ml_probability = ?, priority_tier = ?, score_breakdown = ?
            WHERE id = ?
            """,
            (score, prob, tier, json.dumps(breakdown), r["id"]),
        )
        updated += 1
    conn.commit()
    return updated
