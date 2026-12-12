from contextlib import asynccontextmanager
from collections.abc import AsyncIterator

from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware

from app.routes.analysis import router as analysis_router
from app.services.analysis import create_analysis_service
from app.settings import get_settings

settings = get_settings()


@asynccontextmanager
async def lifespan(application: FastAPI) -> AsyncIterator[None]:
    service = (
        create_analysis_service(settings.openai_api_key, settings.openai_model)
        if settings.openai_api_key
        else None
    )
    application.state.analysis_service = service
    try:
        yield
    finally:
        if service is not None:
            await service.close()


app = FastAPI(
    title="BriefReady Analysis API",
    description="Evidence-grounded project requirement analysis for BriefReady.",
    version="1.0.0",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=list(settings.frontend_origins),
    allow_credentials=False,
    allow_methods=["GET", "POST"],
    allow_headers=["Content-Type"],
)

app.include_router(analysis_router)


@app.get("/health")
async def health(request: Request) -> dict[str, bool | str]:
    return {
        "status": "ok",
        "analysisConfigured": request.app.state.analysis_service is not None,
    }
