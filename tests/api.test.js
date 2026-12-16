import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../src/app.js';

const endpoint = '/api/tasks';

test('tasks support the complete add, read, toggle, and delete lifecycle', async () => {
  const api = request(createApp());
  const initial = await api.get(endpoint).expect(200);
  assert.deepEqual(initial.body, []);

  const created = await api.post(endpoint).send({ name: '  Submit practical test  ' }).expect(201);
  const task = created.body;
  assert.equal(task.name, 'Submit practical test');
  assert.equal(task.status, 'Pending');
  assert.equal(task.description, '');
  assert.equal(task.descriptionHtml, '');
  assert.equal(typeof task.id, 'string');
  assert.ok(task.id.length > 0);

  const second = await api.post(endpoint).send({ name: 'Check application', status: 'Completed' }).expect(201);
  assert.notEqual(task.id, second.body.id);
  assert.equal(second.body.status, 'Completed');
  assert.deepEqual((await api.get(endpoint).expect(200)).body, [task, second.body]);

  const completed = await api.put(`${endpoint}/${task.id}`).send({ status: 'Completed' }).expect(200);
  assert.deepEqual(completed.body, { ...task, status: 'Completed' });
  const pending = await api.put(`${endpoint}/${task.id}`).send({ status: 'Pending' }).expect(200);
  assert.deepEqual(pending.body, task);

  await api.delete(`${endpoint}/${task.id}`).expect(204);
  assert.deepEqual((await api.get(endpoint).expect(200)).body, [second.body]);
  await api.delete(`${endpoint}/${task.id}`).expect(404);
});

test('the specified /tasks routes expose the same in-memory collection', async () => {
  const api = request(createApp());
  const created = await api.post('/tasks').send({ name: 'Shared route' }).expect(201);
  assert.deepEqual((await api.get(endpoint).expect(200)).body, [created.body]);
  await api.put(`/tasks/${created.body.id}`).send({ status: 'Completed' }).expect(200);
  await api.delete(`/tasks/${created.body.id}`).expect(204);
  assert.deepEqual((await api.get('/tasks').expect(200)).body, []);
});

for (const [label, payload] of [
  ['missing name', {}],
  ['empty name', { name: '' }],
  ['whitespace name', { name: ' \t\n ' }],
  ['numeric name', { name: 42 }],
  ['null name', { name: null }],
  ['array name', { name: ['task'] }],
  ['object name', { name: { value: 'task' } }],
  ['name longer than 200 characters', { name: 'a'.repeat(201) }],
  ['invalid status', { name: 'Task', status: 'In progress' }],
  ['incorrectly cased status', { name: 'Task', status: 'pending' }],
  ['null status', { name: 'Task', status: null }],
  ['unknown fields', { name: 'Task', admin: true }],
  ['client-supplied id', { name: 'Task', id: 'controlled' }],
]) {
  test(`adding rejects ${label} without changing stored tasks`, async () => {
    const api = request(createApp());
    await api.post(endpoint).send(payload).expect(400);
    assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
  });
}

test('a task name may contain exactly 200 characters', async () => {
  const api = request(createApp());
  const response = await api.post(endpoint).send({ name: 'a'.repeat(200) }).expect(201);
  assert.equal(response.body.name.length, 200);
});

for (const payload of [{}, { status: 'Unknown' }, { status: null }, { status: 'Completed', name: 'Replaced' }]) {
  test(`invalid status update preserves the original task: ${JSON.stringify(payload)}`, async () => {
    const api = request(createApp());
    const created = await api.post(endpoint).send({ name: 'Original' }).expect(201);
    await api.put(`${endpoint}/${created.body.id}`).send(payload).expect(400);
    assert.deepEqual((await api.get(endpoint).expect(200)).body, [created.body]);
  });
}

test('updates and deletes of nonexistent or malformed ids return 404', async () => {
  const api = request(createApp());
  for (const id of ['not-an-id', '00000000-0000-4000-8000-000000000000']) {
    await api.put(`${endpoint}/${id}`).send({ status: 'Completed' }).expect(404);
    await api.delete(`${endpoint}/${id}`).expect(404);
  }
});

