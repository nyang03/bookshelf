// 기록 창: 책 말풍선의 '다 읽었어요'나 '기록 수정'을 누르면 떠요. 바꾼 것만 노션에 적어요
const openRecord = (() => {
  const LIVE = 'https://bookshelf.jamdark0530.workers.dev';
  const el = (t, x, p) => Object.assign(document.createElement(t), x != null && { textContent: x }, p);
  const ask = async (path, body) => {
    let r;
    try { r = await fetch(LIVE + path, { signal: AbortSignal.timeout?.(25e3), ...(body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }) }); } catch { throw new Error('지금은 연결되지 않아요. 잠시 뒤에 다시 해 주세요.'); }
    const d = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(d.error || '잠시 뒤에 다시 해 주세요.');
    return d;
  };
  const css = `
#rec{position:fixed;inset:0;z-index:40;background:#0006;color:var(--ink);font-size:15px;text-align:left}
#rec form{position:absolute;left:50%;translate:-50% 0;width:min(420px,100% - 16px);max-height:calc(100% - 16px);overflow-y:auto;background:light-dark(#fff,#202020);border-radius:12px;box-shadow:0 8px 40px #0005;padding:18px 18px 16px;outline:0}
#rec h2{display:block;font-size:18px;line-height:1.35;margin:0 0 14px}
#rec dl{display:grid;grid-template-columns:52px 1fr;gap:12px 8px;margin:0;align-items:center}#rec dt{color:var(--sub);font-size:14px}#rec dd{margin:0;min-width:0}
#rec .when{display:flex;align-items:center;gap:6px;flex-wrap:wrap}#rec input,#rec textarea{font:16px/1.5 inherit;font-family:inherit;color:inherit;background:none;border:0;border-bottom:1px solid var(--line);border-radius:0;padding:4px 0;margin:0}
#rec input{min-height:36px;width:128px;-webkit-appearance:none;appearance:none;text-align:left}#rec textarea{display:block;width:100%;resize:none;field-sizing:content;min-height:34px;max-height:150px}
#rec .star button{width:36px;height:40px;padding:0;border:0;background:none;font-size:25px;line-height:1;cursor:pointer}#rec .star{margin-left:-6px}
#rec .pick{display:flex;flex-wrap:wrap;gap:6px}#rec .pick button{min-height:36px;padding:0 12px;border:1px solid var(--line);border-radius:8px;background:none;color:var(--sub);font-size:14px;cursor:pointer}
#rec .pick [aria-pressed=true]{border-color:var(--pink);color:var(--pink);font-weight:600;background:var(--panel)}
#rec footer{display:flex;justify-content:flex-end;gap:8px;margin-top:18px}#rec footer button{min-height:44px;padding:0 18px;border:0;border-radius:8px;background:none;color:var(--sub);font-size:15px;cursor:pointer}
#rec footer [type=submit]{background:light-dark(#b8336a,#a32d5e);color:#fff;font-weight:600}#rec footer button:disabled{opacity:.45;cursor:default}
#rec p{margin:12px 0 0;font-size:14px;color:var(--sub)}#rec p:empty{display:none}`;
  let box = null, back = null;
  const shut = () => { box?.remove(); box = null; back?.isConnected && back.focus({ preventScroll: true }); };
  addEventListener('keydown', e => { if (e.key === 'Escape' && box) { e.stopImmediatePropagation(); shut(); } }, true);

  // done: '다 읽었어요'로 열었는지. after: 저장한 뒤에 할 일
  return async (id, title, done, y, after) => {
    if (!document.getElementById('reccss')) document.head.append(el('style', css, { id: 'reccss' }));
    shut(); back = document.activeElement;
    const mine = box = el('div', null, { id: 'rec' }), form = el('form', null, { tabIndex: -1, noValidate: true }), say = el('p', '불러오는 중이에요'), h = el('h2', title);
    say.setAttribute('role', 'status'); box.setAttribute('role', 'dialog'); box.setAttribute('aria-modal', 'true'); box.setAttribute('aria-label', title + ' 기록');
    const seat = () => { const n = form.offsetHeight; form.style.top = Math.max(8, Math.min(y - n / 2, innerHeight - n - 8)) + 'px'; };
    const close = el('button', '닫기', { type: 'button', onclick: shut }), save = el('button', '저장', { type: 'submit', disabled: true }), foot = el('footer');
    foot.append(close, save); form.append(h, say, foot); box.append(form); document.body.append(box); seat(); form.focus({ preventScroll: true });
    box.onclick = e => { e.stopPropagation(); if (e.target === box && !busy) shut(); };
    let busy = false, was;
    try { was = await ask('/record?id=' + id); } catch (e) { if (box === mine) { say.textContent = e.message; seat(); } return; }
    if (box !== mine) return;
    const v = { ...was };
    // 다 읽었어요: 끝난 날은 오늘, 상태는 완독으로 채워 두고 저장하기 전에 바꿀 수 있어요
    if (done) { const t = new Date().toLocaleDateString('sv'); if (!v.e) v.e = v.s > t ? v.s : t; if (!v.s) v.s = v.e; if (v.st === '읽는중' || !v.st) v.st = '완독'; }
    const diff = () => Object.fromEntries(['s', 'e', 'r', 'f', 'st', 'w'].filter(k => v[k] !== was[k]).map(k => [k, v[k]]));
    const check = () => { save.disabled = busy || !Object.keys(diff()).length; };
    const date = (k, n) => el('input', null, { type: 'date', value: v[k], ariaLabel: n, onchange: e => { v[k] = e.target.value; check(); } });
    const when = el('div', null, { className: 'when' }); when.append(date('s', '시작한 날'), el('span', '~'), date('e', '끝난 날'));
    const star = el('div', null, { className: 'star' }), stars = [1, 2, 3, 4, 5].map(n => el('button', '', { type: 'button', ariaLabel: n + '점', onclick: () => { v.r = v.r === n ? 0 : n; paint(); } })); star.append(...stars);
    const word = el('textarea', null, { value: v.w, rows: 1, maxLength: 500, ariaLabel: '한줄평', oninput: () => { v.w = word.value.trim(); grow(); check(); } });
    const grow = () => { word.style.height = 'auto'; word.style.height = Math.min(150, word.scrollHeight + 1) + 'px'; seat(); };
    const pick = (l, on, set) => { const d = el('div', null, { className: 'pick' }); d.append(...l.map(x => { const b = el('button', x, { type: 'button', onclick: () => { set(x); paint(); } }); b.on = () => on(x); return b; })); return d; };
    const state = pick(was.states, x => v.st === x, x => { v.st = x; }), life = pick(['인생책'], () => v.f === 1, () => { v.f = v.f ? 0 : 1; });
    const paint = () => { stars.forEach((b, i) => { b.textContent = i < v.r ? '★' : '☆'; b.setAttribute('aria-pressed', i + 1 === v.r); }); for (const b of form.querySelectorAll('.pick button')) b.setAttribute('aria-pressed', b.on()); check(); };
    const dl = el('dl'); for (const [k, x] of [['기간', when], ['별점', star], ['한줄평', word], ['상태', state], ['표시', life]]) { const d = el('dd'); d.append(x); dl.append(el('dt', k), d); }
    say.textContent = ''; form.replaceChildren(h, dl, say, foot); paint(); grow();
    form.onsubmit = async e => {
      e.preventDefault(); if (save.disabled) return;
      busy = true; check(); close.disabled = true; say.textContent = '노션에 적는 중이에요'; seat();
      try {
        const r = await ask('/record', { id, ...diff() });
        after(r.note ? { ...v, w: was.w } : v);
        if (r.note) { was = { ...v, w: was.w }; say.textContent = r.note; } else if (box === mine) shut();
      } catch (x) { say.textContent = x.message; }
      busy = false; close.disabled = false; check(); if (box === mine) seat();
    };
  };
})();
