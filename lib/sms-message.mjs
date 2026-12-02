import {serviceLocale} from './service-locale.mjs';
export function renderSmsMessage({template,company='',kind='invitation',link='',language='en'}){
 const name=company||({ru:'Ваша компания',en:'your company',he:'החברה שלכם'}[serviceLocale(language)]);
 return template.replace(/\{компания\}|\{ссылка\}/g,token=>token==='{компания}'?name:kind==='notice'?'':link)+(kind==='notice'||template.includes('{ссылка}')?'':'\n'+link);
}
