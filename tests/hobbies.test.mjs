import assert from 'node:assert/strict';
import test from 'node:test';
import { advanceWatch, animeSeasonLabel, catalogLink, watchCoverUrl, watchSeasonLabel, koreanWeekday, progressLabel, recordBookPage, restoreWatchProgress, validateWatch, watchingNow, watchStatusLabels, watchTypeFilter, weeklyWatchPlan } from '../src/lib/watch.ts';
import { initial, todayKST, validateData } from '../src/lib/store.ts';
import { mergeData } from '../src/lib/merge.ts';
import { searchEntries } from '../src/lib/search.ts';
import { clubFixtures, handleFootball, leagueTable, premierLeagueSeason } from '../worker/football.mjs';
import { handleWatchSearch, handleWatchSeasons } from '../worker/watch.mjs';
import { handleWeather } from '../worker/weather.mjs';
import { clubName, competitionName, fixtureCalendarHref, isLeagueMatch, footballSourceId, saveFixture, savedFixtureEvents, withParticle } from '../src/lib/football.ts';
import { readFootballCache, writeFootballCache } from '../src/lib/football-cache.ts';
import { dashboardDay, dashboardEvents, nextDashboardEvent } from '../src/lib/home-dashboard.ts';
import { hobbyCards } from '../src/lib/hobby-library.ts';
import { emptyGame } from '../src/lib/games.ts';
import { emptyMusic } from '../src/lib/music.ts';
import { createLocalDatabase, applyLocalMigrations } from '../scripts/local-db.mjs';
import { handleApi } from '../worker/api.mjs';

const request = path => new Request(`https://hub.example${path}`, { headers: { 'oai-authenticated-user-id': 'owner' } });
const day = Date.parse('2026-11-18T10:00:00Z');
const feed = `BEGIN:VCALENDAR\r\nBEGIN:VEVENT\r\nUID:game-1\r\nDTSTART:20261121T123000Z\r\nSUMMARY:Manchester City v Fulham - Premier\r\n League\r\nSEQUENCE:0\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:game-1\r\nDTSTART:20261121T200000Z\r\nSUMMARY:Manchester City v Fulham - Premier League\r\nSTATUS:TENTATIVE\r\nSEQUENCE:1\r\nEND:VEVENT\r\nBEGIN:VEVENT\r\nUID:game-2\r\nDTSTART:20261124T200000Z\r\nSUMMARY:Napoli v Manchester City - Champions League\r\nEND:VEVENT\r\nEND:VCALENDAR`;
const table = Array.from({ length: 20 }, (_, i) => ({ teamId: i + 1, teamName: i === 4 ? 'Manchester City' : `Team ${i}`, matches: 10, won: 4, draw: 3, lost: 3, points: 15, goalDiff: 0 }));
const watch = { id: 'watch', kind: 'watch', title: '감상 기록', detail: '', category: '', status: '', url: '', date: '', done: false,
  createdAt: new Date(day).toISOString(), watch: { type: 'tv', status: 'planned', season: 2, progress: 0, rating: 0, updatedAt: new Date(day).toISOString() } };

test('the hobby library sorts recorded activity, filters and keeps platform routes separate', () => {
  const { watch: details, ...base } = watch;
  const film = {...watch, watch:{...details,status:'watching',progress:4,updatedAt:'2026-11-24T11:00:00Z',catalog:{id:1,title:'감상 기록',posterPath:'/sample.jpg'}}};
  const steam = {...base,id:'steam',kind:'games',category:'PC',status:'플레이 중',game:{...emptyGame(),startedAt:'2026-11-22',steamAccount:{steamId:'76561198000000011',appId:620}}};
  const xbox = {...base,id:'xbox',kind:'games',category:'Xbox',status:'완료'};
  const album = {...base,id:'album',kind:'music',music:{...emptyMusic(),listenedAt:'2026-11-23'}};
  const note = {...base,id:'note',kind:'note'};
  const items = [steam, xbox, album, note, film];
  const selected = new Set(['album','xbox']);
  const ids = cards => cards.map(({entry})=>entry.id);
  const cards = hobbyCards(items,'all',selected);
  assert.deepEqual(ids(cards), ['watch','album','steam','xbox']);
  assert.equal(cards[0].poster, 'https://image.tmdb.org/t/p/w342/sample.jpg');
  assert.equal(cards[2].href, '/games/steam/?steamId=76561198000000011&q=620');
  assert.equal(cards[3].href, '/games/xbox/');
  assert.deepEqual(ids(hobbyCards(items,'active',selected)), ['watch','steam']);
  assert.deepEqual(ids(hobbyCards(items,'favorites',selected)), ['album','xbox']);
});

