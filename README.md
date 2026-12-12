# BriefReady frontend starter

A responsive React + Vite frontend prototype using the Cyber Serif design direction:
- `#050505` background and `#10B981` emerald accent
- Newsreader display headings, Inter body text, Space Grotesk metadata
- Glass-style surfaces, subtle shimmer and cursor spotlight
- Responsive freelancer workspace and client interview preview

## Requirements
- Node.js LTS
- VS Code (recommended)

## Run locally
1. Extract this ZIP.
2. Open the `briefready-frontend` folder in VS Code.
3. Open Terminal → New Terminal.
4. Run:

   ```bash
   npm install
   npm run dev
   ```

5. Open the local URL printed by Vite (usually `http://localhost:5173`).

## Included screens
- Overview dashboard
- Project list and search
- Create project form
- Original client request input
- Requirement review (Confirmed / Unclear / Missing)
- Editable clarification questions
- Client interview preview
- Draft final brief with browser print-to-PDF

## Important integration notes
This is a frontend prototype with project data saved in browser local storage. It does not seed a sample project. The separate FastAPI/OpenAI analysis backend is in [`briefready-backend/`](./briefready-backend/). It does **not** yet connect to:
- Supabase authentication or database
- Qwen/Ollama requirement analysis
- Secure client-link generation or persisted client answers

Appearance and brief-generation preferences are saved in this browser. Account email, full name, profile photo, password, and username changes are unavailable until an authentication provider and user database are connected.

## Analysis API integration
The FastAPI/OpenAI analysis backend is provided in `briefready-backend/`. Until it is running and `VITE_ANALYSIS_API_URL` is configured, the Review Requirements page shows an **Analysis Pending** state and does not display fabricated findings.

The frontend sends a `POST` request to `VITE_ANALYSIS_API_URL` with:

```json
{
  "projectName": "Project name",
  "clientName": "Client name",
  "message": "The original client message"
}
```

The response must be JSON with a `findings` array. Each finding must include a non-empty `title`, a non-empty `explanation`, and a `status` of `Confirmed`, `Unclear`, or `Missing`. An optional `evidence` string should contain the exact phrase from the original message; for a missing requirement, it may be omitted. An empty `findings` array is treated as a successful analysis with no extracted requirements. Invalid responses and request failures are shown as errors, not as findings.

Optional brief fields may also be returned at the response root: `projectDescription`, `timeline`, `budget`, `targetAudience`, and `platform` (strings); `objectives`, `scopeOfWork`, `deliverables`, `resources`, `constraints`, and `technicalRequirements` (arrays of strings). The final brief combines the returned analysis, saved first-draft edits, and manually recorded answers. Missing values remain To Be Confirmed; deliverables may be edited manually when the API does not return any.

Successful findings are saved with the local project so they remain available when navigating between the request, results, clarification-question, and final-brief screens. Clarification questions are created only from actual `Unclear` and `Missing` findings. Custom questions, categories, send-status tracking, manually recorded answers, and deliverable checkboxes are also saved with the project.

## Run the FastAPI/OpenAI backend locally

The backend sends the original client message to OpenAI using structured outputs. The OpenAI key is only read by the backend and must never be added to the React environment or committed.

From the repository root:

```powershell
cd briefready-backend
py -3 -m venv .venv
.\.venv\Scripts\Activate.ps1
python -m pip install -r requirements.txt
Copy-Item .env.example .env
```

Edit `briefready-backend/.env` and set `OPENAI_API_KEY`. `OPENAI_MODEL` defaults to `gpt-6-luna`; you can set it to another OpenAI model that supports structured outputs. `FRONTEND_ORIGINS` defaults to the local Vite origins and the current BriefReady Vercel origin.

Start the backend from `briefready-backend/`:

```powershell
uvicorn main:app --reload --host 127.0.0.1 --port 8000
```

The API is available at `http://127.0.0.1:8000/analyse`; interactive API documentation is at `http://127.0.0.1:8000/docs`. `GET /health` reports whether an API key was configured, without returning the key.

Example request:

```json
{
  "projectName": "Project name",
  "clientName": "Client name",
  "message": "The original client message"
}
```

The response follows the existing frontend contract. This is a shape example only; finding text and evidence are generated from each submitted message, not from a fixed response:

```json
{
  "findings": [
    {
      "title": "Model-generated finding",
      "explanation": "Model-generated explanation grounded in the message",
      "status": "Unclear",
      "evidence": "Exact phrase copied from the original client message"
    }
  ],
  "projectDescription": "A concise summary based on the client message",
  "timeline": "",
  "budget": "",
  "objectives": [],
  "scopeOfWork": [],
  "deliverables": [],
  "resources": [],
  "constraints": [],
  "targetAudience": "",
  "platform": "",
  "technicalRequirements": []
}
```

In a second terminal at the frontend repository root, copy the frontend environment example and run Vite:

```powershell
Copy-Item .env.example .env.local
npm run dev
```

The example sets `VITE_ANALYSIS_API_URL=http://localhost:8000/analyse`. Restart Vite after changing environment variables. `.env.local` and the backend `.env` are ignored by Git.

The backend validates the request and response, rejects evidence that is not an exact substring of the original message, and returns the existing frontend contract. Unclear or missing dates and budgets are not promoted into the confirmed `timeline` or `budget` fields. Missing API configuration, invalid credentials, network errors, provider errors, and invalid model output return explicit HTTP errors; no sample findings are used as fallback.

Run backend tests from `briefready-backend/`:

```powershell
pytest
```

Tests use a fake OpenAI client only at the provider boundary to verify response validation and error handling; production analysis always calls the configured OpenAI API.

### Deploying the backend

For another host, deploy `briefready-backend/` as a Python ASGI service and configure `OPENAI_API_KEY`, `OPENAI_MODEL`, and `FRONTEND_ORIGINS` as server-side environment variables. Use a start command such as:

```sh
uvicorn main:app --host 0.0.0.0 --port $PORT
```

Set `FRONTEND_ORIGINS` to the exact deployed frontend origins. In the Vercel frontend project, set `VITE_ANALYSIS_API_URL` to the deployed HTTPS endpoint ending in `/analyse`, then redeploy the frontend. Never place `OPENAI_API_KEY` in Vercel's `VITE_*` variables.

## Connected draft workflow

The Review Requirements screen generates and saves an editable initial A4 draft from the completed analysis and the exact original client message. Its clarification questions are the same project records shown in Clarification Questions; this stage records responses entered manually by the freelancer and supports custom questions. The final project brief combines the saved initial-draft data with those questions, their response statuses, and recorded answers. Unresolved findings and details that were not supplied remain under To Be Confirmed.

The draft documents and question responses are stored with the project in this browser's local storage. The backend currently provides analysis only; it does not provide remote project/document persistence or a client-answer API. Each document is editable in place and can be exported through the browser's A4 print-to-PDF flow.

## Build for production
```bash
npm run build
npm run preview
```