test('malformed JSON returns a safe error and the server remains usable', async () => {
  const api = request(createApp());
  const response = await api.post(endpoint).set('Content-Type', 'application/json').send('{"name":').expect(400);
  assert.equal(typeof response.body.error, 'string');
  assert.doesNotMatch(JSON.stringify(response.body), /SyntaxError|node_modules|at JSON\.parse/);
  await api.get(endpoint).expect(200);
});

test('oversized JSON bodies are rejected without creating a task', async () => {
  const api = request(createApp());
  await api.post(endpoint).send({ name: 'a'.repeat(3 * 1024 * 1024) }).expect(413);
  assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
});

test('HTML-like task names are treated as literal text', async () => {
  const api = request(createApp());
  const name = '<img src=x onerror=alert(1)>';
  const created = await api.post(endpoint).send({ name }).expect(201);
  assert.equal(created.body.name, name);
  const response = await api.get(endpoint).expect(200);
  assert.match(response.headers['content-type'], /application\/json/);
  assert.equal(response.body[0].name, name);
});

test('security headers are present and implementation details are hidden', async () => {
  const response = await request(createApp()).get(endpoint).expect(200);
  assert.equal(response.headers['x-content-type-options'], 'nosniff');
  assert.ok(response.headers['content-security-policy']);
  assert.equal(response.headers['x-powered-by'], undefined);
});

test('independent app instances have independent in-memory stores', async () => {
  const first = request(createApp());
  await first.post(endpoint).send({ name: 'Only in first app' }).expect(201);
  assert.deepEqual((await request(createApp()).get(endpoint).expect(200)).body, []);
});

test('unknown API endpoints return JSON 404 errors', async () => {
  const response = await request(createApp()).get('/api/unknown').expect(404);
  assert.match(response.headers['content-type'], /application\/json/);
  assert.equal(typeof response.body.error, 'string');
});

test('writes require JSON content type', async () => {
  const api = request(createApp());
  await api.post(endpoint).type('form').send({ name: 'Untrusted form submission' }).expect(415);
  assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
});

test('array request bodies cannot create tasks', async () => {
  const api = request(createApp());
  await api.post(endpoint).send([{ name: 'Invalid' }]).expect(400);
  assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
});

test('API responses disable caching of task data', async () => {
  const response = await request(createApp()).get(endpoint).expect(200);
  assert.equal(response.headers['cache-control'], 'no-store');
});

test('excessive requests receive a safe rate limit error', async () => {
  const api = request(createApp());
  for (let index = 0; index < 300; index += 1) {
    await api.get(endpoint).expect(200);
  }
  const response = await api.get(endpoint).expect(429);
  assert.equal(typeof response.body.error, 'string');
  assert.ok(response.headers['retry-after']);
});

test('JSON primitives and null cannot create tasks', async () => {
  const api = request(createApp());
  for (const body of ['null', 'true', '42', '"task"']) {
    await api.post(endpoint).set('Content-Type', 'application/json').send(body).expect(400);
  }
  assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
});

test('unsupported JSON charset returns a safe 415 response', async () => {
  const response = await request(createApp()).post(endpoint)
    .set('Content-Type', 'application/json; charset=iso-8859-1')
    .send('{"name":"Task"}').expect(415);
  assert.equal(typeof response.body.error, 'string');
  assert.doesNotMatch(JSON.stringify(response.body), /node_modules|UnsupportedMediaTypeError/);
});

test('invalid URL encoding returns 400 instead of an internal server error', async () => {
  const api = request(createApp());
  for (const id of ['%ZZ', '%E0%A4%A']) {
    const response = await api.put(`${endpoint}/${id}`).send({ status: 'Completed' }).expect(400);
    assert.equal(typeof response.body.error, 'string');
    assert.doesNotMatch(JSON.stringify(response.body), /URIError|node_modules|decodeURIComponent/);
    await api.delete(`${endpoint}/${id}`).expect(400);
  }
});


test('descriptions are trimmed, returned by both routes, and preserved during status changes', async () => {
  const api = request(createApp());
  const description = 'First line\nSecond line <script>alert(1)</script>';
  const created = await api.post('/tasks').send({
    name: 'Task title', description: `  ${description}  `,
  }).expect(201);
  assert.equal(created.body.description, description);
  assert.equal(created.body.name, 'Task title');
  assert.deepEqual((await api.get(endpoint).expect(200)).body, [created.body]);
  const updated = await api.put(`${endpoint}/${created.body.id}`)
    .send({ status: 'Completed' }).expect(200);
  assert.deepEqual(updated.body, { ...created.body, status: 'Completed' });
  assert.deepEqual((await api.get('/tasks').expect(200)).body, [updated.body]);
});

