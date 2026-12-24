// node --test test/core.test.js     (uses a tiny invented graph, no IMDb data needed)
const test=require('node:test'),assert=require('node:assert');
const {Graph,sound}=require('../site/core.js');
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
test('finds the path through shared people',()=>{const p=g.path(0,2,all,'short',new Set());assert.deepEqual(p.nodes.map(i=>g.node(i).t),['Harbour, North','Bo Marek','The Long Stair','Cy Dorn','Paper Moonlight'])});
test('link types can be switched off',()=>assert.equal(g.path(0,2,{a:1},'short',new Set()),null));
test('unconnected titles have no path',()=>assert.equal(g.path(0,3,all,'short',new Set()),null));
test('recommends the title between two seeds',()=>{const r=g.recommend([0,2],all,.5);assert.equal(r.bridge[0].t,'The Long Stair')});
test('Cyrillic queries find titles and Latin names',()=>{assert.equal(g.find('лестница')[0].t,'The Long Stair');assert.equal(g.find('линч')[0].t,'Ada Lynch');assert.equal(sound('Иствуд'),sound('Eastwood'))});
test('concentration lowers a large cast',()=>{g.rank(0);const a=g.T[2].W;g.rank(1);assert.ok(g.T[2].W<a)});
