// 새로 배포되면 저장된 옛 화면 대신 새 화면을 스스로 다시 불러와요
{
  const check = window.freshen = async () => {
    if (document.hidden) return;
    try {
      const r = await fetch(location.pathname, { method: 'HEAD', cache: 'no-store' }), at = r.headers.get('last-modified');
      if (!r.ok || !at || Date.parse(at) <= Date.parse(document.lastModified) || sessionStorage.fresh === at) return;
      sessionStorage.fresh = at; // 같은 배포로 두 번 다시 불러오지 않게
      await Promise.all([...document.querySelectorAll('script[src]')].map(s => fetch(s.src, { cache: 'reload' })));
      location.reload();
    } catch {}
  };
  // 책꽂이의 새로고침 버튼을 누르면 같은 노션 페이지에 있는 다른 화면에도 알려요
  try {
    const all = new BroadcastChannel('refresh');
    all.onmessage = e => { dispatchEvent(new Event(e.data === 'basket' ? 'basket' : 'refresh')); if (e.data !== 'basket') check(); };
    window.refreshOthers = what => all.postMessage(what || 1);
  } catch {}
  check();
  setInterval(check, 300e3);
  document.addEventListener('visibilitychange', check);
}
