# OpsRelay
### Unified Bug, Incident & Context Continuity Platform

OpsRelay is a MERN-stack application designed to streamline software bug tracking, production incident management and investigation handovers.

It connects development and production workflows through a Context Continuity Engine (CCE), ensuring that important investigation details are preserved when a development bug is escalated into a production incident.

## 1. Problem Statement

In software development teams, bug reports and production incidents are often handled through separate workflows. When a development issue becomes a production incident, investigation details, evidence, previous actions and pending tasks can get lost during handovers.

OpsRelay addresses this problem by bringing bug tracking, incident management and investigation context into one platform.

## 2. Key Features

### BugTrail – Bug Tracking
- Create and manage bug reports.
- Assign bugs to developers.
- Track bug status and investigation progress.
- Add investigation notes and maintain activity history.
- Search, filter and paginate bug reports.

### Context Continuity Engine (CCE)
- Generate structured context packages from bug reports.
- Preserve reproduction steps, expected and actual results, evidence references and investigation notes.
- Track completed and pending investigation tasks.
- Validate package completeness before handover.
- Prevent incomplete context packages from being marked ready.

### Incident Management
- Escalate eligible bugs into production incidents.
- Generate sequential incident IDs.
- Assign responders and manage incident ownership.
- Track incident severity, status and activity.
- Manage investigation tasks and handovers.
- Preserve the original bug context during escalation.

### Resolution & Independent Verification
- Record incident resolution details.
- Maintain resolution history.
- Support independent QA verification.
- Prevent users from verifying their own resolutions.
- Require successful verification before closing an incident.
- Support controlled reopening and re-verification.

### Authentication & Authorization
- Secure user authentication.
- Password hashing using bcrypt.
- JWT-based authentication with HttpOnly cookies.
- Role-based access control.

**Supported roles:**
- Admin
- Developer
- Tester
- Responder

## 3. Technology Stack

| Layer | Technology |
|---|---|
| Frontend | React.js |
| Build tool | Vite |
| Styling | Tailwind CSS |
| Backend | Node.js |
| API framework | Express.js |
| Database | MongoDB |
| ODM | Mongoose |
| Authentication | JWT, bcryptjs |
| Testing | Node.js built-in test runner |
| Version control | Git and GitHub |
| AI development tool | Code0 VS Code Extension |

## 4. Application Architecture

```text
                 USERS
                   |
                   v
          React + Vite Frontend
                   |
             REST API Requests
                   |
                   v
          Node.js + Express API
                   |
       +-----------+-----------+
       |           |           |
       v           v           v
    Auth API    BugTrail    Incident API
       |           |           |
       |           v           |
       |     Context Engine    |
       |           |           |
       +-----------+-----------+
                   |
                   v
              Mongoose ODM
                   |
                   v
                MongoDB
```

### Core Workflow

```text
Create Bug Report
       |
       v
Investigate Bug
       |
       v
Prepare Context Package
       |
       v
Validate Completeness
       |
       v
Mark Ready for Handover
       |
       v
Escalate to Incident
       |
       v
Responder Investigation
       |
       v
Record Resolution
       |
       v
Independent QA Verification
       |
       v
Close Incident
```

## 5. Project Structure

```text
OpsRelay/
|
|-- client/
|   |-- src/
|       |-- auth/
|       |-- bugs/
|       |-- incidents/
|       |-- App.jsx
|       |-- main.jsx
|       |-- styles.css
|
|-- server/
|   |-- scripts/
|   |-- src/
|       |-- config/
|       |-- controllers/
|       |-- middleware/
|       |-- models/
|       |-- routes/
|       |-- services/
|   |-- test/
|   |-- README.md
|
|-- .env.example
|-- package.json
|-- package-lock.json
```

## 6. Installation and Setup

### Prerequisites
- Node.js 20.19.0 or newer.
- npm.
- MongoDB configured as a replica set (`rs0`) for transaction support.
- Git.

### Clone the repository

```bash
git clone https://github.com/nitishkpriet/OpsRelay.git
cd OpsRelay
```

### Install dependencies

```bash
npm install
```

### Configure environment variables

