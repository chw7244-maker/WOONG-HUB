import { briefingCsvHeader, briefingCsvLimit, isBriefingDay, parseBriefingCsv, seoulDay } from '../src/lib/briefing-csv.ts';

const json=(data,status=200)=>Response.json(data,{status,headers:{'Cache-Control':'private, no-store','Vary':'Cookie','X-Content-Type-Options':'nosniff'}});
async function readCsv(request) {
  if (Number(request.headers.get('Content-Length')) > briefingCsvLimit) throw new Error('too_large');
  const reader=request.body?.getReader();
  if (!reader) return '';
  const decode=new TextDecoder('utf-8',{fatal:true});
  let size=0, csv='';
  try {
    while (true) {
      const {value,done}=await reader.read();
      if (done) return csv+decode.decode();
      size+=value.byteLength;
      if (size>briefingCsvLimit) throw new Error('too_large');
      csv+=decode.decode(value,{stream:true});
    }
  } catch (error) { await reader.cancel().catch(()=>{}); throw error; }
}

async function csvDocument(request) {
  if (request.headers.get('Content-Type')?.split(';',1)[0]?.trim().toLowerCase()!=='text/csv') return {response:json({error:'csv_required'},415)};
  let csv;
  try { csv=await readCsv(request); }
  catch (error) { return {response:error.message==='too_large'?json({error:'too_large'},413):json({error:'invalid_encoding'},400)}; }
  try { return {briefing:parseBriefingCsv(csv)}; }
  catch (error) { return {response:json({error:'invalid_csv',message:error.message},400)}; }
}

const automatedTable = 'news_briefing_automated';
const findAutomated = (db,day)=>db.prepare('SELECT document FROM '+automatedTable+' WHERE day=?').bind(day).first();

async function serviceAuthorized(request,env) {
  const expected=env.NEWS_BRIEFING_WRITER_SHA256, key=request.headers.get('X-Woong-Briefing-Key');
  if (!expected || !/^[a-f0-9]{64}$/.test(expected) || !key || key.length<24 || key.length>1024 ||
      request.headers.has('oai-authenticated-user-id') || request.headers.has('Origin')) return false;
  const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(key)));
  let mismatch=0;
  for(let i=0;i<bytes.length;i++) mismatch|=bytes[i]^parseInt(expected.slice(i*2,i*2+2),16);
  return mismatch===0;
}

// Shared, owner-private content only. This service never receives or impersonates a visitor.
export async function handleAutomatedBriefing(request,env,now=new Date()) {
  if (env.NEWS_BRIEFING_CSV!=='1' || !env.NEWS_BRIEFING_WRITER_SHA256) return json({error:'not_found'},404);
  if (!await serviceAuthorized(request,env)) return json({error:'authentication_required'},401);
  if (!env.DB) return json({error:'database_unavailable'},503);
  const today=seoulDay(now), url=new URL(request.url);
  try {
    if (request.method==='GET') {
      if (url.searchParams.get('format')==='contract') return json({today,header:briefingCsvHeader,contentType:'text/csv; charset=utf-8',
        categories:['games','audio-music','music'],languages:['ko','en','ja'],regions:['KR','JP','GLOBAL','UNSPECIFIED'],
        statuses:['available','upcoming'],maxItems:100,maxBytes:briefingCsvLimit});
      const day=url.searchParams.get('day')??today;
      if (!isBriefingDay(day)) return json({error:'invalid_day'},400);
      const row=await findAutomated(env.DB,day);
      const items=row ? JSON.parse(row.document).items : [];
      return json({day,today,result:row?'published':'empty',count:items.length,
        categories:items.reduce((counts,item)=>(counts[item.category]=(counts[item.category]??0)+1,counts),{}),
        sourceUrls:items.map(item=>item.url)});
    }
    if (request.method!=='PUT') return json({error:'method_not_allowed'},405);
    const {response,briefing}=await csvDocument(request);
    if (response) return response;
    const {day,items}=briefing;
    if (day!==today) return json({error:'today_only',today},422);
    const document=JSON.stringify(briefing);
    const result=await env.DB.prepare('INSERT INTO '+automatedTable+' (day,document,created_at) VALUES (?,?,?) ON CONFLICT(day) DO NOTHING')
      .bind(day,document,now.toISOString()).run();
    if(result.meta.changes===1) return json({day,count:items.length,result:'saved'},201);
    const existing=await findAutomated(env.DB,day);
    return existing?.document===document ? json({day,count:items.length,result:'unchanged'})
      : json({day,error:'day_conflict'},409);
  } catch {
    return json({error:'briefing_unavailable'},503);
  }
}

export async function handleBriefing(request,env) {
  if (env.NEWS_BRIEFING_CSV!=='1') return json({error:'not_found'},404);
  const user=request.headers.get('oai-authenticated-user-id');
  if (!user || user.length>200) return json({error:'authentication_required'},401);
  if (!env.DB) return json({error:'database_unavailable'},503);
  const url=new URL(request.url);
  const find=(day)=>env.DB.prepare('SELECT document FROM news_briefing_uploads WHERE user_id=? AND day=?').bind(user,day).first();
  try {
    if (request.method==='GET') {
      const day=url.searchParams.get('day')??seoulDay();
      if (!isBriefingDay(day)) return json({error:'invalid_day'},400);
      const row=await find(day);
      if (row) return json({day,briefing:JSON.parse(row.document),source:'manual'});
      const automated = env.NEWS_BRIEFING_WRITER_SHA256 ? await findAutomated(env.DB,day) : null;
      return json({day,briefing:automated?JSON.parse(automated.document):null,...(automated?{source:'automated'}:{})});
    }
    if (request.method!=='PUT') return json({error:'method_not_allowed'},405);
    if (request.headers.get('Origin')!==url.origin || request.headers.get('Sec-Fetch-Site')==='cross-site') return json({error:'origin_not_allowed'},403);
    const {response,briefing}=await csvDocument(request);
    if (response) return response;
    const {day}=briefing, document=JSON.stringify(briefing);
    // One atomic insert for the entire day. Published days are immutable in this first version.
    const result=await env.DB.prepare('INSERT INTO news_briefing_uploads (user_id,day,document,created_at) VALUES (?,?,?,?) ON CONFLICT(user_id,day) DO NOTHING')
      .bind(user,day,document,new Date().toISOString()).run();
    if(result.meta.changes===1) return json({day,briefing,source:'manual',result:'saved'},201);
    const existing=await find(day);
    return existing?.document===document
      ? json({day,briefing,source:'manual',result:'unchanged'})
      : json({error:'day_conflict'},409);
  } catch {
    return json({error:'briefing_unavailable'},503);
  }
}
