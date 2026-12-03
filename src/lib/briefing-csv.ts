export const briefingCsvLimit = 128 * 1024;
export const briefingEndpoint = '/api/news/briefing';
export const briefingCsvHeader = 'schema_version,brief_date,category,rank,title_ko,summary_ko,why_it_matters_ko,source_name,source_url,source_language,source_published_date,event_date,event_status,region';
const categories = ['games', 'audio-music', 'music'] as const;
type Category = typeof categories[number];
export type BriefingItem = {
  category: Category; rank: number; title: string; summary: string; why: string;
  source: string; url: string; sourceLanguage: string; sourceDate: string;
  eventDate: string; status: string; region: string;
};
export type Briefing = { day: string; items: BriefingItem[] };
export type BriefingResponse = { source?: 'manual' | 'automated'; day: string; briefing: Briefing | null; result?: 'saved' | 'unchanged' };

export function isBriefingDay(day: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const time = Date.parse(day + 'T00:00:00Z');
  return Number.isFinite(time) && new Date(time).toISOString().slice(0, 10) === day;
}
export function seoulDay(now = new Date()) {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

function csvRecords(text: string) {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false, closed = false;
  const pushField = () => { row.push(field); field = ''; closed = false; };
  const pushRow = () => { pushField(); if (row.some(Boolean) || row.length !== 1) rows.push(row); row = []; };
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c !== '"') field += c;
      else if (text[i + 1] === '"') { field += '"'; i++; }
      else { quoted = false; closed = true; }
    } else if (c === ',') pushField();
    else if (c === '\r' || c === '\n') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      pushRow();
    } else if (c === '"' && !closed && !field) quoted = true;
    else {
      if (closed || c === '"') throw new Error('CSV 따옴표 형식을 확인해 주세요.');
      field += c;
    }
  }
  if (quoted) throw new Error('CSV에 닫히지 않은 따옴표가 있어요.');
  if (field || row.length || closed) pushRow();
  return rows;
}

function canonicalSource(raw: string) {
  if (!/^https:\/\//i.test(raw) || raw.length > 1800 || /[\s\\]/u.test(raw)) return null;
  try {
    const u = new URL(raw);
    if (u.protocol !== 'https:' || u.username || u.password || !u.hostname.includes('.')) return null;
    u.hash = '';
    for (const key of [...u.searchParams.keys()]) if (/^utm_/i.test(key) || ['fbclid','gclid'].includes(key)) u.searchParams.delete(key);
    u.searchParams.sort();
    return u.href;
  } catch { return null; }
}

export function parseBriefingCsv(csv: string): Briefing {
  if (new TextEncoder().encode(csv).byteLength > briefingCsvLimit) throw new Error('CSV는 128KB까지 올릴 수 있어요.');
  const [labels, ...rows] = csvRecords(csv.replace(/^\uFEFF/, ''));
  if (!labels || labels.length !== 14 || labels.join(',') !== briefingCsvHeader) throw new Error('브리핑 CSV v1의 열 이름과 순서를 확인해 주세요.');
  if (!rows.length || rows.length > 100) throw new Error('브리핑 소식은 1~100건까지 올릴 수 있어요.');
  let day = '';
  const slots = new Set<string>(), links = new Set<string>();
  const items = rows.map((row, index): BriefingItem => {
    const fail = (reason: string): never => { throw new Error(`데이터 ${index + 1}행: ${reason}`); };
    if (row.length !== 14 || row.some(v => /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/u.test(v))) fail('열 개수나 잘못된 문자를 확인해 주세요.');
    const [version, briefDay, category, rankText, title, summary, why, source, sourceUrl, sourceLanguage, sourceDate, eventDate, status, region] = row.map(v => v.trim());
    if (version !== '1' || !isBriefingDay(briefDay)) fail('버전 또는 브리핑 날짜를 확인해 주세요.');
    if (day && day !== briefDay) fail('한 파일에는 하루치만 넣을 수 있어요.');
    day = briefDay;
    const cat = categories.find(c => c === category) ?? fail('분야를 확인해 주세요.');
    const rank = Number(rankText);
    if (!/^[1-9]\d?$|^100$/.test(rankText)) fail('순위는 1~100으로 입력해 주세요.');
    if (!title || title.length > 160 || !summary || summary.length > 800 || why.length > 500 || !source || source.length > 100) fail('제목·요약·출처 또는 글자 수를 확인해 주세요.');
    if (!['ko','en','ja'].includes(sourceLanguage) || !['KR','JP','GLOBAL','UNSPECIFIED'].includes(region)) fail('원문 언어 또는 지역을 확인해 주세요.');
    if (sourceDate && (!isBriefingDay(sourceDate) || sourceDate > day)) fail('원문 발표일을 확인해 주세요.');
    if (!isBriefingDay(eventDate) || !['available','upcoming'].includes(status) || (eventDate > day) !== (status === 'upcoming')) fail('출시·발생 날짜와 상태를 확인해 주세요.');
    const url = canonicalSource(sourceUrl) ?? fail('출처는 유효한 HTTPS 주소여야 해요.');
    const slot = cat + ':' + rank;
    if (slots.has(slot) || links.has(url)) fail('같은 분야의 순위 또는 같은 원문 주소가 중복돼요.');
    slots.add(slot); links.add(url);
    return {category:cat,rank,title,summary,why,source,url,sourceLanguage,sourceDate,eventDate,status,region};
  });
  items.sort((a,b) => categories.indexOf(a.category) - categories.indexOf(b.category) || a.rank-b.rank);
  return {day,items};
}