for (const [label, description] of [
  ['null', null], ['number', 42], ['boolean', true],
  ['array', ['text']], ['object', { text: 'Invalid' }],
  ['over 32767 characters', 'a'.repeat(32768)],
]) {
  test(`invalid description (${label}) does not create a task`, async () => {
    const api = request(createApp());
    await api.post(endpoint).send({ name: 'Task', description }).expect(400);
    assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
  });
}

test('description accepts 32767 characters after trimming and defaults to empty text', async () => {
  const api = request(createApp());
  const boundary = 'a'.repeat(32767);
  const full = await api.post(endpoint).send({ name: 'Full', description: ` ${boundary} ` }).expect(201);
  assert.equal(full.body.description, boundary);
  for (const description of ['', ' \t\n ']) {
    const empty = await api.post(endpoint).send({ name: 'Empty', description, allowDuplicate: true }).expect(201);
    assert.equal(empty.body.description, '');
  }
  const omitted = await api.post(endpoint).send({ name: 'Omitted' }).expect(201);
  assert.equal(omitted.body.description, '');
});

test('status updates cannot replace a task description', async () => {
  const api = request(createApp());
  const created = await api.post(endpoint).send({ name: 'Task', description: 'Keep this' }).expect(201);
  await api.put(`${endpoint}/${created.body.id}`)
    .send({ status: 'Completed', description: 'Replace this' }).expect(400);
  assert.deepEqual((await api.get(endpoint).expect(200)).body, [created.body]);
});


test('rich descriptions retain allowed formatting and normalize browser editor tags', async () => {
  const api = request(createApp());
  const html = '<div>Read <b>carefully</b> <i>today</i><br><u>underlined</u><strike>old</strike></div><ul><li>One</li></ul><ol><li>Two</li></ol>';
  const expected = '<p>Read <strong>carefully</strong> <em>today</em><br /><u>underlined</u><s>old</s></p><ul><li>One</li></ul><ol><li>Two</li></ol>';
  const created = await api.post(endpoint).send({ name: 'Rich task', description: 'Read carefully today', descriptionHtml: html }).expect(201);
  assert.equal(created.body.descriptionHtml, expected);
  assert.equal(created.body.description, 'Read carefully today');
  assert.deepEqual((await api.get('/tasks').expect(200)).body, [created.body]);
  const updated = await api.put(`${endpoint}/${created.body.id}`).send({ status: 'Completed' }).expect(200);
  assert.deepEqual(updated.body, { ...created.body, status: 'Completed' });
});

test('rich descriptions remove scripts, styles, event attributes, links, and embedded resources', async () => {
  const api = request(createApp());
  const html = '<script>alert(1)</script><style>body{display:none}</style><p onclick="alert(2)" style="color:red">Safe <strong onmouseover="evil()">bold</strong><a href="javascript:alert(3)">link text</a><img src="x" onerror="alert(4)"><iframe src="https://example.com"></iframe></p>';
  const created = await api.post(endpoint).send({ name: 'Untrusted', descriptionHtml: html }).expect(201);
  assert.equal(created.body.descriptionHtml, '<p>Safe <strong>bold</strong>link text</p>');
  assert.doesNotMatch(created.body.descriptionHtml, /script|style|onclick|onmouseover|onerror|javascript:|iframe|img|href=/i);
});

for (const [label, descriptionHtml] of [
  ['null', null], ['number', 42], ['boolean', true],
  ['array', ['text']], ['object', { html: '<p>Invalid</p>' }],
  ['over raw HTML limit', 'a'.repeat(262145)],
]) {
  test(`invalid rich description (${label}) does not create a task`, async () => {
    const api = request(createApp());
    await api.post(endpoint).send({ name: 'Task', descriptionHtml }).expect(400);
    assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
  });
}

test('rich description accepts the raw length boundary and sanitizes malformed markup', async () => {
  const api = request(createApp());
  const visibleText = 'a'.repeat(32767);
  const markup = `<p>${visibleText}</p>`;
  const boundary = markup.padEnd(262144, ' ');
  const created = await api.post(endpoint).send({ name: 'Boundary', descriptionHtml: boundary }).expect(201);
  assert.equal(created.body.descriptionHtml, markup);
  const malformed = await api.post(endpoint).send({ name: 'Malformed', descriptionHtml: '<p><strong>safe<script>bad()</script>' }).expect(201);
  assert.equal(malformed.body.descriptionHtml, '<p><strong>safe</strong></p>');
});

