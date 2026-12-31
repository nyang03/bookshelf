// 링크를 노션 책 페이지로 연결해요. 컴퓨터에서는 노션 페이지 위에 팝업으로, 휴대폰에서는 책 페이지로 바로 열려요
const toBook=(a,u,over='49d2b8160c3942febb4a4f803fd75a59')=>{
  const touch=matchMedia('(pointer:coarse)').matches,id=/notion/.test(u)&&u.match(/[0-9a-f]{32}(?=$|[?#])/)?.[0];
  a.href=id&&!touch?`https://app.notion.com/p/${over}?p=${id}&pm=c`:u;a.target='_blank';a.rel='noopener';
  // 휴대폰 노션 앱은 새 창 링크를 막기도 해요. 새 창이 안 열리면 앱 화면을 그 페이지로 옮겨요
  if(touch)a.onclick=e=>{e.preventDefault();const w=window.open(u,'_blank');if(w)w.opener=null;else try{window.top.location.href=u}catch{location.href=u}};
  return a};
