# 📝 Online Exam System

A full-stack web application for managing and conducting online examinations. Admins can create and manage exams with questions, while students can attempt exams and view their results — all in real time.

---

## 🚀 Tech Stack

### Frontend
| Technology | Purpose |
|---|---|
| React 19 + TypeScript | UI framework |
| Vite | Build tool & dev server |
| React Router DOM v7 | Client-side routing |
| Axios | HTTP client |

### Backend
| Technology | Purpose |
|---|---|
| Node.js + Express 5 | REST API server |
| PostgreSQL + `pg` | Relational database (hosted on Supabase) |
| JSON Web Tokens (JWT) | Authentication |
| bcryptjs | Password hashing |
| dotenv | Environment config |

---

## 📁 Project Structure

```
DBMS/
├── backend/
│   ├── app.js                  # Express entry point
│   ├── .env.example            # Backend environment template (copy to .env)
│   ├── scripts/
│   │   ├── setup.sql           # Full DB schema + seed data
│   │   ├── setup_render.sql    # DB schema for Render deployment
│   │   ├── seedDemoUsers.js    # Seed script for demo users
│   │   └── checkDb.js          # DB connection health check
│   └── src/
│       ├── config/             # Database connection config
│       ├── controllers/
│       │   ├── adminController.js    # Admin exam/question logic
│       │   ├── authController.js     # Login / registration logic
│       │   └── studentController.js  # Student exam attempt logic
│       ├── middleware/         # JWT auth middleware
│       ├── models/             # DB query models
│       └── routes/
│           ├── authRoutes.js
│           ├── adminRoutes.js
│           ├── adminQuestionRoutes.js
│           └── studentRoutes.js
│
└── frontend/
    ├── index.html
    ├── vite.config.ts
    └── src/
        ├── App.tsx             # Root component with routing
        ├── main.tsx            # React entry point
        ├── api/                # Axios API call wrappers
        ├── component/          # Shared UI components
        ├── context/            # React context (auth state)
        └── pages/
            ├── auth/           # Login / Register pages
            ├── admin/
            │   ├── Dashboard.tsx       # Admin overview
            │   ├── CreateExam.tsx      # Create/edit exams & questions
            │   └── ExamResults.tsx     # View results per exam
            └── student/
                ├── Dashboard.tsx       # Student exam list
                ├── AttemptExam.tsx     # Timed exam-taking interface
                ├── Results.tsx         # Student results overview
                └── ResultDetail.tsx    # Per-exam result breakdown
```

---

## ⚙️ Getting Started

### Prerequisites

- **Node.js** v18+
- **PostgreSQL** v14+
- **npm** v9+

---

### 1. Clone the Repository

```bash
git clone <your-repo-url>
cd DBMS
```

---

### 2. Set Up the Database

Create a Supabase project, then create the tables, triggers, procedures and functions:

```bash
cd backend
cp .env.example .env      # then fill in DATABASE_URL (see step 3)
npm install
npm run db:setup -- --yes # applies scripts/setup.sql in one transaction
npm run seed              # optional demo users
npm run db:check          # confirms the connection
```

`npm run db:setup` refuses to run against a non-local database without `--yes`, because
`setup.sql` starts by dropping every table.

With `psql` you can apply the same file directly:

```bash
psql "$DATABASE_URL" -f backend/scripts/setup.sql
```

> `setup.sql` creates everything the app uses (tables, indexes, 3 triggers, 3 procedures,
> 2 functions, 2 cursor functions). `setup_render.sql` is the tables-and-indexes-only
> subset kept from the earlier Render Postgres setup.

---

### 3. Configure the Backend

Copy `backend/.env.example` to `backend/.env` and fill it in. The database part:

```env
DATABASE_URL=postgresql://postgres.<project-ref>:<password>@aws-0-<region>.pooler.supabase.com:5432/postgres
DB_SSL=true
DB_POOL_MAX=5
PORT=3000
JWT_SECRET=your_jwt_secret_key
CLIENT_ORIGIN=http://localhost:5173
```

