import {readJsonBody} from './security.mjs';
import {companyBenefits,SEARCH_LIMIT_MESSAGE} from './search-policy.mjs';
import {botText,botKeyboard,botAction} from './telegram-menu.mjs';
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
  try { update = await readJsonBody(req,65536); }
  catch(e) { return new Response(null, {status: e.status||400}); }
  const message = update?.message;
  const chatId = message?.chat?.id;
  if (!Number.isSafeInteger(update?.update_id) || message?.chat?.type !== 'private' ||
      !Number.isSafeInteger(chatId) || !Number.isSafeInteger(message.message_id)) {
    return new Response(null, {status: 204});
  }
  const query = (sql, ...params) => env.DB.prepare(sql).bind(...params);
  const sender = await senderKey(env, chatId);
  const savedLanguage=await query("SELECT value FROM bl_settings WHERE key=?",'telegram-language:'+sender).first();
  let language=['ru','en','he'].includes(savedLanguage?.value)?savedLanguage.value:message.from?.language_code?.startsWith('he')?'he':message.from?.language_code?.startsWith('ru')?'ru':'en';
  const tr=(ru,en,he)=>language==='he'?he:language==='en'?en:ru;
  const reply = text => telegram(env, 'sendMessage', {chat_id: chatId, text:botText(text,language),reply_markup:botKeyboard(language)});
  const eligible = "SELECT v.company,v.code,c.name,c.website,c.registration FROM bl_company_verification v JOIN bl_companies c ON c.id=v.company WHERE c.status='pending'";
  const code = /^\/start\s+([a-f0-9-]{32,36})$/i.exec(message.text || '')?.[1];
  try {
    const active=await query("SELECT c.id FROM bl_company_verification v JOIN bl_companies c ON c.id=v.company WHERE v.telegram_sender=? AND c.status='active'",sender).first();
    const action=botAction((message.text||'').trim());
    if(action?.language){language=action.language;await query("INSERT INTO bl_settings(key,value) VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value",'telegram-language:'+sender,language).run();await reply('BList Bot — выберите действие');return new Response(null,{status:204})}
    if(action?.menu||/^\/(start|help|menu|language)(?:@\w+)?$/.test((message.text||'').trim())){await reply(action?.languageMenu||message.text==='/language'?'Русский · English · עברית':'BList Bot — выберите действие');return new Response(null,{status:204})}
    if(action?.search||/^\/search(?:@\w+)?$/.test((message.text||'').trim())){await reply(active?'Отправьте номер телефона':'Поиск доступен только проверенной компании в Telegram-чате, связанном с её заявкой.');return new Response(null,{status:204})}
    if(action?.verify){const entry=await query(eligible+' AND v.telegram_sender=?',sender).first();await reply(active?'Компания проверена.':entry?'Пришлите фото, скан или PDF квитанции (קבלה) либо фактуры (חשבונית). Номер компании должен быть виден. Сумму и данные клиента можно закрыть. Бот передаст файл в закрытый канал модераторов.':'Сначала подайте заявку на проверку компании в BList и откройте бота по ссылке из кабинета.');return new Response(null,{status:204})}
    if(action?.status||message.text==='/status'){const entry=await query(eligible+' AND v.telegram_sender=?',sender).first();await reply(active?'Компания проверена.':entry?'Компания ожидает проверки.':'Сначала подайте заявку на проверку компании в BList и откройте бота по ссылке из кабинета.');return new Response(null,{status:204})}
    const search=/^(?:\/search(?:@\w+)?\s+)?([+\d][\d\s().-]{6,25})$/.exec((message.text||'').trim());
    if(search){
      if(!active){await reply('Поиск доступен только проверенной компании в Telegram-чате, связанном с её заявкой.');return new Response(null,{status:204})}
      let phone=search[1].replace(/\D/g,'');if(phone.startsWith('00'))phone=phone.slice(2);if(/^0[2-9]\d{7,8}$/.test(phone))phone='972'+phone.slice(1);
      if(phone.length<8||phone.length>15){await reply('Отправьте номер телефона');return new Response(null,{status:204})}
      const claimed=await query('INSERT INTO bl_telegram_deliveries (id,company) VALUES (?,?) ON CONFLICT(id) DO NOTHING','search:'+update.update_id,active.id).run();if(!claimed.meta.changes)return new Response(null,{status:204});
      const day=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Jerusalem',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      const {searchLimit}=await companyBenefits(env.DB,active.id);
      const quota=await query(`INSERT INTO bl_limits(id,count) VALUES (?,1) ON CONFLICT(id) DO UPDATE SET count=count+1 WHERE count<${searchLimit} RETURNING count`,'search-day:'+active.id+':'+day).first();
      if(!quota){await reply(SEARCH_LIMIT_MESSAGE);return new Response(null,{status:204})}
      const rows=(await query("SELECT w.id,w.name FROM bl_workers w WHERE w.phone=? AND w.deleted=0 AND EXISTS(SELECT 1 FROM bl_entries e WHERE e.worker=w.id AND e.status='approved') LIMIT 5",phone).all()).results||[];
      let result=tr('По этому номеру записей нет','No records for this phone number','אין רשומות למספר הזה');
      if(rows.length){
        const worker=rows[0];
        const entries=(await query("SELECT e.title,e.description,e.event_date,EXISTS(SELECT 1 FROM bl_settlements s WHERE s.entry=e.id AND s.status='accepted') settled FROM bl_entries e JOIN bl_workers w ON w.id=e.worker WHERE e.worker=? AND e.status='approved' AND w.deleted=0 ORDER BY e.created DESC LIMIT 3",worker.id).all()).results||[];
        result=tr('Найдены записи','Records found','נמצאו רשומות')+'\n'+worker.name+'\n\n'+entries.map(e=>tr('Запись компании','Company report','דיווח חברה')+' · '+e.event_date+'\n'+e.title+'\n'+e.description.slice(0,600)+(e.description.length>600?'…':'')+(e.settled?'\n'+tr('Урегулировано','Resolved','הוסדר'):'')).join('\n\n');
      }
      await telegram(env,'sendMessage',{chat_id:chatId,text:result,protect_content:true,...(rows.length?{reply_markup:{inline_keyboard:[[{text:botText('Открыть BList',language),url:'https://blist.moventis.co.il/'}]]}}:{reply_markup:botKeyboard(language)})});return new Response(null,{status:204});
    }
    if(active&&/^\/(start|help|status)(?:@\w+)?$/.test((message.text||'').trim())){await reply('Компания проверена. Отправьте номер телефона.');return new Response(null,{status:204})}
    if(code){
      const approved=await query("SELECT v.company,v.telegram_sender FROM bl_company_verification v JOIN bl_companies c ON c.id=v.company WHERE v.code=? AND c.status='active'",code).first();
      if(approved){
        const other=await query("SELECT company FROM bl_company_verification WHERE telegram_sender=? AND company<>?",sender,approved.company).first();
        if(other){await reply('С этим чатом уже связана другая заявка на проверке.');return new Response(null,{status:204})}
        await query('UPDATE OR IGNORE bl_company_verification SET telegram_sender=? WHERE company=? AND (telegram_sender IS NULL OR telegram_sender=?)',sender,approved.company,sender).run();
        const linked=await query('SELECT company FROM bl_company_verification WHERE company=? AND telegram_sender=?',approved.company,sender).first();
        await reply(linked?'Компания проверена.':'Эта заявка уже привязана к другому Telegram-чату. Для проверки используйте исходный чат.');return new Response(null,{status:204});
      }
    }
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
            caption: tr('Проверка компании BList\nНазвание компании: ','BList company verification\nCompany name: ','אימות חברה BList\nשם החברה: ') + entry.name + tr('\nНомер компании: ','\nCompany number: ','\nמספר החברה: ') + entry.registration + (entry.website?tr('\nСайт: ','\nWebsite: ','\nאתר: ')+entry.website:'') + tr('\nКод заявки: ','\nApplication code: ','\nקוד הבקשה: ') + entry.code,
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