test('hobby favorites survive backup and combine independent device updates', () => {
  const { watch: details, ...record } = watch;
  const entries = [watch, {...record,id:'game',kind:'games'}, {...record,id:'album',kind:'music'}, {...record,id:'note',kind:'note'}];
  const snapshot = ids => validateData({...initial,entries,preferences:{...initial.preferences,hobbyFavoriteIds:ids}});
  const base = snapshot(['watch','deleted','note']);
  assert.deepEqual(base.preferences.hobbyFavoriteIds, ['watch']);
  assert.deepEqual(mergeData(base, snapshot(['game']), snapshot(['watch','album'])).data.preferences.hobbyFavoriteIds, ['album','game']);
  assert.deepEqual(validateData(JSON.parse(JSON.stringify(snapshot(['game','album'])))).preferences.hobbyFavoriteIds, ['game','album']);
  assert.throws(()=>snapshot([123]), /즐겨찾기/);
});

test('works survive backup, three-way merge, searching and one-episode progression', () => {
  const saved = advanceWatch(watch, new Date(day + 1));
  const local = validateData(JSON.parse(JSON.stringify({ ...initial, entries: [saved], preferences: { ...initial.preferences, homeOrder: ['week', 'resume'], hiddenNewWidgets: ['football'] } })));
  const merged = mergeData(initial, local, { ...initial, preferences: { ...initial.preferences, theme: 'light' } }).data;
  assert.equal(merged.preferences.theme, 'light');
  assert.deepEqual(merged.preferences.homeOrder, ['week', 'resume']);
  assert.deepEqual(merged.preferences.hiddenNewWidgets, ['football']);
  assert.equal(watchingNow(merged.entries)[0].watch.progress, 1);
  assert.equal(watchingNow(merged.entries)[0].watch.rating, 0);
  assert.equal(searchEntries(merged.entries, '시즌 2', 'watch').length, 1);
  assert.equal(koreanWeekday(new Date('2026-11-15T16:00:00Z')), 0);
  assert.equal(advanceWatch({ ...saved, watch: { ...saved.watch, status: 'completed' } }).watch.progress, 1);
  assert.throws(() => validateData({ ...initial, entries: [{ ...saved, watch: { ...saved.watch, type: 'movie' } }] }));
  assert.throws(() => validateData({ ...initial, preferences: { ...initial.preferences, homeOrder: ['unknown'] } }));
});

test('reading uses chapter and page progress with reading-specific validation and undo', () => {
  const updatedAt = new Date(day).toISOString();
  const novel = { ...watch, id: 'novel', title: '바람의 역', watch: { type: 'novel', status: 'planned', updatedAt,
    author: '  윤바람  ', readingPlatform: '연재 플랫폼', progress: 37 } };
  const book = { ...watch, id: 'book', title: '숲의 서재', watch: { type: 'book', status: 'planned', updatedAt,
    author: '박숲', publisher: '달빛출판', totalPages: 320, plannedDate: '2026-11-19' } };
  const updatedNovel = advanceWatch(novel, new Date(day + 1000));
  assert.equal(progressLabel(updatedNovel.watch), '38화까지 읽음');
  const updatedBook = recordBookPage(book, 124, new Date(day + 2000));
  assert.equal(progressLabel(updatedBook.watch), '124 / 320쪽');
  assert.equal(updatedBook.watch.status, 'watching');
  assert.equal(advanceWatch(updatedBook), updatedBook);
  for (const page of [-1, 320.5, 321]) assert.equal(recordBookPage(updatedBook, page), updatedBook);
  assert.equal(recordBookPage(updatedBook, 320).watch.progress, 320);
  assert.equal(recordBookPage(updatedBook, 0).watch.progress, 0);
  assert.deepEqual(validateWatch(restoreWatchProgress(updatedBook, book.watch, updatedBook.watch).watch), validateWatch(book.watch));
  assert.equal(watchStatusLabels('book').completed, '읽기 완료');
  assert.equal(watchTypeFilter('book'), 'book');
  assert.equal(watchTypeFilter('constructor'), 'all');
  assert.throws(() => validateWatch({ ...book.watch, progress: 321 }), /쪽수/);
  assert.throws(() => validateWatch({ ...novel.watch, totalPages: 200 }), /쪽수/);
  assert.throws(() => validateWatch({ ...book.watch, catalog: { id: 1, title: '잘못된 출처' } }));
  const backup = validateData(JSON.parse(JSON.stringify({ ...initial, entries: [updatedNovel, updatedBook] })));
  assert.equal(backup.entries[0].watch.author, '윤바람');
  assert.equal(backup.entries[1].watch.publisher, '달빛출판');
  assert.deepEqual(searchEntries(backup.entries, '윤바람 연재 플랫폼', 'watch').map(hit => hit.entry.id), ['novel']);
  assert.deepEqual(searchEntries(backup.entries, '박숲 달빛출판', 'watch').map(hit => hit.entry.id), ['book']);
  assert.deepEqual(weeklyWatchPlan(backup.entries, '2026-11-18').find(item => item.date === '2026-11-19').entries.map(item => item.id), ['book']);
});

