// 노션 비밀 키를 공개하지 않고 책꽂이에 독서 기록을 보내 주는 서버
//   GET /books        노션 도서DB의 책 목록
//   GET /find?t=제목  목록에 있는 책의 예스24 정보 (상품 번호, 책 높이, 시리즈)
//   GET /quotes       책 페이지의 '문장 수집' 표에서 무작위로 고른 문장
//   GET /cover?t=제목 노션 책표지 이미지로 이동 (예스24에 없는 책)
const BOOKS = 'a2d0d87c-1961-4a64-b293-290661097502';
const PUBLISHERS = '4382500c-25a5-81cc-a269-000bb3d1af31';
const ORIGIN = 'https://nyang03.github.io';
const READ = ['완독', '추천', '재독'];
const FRESH = 20e3; // 노션을 다시 읽기까지 기다리는 시간

let cache = { at: 0, rows: null, wait: null };
const found = new Map();
let covers = new Map();
let pages = [];
let empty = [], filling = false, fillAfter = 0, fillStatus = 0;
const tried = new Set();

async function query(env, id, props) {
  if (!env.NOTION_TOKEN) throw new Error('NOTION_TOKEN 없음');
  const url = new URL(`https://api.notion.com/v1/data_sources/${id}/query`);
  for (const p of props) url.searchParams.append('filter_properties[]', p);
  const out = [];
  let cursor;
  do {
    const r = await fetch(url, {
      method: 'POST',
      headers: { Authorization: `Bearer ${env.NOTION_TOKEN.trim()}`, 'Notion-Version': '2026-12-01', 'Content-Type': 'application/json' },
      body: JSON.stringify({ page_size: 100, ...(cursor && { start_cursor: cursor }) }),
    });
    if (!r.ok) throw new Error(`notion ${r.status} ${(await r.json().catch(() => ({}))).code || ''}`.trim());
    const d = await r.json();
    out.push(...d.results);
    cursor = d.has_more ? d.next_cursor : null;
  } while (cursor);
  return out;
}

const text = p => (p?.title || []).map(t => t.plain_text).join('').trim();
const fileUrl = p => { const f = p?.files?.[0]; return f?.file?.url || f?.external?.url || ''; };
const day = s => (s || '').slice(2, 10).replaceAll('-', '');

