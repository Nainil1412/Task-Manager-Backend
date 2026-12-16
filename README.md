# Task Manager Backend

Express API for the Task Manager practical test. Add, list, update a task's status, and delete tasks. Tasks are stored in an in-memory array; no database or database setup is required. Restarting the server clears every task.

Frontend repository: [Task Manager Frontend](https://github.com/Nainil1412/Task-Manager-Frontend)

## Requirements

- Node.js 22 or later
- npm

## Run locally

```sh
git clone https://github.com/Nainil1412/Task-Manager-Backend.git backend
cd backend
npm ci
npm start
```

The API listens on `http://127.0.0.1:3001`. For automatic restart when backend files change:

```sh
npm run dev
```

`npm start` and `npm run dev` do not automatically read `.env` files. Set environment variables in your shell when needed:

```sh
PORT=3001 HOST=127.0.0.1 npm start
```

`.env.example` documents the available variables. `PORT` must be an integer from 1 to 65535; the defaults are `PORT=3001` and `HOST=127.0.0.1`.

## Run with the frontend

Clone the repositories as sibling folders named `frontend` and `backend`:

```text
task-manager/
  frontend/
  backend/
```

Keep this backend running. In another terminal:

```sh
git clone https://github.com/Nainil1412/Task-Manager-Frontend.git frontend
cd frontend
npm ci
npm run dev
```

Run the clone command from the parent of `backend`. The frontend development server proxies `/api` requests to this backend, so CORS configuration is unnecessary. Open the local URL printed by the frontend development server.

To serve the built frontend from Express instead, run `npm run build` inside the sibling `frontend` folder, then start or restart the backend. If `../frontend/dist/index.html` exists when the backend starts, the app is available at `http://127.0.0.1:3001`.

## API

Both `/tasks` and `/api/tasks` expose the same collection. Send `Content-Type: application/json` for POST and PUT requests. Status values are case sensitive: `Pending` or `Completed`.

| Method | Endpoint | Request body | Success response |
| --- | --- | --- | --- |
| GET | `/tasks` | None | `200`, array of tasks |
| POST | `/tasks` | `{"name":"Review submission","description":"Check all required features","status":"Pending"}` | `201`, created task |
| PUT | `/tasks/:id` | `{"status":"Completed"}` | `200`, updated task |
| DELETE | `/tasks/:id` | None | `204`, empty body |

Task shape:

```json
{
  "id": "server-generated-uuid",
  "name": "Review submission",
  "description": "Check all required features",
  "status": "Pending"
}
```

The `name` field is the task title and must contain 1–200 characters after trimming surrounding whitespace. The optional `description` must be a string of at most 2000 characters after trimming; omitted or whitespace-only descriptions become an empty string. POST accepts only `name`, optional `description`, and optional `status`; omitted status defaults to `Pending`. PUT accepts only `status` and preserves the title and description. Clients cannot supply their own IDs or edit task titles or descriptions. Task filtering is handled by the React frontend.

Examples:

```sh
curl http://127.0.0.1:3001/tasks

curl -X POST http://127.0.0.1:3001/tasks \
  -H 'Content-Type: application/json' \
  -d '{"name":"Review submission","description":"Check all required features","status":"Pending"}'

# Replace TASK_ID with the id returned by POST.
curl -X PUT http://127.0.0.1:3001/tasks/TASK_ID \
  -H 'Content-Type: application/json' \
  -d '{"status":"Completed"}'

curl -X DELETE http://127.0.0.1:3001/tasks/TASK_ID
```

Errors return JSON such as `{"error":"Task not found."}`. Invalid input or malformed JSON returns `400`; nonexistent tasks or routes return `404`; bodies over 16 KB return `413`; unsupported content types return `415`; excessive requests return `429`.

## Tests

```sh
npm test
npm audit
```

The Node.js test runner and Supertest cover the task lifecycle, both route prefixes, title and description validation boundaries, description preservation, invalid updates, missing tasks, malformed requests, request size limits, literal HTML-like names, security headers, cache controls, rate limiting, and independent stores. Tests use temporary local HTTP listeners, so the environment must permit loopback networking. CI runs installation, tests, and dependency auditing on Node.js 22.

## Security and scope

The server binds to the local loopback interface by default. It includes Helmet security headers and a content security policy, strict request validation, JSON body limits, safe error responses, and a limit of 300 API requests per minute per IP. API task responses disable caching. CORS access is not enabled; the frontend uses the development proxy or the same Express origin. CSP's HTTPS upgrade directive is disabled to support local HTTP.

This is a local practical-test app with one shared in-memory task collection. It has no authentication, user isolation, durable storage, or HTTPS setup. Keep it local. Public deployment would require those controls and deployment-specific security configuration; no software can guarantee zero bugs or complete security.

## Project structure

```text
app.js                  Express app factory, task store, validation, and routes
index.js                Server startup and graceful shutdown
tests/api.test.js       Backend integration and security regression tests
.github/workflows/ci.yml Node.js CI checks
```