test('reading records are available from a fresh client after a server save', async () => {
  const DB = createLocalDatabase();
  try {
    await applyLocalMigrations(DB);
    const updatedAt = new Date(day).toISOString();
    const entries = [
      { ...watch, id: 'novel', title: '바람의 역', watch: { type: 'novel', status: 'planned', updatedAt } },
      { ...watch, id: 'book', title: '숲의 서재', watch: { type: 'book', status: 'watching', updatedAt,
        author: '박숲', totalPages: 320, progress: 124 } },
    ];
    const response = await handleApi(new Request('https://hub.example/api/hub', { method: 'PUT', headers: {
      'oai-authenticated-user-id': 'owner', Origin: 'https://hub.example', 'Content-Type': 'application/json',
    }, body: JSON.stringify({ expectedRevision: 0, mutationId: 'reading-save', data: { ...initial, entries } }) }), { DB });
    assert.equal(response.status, 200);
    const fresh = await handleApi(request('/api/hub'), { DB });
    assert.deepEqual((await fresh.json()).data.entries, entries);
    assert.deepEqual(mergeData(initial, { ...initial, entries: [entries[0]] }, { ...initial, entries: [entries[1]] })
      .data.entries.map(entry => entry.id).sort(), ['book', 'novel']);
  } finally { DB.sqlite.close(); }
});

test('웹툰 소식 설정은 작품 백업과 회차 변경에 저장된다', () => {
  const entry = { ...watch, watch: { type:'webtoon', status:'planned', updatedAt:watch.createdAt, newsEvents:['completion','resume','resume'] } };
  const data = validateData(JSON.parse(JSON.stringify({ ...initial, entries:[entry] })));
  assert.deepEqual(data.entries[0].watch.newsEvents,['resume','completion']);
  assert.deepEqual(advanceWatch(data.entries[0]).watch.newsEvents,['resume','completion']);
  assert.throws(() => validateData({ ...initial, entries:[{ ...entry, watch:{ ...entry.watch, newsEvents:['unrecognized'] } }] }));
  assert.throws(() => validateData({ ...initial, entries:[{ ...watch, watch:{ ...watch.watch, newsEvents:['resume'] } }] }));
  assert.equal(validateData({ ...initial, entries:[{ ...entry, watch:{ ...entry.watch, newsEvents:[] } }] }).entries[0].watch.newsEvents,undefined);
});

test('작품 별점은 0점과 0.5점 단위를 백업에 유지한다', () => {
  const snapshot = rating => validateData(JSON.parse(JSON.stringify({
    ...initial, entries: [{ ...watch, watch: { ...watch.watch, rating } }],
  })));
  for (const rating of [undefined, 0, 0.5, 3.5, 5]) {
    assert.equal(snapshot(rating).entries[0].watch.rating, rating);
  }
  for (const rating of [-0.5, 3.25, 5.5, '3.5']) assert.throws(() => snapshot(rating), /별점/);
});

