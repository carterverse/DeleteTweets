'use strict';
const {test} = require('node:test');
const fs=require('node:fs'), vm=require('node:vm'), assert=require('node:assert/strict');
const {join}=require('node:path');
const get=name=>fs.readFileSync(join(__dirname,'..',name),'utf8');
const context=vm.createContext({setTimeout,clearTimeout},{codeGeneration:{strings:false,wasm:false}});
const {DT,readArray,indexRows,makeDB,selectRows,defaults,readProgress}=vm.runInContext(
  ['engine.js','driver.js','main.js'].map(get).join('\n')+'\n;({DT,readArray,indexRows,makeDB,selectRows,defaults,readProgress})',context);
const id=i=>String(1812345678912345678n+BigInt(i));
function post(n,text,extra={}){return {tweet:{id_str:id(n),full_text:text,created_at:'Wed Oct 21 02:00:00 +0000 2026',...extra}}}
const records=[post(1,'topic'),post(2,'RT @Sam: topic'),post(3,'@Lee Topic', {in_reply_to_status_id_str:'1'}),post(4,'Brand topic'),post(5,'other'),post(6,'topic'),post(7,'topic')];
function fixture() {
  const db=makeDB();
  indexRows(readArray('window.YTD.tweets.part0 = '+JSON.stringify(records)+';'),db);
  const choices=new Map(records.map(x=>[x.tweet.id_str,'Shortlist']));
  return {db,choices,filters:{...defaults,safe:'brand',terms:'topic'}};
}
test('No archive code execution, exact IDs, duplicate and conflict handling',()=>{
  assert.throws(()=>readArray('window.YTD.tweets.part2 = []; eval("fail")'));
  assert.throws(()=>readArray('window.YTD.direct_messages.part0 = []'));
  const {db}=fixture();
  indexRows([post(1,'topic'),null,post(9,'a',{id_str:1234567890123456700}),post(2,'different'),post(2,'RT @Sam: topic')],db);
  assert.equal(db.items.size,6);assert.equal(db.duplicates,1);assert.equal(db.skipped,5);
  assert.equal(db.items.get(id(1)).day,'2026-10-20');assert.equal(db.items.has(id(2)),false);
});
test('Both empty keyword forms require explicit shortlist, malformed protections stop, valid protections win',()=>{
  const {db,choices,filters}=fixture();
  for(const terms of ['',', '])assert.equal(DT.collect(db,{...filters,terms},new Map(),'@tester',{}).items.length,0);
  assert.throws(()=>DT.collect(db,{...filters,ids:'typo'},choices,'tester',{}));
  const q=DT.collect(db,{...filters,ids:'https://x.com/tester/status/'+id(1)},choices,'@Tester',
     {['dt2.'+id(6)]:{state:'pending'},['dt2.'+id(7)]:{state:'acknowledged'}});
  assert.deepEqual(Array.from(q.items,p=>p.id),[id(3)]);
  assert.equal(q.manual.length,1);assert.equal(q.done.length,1);assert.equal(q.review.length,1);
  assert.equal(DT.collect(db,{...filters,from:'2026-10-21'},choices,'tester',{}).items.length,0);
  assert.equal(DT.collect(db,{...filters,through:'2026-10-20',kind:'Reply'},choices,'tester',{}).items.length,1);
  assert.throws(()=>DT.user('x.com/wrong'));
});
test('Saved progress honors current archive, refuses duplicate IDs and invalid actions',()=>{
  const {db,choices,filters}=fixture();
  const f={format:'x-review-1',sample:false,filters,decisions:[...choices]};
  assert.equal(readProgress(f,db).choices.size,7);
  assert.throws(()=>readProgress({...f,decisions:[...choices,...choices]},db));
  assert.throws(()=>readProgress({...f,decisions:[[id(1),'Delete']]},db));
});
function mock(){
  const log=[],saved=new Map();
  const io={
    open:async ({id})=>{log.push('open:'+id);return {id,state:'ready'}},
    step:async ({id},op)=>{log.push(op+':'+id);return {id,state:op==='menu'?'prepared':'acknowledged'}},
    receipt:async id=>saved.get(id),
    record:async (id,s)=>{log.push(s+':'+id);saved.set(id,s)},
    clear:async id=>saved.delete(id),
  };
  const items=[{id:id(1)},{id:id(2)}],plan={handle:'tester',items};
  const run=(stop=()=>false)=>DT.run(plan,'DELETE 2 @tester',io,stop,()=>{});
  return {io,log,saved,plan,run};
}
test('Exact phrase, unique valid string IDs and nonempty queue required before any action',async()=>{
  const {io,plan,log}=mock();
  for(const [items,typed] of [[plan.items,'DELETE 1 @tester'],[plan.items,'DELETE 2 @wrong'],[[plan.items[1],plan.items[1]],'DELETE 2 @tester'],[[],'DELETE 0 @tester'],[[{id:3}],'DELETE 1 @tester']])
    await assert.rejects(DT.run({...plan,items},typed,io,()=>false,()=>{}));
  assert.equal(log.length,0);
});
test('Serial, write-ahead progress, and no repeated submissions',async()=>{
  const {run,log}=mock();
  assert.equal((await run()).acknowledged,2);
  assert.deepEqual(log,[1,2].flatMap(n=>['open','menu','pending','submit','acknowledged'].map(x=>x+':'+id(n))));
  assert.equal((await run()).acknowledged,0);
  assert.equal(log.length,10);
});
test('Stop before irreversible click and stop on failed storage',async()=>{
  const {run,log,saved,io}=mock();
  await run(()=>saved.size>0);
  assert.equal(saved.size,0);
  io.record=async()=>{throw Error('storage unavailable')};
  await assert.rejects(run(),/storage/);
  assert(!log.some(x=>x.startsWith('submit')));
});
test('Interruption, tab close, unknown notice and mismatched acknowledgment never auto-retry',async()=>{
  for(const result of [null,{}, {state:'acknowledged',id:id(2)},{state:'uncertain',reason:'Request limit reached'}]){
    const {io,log,saved,run}=mock();
    io.step=async({id},op)=>{if(op==='menu')return {state:'prepared',id};if(!result)throw Error('tab closed');return result};
    assert.equal((await run()).uncertain,true);assert.equal(saved.get(id(1)),'pending');
    await run();assert.equal(log.filter(x=>x.startsWith('open')).length,1);
  }
});
test('Wrong target and signed-out check cannot open the menu',async()=>{
  const {io,run,log}=mock();
  for(const value of [{id:id(2),state:'ready'},{state:'stopped',reason:'signed out'}]){
    io.open=async()=>value;assert.equal((await run()).acknowledged,0);assert.equal(log.length,0);
  }
});
test('Large synthetic inventory with 50,000 rows and 5,000 matches',()=>{
  const json=JSON.stringify(Array.from({length:50000},(_,i)=>post(i,i%10===0?'topic':'other text'.repeat(10))));
  const start=performance.now(),db=makeDB();indexRows(readArray(json),db);
  db.items=new Map([...db.items].sort((a,b)=>b[1].stamp-a[1].stamp));
  const matched=selectRows(db.items,{...defaults,terms:'topic'},new Map(),'Unreviewed');
  assert.equal(matched.rows.length,5000);
  console.log('Local parse, index, sort, filter in '+Math.round(performance.now()-start)+'ms');
});