test('status updates cannot replace stored rich descriptions', async () => {
  const api = request(createApp());
  const created = await api.post(endpoint).send({ name: 'Task', descriptionHtml: '<p>Keep <strong>this</strong></p>' }).expect(201);
  await api.put(`${endpoint}/${created.body.id}`).send({ status: 'Completed', descriptionHtml: '<p>Replacement</p>' }).expect(400);
  assert.deepEqual((await api.get(endpoint).expect(200)).body, [created.body]);
});


test('rich text cannot bypass the visible description limit using a shorter plain description', async () => {
  const api = request(createApp());
  const response = await api.post(endpoint).send({
    name: 'Too much text', description: 'Short', descriptionHtml: `<p>${'a'.repeat(32768)}</p>`,
  }).expect(400);
  assert.equal(response.body.error, 'Description is too long. Please shorten it.');
  assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
});

test('rich description length counts decoded entities rather than markup bytes', async () => {
  const api = request(createApp());
  const accepted = await api.post(endpoint).send({
    name: 'Entities', descriptionHtml: `<p>${'&amp;'.repeat(32767)}</p>`,
  }).expect(201);
  assert.equal(accepted.body.descriptionHtml, `<p>${'&amp;'.repeat(32767)}</p>`);
  const rejected = await api.post(endpoint).send({
    name: 'Too many entities', descriptionHtml: `<p>${'&amp;'.repeat(32768)}</p>`,
  }).expect(400);
  assert.equal(rejected.body.error, 'Description is too long. Please shorten it.');
});

test('description length errors contain no numeric limits', async () => {
  const api = request(createApp());
  for (const payload of [
    { description: 'a'.repeat(32768) },
    { descriptionHtml: 'a'.repeat(262145) },
  ]) {
    const response = await api.post(endpoint).send({ name: 'Long', ...payload }).expect(400);
    assert.equal(response.body.error, 'Description is too long. Please shorten it.');
    assert.doesNotMatch(response.body.error, /\d/);
  }
});


test('cursor pagination visits over 1000 tasks in pages of 15 with no duplicates', async () => {
  const api = request(createApp({ rateLimitEnabled: false }));
  const created = [];
  for (let index = 0; index < 1003; index += 1) {
    const task = await api.post(endpoint).send({
      name: `Task ${index}`, status: index % 2 ? 'Completed' : 'Pending',
    }).expect(201);
    created.push(task.body);
  }
  const seen = [];
  let cursor;
  do {
    const query = { limit: '15', ...(cursor ? { cursor } : {}) };
    const response = await api.get(endpoint).query(query).expect(200);
    assert.equal(response.body.total, 1003);
    assert.deepEqual(response.body.counts, { All: 1003, Pending: 502, Completed: 501 });
    assert.equal(response.body.tasks.length, response.body.hasMore ? 15 : 13);
    seen.push(...response.body.tasks.map((task) => task.id));
    cursor = response.body.nextCursor;
    assert.equal(response.body.hasMore, cursor !== null);
  } while (cursor);
  assert.equal(new Set(seen).size, 1003);
  assert.deepEqual(seen, created.reverse().map((task) => task.id));
});

test('cursor pages remain stable when a newer task is inserted and cursor task is deleted', async () => {
  const api = request(createApp({ rateLimitEnabled: false }));
  const created = [];
  for (let index = 0; index < 35; index += 1) {
    created.push((await api.post(endpoint).send({ name: `Task ${index}` }).expect(201)).body);
  }
  const first = (await api.get(endpoint).query({ limit: 15 }).expect(200)).body;
  await api.post(endpoint).send({ name: 'Newer insertion' }).expect(201);
  await api.delete(`${endpoint}/${first.tasks.at(-1).id}`).expect(204);
  const second = (await api.get(endpoint).query({ limit: 15, cursor: first.nextCursor }).expect(200)).body;
  assert.deepEqual(second.tasks.map((task) => task.id), created.slice(5, 20).reverse().map((task) => task.id));
  assert.equal(second.total, 35);
  assert.equal(second.hasMore, true);
  const third = (await api.get(endpoint).query({ limit: 15, cursor: second.nextCursor }).expect(200)).body;
  assert.deepEqual(third.tasks.map((task) => task.id), created.slice(0, 5).reverse().map((task) => task.id));
  assert.equal(third.nextCursor, null);
});