test('주간 감상 계획은 KST 새해의 월~일과 완료 상태를 구분하고 백업에 남는다', () => {
  const work = (id, details) => ({ ...watch, id, watch: { updatedAt:watch.createdAt,status:'planned',...details } });
  const entries = [
    work('movie',{type:'movie',plannedDate:'2026-12-31'}),
    work('drama',{type:'tv',plannedDate:'2027-01-03'}),
    work('webtoon',{type:'webtoon',weekday:4}),
    work('completed',{type:'tv',status:'completed',plannedDate:'2027-01-01'}),
    work('out-of-week',{type:'movie',plannedDate:'2027-01-04'}),
    work('no-date',{type:'movie'}),
  ];
  const restored = validateData(JSON.parse(JSON.stringify({...initial,entries}))).entries;
  const now = new Date('2026-12-31T15:30:00Z');
  assert.equal(todayKST(now),'2027-01-01');
  assert.deepEqual(weeklyWatchPlan(restored,todayKST(now)).map(day=>[day.date,day.entries.map(entry=>entry.id)]),[
    ['2026-12-28',[]],['2026-12-29',[]],['2026-12-30',[]],['2026-12-31',['movie']],
    ['2027-01-01',['webtoon']],['2027-01-02',[]],['2027-01-03',['drama']],
  ]);
  assert.throws(()=>validateData({...initial,entries:[work('invalid',{type:'movie',plannedDate:'2027-02-29'})]}));
  assert.throws(()=>validateData({...initial,entries:[work('webtoon',{type:'webtoon',plannedDate:'2027-01-01'})]}));
});

test('회차 되돌리기는 직전 진행도와 상태를 복원하고 새 회차나 별도 예정일을 덮지 않는다', () => {
  const old = { ...watch,watch:{...watch.watch,progress:undefined} };
  const advanced = advanceWatch(old,new Date(day+1000));
  assert.equal(advanced.watch.progress,1);
  assert.equal(advanced.watch.status,'watching');
  const scheduled = {...advanced,watch:{...advanced.watch,plannedDate:'2026-11-20'}};
  const restored = restoreWatchProgress(scheduled,old.watch,advanced.watch);
  assert.equal(restored.watch.progress,undefined);
  assert.equal(restored.watch.status,'planned');
  assert.equal(restored.watch.plannedDate,'2026-11-20');
  assert.equal(restoreWatchProgress(advanceWatch(advanced,new Date(day+2000)),old.watch,advanced.watch),null);
});

test('club calendar uses the newest revision, retains all competitions and keeps UTC for KST display', () => {
  assert.deepEqual(clubFixtures(feed).map(match => [match.competition, match.kickOff, match.postponed]), [
    ['Premier League', '2026-11-21T20:00:00Z', 'tentative'], ['Champions League', '2026-11-24T20:00:00Z', null],
  ]);
  assert.equal(premierLeagueSeason(new Date('2027-06-01')), 2026);
  assert.equal(premierLeagueSeason(new Date('2027-08-01')), 2027);
  assert.equal(leagueTable(table).find(row => row.city).rank, 5);
  assert.throws(() => leagueTable(table.slice(1)));
});

test('home loads just the official schedule and league failures do not hide it', async () => {
  let calls = [];
  const fetcher = async (url, options) => {
    assert.equal(options.redirect, 'manual');
    calls.push(url);
    if (url.startsWith('https://api-prod.mancity.com/')) return new Response(feed);
    if (url.endsWith('getbltable/pl/2026')) return Response.json(table);
    return new Response('unavailable', { status: 503 });
  };
  const home = await (await handleFootball(request('/api/football?view=home'), null, { fetcher, now: day })).json();
  assert.equal(calls.length, 1);
  assert.equal(home.fixtures.items.length, 2);
  const full = await (await handleFootball(request('/api/football'), null, { fetcher, now: day })).json();
  assert.equal(full.standings.items.length, 20);
  assert.equal(full.results, null);
  const anonymous = await handleFootball(new Request('https://hub.example/api/football'), null, { fetcher, now: day });
  assert.equal(anonymous.status, 401);
});

