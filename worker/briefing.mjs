import { briefingCsvLimit, isBriefingDay, parseBriefingCsv, seoulDay } from '../src/lib/briefing-csv.ts';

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
      return json({day,briefing:row?JSON.parse(row.document):null});
    }
    if (request.method!=='PUT') return json({error:'method_not_allowed'},405);
    if (request.headers.get('Origin')!==url.origin || request.headers.get('Sec-Fetch-Site')==='cross-site') return json({error:'origin_not_allowed'},403);
    if (request.headers.get('Content-Type')?.split(';',1)[0]?.trim().toLowerCase()!=='text/csv') return json({error:'csv_required'},415);
    let csv;
    try { csv=await readCsv(request); }
    catch (error) { return error.message==='too_large'?json({error:'too_large'},413):json({error:'invalid_encoding'},400); }
    let briefing;
    try { briefing=parseBriefingCsv(csv); }
    catch (error) { return json({error:'invalid_csv',message:error.message},400); }
    const {day}=briefing, document=JSON.stringify(briefing);
    // One atomic insert for the entire day. Published days are immutable in this first version.
    const result=await env.DB.prepare('INSERT INTO news_briefing_uploads (user_id,day,document,created_at) VALUES (?,?,?,?) ON CONFLICT(user_id,day) DO NOTHING')
      .bind(user,day,document,new Date().toISOString()).run();
    if(result.meta.changes===1) return json({day,briefing,result:'saved'},201);
    const existing=await find(day);
    return existing?.document===document
      ? json({day,briefing,result:'unchanged'})
      : json({error:'day_conflict'},409);
  } catch {
    return json({error:'briefing_unavailable'},503);
  }
}
