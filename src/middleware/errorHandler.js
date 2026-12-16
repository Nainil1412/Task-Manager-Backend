export function errorHandler(error, _req, res, _next) {
  if (error.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request body is too large.' });
  }
  if (error.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Request body must be valid JSON.' });
  }
  if (error.status === 415) {
    return res.status(415).json({ error: 'Unsupported request encoding or character set.' });
  }
  if (error instanceof URIError && error.status === 400) {
    return res.status(400).json({ error: 'Request URL is invalid.' });
  }
  if (error.status === 409 && error.code === 'DUPLICATE_TITLE') {
    return res.status(409).json({ error: error.message, code: error.code });
  }
  if (error.status === 400 || error.status === 404) {
    return res.status(error.status).json({ error: error.message });
  }
  console.error('Unhandled request error:', error);
  return res.status(500).json({ error: 'An unexpected server error occurred.' });
}
