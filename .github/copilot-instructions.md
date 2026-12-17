# Copilot Instructions

## Project

OpsRelay is a unified Bug, Incident & Context Continuity Platform. It combines development and testing bug workflows (BugTrail) with production incident management (OpsRelay), preserving investigation context through handovers and resolution.

## Technology stack

- Frontend: React with Vite and Tailwind CSS.
- Backend: Node.js with Express.js; expose REST APIs.
- Database: MongoDB accessed through Mongoose.
- Authentication: JWT and bcrypt.

## Architecture

- Keep frontend and backend responsibilities distinct. The React client communicates with the Express server through REST APIs; persist application data in MongoDB through Mongoose.
- Organize backend code by responsibility: routes, controllers, services, models, and middleware. Keep business logic in services rather than duplicating it in route handlers.
- Build the frontend from reusable React components and custom hooks. Keep API communication and feature-specific UI concerns organized so they can be maintained independently.
- Treat BugTrail and OpsRelay as distinct workflows that can share common services and interface patterns where appropriate.
- The Context Continuity Engine, Escalation Completeness Gate, Investigation Continuity Tracker, Resolution Verification Loop, and Issue Lineage Graph are core product capabilities. Preserve their purpose when changing related workflows; do not replace them with disconnected mock behavior.

## Product workflows

- **BugTrail:** Support bug reporting, assignment, investigation, status tracking, and verification for issues discovered during development and testing.
- **OpsRelay:** Support production incident severity, affected services, developer assignments, investigations, and handovers.
- Keep investigation context available across assignments and handovers, and preserve issue lineage and resolution verification as part of the relevant workflows.

## Conventions

- Validate API inputs and return appropriate HTTP status codes.
- Use centralized error handling; do not silently swallow errors or return success-shaped fallbacks.
- Protect authenticated routes with JWT authentication and apply role-based authorization where access depends on role.
- Hash passwords with bcrypt; never store or expose plaintext passwords.
- Never expose secrets or commit environment files.
- Use actual database functionality for persisted workflows; do not substitute mock data for database behavior.
- Prefer the existing project structure and dependencies. Avoid unnecessary packages, speculative abstractions, and overengineering.
- Add meaningful tests for important workflows. Include focused coverage for BugTrail and incident lifecycle behavior when those workflows are implemented.

## Build, test, and lint

- From the repository root, run `npm install` to install workspace dependencies.
- Run `npm run build` to build the React/Vite client.
- Run `npm test` to run the server tests; run an individual test with `npm test -- --test-name-pattern="health endpoint"`.
- Start the client with `npm run dev:client` and the API with `npm run dev:server`.
- The API requires `MONGODB_URI` to be set before it starts.