test('saved football sources return before a slow refresh and survive a new edge and provider failure', { timeout: 3000 }, async t => {
  const db = createLocalDatabase();
  t.after(() => db.sqlite.close());
  await applyLocalMigrations(db);
  const path = '/api/football?view=full';
  const options = { db, cache: null, now: day };
  const match = { matchID: 71, matchIsFinished: true, matchDateTimeUTC: '2026-11-15T20:00:00Z',
    team1: { teamName: 'Manchester City' }, team2: { teamName: 'Fulham' }, matchResults: [{ resultTypeID: 2, pointsTeam1: 3, pointsTeam2: 0 }] };
  const first = await (await handleFootball(request(path), null, { ...options, fetcher: url => {
    if (url.includes('DownloadCalendar')) return new Response(feed);
    if (url.includes('getbltable')) return Response.json(table);
    return Response.json([match]);
  } })).json();
  assert.equal(first.results.items[0].homeGoals, 3);
  assert.deepEqual(db.sqlite.prepare('SELECT source FROM football_snapshots ORDER BY source').all().map(row => row.source), ['club', 'results-2026', 'table-2026']);

  let release;
  const pending = new Promise(resolve => { release = resolve; });
  t.after(() => release());
  const tasks = [];
  const now = day + 49 * 3600_000;
  const fetcher = async url => {
    await pending;
    if (url.includes('DownloadCalendar')) return new Response(feed.replace('20261121T200000Z', '20261121T210000Z'));
    if (url.includes('getmatchdata')) return Response.json([{ ...match, matchIsFinished: false }]);
    return new Response(null, { status: 503 });
  };
  const early = await (await handleFootball(request(`${path}&refresh=background`), { waitUntil: task => tasks.push(task) }, { ...options, now, fetcher })).json();
  assert.equal(early.refreshing, true);
  assert.equal(early.fixtures.stale, true);
  assert.equal(early.standings.items.length, 20);
  assert.equal(early.results.items[0].homeGoals, 3);
  release();
  await Promise.all(tasks);

  const current = await (await handleFootball(request(path), null, { ...options, now, fetcher })).json();
  assert.equal(current.fixtures.items[0].kickOff, '2026-11-21T21:00:00Z');
  assert.equal(current.fixtures.stale, false);
  assert.equal(current.standings.checkedAt, first.standings.checkedAt);
  assert.equal(current.results.stale, true);
});

test('browser snapshots retain independent sources across refreshes and refilter upcoming fixtures', () => {
  const map = new Map();
  const storage = { getItem: key => map.get(key), setItem: (key, value) => map.set(key, value) };
  const source = items => ({ checkedAt: new Date(day).toISOString(), items, stale: false });
  const fixtures = source(clubFixtures(feed));
  writeFootballCache('calendar', { season: 2026, fixtures, standings: null, results: null }, storage);
  writeFootballCache('full', { season: 2026, fixtures: null, standings: source(leagueTable(table)), results: null }, storage);
  writeFootballCache('full', { season: 2026, fixtures: null, standings: null, results: source([]) }, storage);
  const later = Date.parse('2026-11-23T10:00:00Z');
  const full = readFootballCache('full', storage, later);
  assert.deepEqual(full.fixtures.items.map(match => match.id), ['game-2']);
  assert.equal(full.standings.items.length, 20);
  assert.equal(full.standings.stale, true);
  assert.deepEqual(full.results.items, []);
  assert.equal(readFootballCache('calendar', storage, later).fixtures.items.length, 2);
  assert.equal(readFootballCache('full', storage, Date.parse('2027-08-01T00:00:00Z')).standings, null);
});

test('캘린더 조회는 지난 공식 경기와 취소 상태를 조회하고 순위표 소스는 호출하지 않는다', async () => {
  const fetcher = async url => {
    assert.equal(new URL(url).hostname, 'api-prod.mancity.com');
    return new Response(feed.replace('SUMMARY:Napoli', 'STATUS:CANCELLED\r\nSUMMARY:Napoli'));
  };
  const now = Date.parse('2026-11-23T10:00:00Z');
  const calendar = await (await handleFootball(request('/api/football?view=calendar'), null, { fetcher, now })).json();
  assert.deepEqual(calendar.fixtures.items.map(item=>[item.id,item.postponed]), [['game-1','tentative'],['game-2','cancelled']]);
  assert.equal(calendar.standings, null);
  assert.equal(calendar.results, null);
  const home = await (await handleFootball(request('/api/football?view=home'), null, { fetcher, now })).json();
  assert.deepEqual(home.fixtures.items.map(item=>item.id), ['game-2']);
});

test('담은 경기만 캘린더에 추가하고 KST 날짜가 바뀐 경기와 취소를 구분한다', () => {
  const [first,second] = clubFixtures(feed);
  const old = { ...first,kickOff:'2026-11-21T12:30:00Z',postponed:null };
  const personal = { ...watch,id:'personal',kind:'event',date:'2026-11-22T05:00' };
  const saved = [saveFixture(old)];
  const source = { items:[first,second],stale:false,checkedAt:new Date(day).toISOString() };
  const updated = savedFixtureEvents(saved,source,day,false);
  assert.equal(updated.length,1);
  assert.equal(fixtureCalendarHref(updated[0].start),'/calendar/?date=2026-11-22');
  assert.match(updated[0].note,/킥오프 변경/);
  assert.deepEqual(dashboardDay(dashboardEvents([personal],null,[],updated),'2026-11-22').map(event=>event.id).sort(),['game-1','personal']);
  assert.deepEqual(dashboardDay(dashboardEvents([],null,[footballSourceId],updated),'2026-11-22'),[]);
  const cancelled = savedFixtureEvents(saved,{...source,items:[{...first,postponed:'cancelled'}]},day,false);
  assert.match(cancelled[0].note,/경기 취소/);
  assert.equal(nextDashboardEvent(cancelled,day,'2026-11-18'),null);
  const unavailable = savedFixtureEvents(saved,null,day,true);
  assert.equal(unavailable[0].start,old.kickOff);
  assert.match(unavailable[0].note,/저장 당시 시간/);
  assert.match(savedFixtureEvents(saved,{...source,stale:true},day,false)[0].note,/마지막 조회 정보/);
});

