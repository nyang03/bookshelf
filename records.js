// 독서 기록을 읽는 곳. 지난번 기록을 먼저 그리고, 새 기록을 받으면 다시 그려요
{
  const URL_ = 'https://bookshelf.jamdark0530.workers.dev/books';
  const saved = () => { try { return JSON.parse(localStorage.books); } catch { return null; } };
  const ask = async (query = '') => {
    const r = await fetch(URL_ + query, { signal: AbortSignal.timeout?.(15e3) });
    if (!r.ok) throw new Error(r.status);
    const l = await r.json();
    if (!Array.isArray(l) || !l.length) throw new Error('빈 기록');
    return l;
  };
  // 노션 한 페이지에 화면이 여러 개라서, 방금 옆 화면이 받은 기록이 있으면 같이 써요
  const load = async () => {
    const s = saved();
    if (s && Math.abs(Date.now() - s.at) < 8e3) return s.l;
    const l = await ask();
    try { localStorage.books = JSON.stringify({ at: Date.now(), l }); } catch {}
    return l;
  };
  const fresh = async () => {
    let job;
    const once = () => job ||= load();
    try { await navigator.locks.request('books', once); } catch {}
    return once();
  };
  // draw(기록): 기록이 올 때마다 부르고, 아무것도 못 읽었으면 draw(null)
  window.records = draw => {
    let shown = false, got = false, busy = false;
    const put = l => { shown = true; draw(l); };
    const s = saved();
    if (s?.l?.length) put(s.l);
    else ask('?quick=1').then(l => got || put(l)).catch(() => {});
    const sync = async () => {
      if (document.hidden || busy) return;
      busy = true;
      try { const l = await fresh(); got = true; put(l); } catch { if (!shown) draw(null); } finally { busy = false; }
    };
    // 새로고침 버튼: 기다리지 않고 노션의 지금 기록을 읽어요. 못 읽으면 false
    records.now = async () => {
      try { const l = await ask('?now=1'); got = true; try { localStorage.books = JSON.stringify({ at: Date.now(), l }); } catch {} put(l); return true; } catch { return false; }
    };
    sync();
    setInterval(sync, 60e3);
    document.addEventListener('visibilitychange', sync);
    addEventListener('refresh', sync);
  };
}