test('pagination filters before slicing, returns counts, and defaults to 15 rows', async () => {
  const api = request(createApp({ rateLimitEnabled: false }));
  for (let index = 0; index < 40; index += 1) {
    await api.post(endpoint).send({ name: `Task ${index}`, status: index % 2 ? 'Pending' : 'Completed' }).expect(201);
  }
  const first = (await api.get('/tasks').query({ status: 'Completed' }).expect(200)).body;
  assert.equal(first.tasks.length, 15);
  assert.ok(first.tasks.every((task) => task.status === 'Completed'));
  assert.equal(first.total, 20);
  assert.deepEqual(first.counts, { All: 40, Pending: 20, Completed: 20 });
  const second = (await api.get('/tasks').query({ status: 'Completed', cursor: first.nextCursor }).expect(200)).body;
  assert.equal(second.tasks.length, 5);
  assert.equal(second.hasMore, false);
  assert.equal(second.nextCursor, null);
  assert.ok(second.tasks.every((task) => task.status === 'Completed'));
  assert.equal((await api.get(endpoint).expect(200)).body.length, 40);
});

for (const query of [
  'limit=0', 'limit=51', 'limit=-1', 'limit=1.5', 'limit=abc', 'limit=',
  'limit=1&limit=2', 'limit[]=15', 'limit=9007199254740992',
  'cursor=0', 'cursor=-1', 'cursor=1.5', 'cursor=', 'cursor=1&cursor=2',
  'cursor=9007199254740992', 'cursor=Infinity', 'cursor[]=1',
  'status=unknown', 'status=', 'status=All&status=Pending', 'status[]=All',
  'unknown=1',
]) {
  test(`pagination rejects invalid query ${query}`, async () => {
    const response = await request(createApp()).get(`${endpoint}?${query}`).expect(400);
    assert.equal(typeof response.body.error, 'string');
  });
}

test('paginated summaries exclude rich markup and bound text while details retain full description', async () => {
  const api = request(createApp());
  const plain = 'a'.repeat(1000);
  const created = (await api.post(endpoint).send({ name: 'Full', description: plain, descriptionHtml: `<p>${plain}</p>` }).expect(201)).body;
  const fallback = (await api.post(endpoint).send({ name: 'HTML only', descriptionHtml: '<p>Read &amp; <strong>review</strong></p>' }).expect(201)).body;
  const empty = (await api.post(endpoint).send({ name: 'Empty' }).expect(201)).body;
  const page = (await api.get(endpoint).query({ limit: 50 }).expect(200)).body;
  assert.deepEqual(page.tasks.map((task) => task.id), [empty.id, fallback.id, created.id]);
  assert.equal(page.tasks[0].hasDescription, false);
  assert.equal(page.tasks[1].description, 'Read & review');
  assert.equal(page.tasks[1].hasDescription, true);
  assert.equal(page.tasks[2].description, plain.slice(0, 220));
  for (const summary of page.tasks) assert.equal(Object.hasOwn(summary, 'descriptionHtml'), false);
  assert.deepEqual((await api.get(`${endpoint}/${created.id}`).expect(200)).body, created);
  assert.deepEqual((await api.get(`/tasks/${fallback.id}`).expect(200)).body, fallback);
  await api.get(`${endpoint}/not-found`).expect(404);
  await api.delete(`${endpoint}/${created.id}`).expect(204);
  await api.get(`${endpoint}/${created.id}`).expect(404);
});

