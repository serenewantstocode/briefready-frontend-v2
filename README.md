# BriefReady Frontend

BriefReady is a React and Vite frontend for organizing client requests, reviewing saved project details, managing clarification questions, and editing project briefs.

## Requirements

- Node.js LTS
- npm

## Run locally

```bash
npm install
npm run dev
```

Open the local URL printed by Vite. To create a production build, run:

```bash
npm run build
npm run preview
```

## Frontend behavior

- Project briefs, questions, supported preferences, and editable documents are stored in this browser's local storage.
- The frontend does not connect to an analysis backend or send project data to a remote API.
- New client requests are saved locally; automatic requirement analysis and reanalysis are unavailable in this frontend.
- Previously saved analysis findings remain available with their projects and can still be reviewed and edited.
- Custom clarification questions, project details, and brief documents can be edited in the app and exported through the browser's print-to-PDF flow.
- Account and authentication changes require a separately configured authentication provider; they are not provided by this frontend.

## Environment configuration

No backend environment configuration is required.
