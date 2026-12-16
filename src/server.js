import { createApp } from './app.js';

const port = Number(process.env.PORT || 3001);
const host = process.env.HOST || (process.env.RENDER ? '0.0.0.0' : '127.0.0.1');
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error('PORT must be an integer between 1 and 65535.');
}
const server = createApp().listen(port, host, () => {
  console.log(`Task Manager server running at http://${host}:${port}`);
});
server.on('error', (error) => {
  console.error(`Server could not start: ${error.message}`);
  process.exitCode = 1;
});
let shuttingDown = false;
function shutdown() {
  if (shuttingDown) return;
  shuttingDown = true;
  server.close(() => { process.exitCode = 0; });
  setTimeout(() => {
    server.closeAllConnections();
  }, 5_000).unref();
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);
