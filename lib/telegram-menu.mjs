const labels={ru:['Поиск по телефону','Проверка компании','Статус компании','Язык / Language / שפה','Меню'],en:['Search by phone','Verify company','Company status','Язык / Language / שפה','Menu'],he:['חיפוש לפי טלפון','אימות חברה','מצב החברה','Язык / Language / שפה','תפריט']};
export const botKeyboard=lang=>({keyboard:[[labels[lang][0],labels[lang][1]],[labels[lang][2],labels[lang][3]],['Русский','English','עברית'],[labels[lang][4]]],resize_keyboard:true,is_persistent:true});
export function botAction(text){const lang={'Русский':'ru',English:'en','עברית':'he'}[text];if(lang)return {language:lang};for(const row of Object.values(labels)){const index=row.indexOf(text);if(index>=0)return {[['search','verify','status','languageMenu','menu'][index]]:true,...(index===3?{menu:true}:{})}}return null}
const rows=[
['BList Bot — выберите действие','BList Bot — choose an action','BList Bot — בחרו פעולה'],
['Русский · English · עברית','Choose a language: Русский · English · עברית','בחרו שפה: Русский · English · עברית'],
['Компания проверена.','Company verified.','החברה מאומתת.'],
['Компания ожидает проверки.','Company verification is pending.','החברה ממתינה לאימות.'],
['Укажите полный телефон, например /search +972501234567','Send the full phone number, for example /search +972501234567','שלחו מספר טלפון מלא, למשל /search +972501234567'],
['Поиск доступен только проверенной компании в Telegram-чате, связанном с её заявкой.','Search is available only to a verified company in the Telegram chat linked to its application.','החיפוש זמין רק לחברה מאומתת בצ׳אט הטלגרם המקושר לבקשה שלה.'],
['Лимит 50 поисков в день исчерпан. Лимит общий с сайтом.','The daily limit of 50 searches has been reached. It is shared with the website.','מגבלת 50 החיפושים ביום נוצלה. המגבלה משותפת לאתר.'],
['Найдены записи. Откройте кабинет BList, чтобы просмотреть карточку.\nОсталось поисков: ','Records found. Open your BList account to view the profile.\nSearches remaining: ','נמצאו רשומות. פתחו את חשבון BList לצפייה בכרטיס.\nחיפושים שנותרו: '],
['Совпадений нет. Осталось поисков: ','No matches. Searches remaining: ','לא נמצאו התאמות. חיפושים שנותרו: '],
['Открыть BList','Open BList','פתיחת BList'],
['Заявка не найдена или уже рассмотрена. Откройте актуальную ссылку в кабинете BList.','Application not found or already reviewed. Open the current link in your BList account.','הבקשה לא נמצאה או כבר נבדקה. פתחו את הקישור העדכני בחשבון BList.'],
['С этим чатом уже связана другая заявка на проверке.','Another pending application is already linked to this chat.','בקשה אחרת הממתינה לבדיקה כבר מקושרת לצ׳אט זה.'],
['Пришлите фото, скан или PDF квитанции (קבלה) либо фактуры (חשבונית). Номер компании должен быть виден. Сумму и данные клиента можно закрыть. Бот передаст файл в закрытый канал модераторов.','Send a photo, scan or PDF of a receipt or invoice showing your company number. You may hide the amount and customer details. The bot forwards the file to the private moderator channel.','שלחו תמונה, סריקה או PDF של קבלה או חשבונית עם מספר החברה גלוי. אפשר להסתיר את הסכום ופרטי הלקוח. הבוט יעביר את הקובץ לערוץ המנהלים הסגור.'],
['Эта заявка уже привязана к другому Telegram-чату. Для проверки используйте исходный чат.','This application is linked to another Telegram chat. Use the original chat for verification.','הבקשה מקושרת לצ׳אט טלגרם אחר. לאימות השתמשו בצ׳אט המקורי.'],
['Сначала подайте заявку на проверку компании в BList и откройте бота по ссылке из кабинета.','First apply for company verification in BList, then open the bot using the link in your account: https://blist.moventis.co.il/','תחילה הגישו בקשת אימות חברה ב-BList ופתחו את הבוט דרך הקישור בחשבון: https://blist.moventis.co.il/'],
['Отправьте квитанцию или фактуру как фото либо файл PDF. Номер компании должен быть виден.','Send a receipt or invoice as a photo or PDF, with the company number visible.','שלחו קבלה או חשבונית כתמונה או PDF עם מספר החברה גלוי.'],
['Telegram не подтвердил передачу. Проверьте статус в BList и при необходимости отправьте документ новым сообщением.','Telegram did not confirm delivery. Check the status in BList and, if needed, send the document as a new message.','טלגרם לא אישרה מסירה. בדקו את המצב ב-BList ובמידת הצורך שלחו את המסמך בהודעה חדשה.'],
['Документ получен и передан модератору. Статус проверки появится в кабинете BList.','Document received and forwarded to a moderator. The verification status will appear in your BList account.','המסמך התקבל והועבר למנהל. מצב האימות יופיע בחשבון BList.'],
];
export function botText(text,language){const row=rows.find(r=>r[0]===text);return row?row[language==='he'?2:language==='en'?1:0]:text}
