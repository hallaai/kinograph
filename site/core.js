// Graph: loading, weights, path search, random walk. No DOM, also runs in node.
const ROLE={a:'actor',d:'director',w:'writer',m:'composer',o:'cinematographer',e:'editor',p:'producer'};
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
  constructor(tcsv,pcsv){
    const A=csv(tcsv),B=csv(pcsv);A.shift();B.shift();
    this.T=A.map((r,i)=>({i,id:+r[0],t:r[1],o:r[2],r:r[3],k:r[4],y:+r[5],ye:+r[6]||0,g:r[7]?r[7].split(','):[],rt:+r[8],v:+r[9],c:+r[10],S:+r[11],n:+r[12],st:+r[13],fu:+r[14],x:+r[15],yy:-r[16]}));
    const N=this.N=A.length;
    this.P=B.map((r,i)=>({i:N+i,id:+r[0],t:r[1],b:+r[2]||0,d:+r[3]||0,m:+r[4],c:+r[5],person:1,W:Math.round(1000*(1-i/B.length))/10}));
    this.M=N+B.length;
    const a=[],b=[],rl=[],w=[],ep=[],fu=[];
    A.forEach((r,i)=>{if(!r[17])return;for(const tok of r[17].split(' ')){const m=/^(\d+)([a-z]+?)(\d)(f?)(?:x(\d+))?$/.exec(tok);a.push(i);b.push(N+ +m[1]);rl.push(m[2]);w.push(.12+.88*m[3]/9);fu.push(m[4]?1:0);ep.push(+m[5]||0)}});
    const E=this.E=a.length;this.a=Int32Array.from(a);this.b=Int32Array.from(b);this.w=Float32Array.from(w);this.rl=rl;this.ep=ep;this.fu=fu;
    const st=this.st=new Int32Array(this.M+1);for(let e=0;e<E;e++){st[a[e]+1]++;st[b[e]+1]++}for(let i=0;i<this.M;i++)st[i+1]+=st[i];
    const pos=st.slice(),adj=this.adj=new Int32Array(2*E);for(let e=0;e<E;e++){adj[pos[a[e]]++]=e;adj[pos[b[e]]++]=e}
    this.rank(.25);
  }
  node(i){return i<this.N?this.T[i]:this.P[i-this.N]}
  deg(i){return this.st[i+1]-this.st[i]}
  edges(i,ok){const r=[];for(let k=this.st[i];k<this.st[i+1];k++){const e=this.adj[k];if(!ok||this.has(e,ok))r.push({e,j:this.a[e]===i?this.b[e]:this.a[e]})}return r}
  has(e,ok){for(const c of this.rl[e])if(ok[c])return true;return false}
  // weight = summed strength of the people / cast size^gamma, as a percentile
  rank(g){this.gamma=g;const s=Float64Array.from(this.T,t=>t.S/Math.max(t.n,6)**g),o=[...s.keys()].sort((x,y)=>s[x]-s[y]),v=[...s.keys()].sort((x,y)=>this.T[x].v-this.T[y].v);
    o.forEach((i,k)=>this.T[i].W=Math.round(1000*k/(this.N-1))/10);v.forEach((i,k)=>{const t=this.T[i];t.V=100*k/(this.N-1);t.h=t.W-t.V})}
  index(){for(const n of this.T){n.f=' '+fold([n.t,n.o,n.r].join(' '));}for(const p of this.P){p.f=' '+fold(p.t);p.s=' '+sound(p.t)}}
  find(q,lim=12,kind){const f=fold(q);if(!f)return[];if(!this.P[0].f)this.index();
    const qs=f.split(' '),ks=sound(q).split(' '),out=[];
    const sc=(n)=>{let s=0;for(const w of qs){if(!n.f.includes(' '+w))return 0}
      s=1;if(n.person?n.f.trim()===f:[n.t,n.o,n.r].some(x=>x&&fold(x)===f))s+=1.2;else if(n.f.startsWith(' '+f))s+=.35;return s};
    if(kind!=='p')for(const n of this.T){const s=sc(n);if(s)out.push([s+n.V/70,n])}
    if(kind!=='t'){const cyr=/[а-яё]/i.test(q);for(const n of this.P){let s=sc(n);
      if(!s&&f.length>3&&cyr){const nw=n.s.split(' ');if(ks.every(k=>k.length>1&&nw.some(x=>x===k||(k.length>3&&x.startsWith(k)))))s=1.05}
      if(s)out.push([s+Math.min(1.6,n.m/700),n])}}
    return out.sort((x,y)=>y[0]-x[0]).slice(0,lim).map(x=>x[1])}
  // Dijkstra; mode 'short' takes fewer steps, 'strong' goes through heavy nodes and prominent roles
  path(s,t,ok,mode,ban){
    const D=new Float64Array(this.M).fill(1e9),pe=new Int32Array(this.M).fill(-1),H=[];
    const push=(d,i)=>{let k=H.length;H.push([d,i]);while(k){const p=(k-1)>>1;if(H[p][0]<=d)break;H[k]=H[p];k=p}H[k]=[d,i]};
    const pop=()=>{const r=H[0],x=H.pop();if(H.length){let k=0;for(;;){let c=2*k+1;if(c>=H.length)break;if(c+1<H.length&&H[c+1][0]<H[c][0])c++;if(H[c][0]>=x[0])break;H[k]=H[c];k=c}H[k]=x}return r};
    D[s]=0;push(0,s);
    while(H.length){const[d,i]=pop();if(i===t)break;if(d>D[i])continue;
      for(let k=this.st[i];k<this.st[i+1];k++){const e=this.adj[k],j=this.a[e]===i?this.b[e]:this.a[e];if((ban.has(j)&&j!==t)||!this.has(e,ok))continue;
        const n=this.node(j),weak=1-n.W/100,big=j<this.N&&n.n>300?1.2:0;
        const c=mode==='short'?1+.12*(1-this.w[e])+.1*weak+.1*big:.35+1.3*(1-this.w[e])+(j<this.N?1.1:5)*weak+big;
        if(d+c<D[j]-1e-9){D[j]=d+c;pe[j]=e;push(d+c,j)}}}
    if(pe[t]<0)return null;const p=[t],es=[];let i=t;while(i!==s){const e=pe[i];es.push(e);i=this.a[e]===i?this.b[e]:this.a[e];p.push(i)}
    return{nodes:p.reverse(),edges:es.reverse(),cost:D[t]}}
  paths(s,t,ok,mode,k=4){const ban=new Set(),r=[];for(let q=0;q<k;q++){const p=this.path(s,t,ok,mode,ban);if(!p||(r.length&&p.nodes.length>r[0].nodes.length+4))break;r.push(p);p.nodes.slice(1,-1).forEach(i=>ban.add(i));if(p.nodes.length===2)break}return r}
  // random walk with restart from node s
  walk(s,ok,it=7,al=.3){const M=this.M,E=this.E,k=Object.keys(ok).filter(c=>ok[c]).join('');
    if(this._k!==k){this._k=k;const W=this._w=new Float32Array(E),s1=this._s=new Float64Array(M);for(let e=0;e<E;e++){if(!this.has(e,ok))continue;const p=this.b[e],w=this.w[e]*(this.rl[e][0]==='p'?.4:1);W[e]=w;s1[this.a[e]]+=w;s1[p]+=w}}
    const W=this._w,S=this._s;let x=new Float64Array(M);x[s]=1;
    for(let q=0;q<it;q++){const y=new Float64Array(M);y[s]=al;for(let e=0;e<E;e++){const w=W[e];if(!w)continue;const a=this.a[e],b=this.b[e];if(x[a])y[b]+=(1-al)*x[a]*w/S[a];if(x[b])y[a]+=(1-al)*x[b]*w/S[b]}x=y}return x}
  // recommendations: bridges (close to every seed at once) and neighbours of each seed; rare 0..1 penalises fame
  recommend(seeds,ok,rare=.5,lim=12,flt){
    const X=seeds.map(s=>this.walk(s,ok)),own=new Set(seeds),L=seeds.length,stem=t=>fold(t).split(' ').slice(0,2).join(' '),ss=seeds.filter(s=>s<this.N).map(s=>stem(this.T[s].t));
    const c=[];for(const n of this.T){if(own.has(n.i)||ss.includes(stem(n.t))||(flt&&!flt(n)))continue;
      const q=(.5+.5*n.W/100)*(.35+.65*Math.min(1,Math.max(0,(n.rt-4.5)/3)))*(1-.55*rare*n.V/100)/(this._s[n.i]+3)**(.25+.5*rare);
      c.push({n,q,x:X.map(x=>x[n.i]*q)})}
    const mx=X.map((_,j)=>c.reduce((m,o)=>Math.max(m,o.x[j]),1e-12));
    const pick=(f,k,skip)=>{const seen=new Set(),out=[];for(const o of c)o.z=f(o);for(const o of c.filter(o=>o.z>0&&!skip.has(o.n.i)).sort((a,b)=>b.z-a.z)){const s=stem(o.n.t);if(seen.has(s))continue;seen.add(s);out.push(o.n);if(out.length>=k)break}return out};
    const bridge=L>1?pick(o=>{let g=0;for(let j=0;j<L;j++){if(!o.x[j])return 0;g+=Math.log(o.x[j]/mx[j])}return Math.exp(g/L)},lim,new Set()):[];
    const sk=new Set(bridge.map(n=>n.i)),near=seeds.map((s,j)=>{const r=pick(o=>o.x[j],L>1?8:18,sk);r.forEach(n=>sk.add(n.i));return r});
    return{bridge,near}}
  why(i,seeds,ok){ // people shared with each seed
    const mine=new Map(this.edges(i,ok).map(x=>[x.j,x.e]));return seeds.map(s=>{if(s>=this.N)return{s,via:mine.has(s)?[{j:s,e1:mine.get(s)}]:[]};
      return{s,via:this.edges(s,ok).filter(x=>mine.has(x.j)).map(x=>({j:x.j,e1:mine.get(x.j),e2:x.e})).sort((x,y)=>(this.w[y.e1]+.2)*(this.w[y.e2]+.2)*this.node(y.j).m-(this.w[x.e1]+.2)*(this.w[x.e2]+.2)*this.node(x.j).m)}})}
  // link through one film in between: i - p - T - q - s
  via(i,s,ok){const Q=new Map((s<this.N?this.edges(s,ok).map(x=>[x.j,x.e]):[[s,-1]]));let b=null,m=0;
    for(const x of this.edges(i,ok))for(const y of this.edges(x.j,ok)){if(y.j===i||y.j===s)continue;const wt=this.w[x.e]*this.w[y.e];if(wt*1.2<=m)continue;
      for(const z of this.edges(y.j,ok)){if(z.j===x.j||!Q.has(z.j))continue;const e=Q.get(z.j),v=wt*this.w[z.e]*(e<0?1:this.w[e])*(.2+this.node(y.j).W/100);if(v>m){m=v;b={p:x.j,t:y.j,q:z.j}}}}
    return b}
}
if(typeof module!=='undefined')module.exports={Graph,ROLE,WORLDS,fold,sound};