test('empty and exhausted pages have consistent pagination metadata', async () => {
  const api = request(createApp());
  assert.deepEqual((await api.get(endpoint).query({ limit: 15 }).expect(200)).body, {
    tasks: [], nextCursor: null, hasMore: false, total: 0,
    counts: { All: 0, Pending: 0, Completed: 0 },
  });
  const task = (await api.post(endpoint).send({ name: 'Completed', status: 'Completed' }).expect(201)).body;
  const emptyFilter = (await api.get(endpoint).query({ status: 'Pending' }).expect(200)).body;
  assert.equal(emptyFilter.total, 0);
  assert.deepEqual(emptyFilter.tasks, []);
  assert.deepEqual(emptyFilter.counts, { All: 1, Pending: 0, Completed: 1 });
  const exhausted = (await api.get(endpoint).query({ cursor: 1 }).expect(200)).body;
  assert.deepEqual(exhausted.tasks, []);
  assert.equal(exhausted.total, 1);
  assert.equal(exhausted.hasMore, false);
  assert.equal(exhausted.nextCursor, null);
  await api.put(`${endpoint}/${task.id}`).send({ status: 'Pending' }).expect(200);
  assert.deepEqual((await api.get(endpoint).query({ limit: 15 }).expect(200)).body.counts, { All: 1, Pending: 1, Completed: 0 });
});


for (const title of ['  REVIEW   Submission ', 'review\tsubmission', 'ＲＥＶＩＥＷ Submission']) {
  test(`duplicate titles are normalized and rejected: ${JSON.stringify(title)}`, async () => {
    const api = request(createApp());
    const original = (await api.post(endpoint).send({ name: 'Review Submission' }).expect(201)).body;
    const response = await api.post(endpoint).send({ name: title }).expect(409);
    assert.deepEqual(response.body, { error: 'A task with this title already exists.', code: 'DUPLICATE_TITLE' });
    assert.deepEqual((await api.get(endpoint).expect(200)).body, [original]);
  });
}

test('duplicate detection searches tasks beyond the first page and all status filters', async () => {
  const api = request(createApp({ rateLimitEnabled: false }));
  const original = (await api.post(endpoint).send({ name: 'Older task', status: 'Completed' }).expect(201)).body;
  for (let index = 0; index < 20; index += 1) {
    await api.post(endpoint).send({ name: `New task ${index}` }).expect(201);
  }
  const firstPage = (await api.get(endpoint).query({ status: 'Pending' }).expect(200)).body;
  assert.ok(!firstPage.tasks.some((task) => task.id === original.id));
  await api.post(endpoint).send({ name: 'OLDER TASK', status: 'Pending' }).expect(409);
  assert.equal((await api.get(endpoint).expect(200)).body.length, 21);
});

test('explicit duplicate confirmation creates a separate task without storing the confirmation flag', async () => {
  const api = request(createApp());
  const first = (await api.post(endpoint).send({ name: 'Confirmed' }).expect(201)).body;
  await api.post(endpoint).send({ name: 'confirmed', allowDuplicate: false }).expect(409);
  const second = (await api.post(endpoint).send({ name: 'confirmed', allowDuplicate: true }).expect(201)).body;
  assert.notEqual(second.id, first.id);
  assert.equal(Object.hasOwn(second, 'allowDuplicate'), false);
  assert.deepEqual((await api.get(endpoint).expect(200)).body, [first, second]);
  await api.delete(`${endpoint}/${first.id}`).expect(204);
  await api.post(endpoint).send({ name: 'Confirmed' }).expect(409);
  await api.delete(`${endpoint}/${second.id}`).expect(204);
  await api.post(endpoint).send({ name: 'Confirmed' }).expect(201);
});

for (const allowDuplicate of [null, 0, 1, 'true', 'false', [], {}]) {
  test(`duplicate confirmation must be an actual boolean: ${JSON.stringify(allowDuplicate)}`, async () => {
    const api = request(createApp());
    await api.post(endpoint).send({ name: 'Task', allowDuplicate }).expect(400);
    assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
  });
}


test('search spans the complete collection before pagination, with query-specific status counts', async () => {
  const api = request(createApp({ rateLimitEnabled: false }));
  for (let index = 0; index < 35; index += 1) {
    await api.post(endpoint).send({
      name: `Searchable ${index}`, description: index < 20 ? 'Needle match' : 'Other text',
      status: index % 2 ? 'Completed' : 'Pending',
    }).expect(201);
  }
  const first = (await api.get(endpoint).query({ q: '  NEEDLE  ', limit: 15 }).expect(200)).body;
  assert.equal(first.tasks.length, 15);
  assert.equal(first.total, 20);
  assert.deepEqual(first.counts, { All: 20, Pending: 10, Completed: 10 });
  assert.equal(first.tasks[0].name, 'Searchable 19');
  const second = (await api.get(endpoint).query({ q: 'needle', cursor: first.nextCursor }).expect(200)).body;
  assert.equal(second.tasks.length, 5);
  assert.equal(second.hasMore, false);
  assert.equal(new Set([...first.tasks, ...second.tasks].map((task) => task.id)).size, 20);
  const completed = (await api.get(endpoint).query({ q: 'needle', status: 'Completed' }).expect(200)).body;
  assert.equal(completed.total, 10);
  assert.equal(completed.tasks.length, 10);
  assert.ok(completed.tasks.every((task) => task.status === 'Completed'));
  assert.deepEqual(completed.counts, first.counts);
});

