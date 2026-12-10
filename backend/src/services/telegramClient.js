const fs = require('fs');
const path = require('path');
const config = require('../config/env');

function getRuntimeConfig() {
  return {
    token: process.env.TELEGRAM_BOT_TOKEN || config.telegram.botToken,
    apiBaseUrl: (process.env.TELEGRAM_API_BASE_URL || config.telegram.apiBaseUrl || 'https://api.telegram.org').replace(/\/+$/, ''),
  };
}

function isConfigured() {
  return Boolean(getRuntimeConfig().token);
}

function getMimeType(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.png') return 'image/png';
  if (ext === '.webp') return 'image/webp';
  return 'image/jpeg';
}

async function callApi(method, payload = {}, { multipart = false } = {}) {
  const { token, apiBaseUrl } = getRuntimeConfig();
  if (!token) {
    const err = new Error('Telegram Bot API token is not configured.');
    err.code = 'TELEGRAM_NOT_CONFIGURED';
    throw err;
  }

  const endpoint = `${apiBaseUrl}/bot${token}/${method}`;
  let response;

  try {
    if (multipart) {
      response = await fetch(endpoint, {
        method: 'POST',
        body: payload, // FormData
        signal: AbortSignal.timeout(15000),
      });
    } else {
      response = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15000),
      });
    }
  } catch (networkErr) {
    const err = new Error(`Telegram API network error (${method}): ${networkErr.message}`);
    err.code = 'TELEGRAM_NETWORK_ERROR';
    err.retryable = true;
    throw err;
  }

  let data;
  try {
    data = await response.json();
  } catch (_) {
    const err = new Error(`Telegram API returned non-JSON HTTP ${response.status} for ${method}`);
    err.status = response.status;
    err.retryable = response.status >= 500 || response.status === 429;
    throw err;
  }

  if (!response.ok || !data.ok) {
    const err = new Error(data.description || `Telegram API error (${response.status}) on ${method}`);
    err.status = data.error_code || response.status;
    err.telegramResponse = data;
    err.retryable = err.status >= 500 || err.status === 429;
    throw err;
  }

  return data.result;
}

async function sendMessage(chatId, text, options = {}) {
  return callApi('sendMessage', {
    chat_id: chatId,
    text,
    parse_mode: options.parse_mode || 'HTML',
    disable_web_page_preview: options.disable_web_page_preview ?? true,
    ...(options.reply_markup ? { reply_markup: options.reply_markup } : {}),
  });
}

/**
 * Send a photo via URL or local filesystem path (multipart upload).
 */
async function sendPhoto(chatId, photoSource, caption = '', options = {}) {
  if (photoSource && typeof photoSource === 'object' && photoSource.type === 'file') {
    const form = new FormData();
    form.append('chat_id', String(chatId));
    const buffer = fs.readFileSync(photoSource.path);
    const filename = path.basename(photoSource.path);
    form.append('photo', new Blob([buffer], { type: getMimeType(photoSource.path) }), filename);
    if (caption) form.append('caption', caption.slice(0, 1024));
    form.append('parse_mode', options.parse_mode || 'HTML');
    if (options.reply_markup) {
      form.append('reply_markup', JSON.stringify(options.reply_markup));
    }
    return callApi('sendPhoto', form, { multipart: true });
  }

  const photoUrl = typeof photoSource === 'string' ? photoSource : photoSource?.url;
  return callApi('sendPhoto', {
    chat_id: chatId,
    photo: photoUrl,
    caption: caption ? caption.slice(0, 1024) : undefined,
    parse_mode: options.parse_mode || 'HTML',
    ...(options.reply_markup ? { reply_markup: options.reply_markup } : {}),
  });
}

/**
 * Send multiple product images as a Telegram album (sendMediaGroup).
 * Supports both public HTTPS URLs and local files (via attach://photoN multipart uploads).
 */
