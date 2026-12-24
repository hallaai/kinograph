{
const $=i=>document.getElementById(i),esc=s=>String(s).replace(/[&<>"']/g,c=>'&#'+c.charCodeAt(0)+';');
const COL=['#338ced','#e76624','#00a888','#d28e05','#e24d8b','#0aac23','#9887ef','#eb6263','#8d7f90'];
const GEN=['Action','Adventure','Animation','Biography','Comedy','Crime','Drama','Family','Fantasy','Film-Noir','History','Horror','Music','Musical','Mystery','Romance','Sci-Fi','Sport','Thriller','War','Western'];
const KIND={m:'film',t:'TV film',s:'series',i:'mini-series'};
const PRE=[['Columbo + Twin Peaks',[1466074,98936]],['Dead Man + Parasite',[112817,6751668]],['Amélie + Oldboy',[211915,364569]],['Columbo + Stalker',[1466074,79944]],['10 Things I Hate About You + Kiss Me Kate',[147800,45963]],['Throne of Blood + The Lion King',[50613,110357]]];
const SORT={W:['Weight','How many strong people met in one title. The slider decides whether their number or their concentration matters more.'],h:['Hidden hubs','Many strong people, few viewers: the gap between node weight and fame.'],fu:['Star nurseries','Where future stars appeared before they were famous.'],rt:['Rating','Plain IMDb rating, for comparison.'],P:['People','People by strength: the sum of their best work.'],X:['Ideas','Books, characters, themes, places, studios and awards that several titles share, by the weight of those titles.']};
let META={source:'imdb'},wiki=false;
let G,S={tab:'links',seeds:[],lo:0,hi:3,ok:{},rare:.5,g:.25,sort:'W',f:{}},shown=30;
const name=n=>n.t,col=n=>COL[(WORLDS[n.c]||WORLDS[-1])[1]],dot=n=>`<i class="dot ${n.person?'p':n.thing?'x':''}" style="background:${col(n)}"></i>`;
const roles=e=>G.rl[e].includes('z')?'the original':[...G.rl[e]].map(c=>REL[c].label).join(', ');
const kind=x=>REL[x.k].kind.toLowerCase(),tag=i=>i<G.N?'t':i<G.X0?'p':'x';
const yrs=n=>n.thing?`${kind(n)}, ${pl(n.deg,'title')}`:n.person?[n.b,n.d].some(x=>x)?`${n.b||'?'}–${n.d||''}`:'':n.y+(n.k==='s'?'–'+(n.ye||''):'');
const pl=(n,one,many=one+'s')=>n+' '+(n===1?one:many);
const save=()=>{try{localStorage.setItem('kinograph',JSON.stringify({seeds:S.seeds.map(i=>[tag(i),G.node(i).id]),lo:S.lo,hi:S.hi,ok:S.ok,rare:S.rare}))}catch(e){}};
const pack=()=>({...S,seeds:S.seeds.map(i=>[tag(i),G.node(i).id])});
const byId=([k,id])=>{const a=k==='t'?G.T:k==='p'?G.P:G.X,n=a.find(x=>x.id===id);return n&&n.i};

async function get(url,tick){const r=await fetch(url);if(!r.ok)throw Error(url+' '+r.status);const rd=r.body.getReader(),ch=[];for(;;){const{done,value}=await rd.read();if(done)break;ch.push(value);tick(value.length)}return new Blob(ch).text()}

/* ---------- canvas: shared pan, zoom and taps ---------- */
function stage(cv,draw,tap,grab){
  const v={x:0,y:0,k:1,w:0,h:0,cx:cv.getContext('2d')},pt=new Map();let q=0,moved=0,held=null,d0=0;
  v.redraw=()=>{if(!q)q=requestAnimationFrame(()=>{q=0;if(v.w)draw(v)})};
  v.size=()=>{const r=devicePixelRatio||1,w=cv.clientWidth,h=cv.clientHeight;if(!w)return false;if(w!==v.w||h!==v.h){v.w=w;v.h=h;cv.width=w*r;cv.height=h*r}v.cx.setTransform(r,0,0,r,0,0);return true};
  v.zoom=(f,x=v.w/2,y=v.h/2)=>{const k=Math.min(v.max||40,Math.max(v.min||.02,v.k*f));v.x=x-(x-v.x)*k/v.k;v.y=y-(y-v.y)*k/v.k;v.k=k;v.redraw()};
  const at=e=>{const r=cv.getBoundingClientRect();return[e.clientX-r.left,e.clientY-r.top]};
  cv.onpointerdown=e=>{cv.setPointerCapture(e.pointerId);const p=at(e);pt.set(e.pointerId,p);if(pt.size===1){moved=0;held=grab&&grab(v,...p)}else held=null;if(pt.size===2){const[a,b]=[...pt.values()];d0=Math.hypot(a[0]-b[0],a[1]-b[1]);moved=99}};
  cv.onpointermove=e=>{if(!pt.has(e.pointerId))return;const o=pt.get(e.pointerId),p=at(e);pt.set(e.pointerId,p);const dx=p[0]-o[0],dy=p[1]-o[1];
    if(pt.size===2){const[a,b]=[...pt.values()],d=Math.hypot(a[0]-b[0],a[1]-b[1]);v.x+=dx/2;v.y+=dy/2;if(d0)v.zoom(d/d0,(a[0]+b[0])/2,(a[1]+b[1])/2);d0=d;return}
    moved+=Math.abs(dx)+Math.abs(dy);if(moved<6)return;if(held){held.x+=dx/v.k;held.y+=dy/v.k}else{v.x+=dx;v.y+=dy}v.redraw()};
  const up=e=>{if(!pt.delete(e.pointerId))return;if(moved<6&&e.type==='pointerup')tap(v,...at(e));if(!pt.size)held=null};cv.onpointerup=up;cv.onpointercancel=up;
  cv.addEventListener('wheel',e=>{e.preventDefault();v.zoom(Math.exp(-e.deltaY*.0015),...at(e))},{passive:false});
  cv.parentElement.querySelectorAll('[data-z]').forEach(b=>b.onclick=()=>+b.dataset.z?v.zoom(+b.dataset.z):v.fit());
  return v}

/* ---------- connection graph ---------- */
let L={n:new Map(),e:new Map()};
const rad=n=>n.thing?6+4*(n.W/100)**2:n.person?4+5*(n.W/100)**4:7+17*(n.W/100)**2;
function put(i,x,y,seed){let o=L.n.get(i);if(!o){o={i,n:G.node(i),x,y,seed};L.n.set(i,o)}return o}
const FT='"Sofia Sans",sans-serif';
function text(o){const cx=lv.cx,s=name(o.n);const wrap=[];let l='';for(const w of s.split(' ')){if((l+' '+w).trim().length>17&&l){wrap.push(l);l=w}else l=(l+' '+w).trim()}wrap.push(l);o.l=wrap.length>3?[...wrap.slice(0,2),wrap[2]+'…']:wrap;if(!o.n.person)o.l.push(o.n.thing?kind(o.n):String(o.n.y));
  cx.font=`${o.seed?700:600} 14px ${FT}`;o.tw=Math.max(...o.l.map(t=>cx.measureText(t).width));o.r=rad(o.n)+(o.seed?4:0);o.bw=Math.max(o.tw,o.r*2)/2+7;o.up=o.r+5;o.dn=o.r+6+o.l.length*16+5}
function relax(it){const a=[...L.n.values()],E=[...L.e.values()];a.forEach(text);
  for(let q=0;q<it;q++){const c=1-q/it;
    for(const e of E){const p=L.n.get(e.a),s=L.n.get(e.b),dx=s.x-p.x,dy=s.y-p.y,d=Math.hypot(dx,dy)||1,f=(d-105)/d*.05*c;if(!p.seed){p.x+=dx*f;p.y+=dy*f}if(!s.seed){s.x-=dx*f;s.y-=dy*f}}
    for(let i=0;i<a.length;i++)for(let j=i+1;j<a.length;j++){const p=a[i],s=a[j],dx=s.x-p.x,dy=(s.y+(s.dn-s.up)/2)-(p.y+(p.dn-p.up)/2),ox=p.bw+s.bw-Math.abs(dx),oy=(p.up+p.dn+s.up+s.dn)/2-Math.abs(dy);
      if(ox>0&&oy>0){const m=p.seed||s.seed?1:.5;if(ox<oy){const z=(dx<0?-1:1)*ox*m*.6;if(!p.seed)p.x-=z;if(!s.seed)s.x+=z;if(p.seed&&s.seed)s.x+=z}else{const z=(dy<0?-1:1)*oy*m*.6;if(!p.seed)p.y-=z;if(!s.seed)s.y+=z;if(p.seed&&s.seed)s.y+=z}}}}}
function drawL(v){if(!v.size())return;const c=v.cx,k=v.k;c.clearRect(0,0,v.w,v.h);const X=o=>o.x*k+v.x,Y=o=>o.y*k+v.y,z=Math.min(1.25,Math.max(.62,k));
  for(const e of L.e.values()){const a=L.n.get(e.a),b=L.n.get(e.b);c.strokeStyle=e.path?'#ffb3c4':'#6c5274';c.lineWidth=(1+3*G.w[e.e])*z*(e.path?1:.6);c.beginPath();c.moveTo(X(a),Y(a));c.lineTo(X(b),Y(b));c.stroke()}
  for(const o of L.n.values()){const x=X(o),y=Y(o),r=o.r*z;c.beginPath();if(o.n.thing){c.moveTo(x,y-r*1.25);c.lineTo(x+r*1.25,y);c.lineTo(x,y+r*1.25);c.lineTo(x-r*1.25,y);c.closePath()}else c.arc(x,y,r,0,7);if(o.n.thing){c.fillStyle='#f6eee4';c.fill()}else if(o.n.person){c.fillStyle='#150c18';c.fill();c.lineWidth=2.5*z;c.strokeStyle='#f6eee4';c.stroke()}else{c.fillStyle=col(o.n);c.fill();if(o.seed){c.lineWidth=3*z;c.strokeStyle='#f6eee4';c.stroke()}}
    c.textAlign='center';c.textBaseline='top';c.lineJoin='round';const fs=14*z;c.font=`${o.seed?700:600} ${fs}px ${FT}`;o.l.forEach((t,i)=>{const ty=y+r+(5+i*16)*z;c.lineWidth=4;c.strokeStyle='#150c18';c.strokeText(t,x,ty);c.fillStyle=o.n.person?'#ffb3c4':i===o.l.length-1?'#bfaebf':'#f6eee4';c.fillText(t,x,ty)})}
  if(!L.n.size){c.fillStyle='#bfaebf';c.textAlign='center';c.font=`16px ${FT}`;c.fillText('Add a title to see its connections',v.w/2,v.h/2)}}
const hitL=(v,x,y)=>{let b=null,m=1e9;for(const o of L.n.values()){const dx=x-(o.x*v.k+v.x),dy=y-(o.y*v.k+v.y),d=Math.hypot(dx,dy);const in_=Math.abs(dx)<o.bw*v.k&&dy>-o.up*v.k&&dy<o.dn*v.k;if((d<22||in_)&&d<m){m=d;b=o}}return b};
const lv=stage($('cv'),drawL,(v,x,y)=>{const o=hitL(v,x,y);if(o)open(o.i)},hitL);lv.min=.25;lv.max=3;
lv.fit=()=>{if(!lv.size()||!L.n.size)return lv.redraw();let a=1e9,b=1e9,c=-1e9,d=-1e9;for(const o of L.n.values()){a=Math.min(a,o.x-o.bw);c=Math.max(c,o.x+o.bw);b=Math.min(b,o.y-o.up);d=Math.max(d,o.y+o.dn)}lv.k=Math.min(1.25,(lv.w-20)/(c-a),(lv.h-20)/(d-b));lv.x=lv.w/2-lv.k*(a+c)/2;lv.y=lv.h/2-lv.k*(b+d)/2;lv.redraw()};
const link=(e,path)=>{const o=L.e.get(e);if(o){o.path=o.path||path}else L.e.set(e,{e,a:G.a[e],b:G.b[e],path})};
function expand(i){const o=L.n.get(i)||put(i,0,0),c=G.edges(i,S.ok).filter(x=>!L.n.has(x.j)).sort((x,y)=>(G.w[y.e]+.3)*G.node(y.j).W**2-(G.w[x.e]+.3)*G.node(x.j).W**2).slice(0,7);
  c.forEach((x,q)=>{const t=q/c.length*6.28;put(x.j,o.x+130*Math.cos(t),o.y+130*Math.sin(t));link(x.e)});closeUp();relax(120);lv.fit()}
const closeUp=()=>{for(const i of L.n.keys())for(const x of G.edges(i,S.ok))if(i<G.N&&L.n.has(x.j))link(x.e)};

/* ---------- Connect tab ---------- */
const btn=(i,c='')=>`<button class="${c}" data-n="${i}">${esc(name(G.node(i)))}</button>`;
function rec(n,extra){return`<button class="rec" data-n="${n.i}">${dot(n)}<span><b>${esc(name(n))}</b><small>${n.person||n.thing?yrs(n):`${yrs(n)}, ${KIND[n.k]}${n.g.length?', '+n.g.slice(0,2).map(g=>g.toLowerCase()).join(', '):''}`}</small>${extra?`<em>${extra}</em>`:''}</span><span class="n">${n.person||n.thing||wiki?Math.round(n.W):n.rt.toFixed(1)}<small>${n.person||n.thing||wiki?'weight':'weight '+Math.round(n.W)}</small></span></button>`}
function why(n,deep){const q=i=>'“'+esc(name(G.node(i)))+'”',W=G.why(n.i,S.seeds,S.ok);return W.map(w=>{
  if(w.via.length)return w.via.slice(0,2).map(v=>esc(G.node(v.j).t)+(S.seeds.length>1?'':', '+roles(v.e1))).join(' and ')+(S.seeds.length>1?' → '+q(w.s):'');
  if(!deep)return'';const v=G.via(n.i,w.s,S.ok);return v?`${esc(G.node(v.p).t)} → ${q(v.t)} → ${v.q===w.s?'':esc(G.node(v.q).t)+' → '}${q(w.s)}`:''}).filter(Boolean).join('<br>')}
const thru=n=>n?`Through ${pl(n,'film')}`:'Directly';
const span=(a,b)=>a===b?(a?'exactly '+a:'none, a direct link'):`${a} to ${b}`;
function range(){$('lo').value=S.lo;$('hi').value=S.hi;$('exv').textContent=span(S.lo,S.hi);$('dual').style.setProperty('--a',S.lo/5);$('dual').style.setProperty('--b',S.hi/5)}
let job=0;
function run(){save();$('seeds').innerHTML=S.seeds.map(i=>`<span><button class="nm" data-n="${i}">${esc(name(G.node(i)))}${i<G.N?', '+G.node(i).y:''}</button><button data-rm="${i}" aria-label="Remove ${esc(name(G.node(i)))}">×</button></span>`).join('');
  range();$('planes').querySelectorAll('button').forEach(b=>b.ariaPressed=!!S.ok[b.dataset.p]);$('rare').value=S.rare;
  $('out').innerHTML='<p>Looking for connections…</p>';clearTimeout(job);job=setTimeout(calc,30)}
function calc(){const s=S.seeds,m=s.length;L={n:new Map(),e:new Map()};if(!m){$('out').innerHTML='';lv.redraw();return}
  lv.size();const tall=lv.h>lv.w,R=(m<3?230:300)*(1+.18*Math.max(0,S.hi-1));
  s.forEach((i,q)=>{const t=q/m*6.283-1.57;m===1?put(i,0,0,1):m===2?put(i,tall?0:(q?R*1.35:-R*1.35),tall?(q?R:-R):0,1):put(i,R*Math.cos(t),R*Math.sin(t),1)});
  let pairs=[];for(let i=0;i<m;i++)for(let j=i+1;j<m;j++)pairs.push([s[i],s[j]]);const k=m===2?(lv.w<600?5:6):m===3?3:2;let far=0;
  let all=[];for(const[a,b]of pairs){const r=G.paths(a,b,S.ok,S.lo,S.hi,k);if(r.near)far=Math.max(far,r.near);for(const p of r)all.push({a,b,p})}
  const per={};for(const o of all){const key=o.a+'-'+o.b,q=per[key]=(per[key]??-1)+1,A=L.n.get(o.a),B=L.n.get(o.b),c=pairs.length===1?all.length:k,off=(q-(c-1)/2)*(tall?125:115),d=Math.hypot(B.x-A.x,B.y-A.y)||1,z=o.p.nodes.length-1;
    o.p.nodes.forEach((i,t)=>{const f=t/z;put(i,A.x+(B.x-A.x)*f-(B.y-A.y)/d*off*Math.sin(f*3.14),A.y+(B.y-A.y)*f+(B.x-A.x)/d*off*Math.sin(f*3.14))});o.p.edges.forEach(e=>link(e,1))}
  const r=G.recommend(s,S.ok,S.rare,12);
  if(m===1){r.near[0].slice(0,9).forEach((n,q)=>{const w=G.why(n.i,s,S.ok)[0].via[0],t=q/9*6.283;if(s[0]>=G.N){put(n.i,170*Math.cos(t),170*Math.sin(t));if(w)link(w.e1)}else if(w){put(w.j,110*Math.cos(t),110*Math.sin(t));put(n.i,230*Math.cos(t),230*Math.sin(t));link(w.e1);link(w.e2)}})}
  relax(260);lv.fit();
  let h='';if(m>1){all.sort((x,y)=>x.p.films-y.p.films);h+=`<h2>${all.length?'What connects them':'No connection found'}</h2>`;if(!all.length)h+='<p>Turn on more kinds of links above.</p>';
    if(far){const n=far;h+=`<p>These two are further apart: the shortest way goes through ${n} films, so it is shown instead.</p>`}
    let cur=-1;h+='<ul class="paths">'+all.map(o=>(o.p.films!==cur?`<li class="len">${thru(cur=o.p.films)}</li>`:'')+'<li>'+o.p.nodes.map((i,t)=>btn(i,i<G.N?'':'pp')).join(' → ')+` <small>${o.p.nodes.map((i,t)=>i<G.N?'':[...new Set([t&&roles(o.p.edges[t-1]),t<o.p.edges.length&&roles(o.p.edges[t])].filter(Boolean).join(', ').split(', '))].join(', ')).filter(Boolean).join('; ')}</small></li>`).join('')+'</ul>';
    if(r.bridge.length)h+=`<h2>In between</h2><p class="dim" style="margin:4px 0">Closest to all of your picks at once</p><div class="recs">${r.bridge.map(n=>rec(n,why(n,1))).join('')}</div>`}
  s.forEach((i,q)=>{if(r.near[q].length)h+=`<h2>Near ${esc(name(G.node(i)))}</h2><div class="recs">${r.near[q].map(n=>rec(n,why(n))).join('')}</div>`});
  $('out').innerHTML=h}
const add=i=>{if(!S.seeds.includes(i)){if(S.seeds.length>=5)S.seeds.shift();S.seeds.push(i)}go('links');run()};

/* ---------- map ---------- */
let mine=[],labels=[];
function drawM(v){if(!v.size())return;const c=v.cx,k=v.k;c.clearRect(0,0,v.w,v.h);const vis=[],sz=Math.min(6,Math.max(1,(k/v.k0)**.55)),small=v.w<600?.75:1;let cur='';
  for(const n of mine){const x=n.x*k+v.x,y=n.yy*k+v.y;if(x<-20||y<-20||x>v.w+20||y>v.h+20)continue;const r=(.55+2.6*(n.W/100)**5)*sz*small;const f=col(n);if(f!==cur)c.fillStyle=cur=f;if(r<1.7)c.fillRect(x-r,y-r,2*r,2*r);else{c.beginPath();c.arc(x,y,r,0,7);c.fill()}vis.push([n,x,y,r])}
  v.vis=vis;const box=[],free=(x,y,w,h)=>{for(const b of box)if(x<b[0]+b[2]&&x+w>b[0]&&y<b[1]+b[3]&&y+h>b[1])return false;box.push([x,y,w,h]);return true};c.lineJoin='round';c.strokeStyle='#150c18';c.lineWidth=4;c.textBaseline='middle';
  const lab=(s,x,y,f,ft,al)=>{c.font=ft;const w=c.measureText(s).width,h=al?20:17,x0=al==='center'?x-w/2:x;if(!free(x0-3,y-h/2,w+6,h))return;c.textAlign=al||'left';c.strokeText(s,x,y);c.fillStyle=f;c.fillText(s,x,y)};
  c.textAlign='center';for(const i of S.seeds)if(i<G.N){const n=G.T[i],x=n.x*k+v.x,y=n.yy*k+v.y;c.save();c.strokeStyle='#fff';c.lineWidth=2.5;c.beginPath();c.arc(x,y,9,0,7);c.stroke();c.restore();lab(name(n),x+13,y,'#fff',`700 15px ${FT}`)}
  if(k<v.k0*7)for(const w of labels){const X=w.x*k+v.x;if(X<0||X>v.w)continue;c.font=`800 ${v.w<600?18:22}px "Sofia Sans Extra Condensed",sans-serif`;const hw=c.measureText(w.t).width/2+6;lab(w.t,Math.min(v.w-hw,Math.max(hw,w.x*k+v.x)),w.y*k+v.y,'#fff',`800 ${v.w<600?18:22}px "Sofia Sans Extra Condensed",sans-serif`,'center')}
  if(k>v.k0*2.2)for(const[n,x,y,r]of vis.slice().sort((a,b)=>b[0].V+b[0].W-a[0].V-a[0].W).slice(0,70))lab(name(n),x+r+4,y,'#f6eee4',`600 14px ${FT}`)}
const mv=stage($('mv'),drawM,(v,x,y)=>{let b,m=26;for(const[n,a,q,r]of v.vis||[]){const d=Math.hypot(a-x,q-y)-r;if(d<m){m=d;b=n}}if(b)open(b.i)});
mv.fit=()=>{if(!mv.size())return;const q=(f,p)=>{const z=G.T.map(f).sort((a,b)=>a-b);return z[Math.floor(p*(z.length-1))]},a=q(n=>n.x,.004),b=q(n=>n.x,.996),c=q(n=>n.yy,.004),d=q(n=>n.yy,.996),k=Math.min(mv.w/(b-a+160),mv.h/(d-c+160));mv.k=mv.k0=k;mv.min=k*.6;mv.max=k*60;mv.x=mv.w/2-k*(a+b)/2;mv.y=mv.h/2-k*(c+d)/2;mv.redraw()};

/* ---------- catalogue ---------- */
function match(){const f=S.f,q=fold(f.q||'');if(S.sort==='P'&&S.tab==='list'){let a=q?G.find(f.q,400,'p'):G.P;if(f.w)a=a.filter(n=>n.c===+f.w);return a}
  if(S.sort==='X'&&S.tab==='list'){const a=q?G.find(f.q,400,'x'):G.X.slice().sort((x,y)=>y.s-x.s);return f.x?a.filter(n=>REL[n.k].kind===f.x):a}
  if(q&&!G.P[0].f)G.index();return G.T.filter(n=>(!q||q.split(' ').every(w=>n.f.includes(' '+w)))&&(!f.k||f.k.includes(n.k))&&(!f.w||n.c===+f.w)&&(!f.g||n.g.includes(f.g))&&(!f.y1||n.y>=f.y1)&&(!f.y2||n.y<=f.y2)&&(!f.r||n.rt>=f.r))}
function cat(){const m=match();const ppl=S.sort==='P'||S.sort==='X';if(S.tab==='map'){mine=m.slice().sort((a,b)=>COL.indexOf(col(a))-COL.indexOf(col(b)));$('fxw').hidden=true;$('fww').hidden=false;$('mapnote').textContent=`${m.length.toLocaleString('en')} films and series. Neighbours share people; bigger dots weigh more. Zoom in to see titles.`;mv.redraw();return}
  document.querySelectorAll('.tf').forEach(e=>e.hidden=ppl||(wiki&&e.dataset.src==='imdb'));$('fxw').hidden=S.sort!=='X';$('fww').hidden=S.sort==='X';$('sorts').querySelectorAll('button').forEach(b=>b.ariaPressed=b.dataset.s===S.sort);$('lh').textContent=SORT[S.sort][0];$('lp').textContent=SORT[S.sort][1];
  if(!ppl)m.sort((a,b)=>S.sort==='rt'?b.rt-a.rt||b.v-a.v:S.sort==='h'?hid(b)-hid(a):b[S.sort]-a[S.sort]||b.v-a.v);
  $('cnt').textContent=m.length?`Found: ${m.length.toLocaleString('en')}`:'Nothing found. Loosen the filters.';
  $('items').innerHTML=m.slice(0,shown).map(n=>rec(n,n.person||n.thing?esc(best(n)):S.sort==='fu'?fut(n):S.sort==='h'?`better known than only ${Math.round(n.V)}% of the catalogue`:n.st?pl(n.st,'star')+' in the credits':'')).join('');$('more').hidden=m.length<=shown}
const hid=n=>n.rt&&n.rt<6?-99:n.h+n.W*.5;
const best=p=>G.edges(p.i).map(x=>[G.w[x.e]*(G.node(x.j).V+20),x.j]).sort((a,b)=>b[0]-a[0]).slice(0,3).map(x=>name(G.node(x[1]))).join(', ');
const fut=n=>{const a=G.edges(n.i).filter(x=>G.fu[x.e]).sort((x,y)=>G.node(y.j).m-G.node(x.j).m);return a.length?`${n.fu} before fame: ${esc(a.slice(0,3).map(x=>G.node(x.j).t).join(', '))}`:''};

/* ---------- detail card ---------- */
function ideas(i,n){if(n.person||n.thing)return'';const a=G.edges(i).filter(x=>x.j>=G.X0).sort((x,y)=>G.w[y.e]-G.w[x.e]||G.node(x.j).deg-G.node(y.j).deg).slice(0,16);
  return a.length?`<h3 style="margin-top:18px">Ideas and places</h3><div class="row idea">${a.map(x=>`<button data-n="${x.j}">${esc(G.node(x.j).t)} <small>${roles(x.e)}</small></button>`).join('')}</div>`:''}
function open(i){const n=G.node(i),D=$('dlg'),ed=G.edges(i);const head=`<div class="top"><div><h2>${esc(name(n))}</h2><small>${n.person||n.thing?'':(n.o?esc(n.o)+', ':'')}${yrs(n)}${n.person||n.thing?'':', '+KIND[n.k]+', '+n.g.map(g=>g.toLowerCase()).join(', ')}</small><br><small class="row" style="gap:6px">${n.c>=0?dot({c:n.c})+esc(WORLDS[n.c][0]):''}</small></div><button data-x aria-label="Close">×</button></div>`;
  let b='';if(n.thing){b='<p>Weight '+n.W+': the titles that share it weigh more than those of '+Math.floor(n.W)+'% of such nodes.</p>'}else if(n.person){b=`<p>Weight ${n.W}: stronger than ${Math.floor(n.W)}% of people in the graph.</p>`}else{b=`<div class="bars"><span>Weight</span><i><b style="width:${n.W}%"></b></i><span>${Math.round(n.W)}</span><span>Fame</span><i class="v"><b style="width:${n.V}%"></b></i><span>${Math.round(n.V)}</span></div><p style="margin:0 0 12px">${wiki?`Articles in ${n.v} Wikipedia languages. `:`IMDb ${n.rt.toFixed(1)}, ${n.v.toLocaleString('en')} votes. `}${n.st?pl(n.st,'star')+' in the credits'+(n.fu?`, ${n.fu} of them before fame`:'')+'. ':''}</p>`}
  const li=ed.filter(x=>x.j<G.X0).sort((x,y)=>n.person||n.thing?G.node(y.j).V*(G.w[y.e]+.2)-G.node(x.j).V*(G.w[x.e]+.2):(G.node(y.j).m*(G.w[y.e]+.35)-G.node(x.j).m*(G.w[x.e]+.35)));
  const item=x=>{const o=G.node(x.j);return`<li><button data-n="${x.j}">${dot(o)}<span>${esc(name(o))}<br><small>${n.person||n.thing?o.y+', ':''}${roles(x.e)}${G.ep[x.e]?', '+pl(G.ep[x.e],'episode'):''}</small></span>${G.fu[x.e]?'<span class="tag">before fame</span>':''}</button></li>`};
  D.innerHTML=head+b+`<div class="row"><button data-add="${i}">${S.seeds.includes(i)?'Already picked':'Add to picks'}</button><button data-ex="${i}">Expand in graph</button>${n.person||n.thing?'':`<button data-loc="${i}">Show on map</button>`}</div>${ideas(i,n)}<h3 style="margin-top:18px">${n.thing?'Titles':n.person?'Work':'Who weighs most here'}</h3><ul class="ppl">${li.slice(0,40).map(item).join('')}</ul>${n.thing?`<a href="https://www.wikidata.org/wiki/Q${n.id}" target="_blank" rel="noopener">Open on Wikidata</a>`:`<a href="https://www.imdb.com/${n.person?'name/nm':'title/tt'}${String(n.id).padStart(7,'0')}/" target="_blank" rel="noopener">Open on IMDb</a>`}`;
  if(!D.open)D.showModal();D.scrollTop=0}

/* ---------- tabs and events ---------- */
function go(t,push=1){S.tab=t;for(const s of['links','map','list'])$(s).hidden=s!==t;$('res').hidden=t!=='list';$('filters').hidden=t==='links';document.querySelectorAll('[data-tab]').forEach(b=>b.ariaSelected=b.dataset.tab===t);if(push&&location.hash!=='#'+t)history.replaceState(null,'','#'+t);
  if(t==='links')lv.n0!==lv.w?lv.fit():lv.redraw();else{if(t==='map'){document.querySelectorAll('.tf').forEach(e=>e.hidden=wiki&&e.dataset.src==='imdb');if(!mv.k0)mv.fit()}cat()}}
document.addEventListener('click',e=>{const b=e.target.closest('button');if(!$('q-wrap').contains(e.target))$('sug').hidden=true;if(!b){if(e.target===$('dlg'))$('dlg').close();return}const d=b.dataset;
  if(d.tab)go(d.tab);else if(d.rm){S.seeds=S.seeds.filter(i=>i!==+d.rm);run()}else if(d.add){$('dlg').close();add(+d.add);scrollTo(0,0)}else if(d.sg){$('q').value='';$('sug').hidden=true;add(+d.sg)}
  else if(d.ex){$('dlg').close();go('links');expand(+d.ex);$('cv').scrollIntoView({block:'center'})}else if(d.loc){$('dlg').close();S.f={};syncF();go('map');const n=G.T[+d.loc];mv.k=mv.k0*14;mv.x=mv.w/2-n.x*mv.k;mv.y=mv.h/2-n.yy*mv.k;mv.redraw();$('mv').scrollIntoView({block:'center'})}
  else if(d.n)open(+d.n);else if('x'in d)$('dlg').close();else if(d.p){S.ok[d.p]=S.ok[d.p]?0:1;if(!Object.values(S.ok).some(x=>x))S.ok[d.p]=1;run()}else if(d.s){S.sort=d.s;shown=30;cat()}else if(d.pre){S.seeds=PRE[+d.pre][1].map(i=>byId(['t',i])).filter(i=>i!=null);run()}});
$('more').onclick=()=>{shown+=30;cat()};
let ty;$('q').oninput=()=>{clearTimeout(ty);ty=setTimeout(()=>{const r=G.find($('q').value,9);$('sug').innerHTML=r.map(n=>`<button data-sg="${n.i}">${dot(n)}<span>${esc(name(n))} <small>${n.person?yrs(n):n.y+', '+KIND[n.k]+(n.o?', '+esc(n.o):'')}</small></span></button>`).join('')||'<p style="padding:0 12px">Not found. Try the original title.</p>';$('sug').hidden=!$('q').value.trim()},120)};
$('q').onkeydown=e=>{const a=[...$('sug').querySelectorAll('button')],i=a.findIndex(b=>b.classList.contains('on'));if(e.key==='Enter'&&a.length)a[Math.max(0,i)].click();else if(e.key==='Escape')$('sug').hidden=true;else if(e.key[0]==='A'&&e.key.length>7&&a.length){e.preventDefault();a[i]?.classList.remove('on');const j=(i+(e.key==='ArrowDown'?1:-1)+a.length)%a.length;a[j].classList.add('on');a[j].scrollIntoView({block:'nearest'})}};
for(const id of['lo','hi']){$(id).oninput=()=>{const v=+$(id).value;S[id]=v;if(S.lo>S.hi)S[id==='lo'?'hi':'lo']=v;range()};$(id).onchange=()=>run()}
$('rare').onchange=()=>{S.rare=+$('rare').value;run()};
const FF={fq:'q',fk:'k',fw:'w',fx:'x',fg:'g',y1:'y1',y2:'y2',fr:'r'};
function syncF(){for(const[i,k]of Object.entries(FF))$(i).value=S.f[k]??(i==='fr'?0:'');$('frv').textContent=S.f.r||0;$('gm').value=S.g}
for(const[i,k]of Object.entries(FF))$(i).oninput=()=>{const v=$(i).value;S.f[k]='y1y2fr'.includes(i)?+v:v;if(i==='fr')$('frv').textContent=v;shown=30;clearTimeout(ty);ty=setTimeout(cat,150)};
$('gm').onchange=()=>{S.g=+$('gm').value;G.rank(S.g);cat()};
addEventListener('hashchange',()=>{const h=location.hash.slice(1);if(G&&['links','map','list'].includes(h)&&h!==S.tab)go(h,0)});
const ro=new ResizeObserver(()=>{if(!G)return;if(S.tab==='links'){lv.fit()}else if(S.tab==='map'){mv.size();mv.redraw()}});ro.observe($('cv'));ro.observe($('mv'));

async function boot(d){try{let got=0;const tot=11e6,tick=n=>{got+=n;$('bar').style.width=Math.min(100,got/tot*100)+'%'};
  const[t,p,x,w,mt]=await Promise.all([get('titles.csv',tick),get('people.csv',tick),get('things.csv',tick),fetch('worlds.json').then(r=>r.json()),fetch('meta.json').then(r=>r.json())]);$('loadt').textContent='Building the graph…';await new Promise(r=>setTimeout(r,20));Object.assign(WORLDS,w);META=mt;Object.assign(REL,mt.schema);for(const c in REL)S.ok[c]=+REL[c].default;wiki=META.source==='wikidata';if(wiki)delete SORT.rt;document.querySelectorAll('[data-src]').forEach(e=>e.hidden=e.dataset.src!==META.source);document.querySelectorAll('[data-built]').forEach(e=>e.textContent=META.built);G=new Graph(t,p,x);if(!G.X.length)delete SORT.X}catch(e){$('loadt').textContent='Could not load the data files. Run python pipeline/build.py first, then reload.';console.error(e);return}
  try{await Promise.race([document.fonts.load('600 14px "Sofia Sans"','Ag'),new Promise(r=>setTimeout(r,1500))])}catch(e){}
  $('planes').innerHTML=['People','Ideas and places'].map((g,q)=>{const a=Object.entries(REL).filter(([,r])=>(r.kind==='Person')===!q);return a.length?`<small class="grp">${g}</small>`+a.map(([k,r])=>`<button data-p="${k}">${r.switch}</button>`).join(''):''}).join('');$('fx').innerHTML='<option value="">All kinds</option>'+[...new Set(Object.values(REL).map(r=>r.kind))].filter(k=>k!=='Person').map(k=>`<option value="${k}">${k}s</option>`).join('');$('sorts').innerHTML=Object.entries(SORT).map(([k,v])=>`<button data-s="${k}">${v[0]}</button>`).join('');
  $('pre').innerHTML='<small>Try:</small>'+PRE.map((p,i)=>p[1].some(n=>byId(['t',n])==null)?'':`<button data-pre="${i}">${p[0]}</button>`).join('');
  const cn={};G.T.forEach(n=>(cn[n.c]=cn[n.c]||[]).push(n));$('fw').innerHTML='<option value="">Whole world</option>'+Object.keys(cn).filter(c=>c>=0).sort((a,b)=>WORLDS[a][0].localeCompare(WORLDS[b][0])).map(c=>`<option value="${c}">${WORLDS[c][0]}</option>`).join('');
  // a world's label sits on its densest patch, not between two islands
  const peak=a=>{const m={};let b=null;for(const n of a){const k=Math.round(n.x/150)+','+Math.round(n.yy/150),q=m[k]=m[k]||[0,0,0];q[0]++;q[1]+=n.x;q[2]+=n.yy;if(!b||q[0]>b[0])b=q}return{x:b[1]/b[0],y:b[2]/b[0]}};labels=Object.keys(cn).filter(c=>c>=0).sort((a,b)=>cn[b].length-cn[a].length).map(c=>({t:WORLDS[c][0],...peak(cn[c])}));
  $('fg').innerHTML='<option value="">Any</option>'+GEN.map(g=>`<option>${g}</option>`).join('');
  let o=d&&d.seeds?d:null;if(!o)try{o=JSON.parse(localStorage.getItem('kinograph'))}catch(e){}
  if(o){const ok={...S.ok};for(const c in o.ok||{})if(c in ok)ok[c]=o.ok[c];Object.assign(S,o,{ok});S.seeds=(o.seeds||[]).map(byId).filter(i=>i!=null)}else S.seeds=PRE[0][1].map(i=>byId(['t',i])).filter(i=>i!=null);
  if(S.g!==.25)G.rank(S.g);$('fd').open=innerWidth>760;syncF();$('load').hidden=true;$('app').hidden=false;const h=location.hash.slice(1);go(['links','map','list'].includes(h)?h:S.tab,0);run();setTimeout(()=>G.P[0].f||G.index(),300)}
const hot=window.claude?.hot;hot?.snapshot?.(()=>G?pack():{});hot?.ready?hot.ready(boot):boot(hot?.data??{});
}
