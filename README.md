# OBCPMP — Outcome Based Curriculum Planning & Mapping Portal

OBCPMP is Aditya University's portal for outcome-based curriculum planning and
mapping, used by college administrators and faculty. It supports the Admin,
HOD, Curriculum Coordinator, and Faculty roles, each with its own dashboard,
for managing programs, regulations, course categories, courses and course
versions, semesters, minor streams/degrees, prerequisites, course
assignments, users, notifications, and audit logs. Per-course syllabus content
(course outcomes, CO–PO / CO–PSO mappings, units, practice lists, textbooks,
reference books, and web links) is maintained in the portal, and the official
curriculum book can be generated from that data as a PDF that reproduces the
Aditya University curriculum template — cover page, department page,
credit-division and category tables, semester-wise tables, minor-stream
tables, and one syllabus page per course.

## Tech Stack

### Frontend (`frontend/`)
- **Framework:** React 18 + TypeScript, built with Vite
- **Styling:** Tailwind CSS
- **Navigation:** role + active-tab state in `App.tsx` (no router library)
- **State:** Zustand
- **Forms & validation:** React Hook Form + Zod
- **Rich text:** TipTap
- **UI / data helpers:** Framer Motion, Recharts, Lucide icons, PapaParse,
  react-select, react-xarrows
- **Client-side document helpers:** pdf-lib, jsPDF, html2canvas, docx

### Backend (`backend/`)
- **Runtime / framework:** Node.js + Express
- **Database:** MongoDB via Mongoose
- **Auth & security:** JWT (jsonwebtoken), bcryptjs, Helmet, CORS,
  express-rate-limit, express-mongo-sanitize
- **Uploads:** Multer (curriculum-book uploads under `backend/uploads/`)
- **PDF / documents:** Puppeteer (HTML → A4 PDF for the curriculum book),
  pdf-parse (reading uploaded curriculum PDFs), docx (DOCX export)
- **Email:** Nodemailer (optional SMTP configuration)

## Project Structure

- `frontend/` — React application (`src/modules/` holds the Admin, HOD,
  Coordinator, and Faculty dashboards; `src/components/common/` holds shared
  pieces such as the curriculum book generator and rich text editor;
  `src/services/api.ts` is the API client; `src/store/` holds Zustand stores).
- `backend/` — Express API (`app.js`, plus `routes/`, `controllers/`,
  `models/`, `services/`, `middleware/`, `config/`, and `utils/`).
- `scripts/` — optional one-off utilities. Not part of the running app.

## Getting Started

### Prerequisites
- Node.js v18 or higher
- npm
- MongoDB running locally, or a MongoDB Atlas connection string

### Installation

From the repository root:

```bash
npm install          # root dev dependency (concurrently, used by dev:all)
npm run install:all  # installs frontend/ and backend/ dependencies
```

### Environment

Create `backend/.env`:

```env
PORT=5001
HOST=127.0.0.1
MONGO_URI=mongodb://127.0.0.1:27017/obcpmp
JWT_SECRET=<long-random-secret>
JWT_REFRESH_SECRET=<different-long-random-secret>
NODE_ENV=development
CORS_ORIGIN=http://localhost:5173
# Optional, only if email notifications are needed:
# SMTP_HOST=...
# SMTP_PORT=...
# SMTP_SECURE=false
# SMTP_USER=...
# SMTP_PASS=...
# EMAIL_FROM=...
```

`.env` files are git-ignored — never commit real secrets.

The frontend needs no env file for local development: Vite proxies `/api` to
the backend at `http://127.0.0.1:5001`. For a production build served from a
different origin, set `VITE_API_BASE_URL` in `frontend/.env.production`
(leave it empty when the backend serves the built frontend itself).

### Running locally

From the repository root:

```bash
npm run dev:all
```

This starts:
- Frontend Vite dev server on `http://localhost:5173`
- Backend Express server on `http://127.0.0.1:5001` (nodemon, auto-restart)

### Other commands (from the root)

- `npm run dev` — frontend only
- `npm run dev:backend` — backend only
- `npm run build` — type-check and build the frontend into `frontend/dist/`
- `npm run lint` — lint the frontend
- `npm run seed` — seed the database with a starter program, department,
  categories, and one user per role. **Warning:** the seeder drops the
  existing database first; only run it against a fresh/dev database.

## Curriculum Book PDF Generation

1. Curriculum data (program, regulation, categories, courses with credits,
   outcomes, mappings, units, and book references) is maintained in the portal
   dashboards and stored in MongoDB.
2. From the Curriculum Book generator in the UI, the frontend calls
   `POST /api/curriculum-books/export/pdf` (authenticated; Admin, HOD,
   Coordinator, and Faculty roles).
3. The backend builds the book as HTML in the Aditya template layout — cover,
   credit-division table, category-wise and semester-wise course tables,
   minor-stream tables, then a syllabus page per course (course code and
   L/T/P/C credits, course outcomes, CO–PO and CO–PSO matrices, units with
   practice lists, textbooks, reference books, and web links).
4. Puppeteer renders that HTML to an A4 PDF with page footers, which is
   returned to the browser as the downloadable curriculum book. A DOCX export
   is also available from the same generator
   (`GET /api/curriculum-books/export/docx`).

Generated PDFs, extracted PDF text, uploads, logs, `dist/` builds, and `.env`
files are git-ignored and must not be committed; regenerate them locally
instead.
