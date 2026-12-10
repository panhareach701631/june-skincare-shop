const http = require('http');

/**
 * Real local HTTP server mimicking the Official Telegram Bot API
 * (sendMessage, sendPhoto, sendMediaGroup, editMessageText, editMessageCaption, answerCallbackQuery, setWebhook, getMe).
 * Supports both JSON and multipart/form-data uploads (real product photo files) and controllable failure simulation!
 */
function createMockTelegramServer() {
  const calls = [];
  let nextMessageId = 1000;
  let failureConfig = {
    failNextMethods: new Set(),
    failAlways: false,
    failEditCaption: false,
    statusCode: 500,
    description: 'Simulated Telegram 500 internal error',
  };

  const server = http.createServer((req, res) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => {
      const rawBuffer = Buffer.concat(chunks);
      const rawText = rawBuffer.toString('utf8');
      const match = req.url.match(/^\/bot([^/]+)\/([a-zA-Z0-9_]+)$/);
      const token = match ? match[1] : null;
      const method = match ? match[2] : 'unknown';
      const contentType = req.headers['content-type'] || '';

      let parsedBody = rawText;
      const isMultipart = contentType.includes('multipart/form-data');
      if (!isMultipart && rawText) {
        try {
          parsedBody = JSON.parse(rawText);
        } catch (_) {
          parsedBody = rawText;
        }
      }

      const record = {
        timestamp: Date.now(),
        token,
        method,
        isMultipart,
        contentType,
        body: parsedBody,
        rawByteLength: rawBuffer.length,
        rawText: isMultipart ? rawText.slice(0, 4000) : undefined,
      };
      calls.push(record);

      // Simulate controlled failures for failure/retry/fallback testing
      const shouldFail =
        failureConfig.failAlways ||
        failureConfig.failNextMethods.has(method) ||
        (failureConfig.failEditCaption && (method === 'editMessageCaption' || method === 'editMessageText'));

      if (failureConfig.failNextMethods.has(method)) {
        failureConfig.failNextMethods.delete(method);
      }

      if (shouldFail) {
        res.writeHead(failureConfig.statusCode, { 'Content-Type': 'application/json' });
        return res.end(
          JSON.stringify({
            ok: false,
            error_code: failureConfig.statusCode,
            description: failureConfig.description,
          })
        );
      }

      let result;
      if (method === 'sendMediaGroup') {
        const msg1 = { message_id: ++nextMessageId, chat: { id: 0 } };
        const msg2 = { message_id: ++nextMessageId, chat: { id: 0 } };
        result = [msg1, msg2];
      } else if (method === 'answerCallbackQuery' || method === 'setWebhook') {
        result = true;
      } else if (method === 'getMe') {
        result = { id: 999999, is_bot: true, first_name: 'June Skincare Shop', username: 'JuneSkinCareShopBot' };
      } else {
        result = {
          message_id: ++nextMessageId,
          chat: { id: parsedBody?.chat_id || 0 },
          text: parsedBody?.text || parsedBody?.caption || '',
        };
      }

      res.writeHead(200, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ ok: true, result }));
    });
  });

  return {
    server,
    calls,
    resetCalls() {
      calls.length = 0;
    },
    setFailure(opts = {}) {
      failureConfig = {
        failNextMethods: new Set(opts.failNextMethods || []),
        failAlways: Boolean(opts.failAlways),
        failEditCaption: Boolean(opts.failEditCaption),
        statusCode: opts.statusCode || 500,
        description: opts.description || 'Simulated Telegram API failure',
      };
    },
    clearFailure() {
      failureConfig = {
        failNextMethods: new Set(),
        failAlways: false,
        failEditCaption: false,
        statusCode: 500,
        description: '',
      };
    },
    start() {
      return new Promise((resolve) => {
        server.listen(0, '127.0.0.1', () => {
          const addr = server.address();
          resolve(`http://127.0.0.1:${addr.port}`);
        });
      });
    },
    stop() {
      return new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

module.exports = { createMockTelegramServer };
