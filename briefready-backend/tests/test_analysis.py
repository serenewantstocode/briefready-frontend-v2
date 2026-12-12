from types import SimpleNamespace
from typing import cast

import httpx
import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient
from openai import APIConnectionError, APIStatusError, AsyncOpenAI, AuthenticationError

from app.routes.analysis import router
from app.schemas.analysis import AnalysisResponse
from app.services.analysis import AnalysisService
from main import app as production_app

CLIENT_MESSAGE = (
    "Build a responsive community portal with event registration. "
    "We are hoping to launch in July, but the exact day is not set. "
    "The budget is still undecided."
)


def parsed_analysis() -> AnalysisResponse:
    return AnalysisResponse.model_validate(
        {
            "findings": [
                {
                    "title": "Responsive community portal",
                    "explanation": "The client requested a portal that is responsive.",
                    "status": "Confirmed",
                    "evidence": "responsive community portal",
                },
                {
                    "title": "Launch date",
                    "explanation": "July is a target month, but no exact day is set.",
                    "status": "Unclear",
                    "evidence": "hoping to launch in July, but the exact day is not set",
                },
                {
                    "title": "Budget",
                    "explanation": "The client has not decided the budget.",
                    "status": "Missing",
                    "evidence": "The budget is still undecided.",
                },
            ],
            "projectDescription": "A responsive community portal with event registration.",
            "timeline": "",
            "budget": "",
            "objectives": [],
            "scopeOfWork": ["Build a community portal"],
            "deliverables": ["Community portal"],
            "resources": [],
            "constraints": [],
            "targetAudience": "",
            "platform": "",
            "technicalRequirements": ["Responsive"],
        }
    )


class FakeResponses:
    def __init__(self, *, output: AnalysisResponse | None = None, error: Exception | None = None) -> None:
        self.output = output
        self.error = error
        self.call: dict[str, object] | None = None

    async def parse(self, **kwargs: object) -> SimpleNamespace:
        self.call = kwargs
        if self.error is not None:
            raise self.error
        return SimpleNamespace(output_parsed=self.output)


class FakeOpenAIClient:
    def __init__(self, responses: FakeResponses) -> None:
        self.responses = responses

    async def close(self) -> None:
        return None


def make_client(service: AnalysisService | None) -> TestClient:
    test_app = FastAPI()
    test_app.state.analysis_service = service
    test_app.include_router(router)
    return TestClient(test_app)


def make_service(
    *,
    output: AnalysisResponse | None = None,
    error: Exception | None = None,
) -> tuple[AnalysisService, FakeResponses]:
    responses = FakeResponses(output=output, error=error)
    fake_client = cast(AsyncOpenAI, FakeOpenAIClient(responses))
    return AnalysisService(client=fake_client, model="test-model"), responses


def test_analyse_returns_frontend_compatible_findings_and_brief_fields() -> None:
    service, parser = make_service(output=parsed_analysis())
    with make_client(service) as client:
        response = client.post(
            "/analyse",
            json={
                "projectName": "Community portal",
                "clientName": "Civic Group",
                "message": CLIENT_MESSAGE,
            },
        )

    assert response.status_code == 200
    payload = response.json()
    assert [finding["status"] for finding in payload["findings"]] == [
        "Confirmed",
        "Unclear",
        "Missing",
    ]
    assert payload["findings"][1]["evidence"] in CLIENT_MESSAGE
    assert payload["timeline"] == ""
    assert payload["budget"] == ""
    assert payload["scopeOfWork"] == ["Build a community portal"]
    assert parser.call is not None
    assert parser.call["model"] == "test-model"


def test_empty_or_whitespace_client_message_is_rejected() -> None:
    with make_client(service=None) as client:
        empty_response = client.post(
            "/analyse",
            json={"projectName": "Portal", "clientName": "", "message": ""},
        )
        whitespace_response = client.post(
            "/analyse",
            json={"projectName": "Portal", "clientName": "", "message": "  \n "},
        )

    assert empty_response.status_code == 422
    assert whitespace_response.status_code == 422


