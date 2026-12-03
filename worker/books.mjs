import { bookIsbnKey, nationalLibraryCoverUrl, normalizeIsbn } from '../src/lib/reading.ts';

const endpoint = 'https://www.nl.go.kr/seoji/SearchApi.do';
const pageSize = 20;
const searchFields = new Set(['title', 'author', 'isbn']);
const json = (body, status = 200) => Response.json(body, {status, headers:{
  'Cache-Control':'private, no-store', 'X-Content-Type-Options':'nosniff', 'Vary':'Cookie',
}});

export async function handleBookSearch(request, env, fetcher = fetch) {
  const user = request.headers.get('oai-authenticated-user-id');
  if (!user || user.length > 200) return json({error:'authentication_required'},401);
  if (request.method !== 'GET') return json({error:'method_not_allowed'},405);
  const params = new URL(request.url).searchParams;
  const field = params.get('field') ?? 'title';
  const query = params.get('q')?.trim();
  if (!searchFields.has(field) || !query || query.length > 120 ||
    (field === 'isbn' && !normalizeIsbn(query))) return json({error:'invalid_query'},400);

  const key = env.NL_ISBN_API_KEY?.trim();
  if (!key) return json({error:'catalog_not_connected'},503);
  const url = new URL(endpoint);
  const isbn = field === 'isbn' ? bookIsbnKey(query) : undefined;
  url.search = new URLSearchParams({
    cert_key:key, result_style:'json', page_no:'1', page_size:String(pageSize), [field]:isbn ?? query,
  }).toString();

  try {
    const response = await fetcher(url, {redirect:'error', cache:'no-store', headers:{Accept:'application/json'},
      signal:AbortSignal.any([request.signal, AbortSignal.timeout(8000)])});
    if ([401,403].includes(response.status)) return json({error:'catalog_key_rejected'},502);
    if (response.status === 429) return json({error:'catalog_limited'},503);
    if (!response.ok) return json({error:'catalog_failed'},502);
    const result = await response.json();
    const error = result.ERROR_CODE ?? result.ERROR?.CODE ?? result.errorCode;
    if (error !== undefined) {
      return json({error:['010','011','10','11'].includes(String(error)) ? 'catalog_key_rejected' : 'catalog_failed'},502);
    }
    if (!Array.isArray(result.docs)) {
      return String(result.TOTAL_COUNT) === '0' ? json({items:[]}) : json({error:'catalog_failed'},502);
    }
    const clean = (value, limit) => typeof value === 'string' && !value.includes(key) ? value.trim().slice(0,limit) : '';
    const items = [];
    const seen = new Set();
    for (const row of result.docs.slice(0,pageSize)) {
      if (!row || typeof row !== 'object') continue;
      const title = clean(row.TITLE,200);
      if (!title) continue;
      const number = normalizeIsbn(clean(row.EA_ISBN,24));
      const author = clean(row.AUTHOR,120);
      const publisher = clean(row.PUBLISHER,120);
      const edition = clean(row.EDITION_STMT,120);
      const format = clean(row.FORM,120);
      const thumbnail = nationalLibraryCoverUrl(clean(row.TITLE_URL,2000));
      const identity = bookIsbnKey(number) ?? JSON.stringify([title,author,publisher,edition,format,clean(row.VOL,120)]);
      if (seen.has(identity)) continue;
      seen.add(identity);
      items.push({title,author,publisher,edition,format,isbn:number,thumbnail});
    }
    if (isbn) items.sort((a,b)=>Number(bookIsbnKey(b.isbn)===isbn)-Number(bookIsbnKey(a.isbn)===isbn));
    return json({items});
  } catch {
    return json({error:'catalog_failed'},502);
  }
}