export function toBook(page, names) {
  const p = page.properties, range = p['독서기간']?.date, state = p['책크리스트']?.select?.name;
  const start = range?.start || p['시작일자']?.date?.start;
  const end = range?.end || (READ.includes(state) ? start : null);
  return {
    t: text(p['도서명']),
    p: p['페이지']?.number || 0,
    r: (p['평점']?.select?.name.match(/⭐/g) || []).length,
    n: p['번호']?.number || 0,
    c: fileUrl(p['책표지']) ? 1 : 0,
    f: p['인생책']?.checkbox ? 1 : 0,
    now: state === '읽는중' ? 1 : 0,
    u: page.url,
    s: start ? day(start) : '',
    // 읽는 중인 책은 예스24 표지라면 그 주소도 보냅니다
    ...(state === '읽는중' && { y: /^https:\/\/image\.yes24\.com\//.test(fileUrl(p['책표지'])) ? fileUrl(p['책표지']) : '' }),
    d: end ? day(end) : day(start || page.created_time) + 's',
    pub: (p['출판사']?.relation || []).map(x => names.get(x.id)).filter(Boolean).join('/'),
  };
}

async function load(env) {
  const [pubs, books] = await Promise.all([
    query(env, PUBLISHERS, ['이름']),
    query(env, BOOKS, ['도서명', '페이지', '평점', '인생책', '독서기간', '시작일자', '책크리스트', '출판사', '책표지', '번호']),
  ]);
  const names = new Map(pubs.map(p => [p.id, text(p.properties['이름'])]));
  covers = new Map(books.map(b => [text(b.properties['도서명']), fileUrl(b.properties['책표지'])]));
  pages = books.map(b => ({ id: b.id, t: text(b.properties['도서명']) })).filter(b => b.t);
  // 표지가 빈 책. 적는 중인 책을 건드리지 않게 3분 넘게 안 고친 것만 고릅니다
  empty = books.filter(b => !b.properties['책표지']?.files?.length && Date.now() - Date.parse(b.last_edited_time) > 180e3)
    .map(b => ({ id: b.id, book: toBook(b, names) })).filter(x => x.book.t);
  return books.map(b => toBook(b, names)).filter(b => b.t);
}

// 노션의 빈 책표지에 예스24 표지 주소를 넣습니다. 이미 있는 표지는 바꾸지 않습니다
async function fillCovers(env) {
  if (filling || Date.now() < fillAfter) return;
  filling = true;
  try {
    for (const { id, book } of empty.filter(x => !tried.has(`${x.id}|${x.book.t}`)).slice(0, 3)) {
      const x = await find(env, book);
      if (x.id) {
        const r = await fetch(`https://api.notion.com/v1/pages/${id}`, {
          method: 'PATCH',
          headers: { Authorization: `Bearer ${env.NOTION_TOKEN.trim()}`, 'Notion-Version': '2026-12-01', 'Content-Type': 'application/json' },
          body: JSON.stringify({ properties: { '책표지': { files: [{ type: 'external', name: '표지.jpg', external: { url: `https://image.yes24.com/goods/${x.id}/XL` } }] } } }),
        });
        fillStatus = r.status;
        // 수정 권한이 없으면 한 시간 뒤에 다시 해 봅니다
        if (!r.ok) { fillAfter = Date.now() + 3600e3; return; }
      }
      tried.add(`${id}|${book.t}`);
    }
  } catch (e) {
    console.error(e.message);
    fillAfter = Date.now() + 600e3;
  } finally {
    filling = false;
  }
}

function books(env) {
  if (cache.rows && Date.now() - cache.at < FRESH) return cache.rows;
  // 동시에 여러 명이 열어도 노션은 한 번만 읽습니다
  cache.wait ||= load(env)
    .then(rows => { cache.rows = rows; cache.at = Date.now(); return rows; })
    // 노션이 바쁘면 조금 전에 읽은 기록을 보여주고 30초 뒤에 다시 읽습니다
    .catch(e => { if (!cache.rows) throw e; cache.at = Date.now() + 10e3; return cache.rows; })
    .finally(() => { cache.wait = null; });
  return cache.wait;
}

// 책 페이지의 문장 표를 읽습니다. 표는 [페이지, 문장] 두 칸이고 첫 줄은 제목 줄이에요
const LONG = 140; // 카드에 다 들어가지 않는 긴 문장은 건너뜁니다
const plain = cell => (cell || []).map(t => t.plain_text).join('').trim();
export function toQuotes(rows, t) {
  return rows.map(r => r.table_row?.cells || []).filter(c => c.length === 2)
    .map(c => ({ t, p: plain(c[0]), q: plain(c[1]) }))
    .filter(x => x.q && x.q.length <= LONG && !/문장$/.test(x.q.slice(0, 5)));
}
async function children(env, id) {
  const r = await fetch(`https://api.notion.com/v1/blocks/${id}/children?page_size=100`, {
    headers: { Authorization: `Bearer ${env.NOTION_TOKEN.trim()}`, 'Notion-Version': '2026-12-01' },
  });
  if (!r.ok) throw new Error(`notion ${r.status}`);
  return (await r.json()).results;
}
const shuffle = a => { for (let i = a.length; i > 1;) { const j = Math.random() * i-- | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };
const quoted = new Map(); // 책마다 한 시간 동안 기억
async function quotesOf(env, { id, t }) {
  const old = quoted.get(id);
  if (old && Date.now() - old.at < 3600e3) return old.list;
  const table = (await children(env, id)).find(b => b.type === 'table' && b.table.table_width === 2);
  const list = table ? toQuotes(await children(env, table.id), t) : [];
  quoted.set(id, { at: Date.now(), list });
  return list;
}
let picked = { at: 0, wait: null };
async function pick(env) {
  await books(env);
  // 노션은 1초에 3번쯤만 읽을 수 있어서, 한 번에 새 책 5권만 두 권씩 열고 전에 읽은 문장과 섞습니다
  const old = [...quoted.values()].flatMap(x => x.list), got = [];
  let error;
  const todo = shuffle([...pages]).slice(0, 5);
  await Promise.all([0, 1].map(async () => {
    for (let b; !error && (b = todo.pop());) await quotesOf(env, b).then(l => got.push(...shuffle([...l]).slice(0, 3)), e => { error = e; });
  }));
  const list = [...new Map([...got, ...shuffle(old).slice(0, 16)].map(x => [x.q, x])).values()].slice(0, 20);
  if (!list.length && error) throw error;
  return shuffle(list);
}
function quotes(env) {
  // 여러 명이 함께 열어도 10초에 한 번만 새로 고릅니다
  if (!picked.wait || Date.now() - picked.at > 10e3) picked = { at: Date.now(), wait: pick(env) };
  return picked.wait;
}

const norm = s => s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^\p{L}\p{N}]/gu, '');

// 책 소개에 적힌 시리즈 번호를 찾습니다. 예: "문학동네시인선 224번으로 출간되었다"
const SERIES = {
  MIN: [/민음사 세계문학전집/, '세계\\s*문학\\s*전집'],
  CB: [/창비시선/, '창비\\s*시선'],
  MD: [/문학동네\s?시인선/, '문학동네\\s*시인선'],
  MJ: [/문학과지성 시인선/, '문학과\\s*지성사?\\s*시인선'],
};
export function number(item) {
  const names = (item.series || []).map(s => s.seriesName).join('/');
  const slot = Object.keys(SERIES).find(k => SERIES[k][0].test(names));
  if (!slot) return null;
  const intro = Object.values(item.contentDetail || {}).join(' ').replace(/<[^>]*>/g, ' ');
  const re = new RegExp(`${SERIES[slot][1]}의?[^0-9가-힣]{0,8}(?:제\\s*)?(\\d{1,3})\\s*(?:번|권|호)`, 'g');
  const hits = new Set([...intro.matchAll(re)].map(m => +m[1]));
  // 번호가 여러 개 나오면 어느 것이 맞는지 알 수 없으니 비워 둡니다
  return { slot, n: hits.size === 1 ? [...hits][0] : 0 };
}

async function find(env, book) {
  const key = `${book.t}|${book.pub}`;
  if (found.has(key)) return found.get(key);
  if (!env.YES24_KEY) throw new Error('YES24_KEY 없음');
  const url = new URL('https://apis.yes24.com/v1/goods/itemList');
  url.search = new URLSearchParams({ query: book.t.replace(/\(.*?\)/g, '').trim(), category: 'BOOK', pageSize: 30, detail: 'Y' });
  const r = await fetch(url, { headers: { 'X-Api-Key': env.YES24_KEY.trim() } });
  const d = await r.json();
  if (!d.success && d.errorCode !== 'SEARCH_001') throw new Error(`yes24 ${d.errorCode}`);
  const pubs = book.pub.split('/').map(norm).filter(Boolean);
  const same = x => pubs.some(p => norm(x.publisher).includes(p) || p.includes(norm(x.publisher)));
  const [x] = (d.data?.items || []).filter(x => norm(x.title) === norm(book.t))
    .sort((a, b) => same(b) - same(a) || (b.salePoint || 0) - (a.salePoint || 0));
  const out = x ? { id: x.itemId, h: x.length >= 120 && x.length <= 320 ? x.length : 210, s: (x.series || []).map(s => s.seriesName).join('/'), no: number(x) } : { id: 0 };
  if (found.size > 500) found.clear();
  found.set(key, out);
  return out;
}

export default {
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const send = (body, status = 200, age = 0) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': ORIGIN, 'Cache-Control': age ? `public, max-age=${age}` : 'no-store' },
    });
    if (req.method !== 'GET') return send({ error: 'GET만 받아요' }, 405);
    try {
      // 비밀 값이 들어 있는지만 알려 줍니다 (이름이 비슷한 것도 세어 오타를 찾기 쉽게)
      if (url.pathname === '/health') {
        const like = re => Object.keys(env).filter(k => re.test(k)).length;
        return send({ NOTION_TOKEN: !!env.NOTION_TOKEN, YES24_KEY: !!env.YES24_KEY, notionLike: like(/notion/i), yesLike: like(/yes/i), total: Object.keys(env).length, coverWrite: fillStatus });
      }
      if (url.pathname === '/books') {
        const rows = await books(env);
        if (empty.length) ctx.waitUntil(fillCovers(env));
        return send(rows);
      }
      if (url.pathname === '/quotes') return send(await quotes(env));
      if (url.pathname === '/find') {
        // 노션에 적힌 책만 찾아 줍니다
        const book = (await books(env)).find(b => b.t === url.searchParams.get('t'));
        return book ? send(await find(env, book), 200, 86400) : send({ error: '목록에 없는 책이에요' }, 404);
      }
      if (url.pathname === '/cover') {
        await books(env);
        const to = covers.get(url.searchParams.get('t'));
        // 노션 파일 주소는 한 시간쯤 뒤 만료되므로 짧게만 기억합니다
        return /^https:/.test(to || '') ? new Response(null, { status: 302, headers: { Location: to, 'Cache-Control': 'public, max-age=600' } }) : send({ error: '표지가 없어요' }, 404);
      }
      return send({ error: '없는 주소예요' }, 404);
    } catch (e) {
      console.error(e.message);
      // 원인 코드만 보내고 비밀 값이나 자세한 내용은 보내지 않습니다
      const why = /^(notion \d+ ?\w*|yes24 \w+|\w+ 없음)$/.test(e.message) ? e.message : 'unknown';
      return send({ error: '지금은 기록을 읽지 못해요', why }, 502);
    }
  },
};