def test_blank_project_name_and_unexpected_fields_are_rejected() -> None:
    with make_client(service=None) as client:
        blank_name = client.post(
            "/analyse",
            json={"projectName": " ", "clientName": "", "message": "Build a portal."},
        )
        extra_field = client.post(
            "/analyse",
            json={
                "projectName": "Portal",
                "clientName": "",
                "message": "Build a portal.",
                "unexpected": True,
            },
        )
        unsupported_language = client.post(
            "/analyse",
            json={
                "projectName": "Portal",
                "clientName": "",
                "message": "Build a portal.",
                "generatedLanguage": "German",
            },
        )

    assert blank_name.status_code == 422
    assert extra_field.status_code == 422
    assert unsupported_language.status_code == 422


def test_missing_api_configuration_returns_503_without_fabricated_findings() -> None:
    with make_client(service=None) as client:
        response = client.post(
            "/analyse",
            json={"projectName": "Portal", "clientName": "", "message": "Build a portal."},
        )

    assert response.status_code == 503
    assert "OPENAI_API_KEY" in response.json()["detail"]


def test_cors_allows_local_and_deployed_frontend_origins() -> None:
    origins = (
        "http://localhost:5173",
        "http://127.0.0.1:5173",
        "https://briefready-frontend-sepia.vercel.app",
    )
    with TestClient(production_app) as client:
        for origin in origins:
            response = client.options(
                "/analyse",
                headers={
                    "Origin": origin,
                    "Access-Control-Request-Method": "POST",
                    "Access-Control-Request-Headers": "content-type",
                },
            )
            assert response.status_code == 200
            assert response.headers["access-control-allow-origin"] == origin


@pytest.mark.parametrize(
    ("exception", "expected_status", "expected_detail"),
    [
        (
            AuthenticationError(
                message="invalid key",
                response=httpx.Response(
                    401,
                    request=httpx.Request("POST", "https://api.openai.com/v1/responses"),
                ),
                body={"error": {"message": "invalid key"}},
            ),
            502,
            "Check OPENAI_API_KEY",
        ),
        (
            APIConnectionError(
                request=httpx.Request("POST", "https://api.openai.com/v1/responses")
            ),
            503,
            "could not be reached",
        ),
        (
            APIStatusError(
                message="provider failure",
                response=httpx.Response(
                    500,
                    request=httpx.Request("POST", "https://api.openai.com/v1/responses"),
                ),
                body={"error": {"message": "provider failure"}},
            ),
            502,
            "HTTP 500",
        ),
    ],
)
def test_openai_authentication_and_api_failures_are_reported_safely(
    exception: Exception,
    expected_status: int,
    expected_detail: str,
) -> None:
    service, _ = make_service(error=exception)
    with make_client(service) as client:
        response = client.post(
            "/analyse",
            json={"projectName": "Portal", "clientName": "", "message": CLIENT_MESSAGE},
        )

    assert response.status_code == expected_status
    assert expected_detail in response.json()["detail"]
    assert "invalid key" not in response.json()["detail"]


def test_unquoted_model_evidence_is_rejected() -> None:
    invalid_output = parsed_analysis().model_copy(
        update={
            "findings": [
                parsed_analysis().findings[0].model_copy(
                    update={"evidence": "The client asked for a mobile application."}
                )
            ]
        }
    )
    service, _ = make_service(output=invalid_output)

    with make_client(service) as client:
        response = client.post(
            "/analyse",
            json={"projectName": "Portal", "clientName": "", "message": CLIENT_MESSAGE},
        )

    assert response.status_code == 502
    assert "exact quote" in response.json()["detail"]


def test_timeline_and_budget_must_be_exact_client_phrases() -> None:
    output = parsed_analysis().model_copy(update={"timeline": "July 2027"})
    service, _ = make_service(output=output)

    with make_client(service) as client:
        response = client.post(
            "/analyse",
            json={"projectName": "Portal", "clientName": "", "message": CLIENT_MESSAGE},
        )

    assert response.status_code == 502
    assert "timeline" in response.json()["detail"]
