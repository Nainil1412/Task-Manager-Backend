import assert from 'node:assert/strict';
import { test } from 'node:test';
import request from 'supertest';
import { createApp } from '../app.js';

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
  await api.post(endpoint).send({ name: 'a'.repeat(20 * 1024) }).expect(413);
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
  ['over 2000 characters', 'a'.repeat(2001)],
]) {
  test(`invalid description (${label}) does not create a task`, async () => {
    const api = request(createApp());
    await api.post(endpoint).send({ name: 'Task', description }).expect(400);
    assert.deepEqual((await api.get(endpoint).expect(200)).body, []);
  });
}

test('description accepts 2000 characters after trimming and defaults to empty text', async () => {
  const api = request(createApp());
  const boundary = 'a'.repeat(2000);
  const full = await api.post(endpoint).send({ name: 'Full', description: ` ${boundary} ` }).expect(201);
  assert.equal(full.body.description, boundary);
  for (const description of ['', ' \t\n ']) {
    const empty = await api.post(endpoint).send({ name: 'Empty', description }).expect(201);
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