async function sendMediaGroup(chatId, photoSources, firstCaption = '') {
  const limited = photoSources.slice(0, 10);
  const hasLocalFiles = limited.some((s) => s && s.type === 'file');

  if (!hasLocalFiles) {
    const media = limited.map((src, idx) => ({
      type: 'photo',
      media: typeof src === 'string' ? src : src.url,
      ...(idx === 0 && firstCaption ? { caption: firstCaption.slice(0, 1024), parse_mode: 'HTML' } : {}),
    }));
    return callApi('sendMediaGroup', { chat_id: chatId, media });
  }

  const form = new FormData();
  form.append('chat_id', String(chatId));
  const media = [];

  limited.forEach((src, idx) => {
    if (src.type === 'file') {
      const attachName = `photo${idx}`;
      const buffer = fs.readFileSync(src.path);
      form.append(attachName, new Blob([buffer], { type: getMimeType(src.path) }), path.basename(src.path));
      media.push({
        type: 'photo',
        media: `attach://${attachName}`,
        ...(idx === 0 && firstCaption ? { caption: firstCaption.slice(0, 1024), parse_mode: 'HTML' } : {}),
      });
    } else {
      media.push({
        type: 'photo',
        media: typeof src === 'string' ? src : src.url,
        ...(idx === 0 && firstCaption ? { caption: firstCaption.slice(0, 1024), parse_mode: 'HTML' } : {}),
      });
    }
  });

  form.append('media', JSON.stringify(media));
  return callApi('sendMediaGroup', form, { multipart: true });
}

async function editMessageText(chatId, messageId, text, options = {}) {
  return callApi('editMessageText', {
    chat_id: chatId,
    message_id: messageId,
    text,
    parse_mode: options.parse_mode || 'HTML',
    disable_web_page_preview: options.disable_web_page_preview ?? true,
    ...(options.reply_markup ? { reply_markup: options.reply_markup } : {}),
  });
}

async function editMessageCaption(chatId, messageId, caption, options = {}) {
  return callApi('editMessageCaption', {
    chat_id: chatId,
    message_id: messageId,
    caption: caption.slice(0, 1024),
    parse_mode: options.parse_mode || 'HTML',
    ...(options.reply_markup ? { reply_markup: options.reply_markup } : {}),
  });
}

async function answerCallbackQuery(callbackQueryId, text = '', showAlert = false) {
  return callApi('answerCallbackQuery', {
    callback_query_id: callbackQueryId,
    text: text ? String(text).slice(0, 200) : undefined,
    show_alert: Boolean(showAlert),
  });
}

/**
 * Send a binary document (e.g. Excel .xlsx report) directly via Official Telegram Bot API sendDocument.
 */
async function sendDocument(chatId, fileBuffer, filename, caption = '', options = {}) {
  const form = new FormData();
  form.append('chat_id', String(chatId));
  const mimeType =
    options.mimeType ||
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
  form.append('document', new Blob([fileBuffer], { type: mimeType }), filename);
  if (caption) {
    form.append('caption', String(caption).slice(0, 1024));
    form.append('parse_mode', options.parse_mode || 'HTML');
  }
  return callApi('sendDocument', form, { multipart: true });
}

async function setWebhook(url, secretToken) {
  return callApi('setWebhook', {
    url,
    secret_token: secretToken,
    allowed_updates: ['message', 'callback_query'],
  });
}

async function deleteWebhook(dropPendingUpdates = false) {
  return callApi('deleteWebhook', {
    drop_pending_updates: Boolean(dropPendingUpdates),
  });
}

async function getUpdates(offset = 0, timeout = 20) {
  const { token, apiBaseUrl } = getRuntimeConfig();
  if (!token) {
    throw new Error('Telegram Bot API token is not configured.');
  }
  const endpoint = `${apiBaseUrl}/bot${token}/getUpdates`;
  const response = await fetch(endpoint, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      offset,
      timeout,
      allowed_updates: ['message', 'callback_query'],
    }),
    signal: AbortSignal.timeout((timeout + 10) * 1000),
  });
  const data = await response.json();
  if (!response.ok || !data.ok) {
    throw new Error(data.description || `Telegram getUpdates failed (${response.status})`);
  }
  return data.result || [];
}

async function getMe() {
  return callApi('getMe', {});
}

module.exports = {
  isConfigured,
  callApi,
  sendMessage,
  sendPhoto,
  sendMediaGroup,
  editMessageText,
  editMessageCaption,
  answerCallbackQuery,
  sendDocument,
  setWebhook,
  deleteWebhook,
  getUpdates,
  getMe,
};
