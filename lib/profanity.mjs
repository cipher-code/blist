// Word-level matching avoids blocking ordinary surnames such as Сухов and Бляшкин.
const roots = /^(?:(?:на|по|за|вы|про|до|от|об|под|пере|раз|рас|съ|у|при|из|с)?(?:ху[йеяюи][а-я]*|пизд[а-я]*|еб(?:а|у|н|л|е|ы|о)[а-я]*|бля(?:д|т)[а-я]*)|бля|сука|суки|суч(?:ар|к)[а-я]*|мудак[а-я]*|мудил[а-я]*|гандон[а-я]*|говн[а-я]*|дерьм[а-я]*)$/u;
const latin = {a:'а',e:'е',o:'о',x:'х',y:'у',p:'р',c:'с',b:'б',u:'у'};

export function hasProfanity(value) {
  const normalized = String(value || '').normalize('NFKC').toLowerCase().replace(/ё/g,'е')
    .replace(/[\u200b-\u200f\u2060\ufeff]/g,'');
  if (/(?:^|[^א-ת])(?:זין|זונה|מזדיין|מזדיינת|כוסאמק|כוסעמק|כוסאמא)(?:$|[^א-ת])/u.test(normalized)) return true;
  const tokens = normalized.match(/[а-яa-z*0-9]+/gu) || [];
  const map = word => word.replace(/[aeoxypcbu]/g, char => latin[char]);
  if (tokens.some(word => roots.test(map(word)) || /^(fuck(?:ing|er|ed|s)?|shit|bitch(?:es)?)$/i.test(word))) return true;
  // Detect separated letters and common punctuation masking without joining normal words.
  const separated = normalized.match(/(?:[а-яa-z][\s.*_-]){2,}[а-яa-z]/gu) || [];
  return separated.some(word => roots.test(map(word.replace(/[\s.*_-]/g,'')))) ||
    /(?:^|[^а-я])(?:х[у*]й|бл[я*]д[ь*]|п[и*]зд[а*])(?:$|[^а-я])/u.test(normalized);
}

export function checkPublicationText(...values) {
  if (values.some(hasProfanity)) {
    throw Object.assign(new Error('В тексте найден мат. Переформулируйте сообщение уважительно.'), {status:400});
  }
}