Create a `.env` file inside the `server/` directory.

Use the root `.env.example` as a reference.

Configure:
- `NODE_ENV`
- `PORT`
- `MONGODB_URI`
- `JWT_SECRET`

Use a strong, unique JWT secret. Never commit environment files or credentials to GitHub.

### Start the backend

```bash
npm run dev --workspace server
```

Backend default URL:

```text
http://localhost:3000
```

### Start the frontend

Open another terminal from the project root:

```bash
npm run dev --workspace client
```

Frontend default URL:

```text
http://localhost:5173
```

### Health check

```text
http://localhost:3000/api/health
```

## 7. Testing and Validation

The backend uses Node.js's built-in test runner.

Run the backend tests:

```bash
npm test --workspace server
```

Build the frontend:

```bash
npm run build --workspace client
```

### Verified Results

- 77 backend tests passed.
- 0 test failures.
- MongoDB replica-set integration tests passed.
- Frontend production build completed successfully.
- Live workflow verified from bug creation through incident closure.
- Database transaction rollback behavior tested.
- Authentication and role-based access tested.
- Incident resolution and independent verification tested.

## 8. AI Development Experience – Code0

The Code0 VS Code Extension was used as an AI-assisted development tool during the implementation of OpsRelay.

The following activities demonstrate its use:

### Activity 1 – Project Architecture and Foundation
**Task:** Establish the MERN application structure and development foundation.

**How Code0 helped:** Assisted with understanding the project structure, setting up the frontend and backend workspaces, and developing the initial Express API foundation.

**Independent verification:** Reviewed the generated code, installed dependencies and tested the backend health endpoint.

**Outcome:** Established a structured React, Express and MongoDB project.

### Activity 2 – Authentication and Role-Based Access
**Task:** Implement secure authentication and user permissions.

**How Code0 helped:** Assisted with authentication implementation, middleware, password hashing, JWT sessions and role-based route protection.

**Independent verification:** Tested registration, login, logout, session validation and authorization using automated backend tests.

**Outcome:** Implemented role-based access for Admin, Developer, Tester and Responder.

### Activity 3 – BugTrail and Context Continuity Engine
**Task:** Build bug reporting and investigation context workflows.

**How Code0 helped:** Assisted with developing bug management APIs, React components, Context Package functionality and completeness validation.

**Independent verification:** Tested bug creation, assignment, investigation updates, context package readiness and authorization restrictions.

**Outcome:** Implemented BugTrail and the Context Continuity Engine.

### Activity 4 – Incident Management and Escalation
**Task:** Connect development bugs with production incident workflows.

**How Code0 helped:** Assisted with incident APIs, responder assignment, investigation tasks, handovers and escalation workflows.

**Independent verification:** Tested role permissions, escalation validation, database transactions and the incident lifecycle.

**Outcome:** Implemented the workflow from a ready Context Package to an incident.

### Activity 5 – Debugging, Resolution and Testing
**Task:** Improve workflow reliability and implement resolution verification.

**How Code0 helped:** Assisted with debugging authorization issues, transaction handling, workflow validation and resolution and verification functionality.

**Independent verification:** Ran the backend test suite, MongoDB integration tests, frontend production build and a complete browser-based workflow.

**Outcome:** Completed the incident lifecycle with independent QA verification and controlled closure.

**My approach to AI-assisted development:** Code0 was used as a development assistant, not as a replacement for engineering understanding. Generated changes were reviewed and validated through automated tests, database integration tests, production builds and manual browser testing.

## 9. Known Limitations and Future Improvements

- Production deployment and hosting configuration.
- Automated end-to-end browser testing.
- Real-time incident notifications.
- Email and external monitoring integrations.
- Advanced analytics and reporting.
- Production observability and audit dashboards.

## 10. Repository

GitHub: https://github.com/nitishkpriet/OpsRelay

## 11. Author

**D Nitish**

B.E. Computer Science and Engineering – Artificial Intelligence & Machine Learning

KPR Institute of Engineering and Technology

GitHub: https://github.com/nitishkpriet

---

*Developed as a full-stack MERN application for the Frigga Cloud Software Developer Intern practical assessment.*
