// 노션 비밀 키를 공개하지 않고 책꽂이에 독서 기록을 보내 주는 서버
//   GET /books        노션 도서DB의 책 목록 (?quick=1이면 노션을 기다리지 않고 저장해 둔 목록, ?now=1이면 지금 목록)
//   GET /find?t=제목  목록에 있는 책의 예스24 정보 (상품 번호, 책 높이, 시리즈. &now=1이면 시리즈 번호를 못 찾았던 책을 다시 찾기)
//   GET /sentences    책 페이지의 '문장 수집' 표에서 모은 모든 문장 (문장 서랍)
//   GET /quotes       그중 분홍색으로 칠한 문장에서 무작위로 고른 것 (메인 카드)
//   GET /page?id=&now=1    책 한 권의 정보와 한줄평, 모은 문장, 꼬리 물기 (책을 누르면 뜨는 창)
//   GET /basket       책바구니에 담아 둔 책 (책탑)
//   GET /search?q=   책바구니에 담을 책을 예스24에서 찾기
//   POST /basket      책바구니에 책 담기 (/search에서 찾은 책만, 하루 30권까지)
//   POST /basket/out  책바구니에서 책 삭제 (노션 휴지통으로, 하루 20권까지)
//   POST /basket/read 책바구니의 책을 읽는 중인 책으로 옮기기 (도서DB에 책 페이지를 만들고 책바구니에서 삭제)
//   GET /record?id=   책 한 권의 기간, 별점, 한줄평, 상태 (기록 창)
//   POST /record      기록 창에서 바꾼 것만 노션에 적기 (하루 40번까지)
//   GET /cover?t=제목 노션 책표지 이미지로 이동 (예스24에 없는 책)
const BOOKS = 'a2d0d87c-1961-4a64-b293-290661097502';
const GENRES = 'fbcd1d15-09ee-4ee7-8f9f-ff712e533a38';
const AUTHORS = '0d2a65c5-4347-4f00-9e84-80b73751722e';
const PUBLISHERS = '4382500c-25a5-81cc-a269-000bb3d1af31';
const YEARS = '6c0446d2-b771-4bf2-bfb3-57218cc07047';
const BASKET = '44daedb7-3c20-4252-b3e3-a7ba22afd595';
const ORIGIN = 'https://nyang03.github.io';
const READ = s => !!s && s !== '읽는중'; // 읽는중만 빼고 모두 다 읽은 책입니다 (완독, 추천, 재독, 구매한 책, 대여)
const FRESH = 20e3; // 노션을 다시 읽기까지 기다리는 시간

let cache = { at: 0, rows: null, wait: null };
const found = new Map(), asked = new Map();
let covers = new Map();
let pages = [];
let empty = [], filling = false, fillAfter = 0, fillStatus = 0;
const tried = new Set();

