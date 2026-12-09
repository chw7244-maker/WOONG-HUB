import test from 'node:test';
import assert from 'node:assert/strict';
import { espnGamelog, espnMatch, espnResults, espnSquad, handleFootballRecords, photoCodes } from '../worker/football-espn.mjs';
import { cityScore, pitchRows, playerName, playerShort, totals } from '../src/lib/football-records.ts';

const side = (id, name, homeAway, score) => ({ id, homeAway, team: { id, displayName: name }, score: { value: score } });
const event = (id, date, home, away, completed = true) => ({ id, date, competitions: [{ status: { type: { completed } }, competitors: [home, away] }] });

test('recent results come from every competition, newest first, City matches only', () => {
  const items = espnResults([
    { league: 'eng.1', data: { events: [event('1', '2026-12-05T20:00Z', side('337', 'Brentford', 'home', 1), side('382', 'Manchester City', 'away', 1)), event('9', '2026-12-20T15:00Z', side('382', 'Manchester City', 'home', 0), side('1', 'Hull', 'away', 0), false)] } },
    { league: 'uefa.champions', data: { events: [event('2', '2026-12-08T20:00Z', side('83', 'Barcelona', 'home', 2), side('382', 'Manchester City', 'away', 1))] } },
    { league: 'eng.fa', data: { error: 'no events' } },
  ]);
  assert.deepEqual(items.map(item => [item.id, item.league]), [['2', 'uefa.champions'], ['1', 'eng.1']]);
  assert.deepEqual(cityScore(items[0]), { ours: 1, theirs: 2, result: '패' });
  assert.equal(cityScore({ ...items[1], shootout: [3, 4] }).result, '승');
});

test('squad merges competition rosters and finds Premier League photos by name', () => {
  const athlete = (id, displayName, position, goals) => ({ id, displayName, jersey: '9', age: 26, citizenship: 'Norway', position: { abbreviation: position },
    statistics: { splits: { categories: [{ stats: [{ name: 'totalGoals', value: goals }, { name: 'appearances', value: 2 }, { name: 'ignored', value: 7 }] }] } } });
  const codes = photoCodes({ elements: [{ team: 15, code: 223094, first_name: 'Erling', second_name: 'Haaland', web_name: 'Haaland' },
    { team: 15, code: 171314, first_name: 'Rúben', second_name: 'dos Santos Gato Alves Dias', web_name: 'Rúben' }, { team: 1, code: 5, first_name: 'Erling', second_name: 'Haaland', web_name: 'X' }] });
  const squad = espnSquad([
    { league: 'eng.1', data: { athletes: [athlete('253989', 'Erling Haaland', 'F', 14), athlete('234878', 'Rúben Dias', 'D', 0)] } },
    { league: 'uefa.champions', data: { athletes: [athlete('253989', 'Erling Haaland', 'F', 4)] } },
  ], codes);
  assert.deepEqual(squad.map(player => [player.id, player.photo]), [['253989', 223094], ['234878', 171314]]);
  assert.deepEqual(Object.keys(squad[0].stats), ['eng.1', 'uefa.champions']);
  assert.equal(squad[0].stats['eng.1'].ignored, undefined);
  assert.equal(totals(squad[0]).totalGoals, 18);
  assert.equal(totals(squad[0], 'uefa.champions').totalGoals, 4);
  assert.equal(playerName('Erling Haaland'), '엘링 홀란');
  assert.equal(playerShort('Erling Haaland'), '홀란');
  assert.equal(playerShort('Unknown Player'), 'Player');
});

