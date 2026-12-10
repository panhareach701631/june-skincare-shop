function errorHandler(err, _req, res, _next) {
  if (err && err.code === 'LIMIT_FILE_SIZE') {
    return res.status(400).json({ error: 'Uploaded file is too large (maximum 5 MB).' });
  }

  const statusCode = err?.statusCode || 500;
  const isServerError = statusCode >= 500;

  if (isServerError && process.env.NODE_ENV !== 'test') {
    console.error('[api-error]', err);
  }

  return res.status(statusCode).json({
    error: isServerError ? 'An unexpected server error occurred.' : err.message,
    ...(err?.details ? { details: err.details } : {}),
  });
}

module.exports = { errorHandler };
