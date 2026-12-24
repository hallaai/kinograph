// node --test test/core.test.js     (uses a tiny invented graph, no IMDb data needed)
const test=require('node:test'),assert=require('node:assert');
const {Graph,REL,sound}=require('../site/core.js');
Object.assign(REL,{b:{kind:'Source',label:'based on',weight:.9},l:{kind:'Place',label:'set in',weight:.4}});
const T=`id,t,o,r,k,y,ye,g,rt,v,c,S,n,st,fu,mx,my,e
1,"Harbour, North",,,m,1980,,Drama,8.0,90000,0,3,8,1,0,0,0,0a9 1d9
2,The Long Stair,,Лестница,m,1990,,Drama,7.5,50000,0,5,8,1,0,9,9,1dw9 2a9
3,Paper Moonlight,,,s,2000,2004,Crime,8.2,7000,0,4,300,1,1,5,5,2a2fx1 3m9
4,Island,,,m,2010,,Crime,6.0,6000,0,1,8,0,0,5,5,4a9`;
const P=`id,name,b,d,m,w
11,Ada Lynch,1950,,900,0
12,Bo Marek,1940,2001,800,0
13,Cy Dorn,,,500,0
14,Di Evans,,,300,0
15,Ed Lone,,,100,0`;
const g=new Graph(T,P),all={a:1,d:1,w:1,m:1,o:1,e:1,p:1};
test('reads quoted titles, roles, episodes and flags',()=>{assert.equal(g.T[0].t,'Harbour, North');assert.equal(g.E,7);const e=g.edges(2).find(x=>x.j===g.N+2).e;assert.equal(g.ep[e],1);assert.equal(g.fu[e],1);assert.equal(g.rl[2],'dw')});
test('finds the path through shared people',()=>{const p=g.path(0,2,all,4,new Set());assert.deepEqual(p.nodes.map(i=>g.node(i).t),['Harbour, North','Bo Marek','The Long Stair','Cy Dorn','Paper Moonlight'])});
test('link types can be switched off',()=>assert.equal(g.paths(0,2,{a:1}).length,0));
test('unconnected titles have no path',()=>assert.equal(g.paths(0,3,all).length,0));
test('recommends the title between two seeds',()=>{const r=g.recommend([0,2],all,.5);assert.equal(r.bridge[0].t,'The Long Stair')});
test('Cyrillic queries find titles and Latin names',()=>{assert.equal(g.find('лестница')[0].t,'The Long Stair');assert.equal(g.find('линч')[0].t,'Ada Lynch');assert.equal(sound('Иствуд'),sound('Eastwood'))});
test('concentration lowers a large cast',()=>{g.rank(0);const a=g.T[2].W;g.rank(1);assert.ok(g.T[2].W<a)});
test('a longer path is found when asked for',()=>{
  const head='id,t,o,r,k,y,ye,g,rt,v,c,S,n,st,fu,mx,my,e\n',row=(i,S,e)=>`${i},Film ${i},,,m,2000,,Drama,7,9000,0,${S},8,0,0,0,0,${e}`;
  const people='id,name,b,d,m,w\n'+Array.from({length:40},(_,i)=>`${i+1},Person ${i},,,${1000-i*20},0`).join('\n');
  const h=new Graph(head+[row(1,5,'0a9 39a9'),row(2,9,'0a9 1a9'),row(3,5,'1a9 39a9')].join('\n'),people);
  assert.equal(h.paths(0,2,all,0,0)[0].nodes.length,3);assert.deepEqual(h.paths(0,2,all,0,1).map(p=>p.films),[0,1]);const p=h.paths(0,2,all,1,1)[0].nodes;assert.equal(p.length,5);assert.equal(new Set(p).size,5)});
test('says how far apart two titles are when the range is too short',()=>{const r=g.paths(0,2,all,0,0);assert.equal(r.near,1);assert.equal(r[0].films,1)});
test('things link titles that share no person',()=>{
  const X='id,k,t,r,e\n77,b,The Old Tale,Старая сказка,0b 3b\n78,l,Port Town,,0l 1l 2l 3l',h=new Graph(T,P,X),on={...all,b:1};
  assert.equal(h.paths(0,3,all).length,0);const p=h.paths(0,3,on,0,0)[0];assert.equal(h.node(p.nodes[1]).t,'The Old Tale');
  assert.equal(h.find('старая сказка')[0].id,77);assert.ok(h.X[0].cost<h.X[1].cost);assert.equal(h.recommend([0],on).near[0].some(n=>n.t==='Island'),true)});
