const config = require('../config/env');
const telegramClient = require('../services/telegramClient');

async function main() {
  if (!config.telegram.botToken) {
    console.error('TELEGRAM_BOT_TOKEN is missing in backend/.env');
    process.exit(1);
  }

  const me = await telegramClient.getMe();
  console.log('BOT_INFO:', JSON.stringify({
    id: me.id,
    username: me.username,
    first_name: me.first_name,
    can_join_groups: me.can_join_groups,
  }));

  await telegramClient.deleteWebhook(false);
  const updates = await telegramClient.getUpdates(0, 1);

  const chats = new Map();
  const users = new Map();
  for (const u of updates) {
    const msg = u.message || u.my_chat_member || u.callback_query?.message;
    const chat = msg?.chat || u.my_chat_member?.chat;
    const from = u.message?.from || u.callback_query?.from || u.my_chat_member?.from;
    if (chat) {
      chats.set(String(chat.id), { id: chat.id, type: chat.type, title: chat.title || chat.username || chat.first_name || '' });
    }
    if (from && !from.is_bot) {
      users.set(String(from.id), { id: from.id, username: from.username || '', first_name: from.first_name || '' });
    }
  }

  console.log('DETECTED_CHATS:', JSON.stringify(Array.from(chats.values())));
  console.log('DETECTED_USERS:', JSON.stringify(Array.from(users.values())));
}

main().catch((err) => {
  console.error('TELEGRAM_CHECK_ERROR:', err.message);
  process.exit(1);
});