// 노션이 바쁘다고 하면(429, 5xx) 잠깐 쉬었다가 두 번까지 다시 부릅니다
async function notion(url, init) {
  for (let i = 0; ; i++) {
    const r = await fetch(url, init);
    // 새로 만드는 요청은 이미 만들어졌을 수도 있으니 429일 때만 다시 합니다
    if (i > 1 || !(r.status === 429 || r.status >= 500 && !String(url).endsWith('/v1/pages'))) return r;
    await new Promise(z => setTimeout(z, Math.min(3e3, 1e3 * (+r.headers.get('Retry-After') || 0) || 600 * (i + 1))));
  }
}
async function query(env, id, props) {
  if (!env.NOTION_TOKEN) throw new Error('NOTION_TOKEN 없음');
  const url = new URL(`https://api.notion.com/v1/data_sources/${id}/query`);
  for (const p of props) url.searchParams.append('filter_properties[]', p);
  const out = [];
  let cursor;
  do {
    const r = await notion(url, {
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

export function toBook(page, names, author = new Map(), genre = new Map()) {
  const list = (k, m) => (page.properties[k]?.relation || []).map(x => m.get(x.id)).filter(Boolean);
  const p = page.properties, range = p['독서기간']?.date, state = p['책크리스트']?.select?.name;
  const start = range?.start || p['시작일자']?.date?.start;
  const end = range?.end || (READ(state) ? start || page.created_time : null);
  return {
    t: text(p['도서명']),
    p: p['페이지']?.number || 0,
    r: (p['평점']?.select?.name.match(/⭐/g) || []).length,
    n: p['번호']?.number || 0,
    c: fileUrl(p['책표지']) ? 1 : 0,
    f: p['인생책']?.checkbox ? 1 : 0,
    k: state === '추천' ? 1 : 0,
    ...(state === '구매한 책' && { h: 1 }),
    now: state === '읽는중' ? 1 : 0,
    u: page.url,
    s: start ? day(start) : '',
    d: end ? day(end) : day(start || page.created_time) + 's',
    pub: list('출판사', names).join('/'),
    a: list('저자', author),
    g: list('분야', genre),
  };
}

// 분야와 저자 이름은 거의 안 바뀌니 한 시간에 한 번만 읽습니다. 못 읽어도 책 목록은 보냅니다
const edited = new Map();
const nameCache = new Map();
async function named(env, id, wait = 3600e3) {
  const old = nameCache.get(id) || { at: 0, names: new Map() };
  if (Date.now() - old.at < wait) return old.names;
  const next = { at: Date.now(), names: old.names };
  nameCache.set(id, next);
  try {
    next.names = new Map((await query(env, id, [])).map(p => [p.id, text(Object.values(p.properties).find(x => x.type === 'title' || x.title))]));
  } catch (e) { console.error(e.message); next.at -= 3300e3; }
  return next.names;
}

async function load(env) {
  let [pubs, books, genre, author] = await Promise.all([
    query(env, PUBLISHERS, ['이름']),
    query(env, BOOKS, ['도서명', '페이지', '평점', '인생책', '독서기간', '시작일자', '책크리스트', '출판사', '책표지', '번호', '분야', '저자']),
    named(env, GENRES),
    named(env, AUTHORS),
  ]);
  // 처음 보는 저자가 있으면 1분에 한 번까지 이름을 다시 읽습니다
  if (books.some(b => (b.properties['저자']?.relation || []).some(x => !author.has(x.id)))) author = await named(env, AUTHORS, 60e3);
  // 방금 기록 창에서 고친 책은 노션 목록에 늦게 나와도 고친 내용으로 보여줍니다
  books = books.map(b => { const n = edited.get(b.id); return n && Date.now() - n.at < 90e3 && n.page.last_edited_time >= b.last_edited_time ? n.page : b; });
  const names = new Map(pubs.map(p => [p.id, text(p.properties['이름'])]));
  covers = new Map(books.map(b => [text(b.properties['도서명']), fileUrl(b.properties['책표지'])]));
  pages = books.map(b => ({
    id: b.id, t: text(b.properties['도서명']), e: b.last_edited_time,
    g: (b.properties['분야']?.relation || []).map(x => genre.get(x.id)).filter(Boolean),
  })).filter(b => b.t);
  // 표지가 빈 책. 적는 중인 책을 건드리지 않게 3분 넘게 안 고친 것만 고릅니다
  empty = books.filter(b => !b.properties['책표지']?.files?.length && Date.now() - Date.parse(b.last_edited_time) > 180e3)
    .map(b => ({ id: b.id, book: toBook(b, names, author) })).filter(x => x.book.t);
  const rows = books.map(b => toBook(b, names, author, genre));
  recent = rows.filter((b, i) => b.t && books[i].created_time > '2026-12-30');
  return rows.filter(b => b.t);
}

// books.js를 만든 뒤에 새로 적은 책은 서버가 책등을 미리 찾아 두고 책 목록에 같이 보냅니다.
// 그래야 책꽂이를 열자마자 책등 사진이 보입니다. 하루가 지나면 예스24에서 다시 찾습니다
const SPINES = 'spines-2';
let recent = [], spines = null, learning = false;
const learned = async env => spines ||= (await env.SENTENCES.get(SPINES, 'json').catch(() => null)) || {};
const withSpines = async (env, rows) => { const m = await learned(env); return rows.map(b => m[b.u] ? { ...b, y: m[b.u].x } : b); };
async function learn(env) {
  if (learning) return;
  learning = true;
  try {
    const m = await learned(env), now = Date.now();
    // 예스24에 없거나 책등 사진이 없는 책은 곧 올라올 수 있으니 한 시간 뒤에 다시 봅니다
    const todo = recent.filter(b => { const o = m[b.u]; return !o || o.t !== b.t || now - o.at > (o.x.w ? 864e5 : o.x.id ? 36e5 : 6e5); }).slice(0, 5);
    if (!todo.length) return;
    const got = await Promise.all(todo.map(b => find(env, b, true).catch(e => console.error(e.message))));
    const next = { ...(await env.SENTENCES.get(SPINES, 'json')) };
    todo.forEach((b, i) => { if (got[i]?.w !== undefined) next[b.u] = { t: b.t, at: now, x: got[i] }; });
    spines = next;
    await env.SENTENCES.put(SPINES, JSON.stringify(next));
  } catch (e) { console.error(e.message); } finally { learning = false; }
}
// 책등 사진의 폭(높이 400일 때). 사진이 없으면 넓은 안내 그림이 오므로 0, 못 읽으면 undefined
export function widthOf(a) {
  for (let i = 2; i + 9 < a.length && a[i] === 255;) {
    const k = a[i + 1];
    if (k >= 0xC0 && k <= 0xCF && ![0xC4, 0xC8, 0xCC].includes(k)) { const h = a[i + 5] << 8 | a[i + 6], w = a[i + 7] << 8 | a[i + 8]; return h >= w * 2 ? Math.round(w * 400 / h) : 0; }
    i += 2 + (a[i + 2] << 8 | a[i + 3]);
  }
}
const spineWidth = async id => { try { const r = await fetch(`https://image.yes24.com/goods/${id}/SIDE/L`); return r.ok ? widthOf(new Uint8Array(await r.arrayBuffer())) : undefined; } catch { return undefined; } };

// 노션의 빈 책표지에 예스24 표지 주소를 넣습니다. 주소가 .jpg로 끝나야 노션 갤러리가 그림으로 봅니다. 이미 있는 표지는 바꾸지 않습니다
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
          body: JSON.stringify({ properties: { '책표지': { files: [{ type: 'external', name: '표지.jpg', external: { url: `https://image.yes24.com/goods/${x.id}/XL.jpg` } }] } } }),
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

// 마지막으로 읽은 목록을 KV에 저장해 둡니다. 노션이 느리거나 바쁠 때 먼저 보여줍니다
const LAST = 'books-1';
let keptText = null;
const kept = async env => (await env.SENTENCES.get(LAST, 'json').catch(() => null)) || null;
async function keep(env, rows) {
  const now = JSON.stringify(rows);
  if (now === keptText) return;
  try {
    // 바뀐 것이 있을 때만 씁니다 (KV는 하루에 1,000번까지 쓸 수 있습니다)
    if (JSON.stringify(await kept(env)) !== now) await env.SENTENCES.put(LAST, now);
    keptText = now;
  } catch (e) { console.error(e.message); }
}

// 저장해 둔 목록을 바로 돌려줄 때도 언제나 약속(Promise)으로 돌려줍니다
async function books(env, ctx, wait = FRESH) {
  if (cache.rows && Date.now() - cache.at < wait) return cache.rows;
  // 동시에 여러 명이 열어도 노션은 한 번만 읽습니다
  cache.wait ||= load(env)
    .then(rows => { cache.rows = rows; cache.at = Date.now(); const job = keep(env, rows); return ctx ? (ctx.waitUntil(job), rows) : job.then(() => rows); })
    // 노션이 바쁘면 조금 전에 읽은 기록을 보여주고 30초 뒤에 다시 읽습니다
    .catch(async e => {
      if (cache.rows) { cache.at = Date.now() + 10e3; return cache.rows; }
      console.error(e.message);
      const rows = await kept(env);
      if (!rows) throw e;
      return rows;
    })
    .finally(() => { cache.wait = null; });
  return cache.wait;
}

// 책 페이지의 '문장 수집' 표를 읽습니다. 표는 [페이지, 문장] 두 칸이고, 분홍색으로 칠한 줄은 h: 1
const clean = x => {
  const kept = [];
  return x.replace(/<br\s*\/?>/g, '\n').replace(/\\([^\w\s])/g, (_, c) => `\uE000${kept.push(c) - 1}\uE001`)
    .replace(/<[^>]+>/g, '').replace(/\[([^\]]*)\]\([^)]*\)/g, '$1').replace(/(\*\*|\*|~~|`)(\S(?:.*?\S)?)\1/g, '$2')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&')
    .replace(/\uE000(\d+)\uE001/g, (_, n) => kept[n]).replace(/[ \t]*\n[ \t]*/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
};
export function toSentences(markdown) {
  const out = [];
  for (const [, table] of markdown.matchAll(/<table[^>]*>([\s\S]*?)<\/table>/g)) {
    for (const [, attr, row] of table.matchAll(/<tr([^>]*)>([\s\S]*?)<\/tr>/g)) {
      const cells = [...row.matchAll(/<td([^>]*?)(?:\/>|>([\s\S]*?)<\/td>)/g)];
      if (cells.length !== 2) continue;
      const p = clean(cells[0][2] || ''), q = clean(cells[1][2] || '');
      if (!q || (/문장$/.test(q) && q.length <= 5)) continue; // 빈 줄과 제목 줄
      const pink = /color="pink/.test(attr + cells[0][1] + cells[1][1] + (cells[1][2] || ''));
      out.push({ p, q, ...(pink && { h: 1 }) });
    }
  }
  return out;
}

// 한줄평은 맨 위 콜아웃, 꼬리 물기는 '꼬리 물기' 콜아웃 뒤에 적은 글입니다. 비어 있으면 넣지 않습니다
export function toNotes(markdown) {
  const calls = [...markdown.matchAll(/<callout[^>]*>([\s\S]*?)<\/callout>/g)].map(m => ({ x: clean(m[1].replace(/(?<!\\)\*\*/g, '')), end: m.index + m[0].length }));
  const is = (c, t) => c.x.replace(/\s/g, '') === t;
  const from = calls.findIndex(c => is(c, '문장수집')), tail = calls.find(c => is(c, '꼬리물기'));
  const w = from === 0 ? '' : (calls[0]?.x || '').replace(/^한\s?줄\s?평\s*[:\-]?\s*/, '');
  const rest = tail ? markdown.slice(tail.end) : '', n = [];
  for (const part of rest.replace(/<colgroup>[\s\S]*?<\/colgroup>/g, '').split(/<\/?(?:table|tr|td|p|callout)\b[^>]*>/)) { const x = clean(part.replace(/(?<!\\)\*\*/g, '')); if (x) n.push(x); }
  return { ...(w && { w }), ...(n.length && { n }) };
}
const readPage = async (env, id) => {
  const r = await fetch(`https://api.notion.com/v1/pages/${id}/markdown`, { headers: { Authorization: `Bearer ${env.NOTION_TOKEN.trim()}`, 'Notion-Version': '2026-03-11' } });
  if (!r.ok) throw r.status;
  const m = (await r.json()).markdown || '';
  return { v: FORM, l: toSentences(m), ...toNotes(m) };
};
const live = new Map(); // 방금 읽은 페이지는 5초 동안 다시 읽지 않습니다
const FORM = 2; // 저장하는 모양이 바뀌면 올립니다. 예전 모양으로 저장된 책은 차례로 다시 읽습니다

// 모은 문장은 Cloudflare KV에 저장하고, 그 뒤로 고친 책만 다시 읽습니다
const KEY = 'sentences-1';
let shelf = null, shelfAt = 0, collecting = false, collectAfter = 0;
async function stored(env) {
  if (!shelf || Date.now() - shelfAt > 30e3) {
    shelf = (await env.SENTENCES.get(KEY, 'json')) || {};
    shelfAt = Date.now();
  }
  return shelf;
}
// 노션의 수정 시각은 분 단위라서, 고친 지 1분이 지난 책만 읽어야 빠뜨리는 문장이 없습니다
const stale = have => pages.filter(b => have[b.id]?.e !== b.e && Date.now() - Date.parse(b.e) > 60e3);
async function collect(env) {
  if (collecting || Date.now() < collectAfter) return;
  collecting = true;
  try {
    const have = { ...(await stored(env)) }, todo = [...stale(have), ...pages.filter(b => have[b.id]?.e === b.e && have[b.id].v !== FORM)].slice(0, 12), gone = Object.keys(have).filter(id => !pages.some(b => b.id === id));
    let changed = 0;
    // 노션은 1초에 3번쯤만 읽을 수 있습니다
    for (const b of todo) {
      const wait = new Promise(z => setTimeout(z, 400));
      let page;
      try { page = await readPage(env, b.id); } catch (e) { console.error(`문장 ${e}`); collectAfter = Date.now() + 30e3; break; }
      have[b.id] = { e: b.e, ...page };
      changed++;
      await wait;
    }
    if (pages.length) for (const id of gone) { delete have[id]; changed++; }
    if (changed) { await env.SENTENCES.put(KEY, JSON.stringify(have)); shelf = have; shelfAt = Date.now(); }
    await keepDrawer(env);
  } finally {
    collecting = false;
  }
}
// 다 모은 문장 목록도 KV에 저장해 둡니다. 노션이 바빠서 책 목록을 못 읽어도 문장은 보여줄 수 있습니다
const DRAWER = 'drawer-1';
let drawerText = null;
const drawer = have => pages.filter(b => have[b.id]?.l.length).map(b => ({ t: b.t, g: b.g, l: have[b.id].l }));
async function keepDrawer(env) {
  if (!pages.length) return;
  const now = JSON.stringify(drawer(await stored(env)));
  if (now === drawerText || now === '[]') return;
  if (await env.SENTENCES.get(DRAWER) !== now) await env.SENTENCES.put(DRAWER, now);
  drawerText = now;
}
async function sentences(env, quick) {
  if (!quick) await books(env).catch(e => console.error(e.message));
  if (!pages.length) {
    const b = await env.SENTENCES.get(DRAWER, 'json');
    if (b) return { todo: 0, b };
    await books(env);
    if (!pages.length) throw new Error('책 목록 없음');
  }
  const have = await stored(env);
  return { todo: stale(have).length, b: drawer(have) };
}
const LONG = 140; // 메인 카드에 다 들어가지 않는 긴 문장은 건너뜁니다
async function quotes(env) {
  const all = (await sentences(env, true)).b.flatMap(b => b.l.filter(x => x.q.length <= LONG).map(x => ({ t: b.t, ...x })));
  const pink = all.filter(x => x.h), from = pink.length >= 20 ? pink : all;
  for (let i = from.length; i > 1;) { const j = Math.random() * i-- | 0; [from[i], from[j]] = [from[j], from[i]]; }
  return from.slice(0, 20).map(({ t, p, q }) => ({ t, p, q }));
}

const norm = s => s.toLowerCase().replace(/\(.*?\)|\[.*?\]/g, '').replace(/[^\p{L}\p{N}]/gu, '');

// 책 소개에 적힌 시리즈 번호를 찾습니다. 예: "문학동네시인선 224번으로 출간되었다"
const SERIES = {
  MIN: [/민음사 세계문학전집/, '세계\\s*문학\\s*전집'],
  CB: [/창비시선/, '창비\\s*시선'],
  MD: [/문학동네\s?시인선/, '문학동네\\s*시인선'],
  MJ: [/문학과지성 시인선/, '문학과\\s*지성사?\\s*시인선'],
  HD: [/현대지성 클래식/, '현대\\s*지성\\s*클래식'],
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

async function find(env, book, again) {
  const key = `${book.t}|${book.pub}`;
  const old = found.get(key);
  // 새로고침 버튼: 시리즈 번호를 못 찾았던 책만, 1분이 지났으면 다시 찾습니다
  if (old && !(again && !old.no?.n && Date.now() - (asked.get(key) || 0) > 60e3)) return old;
  if (!env.YES24_KEY) throw new Error('YES24_KEY 없음');
  const look = async q => {
    const url = new URL('https://apis.yes24.com/v1/goods/itemList');
    url.search = new URLSearchParams({ query: q, category: 'BOOK', pageSize: 30, detail: 'Y' });
    const d = await (await fetch(url, { headers: { 'X-Api-Key': env.YES24_KEY.trim() } })).json();
    if (!d.success && d.errorCode !== 'SEARCH_001') throw new Error(`yes24 ${d.errorCode}`);
    return best(d.data?.items || []);
  };
  const pubs = book.pub.split('/').map(norm).filter(Boolean);
  const same = x => pubs.some(p => norm(x.publisher).includes(p) || p.includes(norm(x.publisher)));
  const mine = x => (book.a || []).some(a => wrote(a, x.author));
  const best = l => l.filter(x => norm(x.title) === norm(book.t))
    .sort((a, b) => mine(b) - mine(a) || same(b) - same(a) || (b.salePoint || 0) - (a.salePoint || 0))[0];
  const title = book.t.replace(/\(.*?\)/g, '').trim();
  let x = await look(title);
  // '온'처럼 짧거나 흔한 제목은 제목만으로는 안 나와서, 저자 이름을 붙여 한 번 더 찾습니다
  if (book.a?.length && !(x && mine(x))) { const y = await look(`${title} ${book.a[0]}`); if (y && (!x || mine(y))) x = y; }
  const out = x ? { id: x.itemId, h: x.length >= 120 && x.length <= 320 ? x.length : 210, s: (x.series || []).map(s => s.seriesName).join('/'), no: number(x), w: await spineWidth(x.itemId) } : { id: 0, w: 0 };
  if (found.size > 500) { found.clear(); asked.clear(); }
  found.set(key, out); asked.set(key, Date.now());
  return out;
}

// 책바구니에는 '제목_저자'만 손으로 적혀 있어서, 띄어쓰기나 오타가 조금 달라도 같은 책으로 봅니다
const only = (t, s) => /[가-힣]/.test(t) ? norm(s).replace(/[a-z]/g, '') : norm(s);
const pairs = s => new Set(Array.from({ length: Math.max(1, s.length - 1) }, (_, i) => s.slice(i, i + 2)));
export function alike(a, b) {
  const p = only(a, a), q = /\d$/.test(p) ? only(a, b) : only(a, b).replace(/\d+$/, ''); // '제목 1'은 '제목'과 같은 책
  if (p !== q && p.length > 3 && q.includes(p)) return 0.9; // '빅터 프랭클의 죽음의 수용소에서'처럼 앞뒤에 말이 붙은 제목
  const x = pairs(p), y = pairs(q);
  return 2 * [...x].filter(k => y.has(k)).length / (x.size + y.size);
}
const wrote = (a, by) => !a || !by || a.split(/\s+/).map(norm).some(w => w.length > 1 && norm(by).includes(w.slice(0, 2)));
// 번역 제목이 바뀐 책
const RENAMED = { '불쌍한 찰리 이야기': '가난한 찰리의 연감' };
export function pick({ t, a }, items) {
  const l = items.filter(x => !/세트|시리즈$|큰글자|청소년|노트/.test(x.title) && wrote(a, x.author)).map(x => [Math.round(alike(t, x.title) * 20), x]).sort((x, y) => y[0] - x[0]);
  // 책등 사진이 없는 판본도 있어서, 제목이 거의 같은 판본을 여섯까지 보냅니다
  return l.length && l[0][0] >= 9 ? { by: l[0][1].author.split(/ (?:저|등저|글|원저|편저|공저)(?:\/|\s|$)/)[0], t: l[0][1].title.replace(/\[.*?\]|\(.*?\)/g, '').trim(), i: l.filter(x => x[0] >= Math.min(18, l[0][0])).slice(0, 6).map(x => [x[1].itemId, x[1].length >= 120 && x[1].length <= 320 ? x[1].length : 210]) } : { i: [] };
}
let basket = { at: 0, out: null, wait: null };
const FOUND = 'basket-2';
async function loadBasket(env) {
  const [rows, read] = await Promise.all([query(env, BASKET, ['title']), cache.rows || kept(env).then(l => l || books(env))]);
  const l = rows.sort((x, y) => x.created_time < y.created_time ? -1 : 1).map(x => {
    const [t, ...a] = text(Object.values(x.properties).find(v => v.title)).split('_');
    return { t: RENAMED[t.trim()] || t.trim(), a: a.join(' ').trim(), k: x.id };
  }).filter(b => b.t && !read.some(x => alike(b.t, x.t) >= 0.9 && wrote(b.a, x.a.join(' ')))); // 책장으로 옮긴 책은 뺍니다
  // 예스24에서 찾은 상품 번호는 하루만 기억합니다
  const have = (await env.SENTENCES.get(FOUND, 'json')) || {}, key = b => `${b.t}_${b.a}`;
  const todo = l.filter(b => !have[key(b)]).slice(0, 25);
  await Promise.all(todo.map(async b => {
    const url = new URL('https://apis.yes24.com/v1/goods/itemList');
    url.search = new URLSearchParams({ query: b.t, category: 'BOOK', pageSize: 30, detail: 'Y' });
    try {
      const d = await (await fetch(url, { headers: { 'X-Api-Key': env.YES24_KEY.trim() } })).json();
      if (d.success || d.errorCode === 'SEARCH_001') have[key(b)] = pick(b, d.data?.items || []);
    } catch (e) { console.error(e.message); }
  }));
  if (todo.some(b => have[key(b)])) await env.SENTENCES.put(FOUND, JSON.stringify(have), { expirationTtl: 86400 }).catch(e => console.error(e.message));
  return l.map(b => { const f = have[key(b)] || { i: [] }; return { t: f.t || b.t, a: f.by || b.a, i: f.i, k: b.k }; });
}
async function inBasket(env, wait = 60e3) {
  if (basket.out && Date.now() - basket.at < wait) return basket.out;
  basket.wait ||= loadBasket(env)
    .then(out => { basket.out = out; basket.at = Date.now(); return out; })
    .catch(e => { if (!basket.out) throw e; basket.at = Date.now() - 30e3; return basket.out; })
    .finally(() => { basket.wait = null; });
  return basket.wait;
}

// 담기 버튼은 공개 페이지에서 숨기지만, 서버 주소는 누구나 알 수 있습니다.
// 그래서 예스24에서 찾은 책만 담을 수 있게 표시(sig)를 확인하고, 하루에 할 수 있는 횟수를 정해 둡니다
const mark = async (env, x) => {
  const enc = new TextEncoder(), key = await crypto.subtle.importKey('raw', enc.encode('basket:' + env.NOTION_TOKEN.trim()), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  return [...new Uint8Array(await crypto.subtle.sign('HMAC', key, enc.encode(JSON.stringify([x.id, x.t, x.a, x.h]))))].map(n => n.toString(16).padStart(2, '0')).join('').slice(0, 32);
};
const DAILY = { search: 200, add: 30, out: 20, read: 10, record: 40 };
async function spend(env, kind) {
  const key = `${kind}-${new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10)}`, n = +(await env.SENTENCES.get(key)) || 0;
  if (n >= DAILY[kind]) return false;
  await env.SENTENCES.put(key, String(n + 1), { expirationTtl: 2 * 86400 }).catch(e => console.error(e.message));
  return true;
}
const bare = s => String(s || '').replace(/\[.*?\]|\(.*?\)/g, '').replace(/[_\s]+/g, ' ').trim();
export function toResults(items) {
  const seen = new Set(), out = [];
  for (const x of items) {
    const t = bare(x.title), a = bare((x.author || '').split(/ (?:저|등저|글|원저|편저|공저)(?:\/|\s|$)/)[0]), k = norm(t) + norm(a);
    if (!t || seen.has(k)) continue;
    seen.add(k);
    out.push({ id: x.itemId, t, a, p: x.publisher || '', h: x.length >= 120 && x.length <= 320 ? x.length : 210 });
  }
  return out.slice(0, 10);
}
async function search(env, q) {
  const url = new URL('https://apis.yes24.com/v1/goods/itemList');
  url.search = new URLSearchParams({ query: q, category: 'BOOK', pageSize: 20, detail: 'Y' });
  const d = await (await fetch(url, { headers: { 'X-Api-Key': env.YES24_KEY.trim() } })).json();
  if (!d.success && d.errorCode !== 'SEARCH_001') throw new Error(`yes24 ${d.errorCode}`);
  return Promise.all(toResults(d.data?.items || []).map(async x => ({ ...x, sig: await mark(env, x) })));
}
async function putIn(env, x) {
  if (typeof x?.sig !== 'string' || x.sig !== await mark(env, x)) return [{ error: '다시 찾아서 담아 주세요.' }, 400];
  const { t, a } = x;
  // 저장해 둔 목록으로 확인해서, 노션이 바빠도 담을 수 있게 합니다
  const [read, now] = await Promise.all([cache.rows || kept(env).then(l => l || books(env)), inBasket(env).catch(() => null)]);
  // 읽은 책은 책탑에서 숨기니 담지 않습니다
  if (read.some(b => alike(t, b.t) >= 0.9 && wrote(a, b.a.join(' ')))) return [{ error: '이미 책장에 있는 책이에요.' }, 409];
  if (now?.some(b => norm(b.t) === norm(t))) return [{ error: '이미 책바구니에 있어요.' }, 409];
  if (!await spend(env, 'add')) return [{ error: '오늘은 더 담을 수 없어요. 내일 다시 해 주세요.' }, 429];
  const r = await notion('https://api.notion.com/v1/pages', {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.NOTION_TOKEN.trim()}`, 'Notion-Version': '2026-12-01', 'Content-Type': 'application/json' },
    body: JSON.stringify({ parent: { type: 'data_source_id', data_source_id: BASKET }, properties: { title: { title: [{ text: { content: a ? `${t}_${a}` : t } }] } } }),
  });
  if (!r.ok) {
    console.error(`담기 ${r.status} ${(await r.text()).slice(0, 200)}`);
    return [{ error: r.status === 403 ? "노션 연결에 '콘텐츠 입력' 권한이 필요해요." : '노션에 담지 못했어요. 잠시 뒤에 다시 해 주세요.' }, 502];
  }
  const made = { t, a, i: [[x.id, x.h]], k: (await r.json().catch(() => ({}))).id };
  if (!now) return [{ list: null, made }, 200];
  const list = [...now, made];
  basket.out = list; basket.at = Date.now() - 50e3; // 10초 뒤에 노션에서 다시 읽습니다
  return [{ list }, 200];
}

// 책 삭제: 노션 휴지통으로 옮깁니다. 책바구니에 있는 줄만 옮길 수 있습니다
const trash = (env, k) => notion(`https://api.notion.com/v1/pages/${k}`, {
  method: 'PATCH',
  headers: { Authorization: `Bearer ${env.NOTION_TOKEN.trim()}`, 'Notion-Version': '2026-12-01', 'Content-Type': 'application/json' },
  body: JSON.stringify({ in_trash: true }),
});
async function takeOut(env, x) {
  const k = String(x?.k || '');
  if (!/^[0-9a-f-]{32,36}$/.test(k) || !(await query(env, BASKET, ['title'])).some(p => p.id === k)) return [{ error: '책바구니에 없는 책이에요.' }, 404];
  if (!await spend(env, 'out')) return [{ error: '오늘은 더 삭제할 수 없어요. 노션에서 지워 주세요.' }, 429];
  const r = await trash(env, k);
  if (!r.ok) { console.error(`삭제 ${r.status} ${(await r.text()).slice(0, 200)}`); return [{ error: '지금은 삭제하지 못했어요. 잠시 뒤에 다시 해 주세요.' }, 502]; }
  if (basket.out) { basket.out = basket.out.filter(b => b.k !== k); basket.at = Date.now() - 50e3; }
  return [{ k }, 200];
}

// 읽기 시작: 예스24 정보로 도서DB에 책 페이지를 만들고(기본 템플릿, 읽는중, 시작일자 오늘) 책바구니에서는 지웁니다
const KINDS = [[/에세이/, '에세이'], [/인문/, '인문'], [/자기계발/, '자기계발'], [/경제|경영/, '경제/경영'], [/사회|정치/, '정치/사회'], [/과학/, '과학'], [/역사/, '역사'], [/예술/, '예술'], [/여행/, '여행'], [/만화/, '만화'], [/건강/, '건강'], [/소설|시|희곡/, '소설']];
export function toFacts(x) {
  const sort = (x.goodsSortNm || '').split('-').pop(), more = [x.title, x.subTitle, ...(x.series || []).map(s => s.seriesName)].join(' ');
  const by = (x.author || '').split(/ (?:저|등저|글|원저|편저|공저)(?:\/|\s|$)/)[0];
  return {
    id: x.itemId, p: +x.pages || 0, pub: (x.publisher || '').trim(),
    a: by.split(',').map(bare).filter(Boolean).slice(0, 4),
    g: /소설\/시/.test(sort) && /시집|시선|시인선|의 시(?:\s|$)/.test(more) ? '시' : KINDS.find(k => k[0].test(sort))?.[1] || '',
  };
}
async function facts(env, b) {
  const ids = b.i.map(x => x[0]);
  if (!ids.length) return null;
  const url = new URL('https://apis.yes24.com/v1/goods/itemList');
  url.search = new URLSearchParams({ query: b.t, category: 'BOOK', pageSize: 30, detail: 'Y' });
  const d = await (await fetch(url, { headers: { 'X-Api-Key': env.YES24_KEY.trim() } })).json();
  // 같은 책이 여러 판본이면 가장 많이 팔린 것으로 합니다
  const [x] = (d.data?.items || []).filter(x => ids.includes(x.itemId)).sort((p, q) => (q.salePoint || 0) - (p.salePoint || 0));
  return x ? toFacts(x) : null;
}
const post = (env, body) => notion('https://api.notion.com/v1/pages', {
  method: 'POST',
  headers: { Authorization: `Bearer ${env.NOTION_TOKEN.trim()}`, 'Notion-Version': '2026-12-01', 'Content-Type': 'application/json' },
  body: JSON.stringify(body),
});
const plain = s => norm(s).replace(/^도서출판|출판사$|출판$/g, '');
// 저자, 출판사 이름에 맞는 줄을 찾고, 없으면 새로 만듭니다. 안 되면 그 칸만 비워 둡니다
async function linked(env, db, names, add = true) {
  const out = [];
  try {
    const rows = names.length ? await query(env, db, []) : [];
    for (const name of names) {
      const title = p => text(Object.values(p.properties).find(v => v.type === 'title' || v.title));
      const hit = rows.find(p => norm(title(p)) === norm(name)) || rows.find(p => plain(name) && plain(title(p)) === plain(name));
      if (hit) { out.push(hit.id); continue; }
      if (!add) continue;
      const r = await post(env, { parent: { type: 'data_source_id', data_source_id: db }, properties: { title: { title: [{ text: { content: name } }] } } });
      if (r.ok) out.push((await r.json()).id); else console.error(`이름 만들기 ${r.status} ${(await r.text()).slice(0, 200)}`);
    }
  } catch (e) { console.error(e.message); }
  return [...new Set(out)].map(id => ({ id }));
}
const making = new Set();
async function readIt(env, x) {
  const k = String(x?.k || ''), gone = [{ error: '책바구니에 없는 책이에요.' }, 404];
  if (!/^[0-9a-f-]{32,36}$/.test(k)) return gone;
  if (making.has(k)) return [{ error: '지금 만들고 있어요.' }, 409];
  making.add(k);
  try {
    if (!(await query(env, BASKET, ['title'])).some(p => p.id === k)) return gone;
    const b = (await inBasket(env)).find(b => b.k === k);
    if (!b) return gone;
    if (!await spend(env, 'read')) return [{ error: '오늘은 더 만들 수 없어요. 노션에서 추가해 주세요.' }, 429];
    const f = await facts(env, b).catch(e => (console.error(e.message), null)) || { id: 0, p: 0, pub: '', a: b.a ? [b.a] : [], g: '' };
    const today = new Date(Date.now() + 9 * 3600e3).toISOString().slice(0, 10);
    const author = await linked(env, AUTHORS, f.a), pub = await linked(env, PUBLISHERS, f.pub ? [f.pub] : []);
    const genre = await linked(env, GENRES, f.g ? [f.g] : [], false), year = await linked(env, YEARS, [today.slice(0, 4)], false);
    const r = await post(env, {
      parent: { type: 'data_source_id', data_source_id: BOOKS },
      template: { type: 'default', timezone: 'Asia/Seoul' },
      properties: {
        '도서명': { title: [{ text: { content: b.t } }] },
        '책크리스트': { select: { name: '읽는중' } },
        '시작일자': { date: { start: today } },
        ...(f.p && { '페이지': { number: f.p } }),
        ...(f.id && { '책표지': { files: [{ type: 'external', name: '표지.jpg', external: { url: `https://image.yes24.com/goods/${f.id}/XL.jpg` } }] } }),
        ...(author.length && { '저자': { relation: author } }),
        ...(pub.length && { '출판사': { relation: pub } }),
        ...(genre.length && { '분야': { relation: genre } }),
        ...(year.length && { '연도': { relation: year } }),
      },
    });
    if (!r.ok) { console.error(`책 만들기 ${r.status} ${(await r.text()).slice(0, 300)}`); return [{ error: '책 페이지를 만들지 못했어요. 잠시 뒤에 다시 해 주세요.' }, 502]; }
    // 페이지가 만들어진 다음에만 책바구니에서 지웁니다
    const t = await trash(env, k).catch(() => null);
    if (!t?.ok) console.error(`책바구니에서 지우기 ${t?.status}`);
    if (basket.out) { basket.out = basket.out.filter(b => b.k !== k); basket.at = Date.now() - 50e3; }
    cache.at = 0;
    nameCache.clear();
    return [{ k, left: !t?.ok }, 200];
  } finally { making.delete(k); }
}

// 기록 창: 기간, 별점, 한줄평, 상태를 읽고 씁니다. 목록에 있는 책만 됩니다
const STATES = ['읽는중', '완독', '추천', '재독', '구매한 책', '대여'];
const api = (env, path, method = 'GET', body) => notion(`https://api.notion.com/v1/${path}`, {
  method,
  headers: { Authorization: `Bearer ${env.NOTION_TOKEN.trim()}`, 'Notion-Version': '2026-12-01', 'Content-Type': 'application/json' },
  ...(body && { body: JSON.stringify(body) }),
});
const json = async r => { if (!r.ok) throw new Error(`notion ${r.status} ${(await r.text()).slice(0, 200)}`); return r.json(); };
const listed = async (env, id) => /^[0-9a-f]{32}$/.test(id) && (cache.rows || await kept(env) || await books(env)).some(b => b.u.endsWith(id));
export function toRecord({ properties: p }) {
  const d = p['독서기간']?.date, s = d?.start || p['시작일자']?.date?.start || '';
  return { s: s.slice(0, 10), e: (d?.end || '').slice(0, 10), r: (p['평점']?.select?.name.match(/⭐/g) || []).length, f: p['인생책']?.checkbox ? 1 : 0, st: p['책크리스트']?.select?.name || '' };
}
async function record(env, id) {
  if (!await listed(env, id)) return [{ error: '목록에 없는 책이에요.' }, 404];
  const [page, { w }] = await Promise.all([api(env, `pages/${id}`).then(json), readPage(env, id)]);
  return [{ ...toRecord(page), w: w || '', states: STATES }, 200];
}
const day10 = x => x === '' || /^20\d\d-\d\d-\d\d$/.test(x) && !isNaN(Date.parse(x));
// 바꾼 것만 받아서 노션에 보낼 모양으로 만듭니다. 잘못된 값이면 글로 알려 줍니다
export function toChange(x, page) {
  const now = toRecord(page), has = k => x[k] !== undefined, p = {};
  if (has('s') || has('e')) {
    const s = has('s') ? x.s : now.s, e = has('e') ? x.e : now.e;
    if (!day10(s) || !day10(e)) return '날짜를 다시 골라 주세요.';
    if (e && !s) return '시작한 날을 골라 주세요.';
    if (e && e < s) return '끝난 날이 시작한 날보다 빨라요.';
    p['독서기간'] = { date: s ? { start: s, end: e || null } : null };
    p['시작일자'] = { date: s ? { start: s } : null };
  }
  if (has('r')) { if (![0, 1, 2, 3, 4, 5].includes(x.r)) return '별점을 다시 골라 주세요.'; p['평점'] = { select: x.r ? { name: '⭐'.repeat(x.r) } : null }; }
  if (has('f')) p['인생책'] = { checkbox: !!x.f };
  if (has('st')) { if (!STATES.includes(x.st)) return '상태를 다시 골라 주세요.'; p['책크리스트'] = { select: { name: x.st } }; }
  const out = Object.keys(p).length ? { properties: p } : {};
  // 책 아이콘 색: 인생책과 5점은 파랑, 4점은 초록, 3점 이하는 주황. 직접 고른 다른 아이콘은 그대로 둡니다
  const r = has('r') ? x.r : now.r, f = has('f') ? x.f : now.f, book = f || r === 5 ? '📘' : r === 4 ? '📗' : r ? '📙' : '';
  if ((has('r') || has('f')) && book && (!page.icon || ['📘', '📗', '📙'].includes(page.icon.emoji)) && page.icon?.emoji !== book) out.icon = { type: 'emoji', emoji: book };
  return out;
}
// 한줄평은 책 페이지 맨 위 콜아웃에 적습니다. 지우면 원래 있던 '한줄평' 글자로 돌려놓습니다
async function writeWord(env, id, w) {
  const kids = async x => (await json(await api(env, `blocks/${x}/children?page_size=50`))).results;
  const plain = b => (b[b.type]?.rich_text || []).map(t => t.plain_text ?? t.text?.content ?? '').join('');
  const call = (await kids(id)).find(b => b.type === 'callout');
  if (!call) return false;
  let at = call, inner = call.has_children ? await kids(call.id) : [];
  if (/^\s*문장\s*수집/.test(plain(call) || inner.map(plain).join(''))) return false;
  const full = inner.filter(b => plain(b).trim());
  // 여러 문단으로 나눠 적은 한줄평은 잃어버리지 않게 건드리지 않습니다
  if (full.length > 1 || full.length && plain(call).replace(/한\s?줄\s?평/, '').trim() || inner.some(b => !b[b.type]?.rich_text)) return false;
  if (!plain(call).trim() && inner.length) at = full[0] || inner[0];
  await json(await api(env, `blocks/${at.id}`, 'PATCH', { [at.type]: { rich_text: [{ type: 'text', text: { content: w || '한줄평\n\n' }, annotations: { bold: true } }] } }));
  return true;
}
async function putRecord(env, x) {
  const id = String(x?.id || '');
  if (!await listed(env, id)) return [{ error: '목록에 없는 책이에요.' }, 404];
  if (x.w !== undefined && (typeof x.w !== 'string' || x.w.length > 500)) return [{ error: '한줄평은 500자까지 적을 수 있어요.' }, 400];
  const page = await json(await api(env, `pages/${id}`)), change = toChange(x, page);
  if (typeof change === 'string') return [{ error: change }, 400];
  if (!await spend(env, 'record')) return [{ error: '오늘은 더 고칠 수 없어요. 노션에서 고쳐 주세요.' }, 429];
  // 잘못 고쳤을 때 되돌릴 수 있게 고치기 전 값을 90일 동안 남겨 둡니다
  const was = { ...toRecord(page), ...(x.w !== undefined && { w: (await readPage(env, id)).w || '' }) };
  await env.SENTENCES.put(`was-${id}-${Date.now()}`, JSON.stringify(was), { expirationTtl: 90 * 86400 }).catch(e => console.error(e.message));
  if (Object.keys(change).length) {
    const r = await api(env, `pages/${id}`, 'PATCH', change);
    if (!r.ok) {
      console.error(`기록 ${r.status} ${(await r.text()).slice(0, 300)}`);
      return [{ error: r.status === 403 ? "노션 연결에 '콘텐츠 업데이트' 권한이 필요해요." : '노션에 저장하지 못했어요. 잠시 뒤에 다시 해 주세요.' }, 502];
    }
    const next = await r.json();
    edited.set(next.id, { at: Date.now(), page: next });
  }
  let word = true;
  if (x.w !== undefined) word = await writeWord(env, id, x.w.trim()).catch(e => (console.error(e.message), false));
  cache.at = 0; live.delete(id);
  return [word ? { ok: 1 } : { ok: 1, note: '한줄평은 저장하지 못했어요. 노션에서 적어 주세요.' }, 200];
}

export default {
  // 아무도 열지 않아도 5분마다 새로 적은 문장을 모읍니다
  async scheduled(event, env) {
    await books(env);
    await collect(env);
  },
  async fetch(req, env, ctx) {
    const url = new URL(req.url);
    const send = (body, status = 200, age = 0) => new Response(JSON.stringify(body), {
      status,
      headers: { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': ORIGIN, 'Cache-Control': age ? `public, max-age=${age}` : 'no-store' },
    });
    const change = req.method === 'POST' && { '/basket': putIn, '/basket/out': takeOut, '/basket/read': readIt, '/record': putRecord }[url.pathname];
    if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: { 'Access-Control-Allow-Origin': ORIGIN, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'Content-Type', 'Access-Control-Max-Age': '86400' } });
    if (req.method !== 'GET' && !change) return send({ error: '받지 않는 요청이에요' }, 405);
    try {
      if (change || url.pathname === '/search' || url.pathname === '/record') {
        if (req.headers.get('Origin') !== ORIGIN) return send({ error: '내 책꽂이에서만 할 수 있어요' }, 403);
        if (change) return send(...await change(env, await req.json().catch(() => null)));
        if (url.pathname === '/record') return send(...await record(env, url.searchParams.get('id') || ''));
        const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
        if (!q) return send([]);
        return await spend(env, 'search') ? send(await search(env, q)) : send({ error: '오늘은 더 찾을 수 없어요. 내일 다시 해 주세요.' }, 429);
      }
      // 비밀 값이 들어 있는지만 알려 줍니다 (이름이 비슷한 것도 세어 오타를 찾기 쉽게)
      if (url.pathname === '/health') {
        const like = re => Object.keys(env).filter(k => re.test(k)).length;
        return send({ NOTION_TOKEN: !!env.NOTION_TOKEN, YES24_KEY: !!env.YES24_KEY, notionLike: like(/notion/i), yesLike: like(/yes/i), total: Object.keys(env).length, coverWrite: fillStatus });
      }
      if (url.pathname === '/books') {
        const quick = url.searchParams.has('quick') && (cache.rows || await kept(env));
        if (quick) return send(await withSpines(env, quick));
        // 새로고침 버튼(now=1)은 3초만 지나도 노션을 다시 읽습니다
        const rows = await books(env, ctx, url.searchParams.has('now') ? 3e3 : FRESH);
        if (empty.length) ctx.waitUntil(fillCovers(env));
        ctx.waitUntil(learn(env));
        return send(await withSpines(env, rows));
      }
      if (url.pathname === '/page') {
        // 저장해 둔 것을 바로 보내고, now=1이면 노션에서 지금 내용을 읽어 보냅니다
        const id = url.searchParams.get('id') || '', bare = s => s.replaceAll('-', '');
        const [rows, have] = await Promise.all([cache.rows || kept(env).then(l => l || books(env, ctx)), stored(env)]);
        const b = /^[0-9a-f]{32}$/.test(id) && rows.find(x => x.u.endsWith(id));
        if (!b) return send({ error: '목록에 없는 책이에요' }, 404);
        let p = have[Object.keys(have).find(k => bare(k) === id)];
        if (p?.v !== FORM || url.searchParams.has('now')) {
          const got = live.get(id);
          if (got && Date.now() - got.at < 5e3) p = got.p;
          else p = await readPage(env, id).then(p => { if (live.size > 200) live.clear(); live.set(id, { at: Date.now(), p }); return p; }).catch(() => p);
        }
        return send({ b, l: p?.l || [], w: p?.w || '', n: p?.n || [] });
      }
      if (url.pathname === '/basket') return send(await inBasket(env, url.searchParams.has('now') ? 3e3 : 60e3));
      if (url.pathname === '/quotes' || url.pathname === '/sentences') {
        const out = await (url.pathname === '/quotes' ? quotes : sentences)(env);
        ctx.waitUntil(collect(env));
        return send(out);
      }
      if (url.pathname === '/find') {
        // 노션에 적힌 책만 찾아 줍니다
        const now = url.searchParams.has('now'), t = url.searchParams.get('t'), is = b => b.t === t;
        const book = ((cache.rows || await kept(env) || []).find(is)) || (await books(env)).find(is);
        return book ? send(await find(env, book, now), 200, now ? 0 : 86400) : send({ error: '목록에 없는 책이에요' }, 404);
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
      const why = /^(notion \d+ ?\w*|yes24 \w+|\w+ 없음)$/.test(e.message) ? e.message : /different request/.test(e.message) ? 'shared io' : /KV/.test(e.message) ? 'kv ' + (e.message.match(/\d{3}/)?.[0] || '') : /limit|exceed|too many/i.test(e.message) ? 'limit' : e.name || 'unknown';
      return send({ error: '지금은 기록을 읽지 못해요', why }, 502);
    }
  },
};
