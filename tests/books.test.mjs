import assert from 'node:assert/strict';
import test from 'node:test';
import { handleBookSearch } from '../worker/books.mjs';
import { handleBookCoverLookup } from '../worker/reading.mjs';
import { handleApi } from '../worker/api.mjs';
import { archiveNewReadingCovers } from '../worker/reading-cover.mjs';
import { createLocalDatabase, applyLocalMigrations } from '../scripts/local-db.mjs';
import { initial, validateData } from '../src/lib/store.ts';
import { mergeData } from '../src/lib/merge.ts';
import { daumBookCoverSource, nationalLibraryCoverSource } from '../src/lib/reading.ts';
import { watchCoverUrl } from '../src/lib/watch.ts';

const env = {NL_ISBN_API_KEY:'fixture-secret-9780'};
const origin = 'https://hub.example';
const isbn = '9788954663304';
const editionIsbn = '9788936434267';
const cover = 'https://www.nl.go.kr/seoji/cover/book.jpg';
const authenticated = {'oai-authenticated-user-id':'reader'};
const search = (field,q,headers=authenticated) => new Request(origin+'/api/watch/books?'+new URLSearchParams({field,q}),{headers});
const entry = (id, number=isbn, metadata={}) => ({id,kind:'watch',title:'책',detail:'독서 메모',category:'',status:'',url:'',date:'',
  done:false,createdAt:'2026-12-03T00:00:00Z',watch:{type:'book',status:'watching',progress:30,
    updatedAt:'2026-12-03T00:00:00Z',isbn:number,...metadata}});
const data = (...entries) => ({...initial,entries});

test('ISBN API sends documented fields and prioritizes the exact edition', async () => {
  const result = await handleBookSearch(search('isbn','8954663303'),env,async (input, options) => {
    const url = new URL(input);
    assert.equal(url.origin+url.pathname,'https://www.nl.go.kr/seoji/SearchApi.do');
    assert.deepEqual(Object.fromEntries(url.searchParams),{cert_key:env.NL_ISBN_API_KEY,result_style:'json',page_no:'1',page_size:'10',isbn});
    assert.equal(options.redirect,'manual');
    assert.equal(options.cache,undefined);
    assert.equal(options.cf.cacheTtl,0);
    return Response.json({TOTAL_COUNT:'4',docs:[
      {TITLE:'다른 판본',EA_ISBN:editionIsbn,AUTHOR:'김 작가',PUBLISHER:'출판사',EDITION_STMT:'개정판',FORM:'전자책'},
      {TITLE:'정확한 판본',EA_ISBN:isbn,EDITION_STMT:'초판',TITLE_URL:cover.replace('https:','http:')},
      {TITLE:'중복',EA_ISBN:isbn},
      {TITLE:'잘못된 표지',TITLE_URL:'https://www.nl.go.kr.evil.example/cover.jpg'},
    ]});
  });
  assert.equal(result.status,200);
  assert.equal(result.headers.get('Cache-Control'),'private, no-store');
  const {items} = await result.json();
  assert.deepEqual(items.map(item=>item.title),['정확한 판본','다른 판본','잘못된 표지']);
  assert.equal(items[0].thumbnail,cover);
  assert.equal(items[1].edition,'개정판');
  assert.equal(items[1].format,'전자책');
  assert.equal(items[1].thumbnail,undefined);
  assert.equal(items[2].thumbnail,undefined);
});

test('ISBN API maps title and author searches and returns safe failures', async () => {
  for (const field of ['title','author']) {
    const result = await handleBookSearch(search(field,'이름'),env,(input)=>{
      const url = new URL(input);
      assert.equal(url.searchParams.get(field),'이름');
      return Response.json({TOTAL_COUNT:'0',docs:[]});
    });
    assert.deepEqual(await result.json(),{items:[]});
  }
  const never = () => assert.fail('a rejected request must not reach the provider');
  assert.equal((await handleBookSearch(search('title','책',{}),env,never)).status,401);
  assert.equal((await handleBookSearch(search('isbn','책'),env,never)).status,400);
  assert.deepEqual(await (await handleBookSearch(search('title','책'),{},never)).json(),{error:'catalog_not_connected'});
  const rejected = await handleBookSearch(search('title','책'),env,async ()=>Response.json({ERROR_CODE:'011',ERROR_MSG:env.NL_ISBN_API_KEY}));
  assert.deepEqual(await rejected.json(),{error:'catalog_key_rejected'});
  const failed = await handleBookSearch(search('title','책'),env,async ()=>{throw new Error(env.NL_ISBN_API_KEY);});
  assert.deepEqual(await failed.json(),{error:'catalog_failed'});
  let calls = 0;
  const redirected = await handleBookSearch(search('title','책'),env,async ()=>{
    calls++;
    return new Response(null,{status:302,headers:{Location:'https://example.com/redirect'}});
  });
  assert.equal(calls,1);
  assert.deepEqual(await redirected.json(),{error:'catalog_failed'});
});

