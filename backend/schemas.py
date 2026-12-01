from typing import Any, Dict, List, Optional
from pydantic import BaseModel, Field


class LeadCreate(BaseModel):
    organization_name: str = Field(..., min_length=1)
    contact_name: str = Field(..., min_length=1)
    contact_role: str = "Procurement Head"
    email: str = ""
    phone: str = ""
    territory: str = "Bengaluru"
    region: str = "South"
    segment: str = "Hospital"
    therapeutic_area: str = "Oncology"
    source_channel: str = "Web Form"
    estimated_value_lakhs: float = 25.0
    org_size_beds: int = 200
    urgency_score: float = 0.6
    engagement_score: float = 0.6
    decision_maker_level: int = 2
    consent_status: str = "Pending"
    stage: str = "New"
    days_in_stage: int = 1
    inquiry_notes: str = ""
    force_create: bool = False


class LeadUpdate(BaseModel):
    organization_name: Optional[str] = None
    contact_name: Optional[str] = None
    contact_role: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    territory: Optional[str] = None
    region: Optional[str] = None
    segment: Optional[str] = None
    therapeutic_area: Optional[str] = None
    source_channel: Optional[str] = None
    estimated_value_lakhs: Optional[float] = None
    org_size_beds: Optional[int] = None
    urgency_score: Optional[float] = None
    engagement_score: Optional[float] = None
    decision_maker_level: Optional[int] = None
    consent_status: Optional[str] = None
    stage: Optional[str] = None
    days_in_stage: Optional[int] = None
    inquiry_notes: Optional[str] = None


class LeadMergeRequest(BaseModel):
    organization_name: Optional[str] = None
    contact_name: Optional[str] = None
    contact_role: Optional[str] = None
    email: Optional[str] = None
    phone: Optional[str] = None
    territory: Optional[str] = None
    segment: Optional[str] = None
    therapeutic_area: Optional[str] = None
    source_channel: Optional[str] = None
    estimated_value_lakhs: Optional[float] = None
    consent_status: Optional[str] = None
    inquiry_notes: str = ""


class AssignRepRequest(BaseModel):
    rep_id: int
    rationale: Optional[str] = None


class RepUpdateRequest(BaseModel):
    availability_status: Optional[str] = None
    max_capacity: Optional[int] = None
    auto_reassign_on_leave: bool = True


class AutoAssignPriorityRequest(BaseModel):
    priority_tiers: List[str] = Field(default_factory=lambda: ["Hot"])
    min_score: Optional[float] = Field(default=None, ge=0.0, le=100.0)
    dry_run: bool = False


class HandleLeaveRequest(BaseModel):
    rep_ids: List[int] = Field(default_factory=list)
    reassign_tiers: List[str] = Field(default_factory=lambda: ["Hot", "Warm", "Cold"])
    assign_unassigned_priority_tiers: List[str] = Field(default_factory=lambda: ["Hot"])
    dry_run: bool = False


class ScoringConfigUpdate(BaseModel):
    scoring_weights: Dict[str, float]
    assignment_weights: Dict[str, float]
    duplicate_threshold: int = Field(default=75, ge=50, le=100)


class ExtractTextRequest(BaseModel):
    raw_text: str


class CopilotChatRequest(BaseModel):
    question: str
    role: str = "Sales Manager"
    rep_id: Optional[int] = None


class EmailDraftRequest(BaseModel):
    purpose: str = "Product Introduction & Discovery"
    tone: str = "Professional & Consultative"


class ComplianceScanRequest(BaseModel):
    text: str
    lead_id: Optional[int] = None
    auto_fix: bool = False


class RebalanceRequest(BaseModel):
    threshold_pct: int = Field(default=85, ge=50, le=100)
    dry_run: bool = False
