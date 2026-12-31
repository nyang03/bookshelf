// 책을 누르면 노션 책 페이지를 새 창으로 열어요
const toBook=(a,u)=>{
  const touch=matchMedia('(pointer:coarse)').matches;a.href=u;a.target='_blank';a.rel='noopener';
  // 휴대폰 노션 앱은 새 창 링크를 막기도 해요. 새 창이 안 열리면 앱 화면을 그 페이지로 옮겨요
  if(touch)a.onclick=e=>{e.preventDefault();const w=window.open(u,'_blank');if(w)w.opener=null;else try{window.top.location.href=u}catch{location.href=u}};
  return a};