test('축구 팀 이름은 표기가 달라도 한글 이름 하나로 보인다', () => {
  for (const [name, korean] of [['FC Arsenal','아스널'],['Arsenal','아스널'],['Manchester City','맨시티'],['Brighton and Hove Albion','브라이턴'],['Brighton & Hove Albion','브라이턴'],['Brentford F.C.','브렌트퍼드'],['Tottenham Hotspur FC','토트넘'],['FC Barcelona','바르셀로나'],['RC Lens','랑스']])
    assert.equal(clubName(name), korean);
  assert.equal(clubName('Unknown Town'), 'Unknown Town');
  assert.equal(withParticle('아스널', ['과', '와']), '아스널과');
  assert.equal(withParticle('첼시', ['과', '와']), '첼시와');
  assert.equal(competitionName('Champions League'), '챔피언스리그');
  assert.equal(competitionName('EFL Cup'), '리그컵');
  assert.equal(competitionName('Club Friendly'), 'Club Friendly');
  assert.equal(isLeagueMatch({ competition: 'Premier League' }), true);
  assert.equal(isLeagueMatch({ competition: 'FA Cup' }), false);
});

test('담은 경기 백업과 기기 간 병합은 경기별 추가와 취소를 보존한다', () => {
  const [first, second] = clubFixtures(feed).map(saveFixture);
  const withFixtures = savedFixtures => ({ ...initial,preferences:{...initial.preferences,savedFixtures} });
  const base = withFixtures([first]);
  assert.deepEqual(validateData(JSON.parse(JSON.stringify(base))),base);
  assert.deepEqual(mergeData(initial, withFixtures([first]),withFixtures([first,second])).data.preferences.savedFixtures,[first,second]);
  assert.deepEqual(mergeData(base,withFixtures([]),withFixtures([first,second])).data.preferences.savedFixtures,[second]);
  assert.throws(()=>validateData(withFixtures([first,first])));
  assert.throws(()=>validateData(withFixtures([{...first,kickOff:'2026-02-30T00:00:00Z'}])));
});

test('TMDB lookup handles missing configuration and only returns validated poster paths', async () => {
  const search = request('/api/watch/search?type=movie&q=Contact');
  assert.equal((await (await handleWatchSearch(search, {})).json()).error, 'catalog_not_connected');
  const response = await handleWatchSearch(search, { TMDB_READ_TOKEN: 'test-token' }, async (url, options) => {
    assert.equal(new URL(url).searchParams.get('language'), 'ko-KR');
    assert.equal(options.headers.Authorization, 'Bearer test-token');
    assert.equal(options.redirect, 'manual');
    return Response.json({ results: [{ id: 12, title: '콘택트', release_date: '1997-07-11', poster_path: '/poster.jpg' }, { id: 13, title: 'Invalid', poster_path: '/../../poster.jpg' }] });
  });
  assert.deepEqual((await response.json()).items, [{ id: 12, title: '콘택트', year: '1997', posterPath: '/poster.jpg' }]);
  const redirect = await handleWatchSearch(search, { TMDB_READ_TOKEN: 'test-token' }, async () => Response.redirect('https://example.com/'));
  assert.equal(redirect.status, 502);
});

