// 책을 누르면 내 책 페이지를 보여줘요
//   노션 앱(컴퓨터, 휴대폰, 아이패드): 노션이 다시 로딩되지 않게, 이 화면 위에 창을 띄워요
//   웹 브라우저: 노션 페이지를 열어요 (컴퓨터는 새 탭, 휴대폰은 보던 탭)
const toBook=(()=>{
const LIVE='https://bookshelf.jamdark0530.workers.dev',ua=navigator.userAgent,touch=matchMedia('(pointer:coarse)').matches;
const top=(()=>{try{return new URL(location.ancestorOrigins?.length?[...location.ancestorOrigins].pop():document.referrer).hostname}catch{return''}})();
// 브라우저는 이름에 Safari가 들어가고, 앱 안의 화면에는 없어요
const app=(/Notion|Electron|; wv\)/.test(ua)||touch&&!/Safari\/|Firefox\/|KAKAO|Instagram|FBAN|NAVER|Line\//.test(ua))&&(/(^|\.)notion\.(so|com)$/.test(top)||!top&&window!==window.parent);
const idOf=u=>u.match(/[0-9a-f]{32}(?=$|[?#])/)?.[0];
const el=(t,x,p)=>Object.assign(document.createElement(t),x!=null&&{textContent:x},p);
const day=s=>s&&`20${s.slice(0,2)}.${s.slice(2,4)}.${s.slice(4,6)}`;

let box=null,back=null,turn=0;const seen=new Map();
const shut=()=>{if(!box)return;box.remove();box=null;turn++;back?.focus({preventScroll:true})};
const style=()=>{if(document.getElementById('pagecss'))return;document.head.append(el('style',`
#page{position:fixed;inset:0;z-index:50;background:#0006;color:light-dark(#22201e,#eeeae6);font-size:14px;line-height:1.45;text-align:left}
#page>div{position:absolute;left:50%;translate:-50% 0;width:min(640px,100% - 16px);max-height:min(620px,100% - 16px);overflow-y:auto;overscroll-behavior:contain;background:light-dark(#fff,#202020);border-radius:12px;box-shadow:0 8px 40px #0005;padding:0 20px 20px;outline:0}
#page nav{position:sticky;top:0;display:flex;gap:4px;margin:0 -12px;background:inherit;z-index:1}
#page nav>*{min-height:44px;padding:0 8px;border:0;background:none;font:inherit;font-size:14px;color:light-dark(#68625d,#aaa39c);display:flex;align-items:center;text-decoration:none;cursor:pointer}
#page nav button{font-size:18px;min-width:44px;justify-content:center}
#page header{display:flex;gap:16px;align-items:flex-end;margin:4px 0 14px}#page header img{width:84px;max-height:130px;object-fit:contain;flex:none;border-radius:3px;box-shadow:0 1px 6px #0004}
#page h2{display:block;font-size:20px;line-height:1.3;margin:0;min-width:0}
#page dl{display:grid;grid-template-columns:64px 1fr;gap:4px 8px;margin:0 0 16px;font-size:13px}#page dt{color:light-dark(#68625d,#aaa39c)}#page dd{margin:0}
#page h3{font-size:14px;margin:0;padding:14px 0 6px;border-top:1px solid light-dark(#e8e3de,#3b3835)}
#page ul{margin:0;padding:0}#page li{list-style:none;display:flex;gap:12px;padding:8px 0;border-top:1px solid light-dark(#f0ebe7,#2e2c2a)}#page li:first-child{border:0}
#page small{flex:0 0 40px;font-size:12px;color:light-dark(#b8336a,#ff8db5);padding-top:2px}
#page li div{font-family:"Gowun Batang","Apple SD Gothic Neo",serif;white-space:pre-line;line-height:1.65;min-width:0;overflow-wrap:anywhere}#page .p div{background:light-dark(#fbf0f4,#33262b);border-radius:6px;padding:2px 10px;margin:-2px 0}
#page .one{text-align:left;font-size:14px;color:inherit;margin:0 0 16px;padding:10px 12px;border-radius:6px;background:light-dark(#fbf3db,#372e20);white-space:pre-line;overflow-wrap:anywhere}
#page .m{color:light-dark(#68625d,#aaa39c);margin:8px 0}`,{id:'pagecss'}))};
const load=async(id,now)=>{const r=await fetch(`${LIVE}/page?id=${id}${now?'&now=1':''}`);if(!r.ok)throw r.status;const d=await r.json();seen.set(id,d);return d};
const show=async(id,y)=>{style();shut();const mine=++turn;back=document.activeElement;
  const w=el('div',null,{tabIndex:-1}),nav=el('nav'),x=el('button','✕',{type:'button',ariaLabel:'닫기',onclick:shut});
  // 글을 고치고 싶을 때만 노션으로 가요
  const go=el('a','노션에서 열기',{href:`notion://www.notion.so/${id}`,target:'_blank',rel:'noopener'});
  nav.append(x,go);w.append(nav,el('p','책을 펼치는 중이에요',{className:'m'}));
  box=el('div',null,{id:'page'});box.setAttribute('role','dialog');box.setAttribute('aria-modal','true');box.append(w);
  // 틀이 화면보다 길 수 있어서 누른 자리 가까이에 띄워요
  const seat=()=>{const h=w.offsetHeight;w.style.top=Math.max(8,Math.min(y-h/2,innerHeight-h-8))+'px'};
  box.onclick=e=>{e.stopPropagation();if(e.target===box)shut()};document.body.append(box);seat();w.focus({preventScroll:true});
  // 저장해 둔 내용을 먼저 보여주고, 그동안 노션에서 방금 고친 내용을 읽어서 달라졌으면 바꿔요
  let drawn='';
  const draw=(d,wait)=>{const j=JSON.stringify([d.b,d.w,d.l,d.n,wait&&!d.l.length]);if(mine!==turn||j===drawn)return;drawn=j;const b=d.b,h=el('header'),dl=el('dl'),row=(k,v)=>v&&dl.append(el('dt',k),el('dd',v));
  if(b.c){const i=el('img',null,{alt:'',src:`${LIVE}/cover?t=${encodeURIComponent(b.t)}`});i.onload=seat;i.onerror=()=>i.remove();h.append(i)}
  h.append(el('h2',b.t));box.setAttribute('aria-label',b.t);const done=b.d.length===6;
  row('저자',b.a.join(', '));row('출판사',b.pub);row('분야',b.g.join(', '));row('평점','⭐'.repeat(b.r));row('독서기간',done?[...new Set([day(b.s||b.d),day(b.d)])].join(' ~ '):day(b.d)+' ~');row('페이지',b.p?b.p+'쪽':'');row('표시',[b.f&&'인생책',b.k&&'추천'].filter(Boolean).join(', '));
  const list=l=>{const ul=el('ul');ul.append(...l.map(s=>{const li=el('li',null,{className:s.h?'p':''});if(s.p!=null)li.append(el('small',s.p));li.append(el('div',s.q));return li}));return ul};
  const y0=w.scrollTop;while(w.children.length>1)w.lastChild.remove();w.append(h,dl);if(d.w)w.append(el('p',d.w,{className:'one'}));
  w.append(el('h3','문장 수집'),d.l.length?list(d.l):el('p',wait?'문장을 불러오는 중이에요':'아직 모은 문장이 없어요.',{className:'m'}));
  if(d.n?.length)w.append(el('h3','꼬리 물기'),list(d.n.map(q=>({q}))));seat();w.scrollTop=y0};
  let fresh=false;const now=load(id,true).then(d=>{fresh=true;draw(d)});now.catch(()=>{});
  try{const d=seen.get(id)||await load(id);if(!fresh)draw(d,true)}catch{}
  try{await now}catch{const d=seen.get(id);if(d)draw(d);else if(mine===turn){w.lastChild.textContent='지금은 책을 읽지 못해요. 잠시 뒤에 다시 눌러 주세요.';seat()}}};
addEventListener('keydown',e=>{if(e.key==='Escape'&&box){e.stopImmediatePropagation();shut()}},true);

const tab=x=>{const w=window.open(x,'_blank');if(w)w.opener=null;return w},here=x=>{try{window.top.location.href=x}catch{tab(x)||(location.href=x)}};
const open=(a,u)=>{a.href=u;a.target='_blank';a.rel='noopener';const id=idOf(u);let at=0;
  if(app&&id)a.onclick=e=>{e.preventDefault();e.stopPropagation();const r=a.getBoundingClientRect();show(id,r.top+r.height/2)};
  // 사이트가 바뀌면 아이폰이 노션 앱을 열어 버려서 보고 있는 사이트 주소를 그대로 써요. 안 열리면 한 번 더 눌러서 새 탭으로 열 수 있어요
  else if(touch)a.onclick=e=>{e.preventDefault();const again=Date.now()-at<8e3;at=Date.now();if(again)tab(u)||here(u);else here(id&&/(^|\.)notion\.(so|site)$/.test(top)?`https://${top}/${id}`:u)};
  return a};
open.app=app;return open})();
