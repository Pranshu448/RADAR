import operator
from typing import Annotated, Literal, TypedDict

from pydantic import BaseModel, Field


class ClassifierOutput(BaseModel):
    classification: Literal["cosmetic_noise", "content_change"]
    reason: str = Field(description="Brief 1-sentence reason for the classification")


class VerifierOutput(BaseModel):
    decision: Literal["TRIGGER", "SUPPRESS_IRRELEVANT", "SUPPRESS_DUPLICATE"]
    confidence: float = Field(ge=0.0, le=1.0)
    summary: str = Field(description="Concise, actionable summary of the change")
    matched_excerpt: str | None = Field(
        default=None, description="Exact quote from diff matching the watch condition"
    )
    reason: str = Field(
        description="Explanation of why the alert triggered or was suppressed"
    )


class MonitorRunState(TypedDict):
    run_id: str
    monitor_id: str
    user_id: str
    url: str
    watch_condition: str
    fetch_mode: Literal["http", "js_render"]

    # Previous state
    previous_hash: str | None
    previous_markdown: str | None

    # Fetcher & Diff Gate outputs
    raw_status_code: int | None
    fetch_error: str | None
    clean_markdown: str
    content_hash: str
    unified_diff: str
    diff_changed: bool

    # Classifier & Verifier outputs
    is_substantive: bool
    similar_past_alerts: list[dict]
    decision: Literal[
        "FETCH_FAILED",
        "NO_CHANGE",
        "SUPPRESS_NOISE",
        "SUPPRESS_IRRELEVANT",
        "SUPPRESS_DUPLICATE",
        "TRIGGER",
    ]
    confidence: float
    alert_summary: str | None
    matched_excerpt: str | None
    decision_reason: str

    # Telemetry
    llm_called: bool
    tokens_used: int
    trace_steps: Annotated[list[dict], operator.add]
