from fastapi import APIRouter, HTTPException, Request

from app.dependencies import get_analysis_service
from app.schemas.analysis import AnalysisRequest, AnalysisResponse
from app.services.analysis import AnalysisService, AnalysisServiceError

router = APIRouter()


@router.post("/analyse", response_model=AnalysisResponse)
async def analyse(
    payload: AnalysisRequest,
    request: Request,
) -> AnalysisResponse:
    try:
        service: AnalysisService = get_analysis_service(request)
        return await service.analyse(payload)
    except AnalysisServiceError as error:
        raise HTTPException(status_code=error.status_code, detail=error.detail) from error
