const {test}=require('node:test'),assert=require('node:assert/strict'),D=require('./difficulty.js');

test('four levels in display order, with the original balance second',()=>{
 assert.deepEqual(D.levels.map(l=>l.id),['easy','normal','hard','oni']);
 const normal=D.byId('normal');assert.equal(normal.hp,1);assert.equal(normal.attack,1);
});

test('levels scale enemy HP and attack monotonically and leave other stats alone',()=>{
 const enemy={name:'x',kind:'stone',hp:260,attack:88,guard:.2,intentOrder:['guard']};
 const scaled=D.levels.map(l=>D.apply(enemy,l.id));
 assert.deepEqual(D.apply(enemy,'normal'),{...enemy});
 for(let i=1;i<scaled.length;i++){assert.ok(scaled[i].hp>scaled[i-1].hp);assert.ok(scaled[i].attack>scaled[i-1].attack);}
 for(const s of scaled){assert.equal(s.guard,.2);assert.equal(s.intentOrder,enemy.intentOrder);}
});

test('unknown or unavailable storage falls back to normal',()=>{
 assert.equal(D.byId('nope').id,'normal');
 assert.equal(D.load({getItem:()=>null}),'normal');
 assert.equal(D.load({getItem(){throw Error('blocked')}}),'normal');
 const store=new Map(),storage={getItem:k=>store.get(k)??null,setItem:(k,v)=>store.set(k,v)};
 assert.ok(D.save('oni',storage));assert.equal(D.load(storage),'oni');
});
