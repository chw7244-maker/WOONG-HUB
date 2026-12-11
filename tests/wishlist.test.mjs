import test from 'node:test';
import assert from 'node:assert/strict';
import {handleWishlist,fetchableUrl,claimDailyCheck,runDailyCheck} from '../worker/wishlist.mjs';
import {readProductPage,priceStats,dropPercent,validateWishInput,shopName,parsePrice} from '../src/lib/wishlist.ts';
import {createLocalDatabase,applyLocalMigrations} from '../scripts/local-db.mjs';

const origin='https://hub.example';
const req=(path,{method='GET',body,headers={}}={})=>new Request(origin+path,{method,body:body===undefined?undefined:JSON.stringify(body),headers:{'oai-authenticated-user-id':'owner','Content-Type':'application/json',Origin:origin,...headers}});
async function setup(){const DB=createLocalDatabase();await applyLocalMigrations(DB);return {DB};}
const item=(over={})=>({id:'hd660',title:'젠하이저 HD 660S2 오픈형 헤드폰',url:'https://shop.example/p/1',shop:'예시 상점',category:'오디오',status:'buy',favorite:true,targetPrice:650000,memo:'',price:799000,imageUrl:'',...over});
const page=price=>`<html><head><title>x</title><meta property="og:title" content="HD 660S2"><meta property="og:image" content="https://img.example/a.jpg"><meta property="og:site_name" content="예시 상점">
<script type="application/ld+json">{"@context":"https://schema.org","@type":"Product","name":"젠하이저 HD 660S2","offers":{"@type":"Offer","price":"${price}","priceCurrency":"KRW"}}</script></head><body></body></html>`;
const htmlResponse=html=>new Response(html,{headers:{'Content-Type':'text/html; charset=utf-8'}});

test('shop pages give name, picture and price',()=>{
  const found=readProductPage(page(749000),'https://shop.example/p/1');
  assert.deepEqual(found,{title:'젠하이저 HD 660S2',image:'https://img.example/a.jpg',price:749000,shop:'예시 상점'});
  const meta=readProductPage('<meta property="product:price:amount" content="259,000"><meta property="og:title" content="뉴발란스 993">','https://www.musinsa.com/products/1');
  assert.equal(meta.price,259000);assert.equal(meta.shop,'무신사');
  assert.equal(readProductPage('<script>{"discountedSalePrice":529000}</script>','https://smartstore.naver.com/a/products/1').price,529000);
  assert.equal(parsePrice('1,234,000원'),1234000);assert.equal(parsePrice('abc'),null);
  assert.equal(shopName('https://m.coupang.com/vp/products/1'),'쿠팡');
});

test('server never fetches local or bare-IP addresses',()=>{
  assert.equal(fetchableUrl('http://localhost:3000/'),'');
  assert.equal(fetchableUrl('http://127.0.0.1/'),'');
  assert.equal(fetchableUrl('http://intranet/'),'');
  assert.equal(fetchableUrl('https://www.coupang.com/vp/products/1'),'https://www.coupang.com/vp/products/1');
});

test('price stats: low, high, average and the days it changed',()=>{
  const points=[{day:'2026-11-01',price:800000,source:'page'},{day:'2026-11-02',price:800000,source:'page'},{day:'2026-11-05',price:720000,source:'page'},{day:'2026-11-09',price:790000,source:'manual'}];
  const s=priceStats(points);
  assert.equal(s.low.price,720000);assert.equal(s.high.price,800000);assert.equal(s.average,778000);
  assert.deepEqual(s.changes,[{day:'2026-11-09',price:790000,diff:70000},{day:'2026-11-05',price:720000,diff:-80000}]);
  assert.equal(dropPercent({price:529000,previousPrice:575000}),8);
  assert.equal(dropPercent({price:600000,previousPrice:575000}),null);
});

test('item validation rejects bad fields',()=>{
  assert.equal(validateWishInput(item()).price,799000);
  assert.throws(()=>validateWishInput(item({status:'maybe'})));
  assert.throws(()=>validateWishInput(item({url:'javascript:alert(1)'})));
  assert.throws(()=>validateWishInput(item({price:-1})));
  assert.throws(()=>validateWishInput(item({id:'../x'})));
});

