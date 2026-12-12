import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import test from 'node:test';

// Run after the static export. Shared layout titles must never mask a route.
const routes = {
  '': '홈', calendar: '일정', hobbies: '취미', news: '뉴스', library: '기록',
  wishlist: '관심 상품', work: '업무', settings: '설정', watch: '작품',
  games: '게임', 'games/steam': 'Steam', 'games/xbox': 'Xbox', music: '음악',
  'music/spotify': 'Spotify', 'music/local': '로컬 음악', audio: '오디오', football: '축구'
};
for (const [path, label] of Object.entries(routes)) {
  test('내보낸 페이지 제목 · ' + label, async () => {
    const html = await readFile(new URL('../out/' + path + '/index.html', import.meta.url), 'utf8');
    const titles = Array.from(html.matchAll(/<title>(.*?)<\/title>/g), match => match[1]);
    assert.deepEqual(titles, [label + ' | WOONG HUB']);
  });
}