test('anime lookup searches TMDB series and films, keeps animation only, and falls back to AniList covers', async () => {
  const search = request('/api/watch/search?type=anime&q=%ED%94%84%EB%A6%AC%EB%A0%8C');
  const tmdb = async url => {
    const media = new URL(url).pathname.endsWith('/tv') ? 'tv' : 'movie';
    return Response.json({ results: media === 'tv'
      ? [{ id: 209867, name: '장송의 프리렌', first_air_date: '2023-09-29', poster_path: '/frieren.jpg', genre_ids: [16, 10759], popularity: 90 },
        { id: 5, name: '실사 드라마', first_air_date: '2020-01-01', poster_path: '/live.jpg', genre_ids: [18], popularity: 99 }]
      : [{ id: 372058, title: '너의 이름은.', release_date: '2016-08-26', poster_path: '/name.jpg', genre_ids: [16, 10749], popularity: 95 }] });
  };
  const found = await (await handleWatchSearch(search, { TMDB_READ_TOKEN: 'token' }, tmdb)).json();
  assert.deepEqual(found.items, [
    { id: 372058, title: '너의 이름은.', year: '2016', posterPath: '/name.jpg', media: 'movie' },
    { id: 209867, title: '장송의 프리렌', year: '2023', posterPath: '/frieren.jpg', media: 'tv' }]);
  const cover = 'https://s4.anilist.co/file/anilistcdn/media/anime/cover/large/bx154587-qQTzQnEJJ3oB.jpg';
  const fallback = await (await handleWatchSearch(search, { TMDB_READ_TOKEN: 'token' }, async (url, options) => {
    if (String(url).startsWith('https://graphql.anilist.co')) {
      assert.equal(options.method, 'POST');
      assert.equal(options.redirect, 'manual');
      return Response.json({ data: { Page: { media: [{ id: 154587, format: 'TV', seasonYear: 2023, title: { romaji: 'Sousou no Frieren', english: 'Frieren: Beyond Journey’s End' }, coverImage: { large: cover } },
        { id: 1, format: 'MOVIE', title: { romaji: 'Bad cover' }, coverImage: { large: 'https://evil.example/x.jpg' } }] } } });
    }
    return Response.json({ results: [] });
  })).json();
  assert.deepEqual(fallback.items, [{ id: 154587, title: 'Frieren: Beyond Journey’s End', year: '2023', media: 'tv', source: 'anilist', coverUrl: cover }]);
  const entry = { id: 'a', url: '' };
  assert.equal(watchCoverUrl(validateWatch({ type: 'anime', status: 'watching', season: 2, updatedAt: '2026-12-11T00:00:00Z', catalog: fallback.items[0] }), entry), cover);
  assert.equal(catalogLink('anime', fallback.items[0]), 'https://anilist.co/anime/154587');
  assert.equal(catalogLink('anime', found.items[0]), 'https://www.themoviedb.org/movie/372058?language=ko-KR');
  assert.throws(() => validateWatch({ type: 'anime', status: 'planned', updatedAt: '2026-12-11T00:00:00Z', catalog: { id: 1, title: 'x', coverUrl: cover } }));
  assert.throws(() => validateWatch({ type: 'movie', status: 'planned', season: 1, updatedAt: '2026-12-11T00:00:00Z' }));
});

test('anime seasons come from TMDB without specials, and a picked 기수 keeps its own name, poster and year', async () => {
  const seasons = await handleWatchSeasons(request('/api/watch/seasons?id=85937'), { TMDB_READ_TOKEN: 'token' }, async (url, options) => {
    assert.equal(new URL(url).pathname, '/3/tv/85937');
    assert.equal(options.redirect, 'manual');
    return Response.json({ seasons: [
      { season_number: 0, name: '스페셜', poster_path: '/sp.jpg' },
      { season_number: 1, name: '시즌 1', poster_path: '/s1.jpg', air_date: '2019-04-06', episode_count: 26 },
      { season_number: 3, name: '2기: 환락의 거리편', poster_path: '/../bad.jpg', air_date: '2021-12-05', episode_count: 11 }] });
  });
  assert.deepEqual((await seasons.json()).items, [
    { number: 1, name: '시즌 1', posterPath: '/s1.jpg', year: '2019', episodes: 26 },
    { number: 3, name: '2기: 환락의 거리편', year: '2021', episodes: 11 }]);
  assert.equal((await handleWatchSeasons(request('/api/watch/seasons?id=abc'), { TMDB_READ_TOKEN: 'token' })).status, 400);
  assert.equal(animeSeasonLabel(1, '시즌 1'), '1기');
  assert.equal(animeSeasonLabel(3, '2기: 환락의 거리편'), '2기 환락의 거리편');
  assert.equal(animeSeasonLabel(2, '무한열차편'), '무한열차편');
  assert.equal(animeSeasonLabel(2), '2기');
  const watch = validateWatch({ type: 'anime', status: 'watching', season: 3, seasonName: '2기: 환락의 거리편', seasonPosterPath: '/s3.jpg', seasonYear: '2021',
    updatedAt: '2026-12-11T00:00:00Z', catalog: { id: 85937, title: '귀멸의 칼날', posterPath: '/show.jpg', media: 'tv' } });
  assert.equal(watchSeasonLabel(watch), '2기 환락의 거리편');
  assert.equal(watchCoverUrl(watch), 'https://image.tmdb.org/t/p/w342/s3.jpg');
  assert.throws(() => validateWatch({ type: 'anime', status: 'planned', seasonName: '1기', updatedAt: '2026-12-11T00:00:00Z' }));
  assert.throws(() => validateWatch({ type: 'tv', status: 'planned', season: 1, seasonPosterPath: '/s1.jpg', updatedAt: '2026-12-11T00:00:00Z' }));
});