test('save, record prices, check now, history and delete',async()=>{
  const env=await setup();let shopPrice=749000;
  const fetcher=async url=>String(url).startsWith('https://shop.example')?htmlResponse(page(shopPrice)):new Response('no',{status:404});
  let r=await handleWishlist(req('/api/wishlist/item',{method:'PUT',body:{item:item(),priceFromPage:true}}),env,null,fetcher);
  assert.equal(r.status,200);let body=await r.json();
  assert.equal(body.items.length,1);assert.equal(body.items[0].priceSource,'page');
  r=await handleWishlist(req('/api/wishlist/check?id=hd660',{method:'POST'}),env,null,fetcher);
  body=await r.json();assert.equal(body.found,true);
  // Same day: the day's price is replaced, so no change is counted yet.
  assert.equal(body.items[0].price,749000);assert.equal(body.items[0].previousPrice,null);
  await env.DB.prepare("UPDATE wish_prices SET day='2026-01-01' WHERE item_id='hd660'").run();
  shopPrice=699000;
  body=await (await handleWishlist(req('/api/wishlist/check?id=hd660',{method:'POST'}),env,null,fetcher)).json();
  assert.equal(body.items[0].price,699000);assert.equal(body.items[0].previousPrice,749000);
  const history=await (await handleWishlist(req('/api/wishlist/history?id=hd660'),env,null,fetcher)).json();
  assert.equal(history.points.length,2);
  // Typing a new price keeps it as a hand-entered price in the record.
  body=await (await handleWishlist(req('/api/wishlist/item',{method:'PUT',body:{item:item({price:650000})}}),env,null,fetcher)).json();
  assert.equal(body.items[0].priceSource,'manual');
  const other=await handleWishlist(new Request(origin+'/api/wishlist/item?id=hd660',{method:'DELETE',headers:{'oai-authenticated-user-id':'owner',Origin:'https://evil.example'}}),env,null,fetcher);
  assert.equal(other.status,403);
  body=await (await handleWishlist(req('/api/wishlist/item?id=hd660',{method:'DELETE'}),env,null,fetcher)).json();
  assert.equal(body.items.length,0);
  assert.equal((await env.DB.prepare('SELECT COUNT(*) AS n FROM wish_prices').first()).n,0);
});

test('a refused shop page leaves an error and a typed price is kept',async()=>{
  const env=await setup();
  const fetcher=async()=>new Response('blocked',{status:403});
  await handleWishlist(req('/api/wishlist/item',{method:'PUT',body:{item:item({price:null})}}),env,null,fetcher);
  let body=await (await handleWishlist(req('/api/wishlist/check?id=hd660',{method:'POST'}),env,null,fetcher)).json();
  assert.equal(body.found,false);assert.equal(body.items[0].checkError,'blocked');
  body=await (await handleWishlist(req('/api/wishlist/item',{method:'PUT',body:{item:item({price:705000})}}),env,null,fetcher)).json();
  assert.equal(body.items[0].price,705000);assert.equal(body.items[0].priceSource,'manual');
  const preview=await (await handleWishlist(req('/api/wishlist/preview',{method:'POST',body:{url:'https://www.coupang.com/vp/products/1'}}),env,null,fetcher)).json();
  assert.deepEqual(preview,{error:'blocked',shop:'쿠팡'});
});

test('daily check runs once a day per owner',async()=>{
  const env=await setup();const now=Date.parse('2026-12-11T00:00:00Z');
  assert.equal(await claimDailyCheck(env.DB,'owner',now),true);
  assert.equal(await claimDailyCheck(env.DB,'owner',now+60000),false);
  await env.DB.prepare('UPDATE wish_sync SET lease_until=0').run();
  assert.equal(await claimDailyCheck(env.DB,'owner',now+2*3600000),false);
  assert.equal(await claimDailyCheck(env.DB,'owner',now+21*3600000),true);
  await handleWishlist(req('/api/wishlist/item',{method:'PUT',body:{item:item({price:null})}}),env,null,async()=>htmlResponse(page(700000)));
  await runDailyCheck(env,'owner',async()=>htmlResponse(page(700000)),async()=>{});
  const row=await env.DB.prepare('SELECT price, price_source FROM wish_items').first();
  assert.deepEqual({...row},{price:700000,price_source:'page'});
});

