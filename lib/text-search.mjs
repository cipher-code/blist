// SQLite lower() folds ASCII only; fold Cyrillic explicitly for RU/EN/HE text.
export function foldedTextSql(expression){let sql=`lower(${expression})`;for(const char of 'АБВГДЕЁЖЗИЙКЛМНОПРСТУФХЦЧШЩЪЫЬЭЮЯ')sql=`replace(${sql},'${char}','${char==='Ё'?'е':char.toLowerCase()}')`;return `replace(${sql},'ё','е')`}