test('search reads full descriptions and rich-only visible text beyond previews with Unicode normalization', async () => {
  const api = request(createApp());
  const plain = (await api.post(endpoint).send({ name: 'Plain task', description: `${'x'.repeat(500)} hiddenplain` }).expect(201)).body;
  const rich = (await api.post(endpoint).send({ name: 'Rich task', descriptionHtml: `<p>${'y'.repeat(500)} ｈｉｄｄｅｎｒｉｃｈ &amp; visible</p>` }).expect(201)).body;
  assert.equal((await api.get(endpoint).query({ q: 'HIDDENPLAIN' }).expect(200)).body.tasks[0].id, plain.id);
  const found = (await api.get(endpoint).query({ q: 'hiddenrich & visible' }).expect(200)).body;
  assert.equal(found.tasks[0].id, rich.id);
  assert.equal(found.tasks[0].description.includes('hiddenrich'), false);
  assert.equal(Object.hasOwn(found.tasks[0], 'descriptionHtml'), false);
  assert.equal((await api.get(endpoint).query({ q: 'RICH TASK' }).expect(200)).body.total, 1);
  assert.equal((await api.get(endpoint).query({ q: '  ' }).expect(200)).body.total, 2);
  assert.equal((await api.get(endpoint).query({ q: 'missing query' }).expect(200)).body.total, 0);
  await api.post(endpoint).send({ name: 'Plain task' }).expect(409);
});

for (const query of ['q=a&q=b', 'q[]=a', `q=${'a'.repeat(201)}`]) {
  test(`search rejects invalid query ${query.slice(0, 40)}`, async () => {
    await request(createApp()).get(`${endpoint}?${query}`).expect(400);
  });
}

test('search accepts the maximum length and drops deleted tasks from matches', async () => {
  const api = request(createApp());
  const term = 'a'.repeat(200);
  const created = (await api.post(endpoint).send({ name: term }).expect(201)).body;
  assert.equal((await api.get(endpoint).query({ q: term }).expect(200)).body.total, 1);
  await api.delete(`${endpoint}/${created.id}`).expect(204);
  const empty = (await api.get(endpoint).query({ q: term }).expect(200)).body;
  assert.equal(empty.total, 0);
  assert.deepEqual(empty.counts, { All: 0, Pending: 0, Completed: 0 });
});


test('tasks default to Medium priority and no due date, with metadata in summaries', async () => {
  const api = request(createApp());
  const task = (await api.post(endpoint).send({ name: 'Defaults' }).expect(201)).body;
  assert.equal(task.priority, 'Medium');
  assert.equal(task.dueDate, null);
  const summary = (await api.get(endpoint).query({ limit: 15 }).expect(200)).body.tasks[0];
  assert.equal(summary.priority, 'Medium');
  assert.equal(summary.dueDate, null);
});