test('photos by name come from Daum image search and need the Kakao key',async()=>{
  const env=await setup();const calls=[];
  const fetcher=async(url,init)=>{calls.push([String(url),init?.headers?.Authorization]);return Response.json({documents:[
    {image_url:'https://img.shop.example/a.jpg',thumbnail_url:'https://search1.kakaocdn.net/a',display_sitename:'예시몰',doc_url:'https://shop.example/a'},
    {image_url:'https://img.shop.example/a.jpg',thumbnail_url:'https://search1.kakaocdn.net/a2',display_sitename:'',doc_url:'https://shop.example/a'},
    {image_url:'http://old.example/b.jpg',thumbnail_url:'https://search1.kakaocdn.net/b',display_sitename:'',doc_url:'https://www.blog.example/b'},
    {image_url:'https://127.0.0.1/c.jpg',thumbnail_url:'http://search1.kakaocdn.net/c',display_sitename:'x',doc_url:'https://x.example'},
  ]});};
  let body=await (await handleWishlist(req('/api/wishlist/photos?q=소니'),env,null,fetcher)).json();
  assert.deepEqual(body,{error:'no_key'});assert.equal(calls.length,0);
  env.KAKAO_REST_API_KEY='kakao';
  body=await (await handleWishlist(req('/api/wishlist/photos?q=%20소니%20%20WH-1000XM6%20'),env,null,fetcher)).json();
  assert.deepEqual(body.photos,[
    {url:'https://img.shop.example/a.jpg',thumb:'https://search1.kakaocdn.net/a',site:'예시몰'},
    {url:'https://search1.kakaocdn.net/b',thumb:'https://search1.kakaocdn.net/b',site:'blog.example'},
  ]);
  assert.match(calls[0][0],/^https:\/\/dapi\.kakao\.com\/v2\/search\/image\?query=%EC%86%8C%EB%8B%88\+WH-1000XM6&/);
  assert.equal(calls[0][1],'KakaoAK kakao');
  assert.equal((await handleWishlist(req('/api/wishlist/photos?q='),env,null,fetcher)).status,400);
  assert.equal((await handleWishlist(req('/api/wishlist/photos?q=a',{headers:{'Sec-Fetch-Site':'cross-site'}}),env,null,fetcher)).status,403);
  const refused=async()=>new Response('',{status:401});
  assert.deepEqual(await (await handleWishlist(req('/api/wishlist/photos?q=a'),env,null,refused)).json(),{error:'key_rejected'});
});

test('a found photo that refuses the server is kept from its search thumbnail',async()=>{
  const env=await setup();const kept=new Map();
  env.WEBTOON_COVERS={put:async(key,bytes)=>{kept.set(key,bytes);},get:async()=>null};
  const jpeg=new Uint8Array([0xff,0xd8,0xff,0xe0,0,16,74,70,73,70,0,1,1,0,0,1,0,1,0,0,0xff,0xd9]);
  const fetcher=async url=>String(url).startsWith('https://search1.kakaocdn.net')?new Response(jpeg,{headers:{'Content-Type':'image/jpeg'}}):new Response('no',{status:403});
  const body=await (await handleWishlist(req('/api/wishlist/item',{method:'PUT',body:{item:item({imageUrl:'https://img.shop.example/a.jpg'}),imageFallback:'https://search1.kakaocdn.net/a'}}),env,null,fetcher)).json();
  assert.equal(kept.size,1);assert.equal(body.items[0].hasImage,true);assert.equal(body.items[0].imageUrl,'https://img.shop.example/a.jpg');
});
