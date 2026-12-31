// 책을 누르면 노션 책 페이지를 열어요
const toBook=(a,u)=>{
  a.href=u;a.target='_blank';a.rel='noopener';
  if(!matchMedia('(pointer:coarse)').matches)return a;
  // 휴대폰과 아이패드에서는 지금 보고 있는 곳에서 열어요. 노션 앱이면 앱 주소(notion://)로, 웹 브라우저면 보던 탭의 같은 사이트로 가요
  const top=(()=>{try{return new URL(location.ancestorOrigins?.length?[...location.ancestorOrigins].pop():document.referrer).hostname}catch{return''}})(),ua=navigator.userAgent;
  // 브라우저는 이름에 Safari가 들어가고, 앱 안의 화면에는 없어요
  const inApp=/Notion|; wv\)/.test(ua)||!/Safari\/|Firefox\/|KAKAO|Instagram|FBAN|NAVER|Line\//.test(ua);
  const app=inApp&&(/(^|\.)notion\.(so|com)$/.test(top)||!top&&window!==window.parent);
  const id=u.match(/[0-9a-f]{32}(?=$|[?#])/)?.[0];
  // 사이트가 바뀌면 아이폰이 노션 앱을 열어 버려서, 보고 있는 사이트 주소를 그대로 써요
  const web=id&&/(^|\.)notion\.(so|site)$/.test(top)?`https://${top}/${id}`:u;let at=0;
  const tab=x=>{const w=window.open(x,'_blank');if(w)w.opener=null;return w},here=x=>{try{window.top.location.href=x}catch{tab(x)||(location.href=x)}};
  // 앱은 열렸는지 알려 주지 않아서 한 번만 부르고, 4초 뒤에도 이 화면이 그대로면 다른 방법으로 한 번 더 불러요
  const call=x=>{tab(x);let t=setTimeout(()=>{if(!document.hidden)here(x)},4e3);const stop=()=>clearTimeout(t);addEventListener('pagehide',stop,{once:true});document.addEventListener('visibilitychange',stop,{once:true});a.addEventListener('click',stop,{once:true,capture:true})};
  // 안 열리면 한 번 더 눌러서 새 탭으로 열 수 있어요
  a.onclick=e=>{e.preventDefault();const again=Date.now()-at<8e3;at=Date.now();if(again)tab(u)||here(u);else if(app&&id)call(`notion://www.notion.so/${id}`);else here(web)};
  return a};
