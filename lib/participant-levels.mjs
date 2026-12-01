export const participantLevels=[
 {id:'bronze',threshold:5,label:'Бронзовый участник',searchLimit:50,urgentLimit:2},
 {id:'gold',threshold:10,label:'Золотой участник',searchLimit:75,urgentLimit:3},
 {id:'platinum',threshold:20,label:'Платиновый участник',searchLimit:100,urgentLimit:4},
];
export function participantBenefits(contributions,active=true){const count=Number(contributions)||0,level=active?[...participantLevels].reverse().find(l=>count>=l.threshold):null;return {participant:!!level,tier:level?.id||null,contributions:count,searchLimit:level?.searchLimit||30,urgentLimit:level?.urgentLimit||1}}
