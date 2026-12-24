// Graph: loading, weights, path search, random walk. No DOM, also runs in node.
// relation letter -> {kind, label, switch, default, weight}, filled from meta.json, which comes from schema/kinograph.yaml
const REL={};
const WORLDS={}; // community id -> [name, colour group], filled from worlds.json
function csv(s){ // minimal quoted-CSV reader
  const out=[];let row=[],i=0,n=s.length;
  while(i<n){
    let v;
    if(s[i]==='"'){let j=i+1,b='';for(;;){const k=s.indexOf('"',j);if(s[k+1]==='"'){b+=s.slice(j,k+1);j=k+2}else{b+=s.slice(j,k);i=k+1;break}}v=b}
    else{let j=i;while(j<n&&s[j]!==','&&s[j]!=='\n')j++;v=s.slice(i,j);i=j}
    row.push(v);
    if(s[i]===','){i++;if(i>=n||s[i]==='\n'){row.push('');}else continue}
    if(i>=n||s[i]==='\n'){out.push(row);row=[];i++}
  }
  return out;
}
const TR={а:'a',б:'b',в:'v',г:'g',д:'d',е:'e',ё:'e',ж:'j',з:'z',и:'i',й:'i',к:'k',л:'l',м:'m',н:'n',о:'o',п:'p',р:'r',с:'s',т:'t',у:'u',ф:'f',х:'h',ц:'ts',ч:'ch',ш:'sh',щ:'sh',ъ:'',ы:'i',ь:'',э:'e',ю:'u',я:'a'};
const fold=s=>s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ø/g,'o').replace(/ł/g,'l').replace(/[^\p{L}\p{N}]+/gu,' ').trim();
// rough phonetic key, so a Cyrillic query finds a Latin name: «линч» and "lynch" match
const sound=s=>fold(s).split(' ').map(w=>w.replace(/[а-яё]/g,c=>TR[c]).replace(/dzh|dj|dge/g,'j').replace(/sch|sh|ch|cz/g,'S').replace(/ph/g,'f').replace(/ts|tz/g,'s').replace(/ck|q|c(?![eiy])/g,'k').replace(/c/g,'s').replace(/x/g,'ks').replace(/w/g,'v').replace(/z/g,'s').replace(/g(?=[ei])/g,'j').replace(/(?<=.)[aeiouyh]+/g,'').replace(/^[aeiouy]/,'i').replace(/(.)\1+/g,'$1')).join(' ');
class Graph{
  constructor(tcsv,pcsv,xcsv=''){
    const A=csv(tcsv),B=csv(pcsv),C=csv(xcsv);A.shift();B.shift();C.shift();
    this.T=A.map((r,i)=>({i,id:+r[0],t:r[1],o:r[2],r:r[3],k:r[4],y:+r[5],ye:+r[6]||0,g:r[7]?r[7].split(','):[],rt:+r[8],v:+r[9],c:+r[10],S:+r[11],n:+r[12],st:+r[13],fu:+r[14],x:+r[15],yy:-r[16]}));
    const N=this.N=A.length;
    this.P=B.map((r,i)=>({i:N+i,id:+r[0],t:r[1],b:+r[2]||0,d:+r[3]||0,m:+r[4],c:+r[5],r:r[6]||'',person:1,W:Math.round(1000*(1-i/B.length))/10,q:Math.log(i+1)/Math.log(B.length+1)}));
    // things: sources, characters, themes, places ... everything that is neither a title nor a person
    const X0=this.X0=N+B.length;this.X=C.map((r,i)=>({i:X0+i,id:+r[0],k:r[1],t:r[2],r:r[3],thing:1,c:-1}));
    this.M=X0+C.length;
    const a=[],b=[],rl=[],w=[],ep=[],fu=[];
    A.forEach((r,i)=>{if(!r[17])return;for(const tok of r[17].split(' ')){const m=/^(\d+)([a-z]+?)(\d)(f?)(?:x(\d+))?$/.exec(tok);a.push(i);b.push(N+ +m[1]);rl.push(m[2]);w.push(.12+.88*m[3]/9);fu.push(m[4]?1:0);ep.push(+m[5]||0)}});
    C.forEach((r,i)=>{for(const tok of r[4].split(' ')){const m=/^(\d+)([a-z]+)$/.exec(tok);a.push(+m[1]);b.push(X0+i);rl.push(m[2]);w.push(Math.max(...[...m[2]].filter(c=>c!=='z').map(c=>REL[c]?REL[c].weight:.5)));fu.push(0);ep.push(0)}});
    const E=this.E=a.length;this.a=Int32Array.from(a);this.b=Int32Array.from(b);this.w=Float32Array.from(w);this.rl=rl;this.ep=ep;this.fu=fu;
    const st=this.st=new Int32Array(this.M+1);for(let e=0;e<E;e++){st[a[e]+1]++;st[b[e]+1]++}for(let i=0;i<this.M;i++)st[i+1]+=st[i];
    const pos=st.slice(),adj=this.adj=new Int32Array(2*E);for(let e=0;e<E;e++){adj[pos[a[e]]++]=e;adj[pos[b[e]]++]=e}
    this.rank(.25);
  }
  node(i){return i<this.N?this.T[i]:i<this.X0?this.P[i-this.N]:this.X[i-this.X0]}
  deg(i){return this.st[i+1]-this.st[i]}
  edges(i,ok){const r=[];for(let k=this.st[i];k<this.st[i+1];k++){const e=this.adj[k];if(!ok||this.has(e,ok))r.push({e,j:this.a[e]===i?this.b[e]:this.a[e]})}return r}
  has(e,ok){for(const c of this.rl[e])if(ok[c])return true;return false}
  // weight = summed strength of the people / cast size^gamma, as a percentile
  rank(g){this.gamma=g;const s=Float64Array.from(this.T,t=>t.S/Math.max(t.n,6)**g),o=[...s.keys()].sort((x,y)=>s[x]-s[y]),v=[...s.keys()].sort((x,y)=>this.T[x].v-this.T[y].v);
    o.forEach((i,k)=>{this.T[i].q=Math.log(this.N-k)/Math.log(this.N+1);this.T[i].W=Math.round(1000*k/(this.N-1))/10});v.forEach((i,k)=>{const t=this.T[i];t.V=100*k/(this.N-1);t.h=t.W-t.V});
    // a thing weighs as much as its ten best titles; the more titles share it, the less a link through it says
    for(const x of this.X){const d=x.deg=this.deg(x.i);x.s=this.edges(x.i).map(y=>(this.T[y.j].W/100)**3).sort((p,q)=>q-p).slice(0,10).reduce((p,q)=>p+q,0);x.cost=.25+1.6*Math.log(d)/Math.log(300);x.m=700/Math.log2(1+d)}
    this.X.slice().sort((p,q)=>p.s-q.s).forEach((x,k)=>x.W=Math.round(1000*(k+1)/this.X.length)/10)}
  index(){for(const n of this.T){n.f=' '+fold([n.t,n.o,n.r].join(' '));}for(const p of this.P){p.f=' '+fold(p.t+' '+p.r);p.s=' '+sound(p.t)}for(const x of this.X)x.f=' '+fold(x.t+' '+x.r)}
  find(q,lim=12,kind){const f=fold(q);if(!f)return[];if(!this.P[0].f)this.index();
    const qs=f.split(' '),ks=sound(q).split(' '),out=[];
    const sc=(n)=>{let s=0;for(const w of qs){if(!n.f.includes(' '+w))return 0}
      s=1;if(n.person||n.thing?fold(n.t)===f||(n.r&&fold(n.r)===f):[n.t,n.o,n.r].some(x=>x&&fold(x)===f))s+=1.2;else if(n.f.startsWith(' '+f))s+=.35;return s};
    if(!kind||kind==='x')for(const n of this.X){const s=sc(n);if(s)out.push([s+Math.log(n.deg)/6,n])}
    if(!kind||kind==='t')for(const n of this.T){const s=sc(n);if(s)out.push([s+n.V/70,n])}
    if(!kind||kind==='p'){const cyr=/[а-яё]/i.test(q);for(const n of this.P){let s=sc(n);
      if(!s&&f.length>3&&cyr){const nw=n.s.split(' ');if(ks.every(k=>k.length>1&&nw.some(x=>x===k||(k.length>3&&x.startsWith(k)))))s=1.05}
      if(s)out.push([s+Math.min(1.6,n.m/700),n])}}
    return out.sort((x,y)=>y[0]-x[0]).slice(0,lim).map(x=>x[1])}
  // The heaviest path of a given length. Layer L holds the cheapest way to reach each node in L steps;
  // cost is low for heavy nodes and prominent roles, so a longer path may collect stronger nodes.
  path(s,t,ok,len,ban,far=this.steps(t,ok)){
    const M=this.M,{a,b,w,adj,st}=this,cost=i=>{const n=this.node(i),film=i<this.N;if(n.thing)return n.cost;return(film?1:1.5)*n.q*n.q+(film&&n.n>300?1.2:0)};
    const D=[new Float32Array(M).fill(1e9)],Pe=[new Int32Array(M).fill(-1)];D[0][s]=0;let front=[s];
    const other=(e,i)=>a[e]===i?b[e]:a[e],used=(i,l,j)=>{while(l>0){if(i===j)return true;i=other(Pe[l][i],i);l--}return i===j};
    for(let l=0;l<len;l++){const d=D[l],n=D[l+1]=new Float32Array(M).fill(1e9),pe=Pe[l+1]=new Int32Array(M).fill(-1),next=[];
      for(const i of front){if(i===t)continue;for(let k=st[i];k<st[i+1];k++){const e=adj[k],j=other(e,i);if(far[j]>len-l-1||(ban.has(j)&&j!==t)||!this.has(e,ok))continue;
        const c=d[i]+.5*(1-w[e])+(j===t?0:cost(j));if(c>=n[j]||used(i,l,j))continue;if(n[j]>1e8)next.push(j);n[j]=c;pe[j]=e}}
      front=next;if(!front.length)return null;
      if(n[t]<1e8&&l+1===len){const nodes=[t],edges=[];let i=t;for(let q=l+1;q>0;q--){const e=Pe[q][i];edges.push(e);i=other(e,i);nodes.push(i)}return{nodes:nodes.reverse(),edges:edges.reverse()}}}
    return null}
  // steps from t to every node, to skip nodes that cannot make it in time
  steps(t,ok){const d=new Uint8Array(this.M).fill(99);d[t]=0;let f=[t];while(f.length){const n=[];for(const i of f)for(let k=this.st[i];k<this.st[i+1];k++){const e=this.adj[k],j=this.a[e]===i?this.b[e]:this.a[e];if(d[j]===99&&this.has(e,ok)){d[j]=d[i]+1;n.push(j)}}f=n}return d}
  // up to k paths that share no nodes, with lo..hi films in between, taking turns between the lengths;
  // when none is that short, near holds the smallest number of films that works
  paths(s,t,ok,lo=0,hi=3,k=6){const ends=(s<this.N)+(t<this.N),far=this.steps(t,ok),r=[],ban=new Set();if(far[s]===99)return r;
    const near=(far[s]-ends)/2;if(near>hi){lo=hi=near;r.near=near}
    const open=[];for(let f=Math.max(lo,near);f<=hi;f++)open.push(f);
    while(r.length<k&&open.length)for(const f of[...open]){if(r.length>=k)break;const p=f*2+ends?this.path(s,t,ok,f*2+ends,ban,far):null;if(!p){open.splice(open.indexOf(f),1);continue}
      p.films=f;r.push(p);if(p.nodes.length===2)open.splice(open.indexOf(f),1);p.nodes.slice(1,-1).forEach(i=>ban.add(i))}
    return r.sort((x,y)=>x.films-y.films)}
  // random walk with restart from node s
  walk(s,ok,it=7,al=.3){const M=this.M,E=this.E,k=Object.keys(ok).filter(c=>ok[c]).join('');
    if(this._k!==k){this._k=k;const W=this._w=new Float32Array(E),s1=this._s=new Float64Array(M);for(let e=0;e<E;e++){if(!this.has(e,ok))continue;const p=this.b[e],w=this.w[e]*(this.rl[e][0]==='p'&&p<this.X0?.4:1)/(p<this.X0?1:1+Math.log2(this.deg(p))/3);W[e]=w;s1[this.a[e]]+=w;s1[p]+=w}}
    const W=this._w,S=this._s;let x=new Float64Array(M);x[s]=1;
    for(let q=0;q<it;q++){const y=new Float64Array(M);y[s]=al;for(let e=0;e<E;e++){const w=W[e];if(!w)continue;const a=this.a[e],b=this.b[e];if(x[a])y[b]+=(1-al)*x[a]*w/S[a];if(x[b])y[a]+=(1-al)*x[b]*w/S[b]}x=y}return x}
  // recommendations: bridges (close to every seed at once) and neighbours of each seed; rare 0..1 penalises fame
  recommend(seeds,ok,rare=.5,lim=12,flt){
    const X=seeds.map(s=>this.walk(s,ok)),own=new Set(seeds),L=seeds.length,stem=t=>fold(t).split(' ').slice(0,2).join(' '),ss=seeds.filter(s=>s<this.N).map(s=>stem(this.T[s].t));
    const c=[];for(const n of this.T){if(own.has(n.i)||ss.includes(stem(n.t))||(flt&&!flt(n)))continue;
      const q=(.5+.5*n.W/100)*(n.rt?.35+.65*Math.min(1,Math.max(0,(n.rt-4.5)/3)):1)*(1-.55*rare*n.V/100)/(this._s[n.i]+3)**(.25+.5*rare);
      c.push({n,q,x:X.map(x=>x[n.i]*q)})}
    const mx=X.map((_,j)=>c.reduce((m,o)=>Math.max(m,o.x[j]),1e-12));
    const pick=(f,k,skip)=>{const seen=new Set(),out=[];for(const o of c)o.z=f(o);for(const o of c.filter(o=>o.z>0&&!skip.has(o.n.i)).sort((a,b)=>b.z-a.z)){const s=stem(o.n.t);if(seen.has(s))continue;seen.add(s);out.push(o.n);if(out.length>=k)break}return out};
    const bridge=L>1?pick(o=>{let g=0;for(let j=0;j<L;j++){if(!o.x[j])return 0;g+=Math.log(o.x[j]/mx[j])}return Math.exp(g/L)},lim,new Set()):[];
    const sk=new Set(bridge.map(n=>n.i)),near=seeds.map((s,j)=>{const r=pick(o=>o.x[j],L>1?8:18,sk);r.forEach(n=>sk.add(n.i));return r});
    return{bridge,near}}
  why(i,seeds,ok){ // people and things shared with each seed
    const mine=new Map(this.edges(i,ok).map(x=>[x.j,x.e]));return seeds.map(s=>{if(s>=this.N)return{s,via:mine.has(s)?[{j:s,e1:mine.get(s)}]:[]};
      return{s,via:this.edges(s,ok).filter(x=>mine.has(x.j)).map(x=>({j:x.j,e1:mine.get(x.j),e2:x.e})).sort((x,y)=>(this.w[y.e1]+.2)*(this.w[y.e2]+.2)*this.node(y.j).m-(this.w[x.e1]+.2)*(this.w[x.e2]+.2)*this.node(x.j).m)}})}
  // link through one film in between: i - p - T - q - s
  via(i,s,ok){const Q=new Map((s<this.N?this.edges(s,ok).map(x=>[x.j,x.e]):[[s,-1]]));let b=null,m=0;
    for(const x of this.edges(i,ok))for(const y of this.edges(x.j,ok)){if(y.j===i||y.j===s)continue;const wt=this.w[x.e]*this.w[y.e];if(wt*1.2<=m)continue;
      for(const z of this.edges(y.j,ok)){if(z.j===x.j||!Q.has(z.j))continue;const e=Q.get(z.j),v=wt*this.w[z.e]*(e<0?1:this.w[e])*(.2+this.node(y.j).W/100);if(v>m){m=v;b={p:x.j,t:y.j,q:z.j}}}}
    return b}
}
if(typeof module!=='undefined')module.exports={Graph,REL,WORLDS,fold,sound};
