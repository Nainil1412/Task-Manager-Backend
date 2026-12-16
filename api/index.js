import { createApp } from '../src/app.js';

// Vercel invokes the Express request handler directly; no listening socket.
// Module-level state may survive warm requests, but is never durable storage.
export default createApp();
