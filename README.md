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
| GET | `/tasks` | None | `200`, full array without query parameters; paginated summaries with query parameters |
| GET | `/tasks/:id` | None | `200`, full task or `404` if missing |
| POST | `/tasks` | `{"name":"Review submission","description":"Check all required features","status":"Pending"}` | `201`, created task |
| PATCH | `/tasks/:id` | One or more editable task fields | `200`, updated full task |
| PUT | `/tasks/:id` | `{"status":"Completed"}` | `200`, updated task |
| DELETE | `/tasks/:id` | None | `204`, empty body |

For paginated lists, request `GET /api/tasks?limit=15&status=All`. Query parameters are `limit` (integer 1–50, default 15), `status` (`All`, `Pending`, or `Completed`, default `All`), optional `cursor` (a positive safe integer string returned by the preceding page), and optional `q` (trimmed search text up to 200 characters). Unknown, repeated, array, or invalid parameters return `400`.

Any query parameter selects paginated mode. With no query parameters, GET preserves the original full-array response. Paginated results are newest first. Pass `nextCursor` back as `cursor` to load older tasks; never increment or derive a cursor from an array index. Cursors use monotonically increasing internal sequence numbers, so insertions and deletion of a cursor task do not shift existing pages. Status filtering happens before page slicing. A status change can move a task between filters, so refresh the first page after mutations.

```json
{
  "tasks": [{ "id": "uuid", "name": "Review submission", "status": "Pending", "description": "Short plain text preview", "hasDescription": true }],
  "nextCursor": "42",
  "hasMore": true,
  "total": 1000,
  "counts": { "All": 1000, "Pending": 700, "Completed": 300 }
}
```

`q` searches the full title, plain description, and sanitized rich visible text across all stored tasks, including text beyond the preview. Search ignores case, normalizes Unicode with NFKC, and collapses whitespace. Empty search text matches all tasks. Search runs before status filtering and pagination. `total` counts all search matches with the selected status, independently of the cursor. `counts` reports search matches across all statuses. Keep `q` and `status` unchanged while following a cursor; start from the first page when either changes. The final page returns `hasMore: false` and `nextCursor: null`. Summaries include only the ID, title (`name`), status, a plain-text preview capped at 220 characters, and `hasDescription`; rich HTML is omitted. If plain text is empty, the preview is derived from sanitized rich HTML. Request `GET /api/tasks/:id` for the complete descriptions when opening a task. Both route prefixes support list pagination and detail reads.

Task shape for detail and mutation responses:

```json
{
  "id": "server-generated-uuid",
  "name": "Review submission",
  "description": "Check all required features",
  "descriptionHtml": "<p>Check all <strong>required</strong> features</p>",
  "status": "Pending",
  "priority": "Medium",
  "dueDate": null
}
```

The `name` field is the task title and must contain 1–200 characters after trimming surrounding whitespace. The optional `description` must be a string of at most 32,767 characters after trimming; omitted or whitespace-only descriptions become an empty string. POST accepts only `name`, optional `description`, optional `descriptionHtml`, optional `status`, `priority`, `dueDate`, and optional boolean `allowDuplicate`; omitted status defaults to `Pending`. PUT accepts only `status` and preserves the title and both description fields. Clients cannot supply their own IDs. PATCH edits titles, descriptions, status, priority, and due dates; PUT remains status-only for compatibility. The paginated API supports filtering by status.

`priority` accepts `Low`, `Medium`, or `High` and defaults to `Medium`. Optional `dueDate` defaults to `null`; provide a real calendar date in strict `YYYY-MM-DD` format (years 0001–9999). Past dates are allowed. Set `dueDate` to `null` or an empty string to clear it. Both fields appear in task details and paginated summaries.

PATCH accepts a nonempty object containing any of `name`, `description`, `descriptionHtml`, `status`, `priority`, `dueDate`, and `allowDuplicate`. Missing fields preserve their existing values. Validation and duplicate checks complete before changes are committed; failures leave the task unchanged. ID and cursor position remain stable, and edits immediately refresh search and list previews. Rich markup is sanitized with the same rules used during creation. Duplicate detection excludes the edited task; keeping an unchanged normalized title is allowed for previously confirmed duplicates. A conflicting rename returns `409` and can be retried with `allowDuplicate: true` after confirmation.

