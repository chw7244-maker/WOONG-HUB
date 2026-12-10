import test from 'node:test';
import assert from 'node:assert/strict';
import {playsFromExport,summarize,validateSummary,peakHours} from '../src/lib/listening-history.ts';
import {handleApi} from '../worker/api.mjs';
import {createLocalDatabase,applyLocalMigrations} from '../scripts/local-db.mjs';
import {encryptToken} from '../worker/spotify-auth.mjs';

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

test('mixes keep only songs with a Spotify id, at most 25, and around-today songs from past years',async()=>{
  const {listeningMixes,mixTrackLimit}=await import('../src/lib/listening-history.ts');
  const many=[];
  for(let y=2021;y<=2025;y++)for(let d=1;d<=15;d++){const id=String(y*100+d).padStart(22,'A');many.push(row(`${y}-12-${String(d).padStart(2,'0')}T03:00:00Z`,`노래 ${y}-${d}`,'가수',180000,id));}
  many.push(row('2026-12-07T03:00:00Z','올해 노래','가수',180000,'B'.repeat(22)));
  many.push({...row('2023-12-08T04:00:00Z','아이디 없음','가수'),spotify_track_uri:null});
  const s=validateSummary(summarize(playsFromExport(many),'2026-12-08T00:00:00Z'));
  const mixes=listeningMixes(s,'2026-12-08','2026');
  const around=mixes.find(m=>m.key==='around');
  assert.ok(around.tracks.length<=mixTrackLimit);
  assert.ok(around.tracks.every(t=>s.tracks[t.index][2]&&s.tracks[t.index][0]!=='올해 노래'));
  assert.match(around.tracks[0].note,/12월 8일$/);
  assert.equal(around.title,'12월 이맘때 듣던 노래');
  assert.ok(mixes.every(m=>m.tracks.length<=mixTrackLimit));
});

const jpeg=new Uint8Array([0xff,0xd8,0xff,0xe0,1,2,3,4,5,6]);
function memoryBucket(){
  const items=new Map();
  return {items,
    async get(key){const item=items.get(key);return item?{httpMetadata:item.httpMetadata,body:new Blob([item.bytes]).stream()}:null;},
    async put(key,bytes,{onlyIf,httpMetadata}={}){if(onlyIf?.etagDoesNotMatch==='*'&&items.has(key))return null;items.set(key,{bytes:new Uint8Array(bytes),httpMetadata});return {};}};
}

test('cover lookup retries a busy Spotify, then keeps the picture and serves it from this site',async t=>{
  const DB=createLocalDatabase();await applyLocalMigrations(DB);t.after(()=>DB.sqlite.close());
  const WEBTOON_COVERS=memoryBucket();
  const real=globalThis.fetch;t.after(()=>{globalThis.fetch=real;});
  let oembed=0,images=0;
  globalThis.fetch=async url=>{
    if(String(url).startsWith('https://open.spotify.com/oembed')){oembed++;return oembed===1?new Response('busy',{status:429}):Response.json({thumbnail_url:'https://image-cdn-fa.spotifycdn.com/image/abc'});}
    images++;return new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}});
  };
  const ask=()=>handleApi(new Request('https://hub.example/api/music/history/cover?track='+'A'.repeat(22),{headers:{'oai-authenticated-user-id':'owner'}}),{DB,WEBTOON_COVERS});
  const first=await ask();
  assert.equal(first.status,200);
  assert.equal(first.headers.get('content-type'),'image/jpeg');
  assert.deepEqual(new Uint8Array(await first.arrayBuffer()),jpeg);
  assert.equal(oembed,2);assert.equal(images,1);
  const second=await ask();
  assert.equal(second.status,200);
  assert.deepEqual(new Uint8Array(await second.arrayBuffer()),jpeg);
  assert.equal(oembed,2);assert.equal(images,1);
});

test('when Spotify\'s image server does not answer, the browser is sent to the cover address',async t=>{
  const DB=createLocalDatabase();await applyLocalMigrations(DB);t.after(()=>DB.sqlite.close());
  const real=globalThis.fetch;t.after(()=>{globalThis.fetch=real;});
  globalThis.fetch=async url=>String(url).startsWith('https://open.spotify.com/oembed')?Response.json({thumbnail_url:'https://i.scdn.co/image/abc'}):new Response('down',{status:503});
  const res=await handleApi(new Request('https://hub.example/api/music/history/cover?track='+'C'.repeat(22),{headers:{'oai-authenticated-user-id':'owner'}}),{DB,WEBTOON_COVERS:memoryBucket()});
  assert.equal(res.status,302);
  assert.equal(res.headers.get('location'),'https://i.scdn.co/image/abc');
  assert.equal(res.headers.get('cache-control'),'private, no-store');
});

