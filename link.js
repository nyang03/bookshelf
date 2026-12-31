// 책을 누르면 노션 책 페이지를 열어요
const toBook=(a,u)=>{
  a.href=u;a.target='_blank';a.rel='noopener';
  if(!matchMedia('(pointer:coarse)').matches)return a;
  // 휴대폰 노션 앱에서는 앱 주소(notion://)로 열어야 웹으로 나가지 않아요. 게시된 사이트(notion.site) 방문자는 웹 주소로 열어요
  const top=(()=>{try{return new URL(location.ancestorOrigins?.length?[...location.ancestorOrigins].pop():document.referrer).hostname}catch{return''}})();
  const app=/(^|\.)notion\.(so|com)$/.test(top)||!top&&window!==window.parent&&!/Safari\/|KAKAO|Instagram|FBAN|NAVER|Line\//.test(navigator.userAgent);
  const id=u.match(/[0-9a-f]{32}(?=$|[?#])/)?.[0],deep=app&&id&&`notion://www.notion.so/${id}`;let at=0;
  const open=x=>{const w=window.open(x,'_blank');if(w)w.opener=null;else try{window.top.location.href=x}catch{location.href=x}};
  // 앱 주소로 안 열리면 한 번 더 눌러서 웹 주소로 열 수 있어요
  a.onclick=e=>{e.preventDefault();const again=Date.now()-at<8e3;at=Date.now();open(deep&&!again?deep:u)};
  return a};
