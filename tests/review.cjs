'use strict';
const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict'),test=require('node:test');
const file=name=>fs.readFileSync(require('node:path').join(__dirname,'..',name),'utf8');
const html=file('review.html');
const scripts=[...html.matchAll(/<script src="([^"]+)"><\/script>/g)].map(m=>file(m[1]));
const post=(n,text)=>({tweet:{id_str:String(1800000000000000000n+BigInt(n)),full_text:text,created_at:'2026-10-21T03:00:00Z'}});
const c=vm.createContext({},{codeGeneration:{strings:false,wasm:false}});
test('Manifest grants only extension storage, scripting and x.com scope, without page-wide listeners',()=>{
 const m=JSON.parse(file('manifest.json'));
 assert.deepEqual(m.host_permissions,['https://x.com/*']);assert.deepEqual(m.permissions,['scripting','storage']);
 assert(!m.content_scripts);new vm.Script(file(m.background.service_worker));
 assert.equal(scripts.length,5);
 assert(!/fetch\(|XMLHttpRequest|\.cookie|WebSocket|eval\(|innerHTML|localStorage|sendBeacon|Bearer |i\/api\//.test(scripts.join('')));
});
class Element{
  constructor(tagName='') {this.tagName=tagName;this.children=[];this.classList={toggle(){return true}};this.value='';this.textContent=''}
  append(...children){this.children.push(...children)}
  replaceChildren(...children){this.children=children}
  setAttribute(key,val){this[key]=val}
  focus(){}
  click(){if(!this.disabled)return this.onclick?.()}
  remove(){}
  scrollIntoView(){}
}
const elements=new Map([...html.matchAll(/\bid="([\w-]+)"/g)].map(m=>[m[1],new Element()]));
function elem(id){assert(elements.has(id),id);return elements.get(id)}
let blob;
Object.assign(c,{window:{addEventListener(){}},document:{body:new Element(),getElementById:elem,createElement:t=>new Element(t)},clearTimeout,setTimeout:()=>{},confirm:()=>true,Blob,URL:{createObjectURL:b=>{blob=b;return 'blob:test'}}});
Element.prototype.showModal=function(){this.open=true};
Element.prototype.close=function(){this.open=false;this.onclose()};
const saved={},calls=[],opened=[];
const tab={id:8,active:false};
function event(){const set=new Set();return {addListener:f=>set.add(f),removeListener:f=>set.delete(f),send:(...a)=>set.forEach(f=>f(...a))}}
const tabs={onUpdated:event(),onRemoved:event(),async create(arg){assert.equal(arg.active,false);return tab},
 async get(){return tab},async update(id,{url}){tab.url=url;opened.push(url);tabs.onUpdated.send(id,{status:'complete'},tab);return tab}};
const chrome={tabs,storage:{local:{async get(key){return key?{[key]:saved[key]}:{...saved}},async set(obj){Object.assign(saved,obj)},async remove(key){delete saved[key]}}},
 scripting:{async executeScript(details){
  const [{id,handle},phase]=details.args;
  const doc='doc-'+id;
  assert.equal(tab.url,'https://x.com/'+handle+'/status/'+id);
  if(phase!=='check')assert.equal(details.target.documentIds[0],doc);
  calls.push(phase);
  return [{documentId:doc,frameId:0,result:{id,state:{check:'ready',menu:'prepared',submit:'acknowledged'}[phase]}}]
 }}};
Object.assign(c,{chrome,location:{protocol:'chrome-extension:'},navigator:{locks:{request:async(key,opts,fn)=>fn(true)}}});
scripts.forEach(s=>vm.runInContext(s,c));
function count(n){assert.equal(elem('list').children.filter(x=>x.tagName==='article').length,n)}
function clickText(parent,txt){const node=parent.children.find(el=>el.textContent===txt);assert(node,txt);node.click()}
function actions(){return elem('list').children[0].children.at(-1)}
const f=(rows,i)=>({name:'tweets'+i+'.js',text:async()=>('window.YTD.tweets.part'+i+' = '+JSON.stringify(rows)+';')});
const files=[f([post(0,'election brand'),post(1,'election <img src=x> old quote')],0),f([post(1,'election <img src=x> old quote'),...Array.from({length:27},(_,i)=>post(i+2,'vote example '+i))],1)];
test('Controls with simulated Chrome, user review, archive restore, filtered bulk, dry run, typed gate, deletion queue and recovery',async()=>{
 elem('try').click();count(6);assert(elem('queue').hidden);assert(!actions().children.find(x=>x.tagName==='a'));
 clickText(actions(),'Shortlist');count(5);elem('undo').click();count(6);elem('reset').click();
 elem('pick').files=[files[0],{name:'bad.js',text:async()=>'<script>bad</script>'}];await elem('pick').onchange();
 assert.equal(elem('review').hidden,true);assert.match(elem('message').textContent,/No partial/);
 elem('pick').files=files;await elem('pick').onchange();count(20);
 assert.match(elem('stats').textContent,/29 unique posts · 1 duplicates/);
 assert.equal(elem('bulk').disabled,true);
 elem('next').click();count(9);elem('prev').click();
 elem('safe').value='brand';vm.runInContext('render()',c);
 assert.equal(actions().children.at(-1).href,'https://x.com/i/status/1800000000000000001');
 clickText(actions(),'Shortlist');elem('export').click();const payload=await blob.text();
 assert(!payload.includes('example')&&!payload.includes('old quote'));assert.deepEqual(JSON.parse(payload).decisions,[['1800000000000000001','Shortlist']]);
 elem('reset').click();elem('pick').files=files;await elem('pick').onchange();elem('resume').files=[{text:async()=>payload}];await elem('resume').onchange();
 clickText(elem('tabs'),'Shortlist 1');count(1);
 elem('ids').value='1800000000000000001';vm.runInContext('render()',c);count(0);clickText(elem('tabs'),'Protected 2');count(2);assert.equal(actions().children.length,1);
 elem('clear').click();elem('terms').value='vote';vm.runInContext('render()',c);
 elem('bulk').click();assert.equal(elem('prepare').textContent,'Review removals (27)');elem('undo').click();count(0);
 clickText(elem('tabs'),'Unreviewed 27');elem('bulk').click();
 elem('prepare').click();elem('handle').value='@Tester';elem('size').value='10';await elem('plan').click();
 assert.equal(calls.length,0);assert.equal(elem('detail').children.length,10);
 await elem('preflight').click();assert.deepEqual(calls,['check']);
 elem('typed').value='DELETE 10 @tester';elem('typed').oninput();assert(elem('execute').disabled);
 elem('pin').checked=true;elem('pin').onchange();assert(!elem('execute').disabled);
 await elem('execute').click();assert.match(elem('runInfo').textContent,/10 of 10 acknowledged/);
 assert.equal(opened.length,10);assert.equal(new Set(opened).size,10);
 assert.equal(calls.filter(x=>x==='submit').length,10);assert.equal(Object.keys(saved).length,10);
 elem('close').click();assert.equal(elem('prepare').textContent,'Review removals (17)');
 elem('prepare').click();await elem('plan').click();assert.equal(elem('detail').children.length,1);
 assert.equal(calls.filter(x=>x==='submit').length,10);
});
