from enum import Enum

from pydantic import BaseModel, ConfigDict, Field, field_validator


class RequirementStatus(str, Enum):
    CONFIRMED = "Confirmed"
    UNCLEAR = "Unclear"
    MISSING = "Missing"


class AnalysisRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    projectName: str = Field(min_length=1, max_length=200)
    clientName: str = Field(default="", max_length=200)
    message: str = Field(min_length=1, max_length=30000)

    @field_validator("projectName", "message")
    @classmethod
    def reject_blank_values(cls, value: str) -> str:
        if not value.strip():
            raise ValueError("This field must not be blank.")
        return value


class RequirementFinding(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=1, max_length=160)
    explanation: str = Field(min_length=1, max_length=2000)
    status: RequirementStatus
    evidence: str = Field(
        description="An exact substring from the client message, or an empty string when no quote applies."
    )

    @field_validator("title", "explanation")
    @classmethod
    def reject_blank_text(cls, value: str) -> str:
        value = value.strip()
        if not value:
            raise ValueError("This field must not be blank.")
        return value


class AnalysisResponse(BaseModel):
    model_config = ConfigDict(extra="forbid")

    findings: list[RequirementFinding]
    projectDescription: str = Field(description="A concise summary based only on the client message; empty if unavailable.")
    timeline: str = Field(description="An exact client-message phrase for a clear, agreed timeline; otherwise empty.")
    budget: str = Field(description="An exact client-message phrase for a clear, agreed budget; otherwise empty.")
    objectives: list[str] = Field(description="Explicitly stated project objectives; empty when none are stated.")
    scopeOfWork: list[str] = Field(description="Explicitly requested work; empty when none is stated.")
    deliverables: list[str] = Field(description="Explicitly requested deliverables; empty when none are stated.")
    resources: list[str] = Field(description="Explicitly stated resources; empty when none are stated.")
    constraints: list[str] = Field(description="Explicitly stated constraints; empty when none are stated.")
    targetAudience: str = Field(description="Explicitly stated audience; empty when not provided.")
    platform: str = Field(description="Explicitly stated platform; empty when not provided.")
    technicalRequirements: list[str] = Field(description="Explicitly stated technical requirements; empty when none are stated.")
