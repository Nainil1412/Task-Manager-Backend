import { randomUUID } from 'node:crypto';
import { validatePagination, validateTask, validateStatus } from '../validators/taskValidation.js';

// Each app receives its own store, with stable sequence metadata for keyset pages.
export function createTaskService() {
  const tasks = [];
  const sequences = new Map();
  const previews = new Map();
  const searchableText = new Map();
  let nextSequence = 1;

  function get(id) {
    const task = tasks.find((entry) => entry.id === id);
    if (!task) throw Object.assign(new Error('Task not found.'), { status: 404 });
    return task;
  }

  function list(query) {
    if (Object.keys(query).length === 0) return tasks;
    const { limit, cursor, status, q } = validatePagination(query);
    const search = normalizeTitle(q);
    const counts = { All: 0, Pending: 0, Completed: 0 };
    const page = [];
    // Read newest first with a stable keyset. New insertions never shift an
    // existing cursor, and deleting a cursor task does not invalidate the page.
    for (let index = tasks.length - 1; index >= 0; index -= 1) {
      const task = tasks[index];
      if (search && !searchableText.get(task.id).includes(search)) continue;
      counts.All += 1;
      counts[task.status] += 1;
      if ((status === 'All' || task.status === status) &&
          sequences.get(task.id) < cursor && page.length <= limit) {
        page.push(task);
      }
    }
    const hasMore = page.length > limit;
    const visible = page.slice(0, limit);
    return {
      tasks: visible.map((task) => ({
        id: task.id, name: task.name, status: task.status,
        description: previews.get(task.id),
        hasDescription: Boolean(task.description || task.descriptionHtml),
      })),
      nextCursor: hasMore ? String(sequences.get(visible.at(-1).id)) : null,
      hasMore,
      total: counts[status],
      counts,
    };
  }

  function create(body) {
    const { richText, allowDuplicate, ...fields } = validateTask(body);
    if (!allowDuplicate && tasks.some((task) => normalizeTitle(task.name) === normalizeTitle(fields.name))) {
      throw Object.assign(new Error('A task with this title already exists.'), {
        status: 409, code: 'DUPLICATE_TITLE',
      });
    }
    const task = { id: randomUUID(), ...fields };
    tasks.push(task);
    sequences.set(task.id, nextSequence++);
    previews.set(task.id, (task.description || richText).trim().slice(0, 220));
    searchableText.set(task.id, normalizeTitle(`${task.name} ${task.description} ${richText}`));
    return task;
  }

  function updateStatus(id, body) {
    const status = validateStatus(body);
    const task = get(id);
    task.status = status;
    return task;
  }

  function remove(id) {
    const task = get(id);
    sequences.delete(task.id);
    previews.delete(task.id);
    searchableText.delete(task.id);
    tasks.splice(tasks.indexOf(task), 1);
  }

  return { list, get, create, updateStatus, remove };
}


function normalizeTitle(title) {
  return title.normalize('NFKC').trim().replace(/\s+/g, ' ').toLowerCase();
}