test('weather proxy uses the fixed forecast origin and validates the city before requesting it', async () => {
  const fetcher = async (url, options) => {
    assert.equal(new URL(url).origin, 'https://api.open-meteo.com');
    assert.equal(options.redirect, 'manual');
    return Response.json({ current: { time: '2026-11-18T12:00', temperature_2m: 11 } });
  };
  const valid = await handleWeather(request('/api/weather?city=suwon'), null, { fetcher });
  assert.equal((await valid.json()).current.temperature, 11);
  assert.equal((await handleWeather(request('/api/weather?city=constructor'), null, { fetcher })).status, 400);
});

test('weather fallback labels MET Norway data and keeps KST and rainfall units distinct', async () => {
  const fetcher = async (url, options) => {
    if (new URL(url).hostname === 'api.open-meteo.com') return new Response('', { status: 429 });
    assert.equal(new URL(url).hostname, 'api.met.no');
    assert.match(options.headers['User-Agent'], /WoongHub/);
    return Response.json({ properties: { timeseries: [{ time: '2026-11-18T15:00:00Z', data: {
      instant: { details: { air_temperature: 3, wind_speed: 5 } },
      next_1_hours: { summary: { symbol_code: 'rain_night' }, details: { precipitation_amount: 0.4 } },
    } }] } });
  };
  const forecast = await (await handleWeather(request('/api/weather?city=suwon'), null, { fetcher })).json();
  assert.equal(forecast.source, 'met-norway');
  assert.equal(forecast.current.time, '2026-11-19T00:00');
  assert.equal(forecast.current.wind, 18);
  assert.equal(forecast.hours[0].rainAmount, 0.4);
  assert.equal(forecast.hours[0].rain, null);
  assert.equal(forecast.days[0].rainAmount, null);
});

test('MET daily amounts aggregate only complete KST days without borrowing six-hour amounts', async () => {
  const day=Date.parse('2026-12-04T00:00:00+09:00');
  const rows=Array.from({length:48},(_,index)=>({
    time:new Date(day+index*3600000).toISOString(),
    data:{instant:{details:{air_temperature:2}},
      next_6_hours:{details:{precipitation_amount:12,probability_of_precipitation:50}},
      ...(index!==24 && {next_1_hours:{details:{precipitation_amount:0}}}),
    },
  }));
  const fetcher=async url=>new URL(url).hostname==='api.open-meteo.com'
    ? new Response('',{status:429}) : Response.json({properties:{timeseries:rows}});
  const response=await handleWeather(request('/api/weather?city=suwon'),null,{fetcher});
  const forecast=await response.json();
  assert.deepEqual(forecast.days.map(date=>[date.time,date.rain,date.rainAmount]),[
    ['2026-12-04',null,0],['2026-12-05',null,null],
  ]);
});

test('영화 감상 완료 되돌리기는 이전 상태와 수정 시각을 복원한다', () => {
  const movie = { ...watch, watch: { type: 'movie', status: 'planned', plannedDate: '2026-12-20', updatedAt: new Date(day).toISOString() } };
  const watched = { ...movie, watch: { ...movie.watch, status: 'completed', updatedAt: new Date(day + 1000).toISOString() } };
  const restored = restoreWatchProgress(watched, movie.watch, watched.watch);
  assert.equal(restored.watch.status, 'planned');
  assert.equal(restored.watch.updatedAt, movie.watch.updatedAt);
  assert.equal(restored.watch.plannedDate, '2026-12-20');
  assert.equal(restoreWatchProgress({ ...watched, watch: { ...watched.watch, updatedAt: new Date(day + 2000).toISOString() } }, movie.watch, watched.watch), null);
});