By default, duplicate titles are rejected across the complete collection, including tasks outside the current page or status filter. Matching normalizes Unicode with NFKC, trims and collapses whitespace, and ignores case. A conflict returns `409` with `{"error":"A task with this title already exists.","code":"DUPLICATE_TITLE"}`. After explicit user confirmation, retry the original POST with `allowDuplicate: true` to create a separate task. This boolean defaults to false and is never stored on the task.

Rich text is optional and independent of the plain `description` field. Send plain text in `description` for accessible previews and rich markup in `descriptionHtml` for formatted display. The raw `descriptionHtml` string is limited to 262,144 characters and defaults to an empty string. The server sanitizes it before storage: only paragraphs, line breaks, bold, italic, underline, strikethrough, and ordered/unordered lists are retained (`p`, `br`, `strong`, `em`, `u`, `s`, `ul`, `ol`, `li`). Browser editor tags `b`, `i`, `strike`, and `div` normalize to those allowed tags. No HTML attributes, links, images, event handlers, or styles are allowed; script and style contents are removed. Plain `description` and the decoded visible text of sanitized rich HTML are each limited to 32,767 characters. Markup and HTML entity encoding do not count as visible text. Validation messages do not display numeric description limits.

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

Errors return JSON such as `{"error":"Task not found."}`. Invalid input or malformed JSON returns `400`; nonexistent tasks or routes return `404`; bodies over 2 MB return `413`; unsupported content types return `415`; excessive requests return `429`.

## Tests

```sh
npm test
npm audit
```

The Node.js test runner and Supertest cover the task lifecycle, both route prefixes, title and description validation boundaries, description preservation, rich HTML formatting and XSS sanitization, invalid updates, missing tasks, malformed requests, request size limits, literal HTML-like names, security headers, cache controls, rate limiting, independent stores, and cursor pagination over more than 1,000 tasks including filtering, compact summaries, insertion/deletion stability, and detail reads. Tests use temporary local HTTP listeners, so the environment must permit loopback networking. CI runs installation, tests, and dependency auditing on Node.js 22.

## Security and scope

The server binds to the local loopback interface by default. It includes Helmet security headers and a content security policy, strict request validation, JSON body limits, safe error responses, and a limit of 300 API requests per minute per IP. API task responses disable caching. CORS access is not enabled; the frontend uses the development proxy or the same Express origin. CSP's HTTPS upgrade directive is disabled to support local HTTP.

This is a local practical-test app with one shared in-memory task collection. It has no authentication, user isolation, durable storage, or HTTPS setup. Keep it local. Public deployment would require those controls and deployment-specific security configuration; no software can guarantee zero bugs or complete security.

## Project structure

```text
src/
  app.js                         Express app factory and security middleware
  server.js                      Startup and graceful shutdown
  routes/taskRoutes.js           API route registration and content-type checks
  controllers/taskController.js  HTTP request and response handling
  services/taskService.js        In-memory store, pagination, and task operations
  validators/taskValidation.js   Input validation and rich text sanitization
  middleware/errorHandler.js     Safe centralized error responses
tests/api.test.js                Integration and security regression tests
.github/workflows/ci.yml         Node.js CI checks
```

## Vercel demo deployment

This repository includes `api/index.js`, which exports the Express app as a Vercel Node.js function without starting a listening server. `vercel.json` rewrites requests to that handler, preserving the `/tasks` and `/api/tasks` API paths. Deploy this backend repository as its own project; the frontend can proxy `/api` requests to the deployed backend URL to keep browser requests on one origin. No deployment credentials are stored in this repository.

This hosted version remains an ephemeral practical-test demo. In-memory tasks and rate-limit counters belong to individual function instances. Cold starts, redeployments, and scaling can reset or split that state; task data is not guaranteed to persist or be shared across instances. Durable multiuser production use requires shared storage, authentication, and deployment-specific controls. The no-database requirement remains unchanged.
