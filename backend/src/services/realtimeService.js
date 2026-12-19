/**
 * Lightweight, 100% free Server-Sent Events (SSE) real-time hub.
 * Pushes instant updates (<1s) to Admin Dashboard, Order Tracking, and Customer Account pages
 * without requiring paid Pusher/Ably/WebSocket infrastructure.
 */

const channels = new Map(); // channelName -> Set<ServerResponse>
const allClients = new Set();

function addClient(channel, res) {
  if (!channels.has(channel)) {
    channels.set(channel, new Set());
  }
  channels.get(channel).add(res);
  allClients.add(res);
}

function removeClient(channel, res) {
  allClients.delete(res);
  const set = channels.get(channel);
  if (!set) return;
  set.delete(res);
  if (set.size === 0) {
    channels.delete(channel);
  }
}

function writeSse(res, event, data) {
  try {
    res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch (_) {
    // Client disconnected
  }
}

function registerStream(channel, req, res) {
  res.writeHead(200, {
    'Content-Type': 'text/event-stream',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });

  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  addClient(channel, res);
  writeSse(res, 'connected', {
    channel,
    timestamp: new Date().toISOString(),
  });

  const heartbeat = setInterval(() => {
    try {
      res.write(`: heartbeat ${Date.now()}\n\n`);
    } catch (_) {
      clearInterval(heartbeat);
      removeClient(channel, res);
    }
  }, 25000);
  if (typeof heartbeat.unref === 'function') heartbeat.unref();

  req.on('close', () => {
    clearInterval(heartbeat);
    removeClient(channel, res);
  });
}

function broadcast(channel, event, payload = {}) {
  const set = channels.get(channel);
  if (!set || set.size === 0) return 0;

  const data = {
    ...payload,
    event,
    timestamp: new Date().toISOString(),
  };

  let sent = 0;
  for (const res of set) {
    writeSse(res, event, data);
    sent += 1;
  }
  return sent;
}

function emitAdminEvent(event, payload = {}) {
  return broadcast('admin', event, payload);
}

function emitOrderEvent(order, event, extra = {}) {
  if (!order) return;
  const payload = {
    order_id: order.id,
    order_number: order.order_number,
    order_status: order.order_status,
    payment_status: order.payment_status,
    total: order.total !== undefined ? Number(order.total) : undefined,
    ...extra,
  };

  broadcast('admin', event, payload);

  if (order.tracking_token) {
    broadcast(`order:${order.tracking_token}`, event, payload);
  }
  if (order.customer_id) {
    broadcast(`customer:${order.customer_id}`, event, payload);
  }
}

function closeAllStreams() {
  for (const res of allClients) {
    try {
      res.end();
    } catch (_) {
      // noop
    }
  }
  allClients.clear();
  channels.clear();
}

function getStats() {
  return {
    connected_clients: allClients.size,
    active_channels: channels.size,
  };
}

module.exports = {
  registerStream,
  broadcast,
  emitAdminEvent,
  emitOrderEvent,
  closeAllStreams,
  getStats,
};