test('when oEmbed is busy or does not know the track, the owner\'s Spotify connection finds the album cover',async t=>{
  const DB=createLocalDatabase();await applyLocalMigrations(DB);t.after(()=>DB.sqlite.close());
  const env={DB,WEBTOON_COVERS:memoryBucket(),SPOTIFY_TOKEN_ENCRYPTION_KEY:Buffer.alloc(32,7).toString('base64')};
  await DB.prepare('INSERT INTO spotify_connections (user_id,account_id,spotify_user_id,display_name,access_cipher,refresh_cipher,expires_at,scopes,version,updated_at) VALUES (?,?,?,?,?,?,?,?,?,?)')
    .bind('owner','stable-owner','spotify-owner','Owner',await encryptToken(env,'owner','fixture-access'),await encryptToken(env,'owner','fixture-refresh'),Date.now()+3600000,'user-read-private',1,new Date().toISOString()).run();
  const real=globalThis.fetch;t.after(()=>{globalThis.fetch=real;});
  const seen=[];
  globalThis.fetch=async(url,init)=>{
    url=String(url);seen.push(url.split('?')[0]);
    if(url.startsWith('https://open.spotify.com/oembed'))return new Response('busy',{status:url.includes('D'.repeat(22))?429:404});
    if(url.startsWith('https://api.spotify.com/v1/tracks/')){assert.equal(init.headers.Authorization,'Bearer fixture-access');return Response.json({album:{images:[{url:'https://i.scdn.co/image/big',width:640},{url:'https://i.scdn.co/image/mid',width:300}]}});}
    assert.equal(url,'https://i.scdn.co/image/mid');return new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}});
  };
  for(const id of ['D'.repeat(22),'E'.repeat(22)]){
    const res=await handleApi(new Request('https://hub.example/api/music/history/cover?track='+id+'&v=2',{headers:{'oai-authenticated-user-id':'owner'}}),env);
    assert.equal(res.status,200);
    assert.equal(res.headers.get('x-cover-source'),'spotify-api');
  }
  assert.ok(seen.includes('https://api.spotify.com/v1/tracks/'+'E'.repeat(22)));
});

test('the browser can hand back a Spotify cover it found, same origin only',async t=>{
  const DB=createLocalDatabase();await applyLocalMigrations(DB);t.after(()=>DB.sqlite.close());
  const WEBTOON_COVERS=memoryBucket();
  const put=(body,headers={},query='')=>handleApi(new Request('https://hub.example/api/music/history/cover'+query,{method:'PUT',body,headers:{'oai-authenticated-user-id':'owner','Content-Type':'application/json',Origin:'https://hub.example',...headers}}),{DB,WEBTOON_COVERS});
  assert.equal((await put(JSON.stringify({track:'B'.repeat(22),url:'https://evil.example/x.jpg'}))).status,400);
  assert.equal((await put(JSON.stringify({track:'B'.repeat(22),url:'https://i.scdn.co/image/abc'}),{Origin:'https://evil.example'})).status,403);
  assert.equal((await put(JSON.stringify({track:'B'.repeat(22),url:'https://i.scdn.co/image/abc'}))).status,200);
  // The picture's bytes: must really be the image type it claims to be.
  assert.equal((await put(new Uint8Array([1,2,3]),{'Content-Type':'image/jpeg'},'?track='+'B'.repeat(22))).status,415);
  assert.equal((await put(jpeg,{'Content-Type':'image/jpeg',Origin:'https://evil.example'},'?track='+'B'.repeat(22))).status,403);
  assert.equal((await put(jpeg,{'Content-Type':'image/jpeg'},'?track='+'B'.repeat(22))).status,200);
  const real=globalThis.fetch;t.after(()=>{globalThis.fetch=real;});
  globalThis.fetch=async()=>{throw new Error('should not ask Spotify');};
  const res=await handleApi(new Request('https://hub.example/api/music/history/cover?track='+'B'.repeat(22),{headers:{'oai-authenticated-user-id':'owner'}}),{DB,WEBTOON_COVERS});
  assert.equal(res.status,200);
  assert.deepEqual(new Uint8Array(await res.arrayBuffer()),jpeg);
});
