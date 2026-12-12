from fastapi import HTTPException, Request

from app.services.analysis import AnalysisService


def get_analysis_service(request: Request) -> AnalysisService:
    service: AnalysisService | None = getattr(request.app.state, "analysis_service", None)
    if service is None:
        raise HTTPException(
            status_code=503,
            detail="Analysis is not configured. Set OPENAI_API_KEY in the backend environment.",
        )
    return service
