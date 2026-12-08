import test from 'node:test';
import assert from 'node:assert/strict';
import {playsFromExport,summarize,validateSummary,peakHours} from '../src/lib/listening-history.ts';
import {handleApi} from '../worker/api.mjs';
import {createLocalDatabase,applyLocalMigrations} from '../scripts/local-db.mjs';

// Made-up rows in the export's shape; the IP and device fields must not survive.
const row=(ts,title,artist,ms=180000,id='4uLU6hMCjMI75M1A2tKUQC')=>({ts,platform:'android',ms_played:ms,conn_country:'KR',ip_addr:'10.0.0.1',
  master_metadata_track_name:title,master_metadata_album_artist_name:artist,spotify_track_uri:`spotify:track:${id}`,skipped:false});
const rows=[
  row('2024-11-30T09:00:00Z','첫 노래','가수 A'),row('2024-11-30T09:05:00Z','첫 노래','가수 A'),row('2024-11-30T09:10:00Z','짧게 넘김','가수 B',5000),
  row('2025-03-01T10:00:00Z','둘째 노래','가수 B'),row('2025-12-08T00:30:00Z','둘째 노래','가수 B'),
  {ts:'2025-12-08T01:00:00Z',ms_played:600000,episode_name:'팟캐스트',master_metadata_track_name:null},
];

test('export rows keep only what the summary needs',()=>{
  const plays=playsFromExport(rows);
  assert.equal(plays.length,5);
  assert.deepEqual(Object.keys(plays[0]).sort(),['artist','ms','title','track','ts']);
  assert.throws(()=>playsFromExport({}));
});

test('summary counts plays of 30 seconds or more in Korean time',()=>{
  const s=validateSummary(summarize(playsFromExport(rows),'2025-12-09T00:00:00Z'));
  assert.deepEqual(Object.keys(s.years),['2024','2025']);
  assert.equal(s.years['2024'].plays,2);
  assert.equal(s.years['2024'].uniqueTracks,1);
  assert.equal(s.tracks[s.years['2024'].topTracks[0][0]][0],'첫 노래');
  // 2024-11-30 09:00Z is 18:00 on a Saturday in Seoul.
  assert.equal(s.years['2024'].heat[5][18],6);
  assert.equal(s.years['2025'].newTracks,1);
  assert.equal(s.days['12-08'].length,1);
  assert.equal(s.last,'2025-12-08');
  assert.equal(s.forgotten.length,1);
  assert.equal(s.tracks[s.forgotten[0][0]][0],'첫 노래');
  assert.ok(!JSON.stringify(s).includes('10.0.0.1'));
  assert.deepEqual(peakHours(s.years['2024'].heat),{weekday:null,weekend:18,quiet:0});
});

test('summary validation rejects broken shapes',()=>{
  const s=summarize(playsFromExport(rows));
  assert.throws(()=>validateSummary({...s,version:2}));
  assert.throws(()=>validateSummary({...s,forgotten:[[999,1,2024,'2024-12']]}));
  assert.throws(()=>validateSummary({...s,tracks:[['a','b','not-an-id']]}));
});

test('history API stores, reads and deletes the owner summary',async t=>{
  const DB=createLocalDatabase();await applyLocalMigrations(DB);t.after(()=>DB.sqlite.close());
  const env={DB};const origin='https://hub.example';
  const call=(method,body,headers={})=>handleApi(new Request(origin+'/api/music/history',{method,body,headers:{'oai-authenticated-user-id':'owner',...headers}}),env);
  assert.deepEqual(await (await call('GET')).json(),{summary:null});
  const summary=summarize(playsFromExport(rows));
  assert.equal((await call('PUT',JSON.stringify(summary),{'Content-Type':'application/json'})).status,403);
  assert.equal((await call('PUT','{"version":1}',{'Content-Type':'application/json',Origin:origin})).status,400);
  assert.equal((await call('PUT',JSON.stringify(summary),{'Content-Type':'application/json',Origin:origin})).status,200);
  assert.deepEqual((await (await call('GET')).json()).summary,summary);
  assert.equal((await handleApi(new Request(origin+'/api/music/history'),env)).status,401);
  assert.equal((await call('DELETE',undefined,{Origin:origin})).status,200);
  assert.deepEqual(await (await call('GET')).json(),{summary:null});
});

test('cover lookup only accepts Spotify track ids',async()=>{
  const res=await handleApi(new Request('https://hub.example/api/music/history/cover?track=../x',{headers:{'oai-authenticated-user-id':'owner'}}),{});
  assert.equal(res.status,400);
});