test('a match keeps its timeline, line-ups and team numbers', () => {
  const player = (id, name, position, place, starter = true) => ({ athlete: { id, displayName: name }, jersey: String(place), position: { abbreviation: position }, formationPlace: String(place), starter, subbedIn: !starter });
  const record = espnMatch({
    header: { id: '401915285', competitions: [{ date: '2026-12-08T20:00Z', status: { type: { completed: true, shortDetail: 'FT' } },
      competitors: [{ ...side('83', 'Barcelona', 'home', 2), id: '83' }, { ...side('382', 'Manchester City', 'away', 1), id: '382' }] }] },
    gameInfo: { venue: { fullName: 'Spotify Camp Nou' } },
    boxscore: { teams: [{ team: { id: '83' }, statistics: [{ name: 'possessionPct', displayValue: '57.5' }, { name: 'shotPct', displayValue: '0.4' }] }, { team: { id: '382' }, statistics: [{ name: 'possessionPct', displayValue: '42.5' }] }] },
    rosters: [{ homeAway: 'home', formation: '4-3-3', roster: [] }, { homeAway: 'away', formation: '4-2-3-1', roster: [player('1', 'Keeper', 'G', 1), player('2', 'Sub', 'F', 12, false)] }],
    keyEvents: [
      { type: { text: 'Goal - Header' }, team: { id: '83' }, clock: { displayValue: "34'" }, participants: [{ athlete: { id: '9', displayName: 'Fermín López' } }] },
      { type: { text: 'Substitution' }, team: { id: '382' }, clock: { displayValue: "66'" }, participants: [{ athlete: { id: '2', displayName: 'Sub' } }, { athlete: { id: '3', displayName: 'Off' } }] },
      { type: { text: 'Kickoff' }, clock: { displayValue: '' } },
    ],
  }, 'uefa.champions');
  assert.equal(record.venue, 'Spotify Camp Nou');
  assert.deepEqual(record.home.stats, { possessionPct: 57.5 });
  assert.deepEqual(record.events.map(item => [item.kind, item.side, item.minute, item.header ?? false]), [['goal', 'home', "34'", true], ['sub', 'away', "66'", false]]);
  assert.equal(record.away.lineup[1].subbedIn, true);
  assert.throws(() => espnMatch({}, 'eng.1'), /invalid_match/);
});

test('the pitch puts starters in formation rows, attack first and left to right', () => {
  const p = (id, position, place) => ({ id, name: id, jersey: id, position, place, starter: true, subbedIn: false, subbedOut: false });
  const lineup = [p('gk', 'G', 1), p('cdl', 'CD-L', 6), p('cdr', 'CD-R', 5), p('lb', 'LB', 3), p('rb', 'RB', 2), p('am', 'AM', 10), p('lm', 'LM', 4), p('rm', 'RM', 8), p('f', 'F', 9), p('aml', 'AM-L', 11), p('amr', 'AM-R', 7)];
  assert.deepEqual(pitchRows(lineup, '4-2-3-1').map(row => row.map(item => item.id)), [['f'], ['aml', 'am', 'amr'], ['lm', 'rm'], ['lb', 'cdl', 'cdr', 'rb'], ['gk']]);
  assert.deepEqual(pitchRows(lineup, '').map(row => row.length), [1, 3, 2, 4, 1]);
});

test('a player game log lists the latest matches with their numbers', () => {
  const log = espnGamelog({ names: ['totalGoals', 'goalAssists', 'totalShots'], seasonTypes: [{ categories: [{ events: [{ eventId: '1', stats: ['1', '0', '3'] }, { eventId: '2', stats: ['0', '1', '1'] }] }] }],
    events: { 1: { gameDate: '2026-12-05T20:00:00.000+00:00', atVs: '@', score: '1-1', gameResult: 'D', opponent: { id: '337', displayName: 'Brentford' } }, 2: { gameDate: '2026-12-02T19:30:00.000+00:00', atVs: 'vs', score: '2-0', gameResult: 'W', opponent: { id: '357', displayName: 'Leeds United' } } } });
  assert.deepEqual(log.map(game => [game.id, game.home, game.stats.goals, game.stats.assists]), [['1', false, 1, 0], ['2', true, 0, 1]]);
});

test('records keep answering with the saved snapshot when ESPN fails', async () => {
  const rows = new Map();
  const db = { prepare: sql => ({ bind: (...args) => ({
    first: async () => rows.get(args[0]) ?? null,
    run: async () => { rows.set(args[0], { checked_at: args[1], items: args[2] }); },
  }) }) };
  const request = new Request('https://hub.test/api/football/records?view=results', { headers: { 'oai-authenticated-user-id': 'me' } });
  const schedule = { events: [event('1', '2026-12-05T20:00Z', side('337', 'Brentford', 'home', 1), side('382', 'Manchester City', 'away', 1))] };
  const ok = async () => new Response(JSON.stringify(schedule), { headers: { 'Content-Type': 'application/json' } });
  const first = await (await handleFootballRecords(request, null, { fetcher: ok, cache: null, db, now: Date.parse('2026-12-09T00:00:00Z') })).json();
  assert.equal(first.items.length, 1);
  const down = async () => new Response('down', { status: 503 });
  const later = await (await handleFootballRecords(request, null, { fetcher: down, cache: null, db, now: Date.parse('2026-12-10T00:00:00Z') })).json();
  assert.deepEqual([later.items.length, later.stale], [1, true]);
  assert.equal((await handleFootballRecords(new Request('https://hub.test/api/football/records?view=match&league=x&id=1', { headers: { 'oai-authenticated-user-id': 'me' } }), null, {})).status, 400);
});
