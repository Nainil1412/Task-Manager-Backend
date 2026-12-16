import sanitizeHtml from 'sanitize-html';
import { decodeHTML } from 'entities';

const VALID_STATUSES = new Set(['Pending', 'Completed']);
const TASK_FIELDS = ['name', 'description', 'descriptionHtml', 'status', 'allowDuplicate', 'priority', 'dueDate'];

export function invalidInput(message) {
  return Object.assign(new Error(message), { status: 400 });
}

export function validateTask(body) {
  if (!isRecord(body) || Object.keys(body).some((key) => !TASK_FIELDS.includes(key))) {
    throw invalidInput('Provide only supported task fields.');
  }
  if (typeof body.name !== 'string' || !body.name.trim() || body.name.trim().length > 200) {
    throw invalidInput('Task name must contain 1 to 200 characters.');
  }
  const allowDuplicate = body.allowDuplicate === undefined ? false : body.allowDuplicate;
  if (typeof allowDuplicate !== 'boolean') {
    throw invalidInput('allowDuplicate must be a boolean.');
  }
  const description = body.description === undefined ? '' : body.description;
  if (typeof description !== 'string') {
    throw invalidInput('Description must be text.');
  }
  if (description.trim().length > 32767) {
    throw invalidInput('Description is too long. Please shorten it.');
  }
  const rawHtml = body.descriptionHtml === undefined ? '' : body.descriptionHtml;
  if (typeof rawHtml !== 'string') {
    throw invalidInput('Rich description must be text.');
  }
  if (rawHtml.length > 262144) {
    throw invalidInput('Description is too long. Please shorten it.');
  }
  // Rich text is untrusted input. Store only a minimal formatting allowlist;
  // links, embedded resources, event handlers, styles, and scripts cannot survive.
  const descriptionHtml = sanitizeHtml(rawHtml, {
    allowedTags: ['p', 'br', 'strong', 'em', 'u', 's', 'ul', 'ol', 'li'],
    allowedAttributes: {},
    disallowedTagsMode: 'discard',
    transformTags: { b: 'strong', i: 'em', strike: 's', div: 'p' },
    nonTextTags: ['script', 'style', 'textarea', 'option', 'noscript'],
  }).trim();
  const richText = decodeHTML(sanitizeHtml(descriptionHtml, {
    allowedTags: [], allowedAttributes: {},
  })).trim();
  if (richText.length > 32767) {
    throw invalidInput('Description is too long. Please shorten it.');
  }
  const status = body.status === undefined ? 'Pending' : body.status;
  if (!VALID_STATUSES.has(status)) {
    throw invalidInput('Status must be Pending or Completed.');
  }

  const priority = body.priority === undefined ? 'Medium' : body.priority;
  if (!['Low', 'Medium', 'High'].includes(priority)) {
    throw invalidInput('Priority must be Low, Medium, or High.');
  }
  const dueDate = body.dueDate === undefined || body.dueDate === '' ? null : body.dueDate;
  if (dueDate !== null && (typeof dueDate !== 'string' ||
      !/^(?!0000)\d{4}-\d{2}-\d{2}$/.test(dueDate) ||
      !Number.isFinite(Date.parse(`${dueDate}T00:00:00.000Z`)) ||
      new Date(`${dueDate}T00:00:00.000Z`).toISOString().slice(0, 10) !== dueDate)) {
    throw invalidInput('Due date must be a valid date in YYYY-MM-DD format.');
  }
  return { name: body.name.trim(), description: description.trim(), descriptionHtml, status, priority, dueDate, richText, allowDuplicate };
}

export function validatePatch(body, current) {
  if (!isRecord(body) || Object.keys(body).length === 0 ||
      Object.keys(body).some((key) => !TASK_FIELDS.includes(key))) {
    throw invalidInput('Provide at least one supported task field.');
  }
  const { id: _id, ...fields } = current;
  return validateTask({ ...fields, ...body });
}

export function validateStatus(body) {
  if (!isRecord(body) || Object.keys(body).length !== 1 || !VALID_STATUSES.has(body.status)) {
    throw invalidInput('Provide only status, either Pending or Completed.');
  }
  return body.status;
}

export function validatePagination(query) {
  if (Object.keys(query).some((key) => !['limit', 'cursor', 'status', 'q'].includes(key))) {
    throw invalidInput('Unknown pagination parameter.');
  }
  const limit = query.limit === undefined ? 15 : positiveInteger(query.limit);
  const cursor = query.cursor === undefined ? Infinity : positiveInteger(query.cursor);
  const status = query.status === undefined ? 'All' : query.status;
  const q = query.q === undefined ? '' : query.q;
  if (typeof q !== 'string' || q.trim().length > 200) {
    throw invalidInput('Search must be text of at most 200 characters.');
  }
  if (limit === null || limit > 50 || cursor === null ||
      typeof status !== 'string' || !['All', 'Pending', 'Completed'].includes(status)) {
    throw invalidInput('Invalid pagination parameters.');
  }
  return { limit, cursor, status, q: q.trim() };
}

function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}


function positiveInteger(value) {
  if (typeof value !== 'string' || !/^[1-9]\d*$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
}