Use the **Session pooler** connection string from the Supabase dashboard
(*Project Settings -> Database -> Connection string -> Session pooler*). See
[Connecting to Supabase](#-connecting-to-supabase) for why, and for the rest of the
variables.

---

### 4. Configure the Frontend

Create `frontend/.env`:

```env
VITE_API_URL=http://localhost:3000
```

---

### 5. Install Dependencies & Run

**Backend:**

```bash
cd backend
npm install
npm run dev       # Starts backend on http://localhost:3000
```

**Frontend** (new terminal):

```bash
cd frontend
npm install
npm run dev       # Starts frontend on http://localhost:5173
```

---

## 🧪 Demo Users

Seed demo accounts with:

```bash
cd backend
npm run seed
```

| Role    | Email                  | Password   |
|---------|------------------------|------------|
| Admin   | admin@demo.com         | admin123   |
| Student | student@demo.com       | student123 |

> You can verify the database state at any time with `npm run db:check`.

---

## 🔌 API Endpoints

### Auth
| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/auth/register` | Register new user |
| `POST` | `/api/auth/login` | Login & receive JWT |

### Admin — Exams
| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/admin/exams` | List all exams |
| `POST` | `/api/admin/exams` | Create a new exam |
| `PUT` | `/api/admin/exams/:id` | Update an exam |
| `DELETE` | `/api/admin/exams/:id` | Delete an exam |
| `GET` | `/api/admin/exams/:id/results` | View exam results |

### Admin — Questions
| Method | Endpoint | Description |
|--------|----------|-------------|
| `POST` | `/api/admin/questions` | Add question to exam |
| `PUT` | `/api/admin/questions/:id` | Update a question |
| `DELETE` | `/api/admin/questions/:id` | Delete a question |

### Student — Exams
| Method | Endpoint | Description |
|--------|----------|-------------|
| `GET` | `/api/student/exams` | List available exams |
| `GET` | `/api/student/exams/:id` | Get exam questions |
| `POST` | `/api/student/exams/:id/submit` | Submit exam answers |
| `GET` | `/api/student/exams/results` | View own results |

> All `/api/admin/*` and `/api/student/*` routes require a valid JWT in the `Authorization: Bearer <token>` header.

---

## 🔐 Authentication Flow

1. User logs in via `/api/auth/login` and receives a **JWT**.
2. The token is stored in the frontend context/localStorage.
3. Protected routes check the token via middleware before granting access.
4. Role-based routing ensures admins and students see different dashboards.

---

## 📦 Available Scripts

### Backend (`cd backend`)

| Script | Command | Description |
|--------|---------|-------------|
| Start (prod) | `npm start` | Run with `node` |
| Start (dev) | `npm run dev` | Run with `nodemon` (auto-reload) |
| Seed DB | `npm run seed` | Insert demo users |
| Check DB | `npm run db:check` | Verify DB connection |
| Apply schema | `npm run db:setup` | Apply `scripts/setup.sql` (add `-- --yes` for a non-local DB) |

### Frontend (`cd frontend`)

| Script | Command | Description |
|--------|---------|-------------|
| Dev Server | `npm run dev` | Start Vite dev server |
| Build | `npm run build` | Production build |
| Preview | `npm run preview` | Preview production build |
| Lint | `npm run lint` | Run ESLint |

---

## 🌐 Deployment

This project is configured for deployment on **Render**, with the database on **Supabase**.

- Backend: a Render web service, root directory `backend`, build `npm install`, start `npm start`.
- Frontend: any static host; set `VITE_API_URL` to the backend's `/api` URL at build time.
- Set `CLIENT_ORIGIN` on the backend to the deployed frontend URL so CORS allows it.
- Run `npm run db:setup -- --yes` once against the new database, then `npm run seed` if you want the demo accounts.

---

## 🔌 Connecting to Supabase

### Which connection string to use

Use the **Session pooler** string, port **5432**, on the `pooler.supabase.com` host. Get it
from the Supabase dashboard (*Connect -> Session pooler*):

```
postgresql://postgres.<project-ref>:<password>@<pooler-host>:5432/postgres
```

Two things about that string:

- `postgres.<project-ref>` is the pooler's username form; the project reference is part of the
  username, not a separate parameter.
- `<pooler-host>` looks like `aws-0-<region>.pooler.supabase.com`, but the number in it is a
  pooler cluster index, not the region, and a region can have more than one. Copy the host from
  the dashboard rather than building it.

### Why not the direct connection

The direct string (`db.<project-ref>.supabase.co:5432`) resolves to an **IPv6 address only**
unless the project buys the IPv4 add-on, and Render's outbound network has no IPv6, so a
direct connection from a Render service fails to connect at all. The shared pooler is
IPv4-only on every plan, in both modes, so it works from Render. (The other way out is the
IPv4 add-on, which swaps the project's AAAA record for an A record; the pooler needs no add-on.)

### Why the session pooler and not the transaction pooler

Both poolers are IPv4 and both work. The session pooler is the safer default here because
this app relies on ordinary Postgres behaviour: each request may use a transaction
(`BEGIN` … `COMMIT` on one pooled client, in `studentController` and `adminController`),
and some queries rely on the triggers and procedures created by `setup.sql`.

If you switch to the transaction pooler (port **6543**), the code still works as written:
every query is a single unnamed statement sent on one connection, and every transaction runs
on one client obtained with `pool.connect()`. No change is needed — but the shared pooler does
not support prepared statements in transaction mode, and session state does not carry between
statements, so named prepared statements, `SET`, `LISTEN` or advisory locks would break there.

Render's own guide recommends transaction mode for request/response web services and session
mode for processes that depend on session state. This app is set up for session mode because
that is what was asked for, and because it keeps the connection behaving like a direct one.
If you would rather follow Render's default, change the port in `DATABASE_URL` from `5432` to
`6543`; nothing else in the code needs to change, per the caveats above.

### Connection budget

Session-mode clients each hold one backend connection for as long as the client keeps it open,
and those count against the database's `max_connections`. Transaction-mode clients count
against the pooler's client limit instead. Either way:

```
max instances x DB_POOL_MAX  <=  the limit for the mode you use
```

A Supabase Small compute instance allows 90 direct connections and 400 pooler clients, so one
Render instance with `DB_POOL_MAX=5` is comfortable. Raise the pool only after checking that
math, and remember every extra instance opens its own pool.

Reference: [How to connect a Render service to Supabase Postgres](https://render.com/articles/how-to-connect-a-render-service-to-supabase-postgres).

### Connection settings in the code

`backend/src/config/db.js` is the only place the database is configured:

| Env var | Meaning |
|---|---|
| `DATABASE_URL` | The full connection string. Required. No host or password is in the code. |
| `DB_SSL` | TLS. Defaults to on; `false` only for a local Postgres without TLS. |
| `DB_SSL_CA` | Optional. Supabase's root CA as a file path or PEM text, to verify the certificate chain instead of only encrypting. |
| `DB_POOL_MAX` | Max connections in the app's pool. Default 5. |

The pool is deliberately small: a pooler shares a limited number of client slots per
project, and each extra app instance multiplies its own connections.

### TLS verification

The code sets `ssl` explicitly, so it refuses to connect without encryption. That is the same
guarantee as `sslmode=require`, which also encrypts without verifying the server.

To verify the server as well, download the database root certificate from the Supabase
dashboard (*Project Settings -> Database -> SSL Configuration -> Download certificate*) and
point `DB_SSL_CA` at the file, or paste its PEM text. The code then sets
`rejectUnauthorized: true` and checks the chain against that CA. Without it, the connection is
encrypted but a man-in-the-middle with a forged certificate would not be caught.

### Env vars to set on Render

| Variable | Value |
|---|---|
| `DATABASE_URL` | Session pooler string (secret) |
| `DB_SSL` | `true` |
| `DB_POOL_MAX` | `5` (lower it if you run several instances) |
| `JWT_SECRET` | a long random string |
| `JWT_EXPIRES_IN` | `7d` |
| `CLIENT_ORIGIN` | your deployed frontend URL |

`PORT` is provided by Render; don't set it manually.

---

## 📄 License

This project is for educational/academic purposes.
