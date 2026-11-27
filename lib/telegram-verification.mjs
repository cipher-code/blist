const channelId = /^-100\d{5,16}$/;
const webhookSecret = /^[A-Za-z0-9_-]{32,256}$/;
const botUsername = /^[A-Za-z][A-Za-z0-9_]{1,28}bot$/i;

export function normalizeBotLink(value) {
  if (typeof value !== 'string') return null;
  const match = /^(?:https:\/\/t\.me\/|@)?([A-Za-z0-9_]+)\/?$/i.exec(value.trim());
  return match && botUsername.test(match[1]) ? 'https://t.me/' + match[1] : null;
}

export function telegramConfigured(env) {
  return !!env.BLIST_TELEGRAM_BOT_TOKEN &&
    webhookSecret.test(env.BLIST_TELEGRAM_WEBHOOK_SECRET || '') &&
    channelId.test(env.BLIST_TELEGRAM_CHANNEL_ID || '');
}

async function telegram(env, method, params) {
  const res = await fetch('https://api.telegram.org/bot' + env.BLIST_TELEGRAM_BOT_TOKEN + '/' + method, {
    method: 'POST',
    headers: {'content-type': 'application/json'},
    body: JSON.stringify(params),
    signal: AbortSignal.timeout(8000),
  });
  const data = await res.json();
  if (!res.ok || !data.ok) throw new Error('Telegram отклонил запрос ' + method);
  return data.result;
}

async function privateChannel(env) {
  const channel = await telegram(env, 'getChat', {chat_id: env.BLIST_TELEGRAM_CHANNEL_ID});
  if (channel.type !== 'channel' || channel.username || channel.active_usernames?.length || channel.linked_chat_id) {
    throw new Error('Нужен закрытый канал без публичного имени и привязанной группы');
  }
}

export async function connectVerificationBot(env) {
  if (!telegramConfigured(env)) throw new Error('Задайте токен бота, ID закрытого канала и секрет вебхука в настройках хостинга.');
  const bot = await telegram(env, 'getMe', {});
  const link = normalizeBotLink(bot.username);
  if (!link) throw new Error('Telegram не вернул имя бота');
  await privateChannel(env);
  const member = await telegram(env, 'getChatMember', {chat_id: env.BLIST_TELEGRAM_CHANNEL_ID, user_id: bot.id});
  if (member.status !== 'administrator' || !member.can_post_messages) {
    throw new Error('Добавьте бота в закрытый канал как администратора с правом публикации');
  }
  await telegram(env, 'setWebhook', {
    url: 'https://blist.moventis.co.il/api/telegram/verification',
    secret_token: env.BLIST_TELEGRAM_WEBHOOK_SECRET,
    allowed_updates: ['message'],
  });
  return link;
}

async function senderKey(env, chatId) {
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw', encoder.encode(env.BLIST_TELEGRAM_WEBHOOK_SECRET), {name:'HMAC', hash:'SHA-256'}, false, ['sign']);
  const hash = await crypto.subtle.sign('HMAC', key, encoder.encode(String(chatId)));
  return Array.from(new Uint8Array(hash), byte => byte.toString(16).padStart(2, '0')).join('');
}

export async function verificationWebhook(req, env) {
  if (req.method !== 'POST') return new Response(null, {status: 405});
  if (!telegramConfigured(env) || req.headers.get('x-telegram-bot-api-secret-token') !== env.BLIST_TELEGRAM_WEBHOOK_SECRET) {
    return new Response(null, {status: 403});
  }
  let update;
  try { update = await req.json(); }
  catch { return new Response(null, {status: 400}); }
  const message = update?.message;
  const chatId = message?.chat?.id;
  if (!Number.isSafeInteger(update?.update_id) || message?.chat?.type !== 'private' ||
      !Number.isSafeInteger(chatId) || !Number.isSafeInteger(message.message_id)) {
    return new Response(null, {status: 204});
  }
  const query = (sql, ...params) => env.DB.prepare(sql).bind(...params);
  const reply = text => telegram(env, 'sendMessage', {chat_id: chatId, text});
  const sender = await senderKey(env, chatId);
  const eligible = "SELECT v.company,v.code,c.registration FROM bl_company_verification v JOIN bl_companies c ON c.id=v.company WHERE c.status='pending'";
  const code = /^\/start\s+([a-f0-9-]{32,36})$/i.exec(message.text || '')?.[1];
  try {
    if (code) {
      const entry = await query(eligible + ' AND v.code=?', code).first();
      if (!entry) {
        await reply('Заявка не найдена или уже рассмотрена. Откройте актуальную ссылку в кабинете BList.');
        return new Response(null, {status: 204});
      }
      const existing = await query(eligible + ' AND v.telegram_sender=?', sender).first();
      if (existing && existing.company !== entry.company) {
        await reply('С этим чатом уже связана другая заявка на проверке.');
        return new Response(null, {status: 204});
      }
      await env.DB.batch([
        query("UPDATE bl_company_verification SET telegram_sender=NULL WHERE telegram_sender=? AND company IN (SELECT id FROM bl_companies WHERE status<>'pending')", sender),
        query('UPDATE OR IGNORE bl_company_verification SET telegram_sender=? WHERE company=? AND (telegram_sender IS NULL OR telegram_sender=?)', sender, entry.company, sender),
      ]);
      const linked = await query(eligible + ' AND v.code=? AND v.telegram_sender=?', code, sender).first();
      await reply(linked
        ? 'Пришлите фото, скан или PDF квитанции (קבלה) либо фактуры (חשבונית). Номер компании должен быть виден. Сумму и данные клиента можно закрыть. Бот передаст файл в закрытый канал модераторов.'
        : 'Эта заявка уже привязана к другому Telegram-чату. Для проверки используйте исходный чат.');
    } else {
      const entry = await query(eligible + ' AND v.telegram_sender=?', sender).first();
      if (!entry) {
        await reply('Сначала подайте заявку на проверку компании в BList и откройте бота по ссылке из кабинета.');
      } else if (!message.photo?.length && !['application/pdf', 'image/jpeg', 'image/png', 'image/webp', 'image/heic'].includes(message.document?.mime_type)) {
        await reply('Отправьте квитанцию или фактуру как фото либо файл PDF. Номер компании должен быть виден.');
      } else {
        const delivered = await query(
          'INSERT INTO bl_telegram_deliveries (id,company) SELECT ?,? WHERE (SELECT count(*) FROM bl_telegram_deliveries WHERE company=?)<20 ON CONFLICT(id) DO NOTHING',
          String(update.update_id), entry.company, entry.company,
        ).run();
        if (!delivered.meta.changes) return new Response(null, {status: 204});
        try {
          await privateChannel(env);
          await telegram(env, 'copyMessage', {
            chat_id: env.BLIST_TELEGRAM_CHANNEL_ID,
            from_chat_id: chatId,
            message_id: message.message_id,
            caption: 'Проверка компании BList\nНомер компании: ' + entry.registration + '\nКод заявки: ' + entry.code,
            protect_content: true,
          });
        } catch {
          await reply('Telegram не подтвердил передачу. Проверьте статус в BList и при необходимости отправьте документ новым сообщением.');
          return new Response(null, {status: 204});
        }
        await query('UPDATE bl_company_verification SET received=? WHERE company=?', new Date().toISOString(), entry.company).run();
        await reply('Документ получен и передан модератору. Статус проверки появится в кабинете BList.');
      }
    }
    return new Response(null, {status: 204});
  } catch {
    return new Response(null, {status: 503});
  }
}
