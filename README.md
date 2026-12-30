# Mars Society Crew Report System

Web application for MDRS (Mars Desert Research Station) crew members to submit daily operational reports. Each crew role has a dedicated form that validates input, persists data to a database, and generates formatted email output for mission support.

**Live**: [crew-reports.marssociety.org](https://crew-reports.marssociety.org)

---

## Report Types

| Report | Description |
|--------|-------------|
| **Sol Summary** | Commander's daily summary — mission status, activities, weather, crew health |
| **Operations** | Engineering officer — systems status, rover readings, water/power, suits & radios |
| **GreenHab** | GreenHab officer — environmental control, water usage, crops, harvests |
| **EVA Report** | Post-EVA debrief — participants, routes, coordinates, narrative |
| **EVA Request** | Pre-EVA planning — purpose, destination, vehicles, weather assessment |
| **Journalist** | Crew journalist — daily narrative report |
| **Photos** | Photographer — photo of the day submissions with captions |
| **Astronomy** | Astronomy officer — telescope observations, solar features, imaging |
| **HSO Checklist** | Health & safety officer — beginning-of-mission equipment/safety checklist |
| **Checkout** | End-of-mission checkout — facility condition, damages, cleaning |
| **Food Inventory** | Pantry inventory tracking with starting amounts and remaining fractions |

All forms share common header fields (crew number, date, sol, prepared by) and generate email subject/body output.

---

## Quick Start

### Prerequisites
- Node.js 18+ and npm
- PostgreSQL 15+ (local via Docker or native install)

### Development

```bash
# Clone
git clone https://github.com/YOUR-USERNAME/crew-report-form.git
cd crew-report-form

# Start PostgreSQL (Docker)
docker run -d --name crew-pg -e POSTGRES_DB=crew_reports -e POSTGRES_PASSWORD=dev -p 5432:5432 postgres:17

# Backend (Terminal 1)
cd backend
npm install
export DATABASE_URL=postgresql://postgres:dev@localhost:5432/crew_reports
npm run build && npm run migrate && npm run migrate:access   # once: the tables, then the form's view and role
STATION_PASSWORD=local-dev-only npm run dev

# Frontend (Terminal 2)
cd frontend
npm install
npm start              # Runs on http://localhost:3000
```

Open http://localhost:3000 in your browser. Log in with the `STATION_PASSWORD` you set.

### Production Build

```bash
# Backend
cd backend
npm ci
npm run build
MIGRATE_DATABASE_URL=postgresql://owner... npm run migrate          # only when the schema changed
MIGRATE_DATABASE_URL=postgresql://owner... npm run migrate:access   # only when the form's access changed
STATION_PASSWORD=... DATABASE_URL=postgresql://... npm start   # Serves API on port 3001

# Frontend
cd frontend
echo "REACT_APP_API_URL=https://crew-reports.marssociety.org" > .env.production
npm ci
npm run build          # Output in frontend/build/
```

---

## Architecture

```
frontend/          React 19 SPA (Create React App)
  src/
    App.js           Login gate, view routing, navigation
    components/
      ReportSelector.js    Report type picker grid
      SharedHeader.js      Common crew/date/sol fields
      *Form.js             One form per report type
      ViewCrewReports.js   Report list
      CrewReportView.js    Report detail view

backend/           Express 5 + TypeScript API
  src/
    index.ts              Server entry, route mounting, startup check
    validation.ts         AJV per-type validation (discriminated union)
    report_schema.json    Official crew-report-template JSON Schema
    routes/
      reportRouteFactory.ts  Generic route factory (POST/GET/DELETE)
      *.ts                   2-line wrappers per report type
    database/
      database.ts         PostgreSQL Pool wrapper
      schema.sql          Unified table DDL, applied with "npm run migrate"
      form_access.sql     The form_reports view and the limited group role ("npm run migrate:access")
      migrate.ts          Runs those two files with an owner connection
      startupCheck.ts     Confirms at startup that the database is ready. Changes nothing
      reportRepository.ts Unified repository (all report types)
```

**Data flow**: Form → `buildTemplatePayload()` → POST `/api/reports/<type>` → AJV validation → `reportRepository.save()` → PostgreSQL JSONB

**Submission format**: All forms submit in the [crew-report-template](https://github.com/marssociety/crew-report-template) format with envelope fields (`report_type`, `crew_number`, `report_date`, `sol`) and a `role_specific_data` object containing type-specific fields.

**Database**: PostgreSQL with a single unified `reports` table. Envelope fields are columns; role-specific data is stored in a JSONB `report_data` column.

**The server never creates or changes tables.** An administrator applies `schema.sql` with `npm run migrate` and `form_access.sql` with `npm run migrate:access`, using a connection that owns the tables (`MIGRATE_DATABASE_URL`). At startup the server only checks that what it needs is there, and stops with a clear message if not.

**Shared with the archive.** In production the form shares its database with the crew report archive, and connects as a limited login in the group role `form_submitter`. That login reads and adds reports only through the `form_reports` view, which shows reports filed through the form and none of the archive's imported reports. It can read missions, roles and equipment, and can change nothing else. See [DEPLOYMENT.md](DEPLOYMENT.md), "Limited database login".

---

## API Endpoints

Each report type exposes:

```
POST   /api/reports/<type>       Submit a report
GET    /api/reports              One page of reports. Query: limit, offset, station, type, from, to, crew, author, q
GET    /api/reports/<type>       List all reports
GET    /api/reports/<type>/:id   Get a specific report
```

Where `<type>` is: `sol-summary`, `operations`, `greenhab`, `eva`, `eva-request`, `journalist`, `photos`, `astronomy`, `hso-checklist`, `checkout`, `food-inventory`

Additional:
- `GET /api/schema` — JSON validation schema (crew-report-template format)
- `GET /api/schema/types` — List of all valid report_type enum values
- `POST /api/validate` — Validate report data against per-type schemas
- `GET /health` — Health check
- `POST /api/login` — Exchange a password for a token that lasts 12 hours

Every `/api` route except `/api/login` needs `Authorization: Bearer <token>`. The station password can read
and submit reports. Restarting the server ends all sessions.

The form adds reports and never changes or removes them. These are refused with a 405 and a message, whatever the
password: deleting a report (it is withdrawn in the archive review tool instead), and adding, changing or deleting
missions, people, crew roles or equipment. `ADMIN_PASSWORD` therefore no longer unlocks anything.

`GET /api/crews/number/:crewNumber` returns a list, because a crew number can belong to two stations or to two
missions at one station. Add `?station=MDRS` to narrow it down. A second report of the same type for the same
station, crew, date and sol is answered with a 409.

A report is accepted only for a station in the form's own list (`STATIONS`, kept the same in
`frontend/src/utils/stations.js` and `backend/src/validation.ts`), with a crew number that is a whole number
from 1 to 9999, and with a report date that is a real calendar date from 2000 to 2100. Anything else is answered
with a 400 and a message. The reason: the archive's nightly queue step makes a mission from a new report's
station and crew number, and the public site lists every mission, including those still under review, so those
two fields are seen by the public before anyone has reviewed the report. A date such as `infinity`, which
PostgreSQL accepts, would stop that queue step for every report.

---

## Environment Variables

**Backend** (`backend/.env`):
```
NODE_ENV=production
PORT=3001
DATABASE_URL=postgresql://localhost:5432/crew_reports
STATION_PASSWORD=   # required, at least 12 characters
ADMIN_PASSWORD=     # optional, no longer unlocks anything
```

**Frontend** (`frontend/.env.production`):
```
REACT_APP_API_URL=https://crew-reports.marssociety.org
```

Template files: `.env.example` and `frontend/.env.production.example`

---

## Deployment

Deployed on **phobos** server at `crew-reports.marssociety.org`.

Single-server setup: Nginx serves the React build as static files and proxies `/api` requests to the Node.js backend (PM2).

See [DEPLOYMENT.md](DEPLOYMENT.md) for full step-by-step instructions.

---

## Tech Stack

- **Frontend**: React 19, React Hook Form, CSS3
- **Backend**: Express 5, TypeScript, PostgreSQL (pg), AJV (JSON Schema validation with per-type discriminated union)
- **Security**: Server-side login, Helmet.js headers, CORS, parameterized SQL queries
- **Production**: PM2 process manager, Nginx reverse proxy, Let's Encrypt SSL

---

## Development Notes

- `npm run build` in backend compiles TypeScript and copies `schema.sql`, `form_access.sql` and `report_schema.json` to `dist/`
- `npm test` and `npm run typecheck` in backend check it. None of the tests needs a database
- Never drop or empty a table to reset the database. In production the tables are the crew report archive's, and the server no longer recreates anything. For a clean local database, make a new one and run `npm run migrate` and `npm run migrate:access`
- Frontend reads `REACT_APP_API_URL` at build time; defaults to `http://localhost:3001` in dev
- Migration script at `backend/scripts/migrate-sqlite-to-pg.ts` for migrating from old SQLite data
- See [Claude.md](Claude.md) for detailed AI development context

---

## Links

- [Mars Society](https://www.marssociety.org/)
- [MDRS Reports Archive](https://reports.marssociety.org)
- [Crew Report Template Schema](https://github.com/marssociety/crew-report-template)

---

**Last Updated**: December 2026