test('national library cover round-trips as a direct URL and does not enter the image archive', async () => {
  const previous = entry('legacy',isbn,{readingCoverUrl:'https://search1.kakaocdn.net/old.jpg'});
  const next = {...previous,watch:{...previous.watch,edition:'개정판',readingCoverUrl:cover,readingCoverSource:nationalLibraryCoverSource}};
  const restored = validateData(JSON.parse(JSON.stringify(data(next)))).entries[0];
  assert.equal(watchCoverUrl(restored.watch,restored),cover);
  assert.equal(restored.watch.readingCoverSource,nationalLibraryCoverSource);
  assert.equal(restored.watch.edition,'개정판');
  assert.equal(restored.watch.progress,30);
  assert.equal(restored.detail,'독서 메모');
  assert.throws(()=>validateData(data({...next,watch:{...next.watch,readingCoverUrl:'https://www.nl.go.kr/cover?cert_key=hidden'}})));
  const accessed = [];
  const bucket = {head:async key=>accessed.push(key)};
  await archiveNewReadingCovers(bucket,'reader',[previous],[restored],async url=>accessed.push(url));
  assert.deepEqual(accessed,[]);
  const withoutCover = entry('missing',editionIsbn,{readingCoverHidden:true});
  assert.equal(watchCoverUrl(withoutCover.watch,withoutCover),'');
});

test('a missing or broken book cover can be replaced only by the same ISBN edition', async () => {
  const firstEdition = '9788932907598';
  const revisedEdition = '9788932923864';
  const correct = 'https://search1.kakaocdn.net/cover-2023.jpg';
  const headers = authenticated;
  const request = new Request(origin+'/api/watch/book-cover?isbn='+revisedEdition,{headers});
  const key = {KAKAO_REST_API_KEY:'fixture-kakao'};
  const result = await handleBookCoverLookup(request,key,(input,options)=>{
    const url=new URL(input);
    assert.equal(url.origin+url.pathname,'https://dapi.kakao.com/v3/search/book');
    assert.equal(url.searchParams.get('query'),revisedEdition);
    assert.equal(url.searchParams.get('target'),'isbn');
    assert.equal(options.headers.Authorization,'KakaoAK fixture-kakao');
    return Response.json({documents:[
      {isbn:firstEdition,thumbnail:'https://search1.kakaocdn.net/cover-2007.jpg'},
      {isbn:'8932923868',thumbnail:correct},
    ]});
  });
  assert.deepEqual(await result.json(),{cover:{url:correct,source:daumBookCoverSource}});
  const noMatch = await handleBookCoverLookup(request,key,()=>Response.json({documents:[
    {isbn:firstEdition,thumbnail:'https://search1.kakaocdn.net/cover-2007.jpg'},
    {isbn:revisedEdition,thumbnail:'https://www.nl.go.kr/not-a-daum-cover.jpg'},
  ]}));
  assert.deepEqual(await noMatch.json(),{cover:null});
  const missing = await handleBookCoverLookup(request,{},()=>assert.fail('missing key should not call upstream'));
  assert.deepEqual(await missing.json(),{cover:null});

  const stored = validateData(data(entry('edition',revisedEdition,{readingCoverUrl:correct,readingCoverSource:daumBookCoverSource}))).entries[0];
  assert.equal(watchCoverUrl(stored.watch,stored),correct);
  assert.throws(()=>validateData(data(entry('edition',revisedEdition,{readingCoverUrl:cover,readingCoverSource:daumBookCoverSource}))));
  const calls=[];
  await archiveNewReadingCovers({head:async key=>calls.push(key)},'reader',[],[stored],async url=>calls.push(url));
  assert.deepEqual(calls,[]);
});

test('the hub rejects new duplicate ISBNs and preserves existing records and distinct editions', async t => {
  const DB=createLocalDatabase();
  t.after(()=>DB.sqlite.close());
  await applyLocalMigrations(DB);
  const save = (revision,mutationId,...entries) => handleApi(new Request(origin+'/api/hub',{method:'PUT',
    headers:{...authenticated,Origin:origin,'Content-Type':'application/json'},
    body:JSON.stringify({expectedRevision:revision,mutationId,data:data(...entries)})}),{DB});
  const saved = entry('first');
  assert.equal((await save(0,'first',saved)).status,200);
  const duplicate = await save(1,'duplicate',saved,entry('second','8954663303'));
  assert.equal(duplicate.status,409);
  assert.deepEqual(await duplicate.json(),{error:'duplicate_book_isbn'});
  const different = entry('other-edition',editionIsbn);
  assert.equal((await save(1,'another',saved,different)).status,200);
  const response = await handleApi(new Request(origin+'/api/hub',{headers:authenticated}),{DB});
  assert.deepEqual((await response.json()).data.entries.map(item=>item.id),['first','other-edition']);

  const legacy = [entry('old-1'),entry('old-2','8954663303')];
  DB.sqlite.prepare('UPDATE hub_documents SET data=? WHERE user_id=?').run(JSON.stringify(data(...legacy)),'reader');
  const changed = {...legacy[0],detail:'기존 메모를 수정'};
  assert.equal((await save(2,'legacy-edit',changed,legacy[1])).status,200);
});

test('concurrent registrations merge into the saved edition while preserving other ISBNs', () => {
  const existing = entry('server');
  const other = entry('other',editionIsbn);
  const merged = mergeData(data(),data(entry('local','8954663303'),other),data(existing));
  assert.deepEqual(merged.data.entries.map(value=>value.id),['other','server']);
  assert.ok(merged.conflicts > 0);
});
