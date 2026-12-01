export const COUNTER_PERIOD_MS=4*86400000;
export function databaseCounter(workers,offset,startedAt,stamp=Date.now()){const started=Date.parse(startedAt),periods=Number.isFinite(started)?Math.max(0,Math.floor((stamp-started)/COUNTER_PERIOD_MS)):0,base=Number.isFinite(Number(offset))?Number(offset):0;return Math.max(0,Number(workers)+base+periods*2)}