test('partial edits preserve ID, order, other fields and refresh descriptions and search metadata', async () => {
  const api = request(createApp());
  const first = (await api.post(endpoint).send({ name: 'Original', description: 'Old search text' }).expect(201)).body;
  const second = (await api.post(endpoint).send({ name: 'Newest' }).expect(201)).body;
  const edited = (await api.patch(`${endpoint}/${first.id}`).send({
    name: 'Updated', description: 'New searchable description',
    descriptionHtml: '<p onclick="evil()">New <strong>searchable</strong><script>evil()</script></p>',
    priority: 'High', dueDate: '2028-02-29', status: 'Completed',
  }).expect(200)).body;
  assert.equal(edited.id, first.id);
  assert.equal(edited.descriptionHtml, '<p>New <strong>searchable</strong></p>');
  assert.equal(edited.priority, 'High');
  assert.equal(edited.dueDate, '2028-02-29');
  const page = (await api.get(endpoint).query({ limit: 15 }).expect(200)).body;
  assert.deepEqual(page.tasks.map((task) => task.id), [second.id, first.id]);
  assert.equal(page.tasks[1].description, 'New searchable description');
  assert.equal(page.tasks[1].priority, 'High');
  assert.equal(page.tasks[1].dueDate, '2028-02-29');
  assert.equal((await api.get(endpoint).query({ q: 'Old search' }).expect(200)).body.total, 0);
  assert.equal((await api.get(endpoint).query({ q: 'Updated', status: 'Completed' }).expect(200)).body.total, 1);
  const partial = (await api.patch(`/tasks/${first.id}`).send({ dueDate: '' }).expect(200)).body;
  assert.deepEqual(partial, { ...edited, dueDate: null });
  await api.put(`${endpoint}/${first.id}`).send({ status: 'Pending' }).expect(200);
  const full = (await api.get(`${endpoint}/${first.id}`).expect(200)).body;
  assert.equal(full.priority, 'High');
  assert.equal(full.name, 'Updated');
});

for (const payload of [
  {}, [], null, { id: 'changed' }, { unknown: true }, { name: '' },
  { priority: 'Urgent' }, { priority: null }, { priority: 1 },
  { dueDate: '2027-02-29' }, { dueDate: '2024-02-30' }, { dueDate: '2024-04-31' },
  { dueDate: '0000-01-01' }, { dueDate: '10000-01-01' }, { dueDate: '2024-1-01' },
  { dueDate: '2024-01-01T00:00:00Z' }, { dueDate: 42 },
  { description: 'a'.repeat(32768) }, { allowDuplicate: 'true' },
]) {
  test(`invalid edit is atomic: ${JSON.stringify(payload).slice(0, 65)}`, async () => {
    const api = request(createApp());
    const task = (await api.post(endpoint).send({ name: 'Unchanged', description: 'Preserve', priority: 'Low' }).expect(201)).body;
    await api.patch(`${endpoint}/${task.id}`).set('Content-Type', 'application/json').send(JSON.stringify(payload)).expect(400);
    assert.deepEqual((await api.get(`${endpoint}/${task.id}`).expect(200)).body, task);
  });
}

test('due dates accept valid historical and leap dates, and can be cleared', async () => {
  const api = request(createApp());
  const task = (await api.post(endpoint).send({ name: 'Calendar', priority: 'Low', dueDate: '0001-01-01' }).expect(201)).body;
  for (const dueDate of ['2000-02-29', '2024-02-29', '9999-12-31', null, '']) {
    const updated = await api.patch(`${endpoint}/${task.id}`).send({ dueDate }).expect(200);
    assert.equal(updated.body.dueDate, dueDate || null);
  }
  await api.post(endpoint).send({ name: 'Bad create date', dueDate: '1900-02-29' }).expect(400);
  await api.post(endpoint).send({ name: 'Bad create priority', priority: 'high' }).expect(400);
});

test('renaming detects duplicates but unchanged confirmed duplicate titles can still be edited', async () => {
  const api = request(createApp());
  const first = (await api.post(endpoint).send({ name: 'Existing' }).expect(201)).body;
  const second = (await api.post(endpoint).send({ name: 'Other' }).expect(201)).body;
  const conflict = await api.patch(`${endpoint}/${second.id}`).send({ name: ' ＥＸＩＳＴＩＮＧ ', priority: 'High' }).expect(409);
  assert.equal(conflict.body.code, 'DUPLICATE_TITLE');
  assert.deepEqual((await api.get(`${endpoint}/${second.id}`).expect(200)).body, second);
  const renamed = (await api.patch(`${endpoint}/${second.id}`).send({ name: 'EXISTING', allowDuplicate: true }).expect(200)).body;
  assert.equal(Object.hasOwn(renamed, 'allowDuplicate'), false);
  await api.patch(`${endpoint}/${second.id}`).send({ name: '  existing ', priority: 'High' }).expect(200);
  await api.patch(`${endpoint}/${first.id}`).send({ description: 'Still editable' }).expect(200);
});

test('patch requires JSON and returns 404 for a missing task', async () => {
  const api = request(createApp());
  await api.patch(`${endpoint}/missing`).send({ name: 'Unknown' }).expect(404);
  await api.patch(`${endpoint}/missing`).type('form').send({ name: 'Invalid' }).expect(415);
});
