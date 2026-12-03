import assert from 'node:assert/strict';
import test from 'node:test';
import {createLocalDatabase,applyLocalMigrations} from '../scripts/local-db.mjs';
import {handleApi} from '../worker/api.mjs';
import {parseBriefingCsv,seoulDay,briefingCsvLimit} from '../src/lib/briefing-csv.ts';

const root='https://hub.example';
const path='/api/news/briefing';
const env={NEWS_BRIEFING_CSV:'1'};
const header='schema_version,brief_date,category,rank,title_ko,summary_ko,why_it_matters_ko,source_name,source_url,source_language,source_published_date,event_date,event_status,region';
const first='1,2026-12-03,games,1,게임 소식,"쉼표, ""따옴표"" 설명",읽을 이유,공식 출처,https://example.com/game?utm_source=test#part,en,2026-12-02,2026-12-03,available,GLOBAL';
const second='1,2026-12-03,music,1,신보,신보 내용,들어볼 이유,레이블,https://example.com/music,ja,,2026-12-04,upcoming,JP';
const csv='\uFEFF'+[header,first,second].join('\r\n')+'\r\n';
const get=(day='2026-12-03',user='owner')=>request('GET',path+'?day='+day,undefined,user);
function request(method,p=path,body,user='owner',origin=root,type='text/csv') {
  return new Request(root+p,{method,headers:{...(user?{'oai-authenticated-user-id':user}:{}),Origin:origin,'Content-Type':type},...(body!==undefined?{body}:{})});
}
async function fixture(t) {
  const DB=createLocalDatabase();t.after(()=>DB.sqlite.close());await applyLocalMigrations(DB);
  return {DB,...env};
}
test('briefing CSV supports UTF-8 BOM, CRLF, escaped quotes and source normalization',()=>{
  const value=parseBriefingCsv(csv);
  assert.equal(value.day,'2026-12-03');
  assert.equal(value.items[0].summary,'쉼표, "따옴표" 설명');
  assert.equal(value.items[0].url,'https://example.com/game');
  assert.equal(value.items[1].status,'upcoming');
  assert.equal(seoulDay(new Date('2026-12-02T15:00:00Z')),'2026-12-03');
});
test('briefing CSV rejects invalid dates, malformed quoting, duplicate URLs and ranks',()=>{
  for (const bad of [
    csv.replaceAll('2026-12-03','2026-02-30'),
    csv.replace('https://example.com/game','javascript:alert(1)'),
    csv.replace('https://example.com/music','https://example.com/game'),
    csv.replace('music,1','games,1'),
    csv.replace('music,1','music,0'),
    csv.replace('upcoming','available'),
    csv.replace('"쉼표, ""따옴표"" 설명"','"닫히지 않은 따옴표'),
    csv.replace('music,1','somewhere,1'),
    csv.replace(second,second.replace('12-03','12-04')),
    csv+'x'.repeat(briefingCsvLimit),
  ]) assert.throws(()=>parseBriefingCsv(bad));
});
test('briefing route is opt-in and requires authenticated identity and same-origin writes',async t=>{
  const e=await fixture(t);
  assert.equal((await handleApi(get(),{DB:e.DB})).status,404);
  assert.equal((await handleApi(get('2026-12-03',''),e)).status,401);
  assert.equal((await handleApi(request('PUT',path,csv,'owner','https://another.example'),e)).status,403);
  assert.equal((await handleApi(request('PUT',path,csv,'owner',root,'application/json'),e)).status,415);
  assert.equal((await handleApi(request('PUT',path,'x'.repeat(briefingCsvLimit+1)),e)).status,413);
  assert.equal((await handleApi(request('PUT',path,new Uint8Array([0xc3,0x28])),e)).status,400);
  assert.equal((await handleApi(get('2026-02-30'),e)).status,400);
  assert.equal((await (await handleApi(get(),e)).json()).briefing,null);
});
test('one brief per account/day, duplicate import is harmless and conflicting content stays unchanged',async t=>{
  const e=await fixture(t);
  const put=(value,user='owner')=>handleApi(request('PUT',path,value,user),e);
  const invalid=csv.replace('https://example.com/music','file:///test');
  assert.equal((await put(invalid)).status,400);
  assert.equal((await (await handleApi(get(),e)).json()).briefing,null);
  e.DB.sqlite.exec(`INSERT INTO daily_briefings VALUES ('2026-12-03','games','{}','now');
    INSERT INTO news_articles VALUES ('fixture','기존 기사','https://example.com/old','테스트','https://example.com','요약','now','now','now','[]','ko');
    INSERT INTO news_user_states VALUES ('owner','fixture',0,1,0,'now');`);
  const created=await put(csv);assert.equal(created.status,201);
  assert.equal((await created.json()).briefing.items.length,2);
  const again=await put(csv);assert.equal(again.status,200);
  assert.equal((await again.json()).result,'unchanged');
  assert.equal((await put(csv.replace('게임 소식','다른 게임'))).status,409);
  assert.equal((await (await handleApi(get('2026-12-03','another'),e)).json()).briefing,null);
  assert.equal((await (await handleApi(get(),e)).json()).briefing.items[0].title,'게임 소식');
  assert.equal(e.DB.sqlite.prepare('SELECT count(*) AS n FROM news_briefing_uploads').get().n,1);
  assert.equal(e.DB.sqlite.prepare('SELECT is_saved FROM news_user_states').get().is_saved,1);
  assert.equal(e.DB.sqlite.prepare('SELECT title FROM news_articles').get().title,'기존 기사');
  assert.equal(e.DB.sqlite.prepare('SELECT document FROM daily_briefings').get().document,'{}');
});
