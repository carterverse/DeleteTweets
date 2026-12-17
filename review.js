'use strict';
const $=id=>document.getElementById(id);
let db=makeDB(),choices=new Map(),tab='Unreviewed',page=0,sample=false,undo=[],dirty=false,wait;
const pageSize=20;
const filters=()=>Object.fromEntries(Object.keys(defaults).map(k=>[k,$(k).value]));
const setF=f=>Object.keys(defaults).forEach(k=>$(k).value=f[k]);
function say(s,warn=false){$('message').textContent=s;$('message').classList.toggle('alert',warn)}
function el(type,txt,cl=''){const e=document.createElement(type);e.className=cl;e.textContent=txt;return e}
function button(label,fn){const b=el('button',label);b.onclick=fn;return b}
function act(id,status){
 const old=choices.get(id)||'Unreviewed';
 if(old===status)return;
 if(status==='Shortlist'&&(guard(db.items.get(id),prepare(filters()))||prepare(filters()).bad))return;
 undo.push([id,old]);if(undo.length>200)undo.shift();
 if(status==='Unreviewed')choices.delete(id);else choices.set(id,status);
 dirty=true;say('');render();
}
function render(){
 const f=filters();
 const {rows,counts,held,short,bad,unknown}=selectRows(db.items,f,choices,tab);
 const pages=Math.max(1,Math.ceil(rows.length/pageSize));page=Math.min(Math.max(0,page),pages-1);
 $('queue').hidden=sample;
 $('bulk').disabled=!!bad||!counts.Unreviewed||!['All','Unreviewed'].includes(tab)||!(splitWords(f.terms).length||f.kind||f.from||f.through);
 $('bulk').textContent='Shortlist filtered matches ('+counts.Unreviewed+')';
 $('prepare').disabled=!!bad||!counts.Shortlist;
 $('prepare').textContent='Review removals ('+counts.Shortlist+')';
 $('tabs').replaceChildren(...tabs.map(name=>{
  const b=button(name+' '+counts[name].toLocaleString(),()=>{tab=name;page=0;render()});
  b.setAttribute('aria-pressed',String(name===tab));return b;
 }));
 $('counts').textContent=rows.length.toLocaleString()+' shown by filters';
 $('rollup').textContent='Entire archive · '+short+' shortlisted · '+held+' protected'+(dirty&&!sample?' · Unsaved changes':'');
 $('undo').disabled=!undo.length;
 const list=$('list');list.replaceChildren();
 if(bad)list.append(el('p','Unrecognized protected ID or URL. Shortlisting is paused until you fix it.','notice alert'));
 if(unknown)list.append(el('p',unknown+' protected ID(s) absent from these files.','notice'));
 if(!rows.length)list.append(el('p',f.from&&f.through&&f.from>f.through?'The start date is later than the end date.':'No posts in this view. Try All, change the filters or clear the topic terms.','empty'));
 for(const {p,state,hit,protect} of rows.slice(page*pageSize,(page+1)*pageSize)){
  const card=el('article','','post'),meta=el('div','','flex between');
  meta.append(el('span',p.day+' · '+p.kind+' · '+p.id,'meta'),el('span',state,protect?'tag guard':'tag'));
  card.append(meta,el('p',p.text));
  if(protect||hit)card.append(el('div',protect?'Protected by '+protect:'Matched “'+hit+'”','hint'));
  const actions=el('div','','flex');
  if(!protect){
   for(const name of ['Keep','Shortlist','Checked','Unreviewed']){
    if(state===name)continue;
    const b=button(name==='Unreviewed'?'Unmark':name,()=>act(p.id,name));
    if(name==='Shortlist'&&bad)b.disabled=true;
    actions.append(b);
   }
  }
  if(!sample){
    const a=el('a','Open on X');a.href='https://x.com/i/status/'+p.id;a.target='_blank';a.rel='noopener noreferrer';actions.append(a);
  }
  card.append(actions);list.append(card);
 }
 $('paging').hidden=pages===1;$('current').textContent='Page '+(page+1)+' of '+pages;
 $('prev').disabled=page===0;$('next').disabled=page+1===pages;
}
function ready(next,demo){
 db=next;db.items=new Map([...db.items].sort((a,b)=>b[1].stamp-a[1].stamp));
 sample=demo;page=0;tab='Unreviewed';choices.clear();undo=[];dirty=false;setF(defaults);
 $('title').textContent=sample?'Sample posts':'Your archive';
 $('stats').textContent=db.items.size.toLocaleString()+' unique posts · '+db.duplicates+' duplicates · '+db.skipped+' unreadable records';
 $('import').hidden=$('export').hidden=sample;$('start').hidden=true;$('review').hidden=false;
 say(demo?'All six sample posts are fictional. Change filters or mark a decision to try the workflow. Click Start over to open your archive.':db.skipped?'Some records were skipped. Check the count before drawing conclusions.':'Your posts are in memory only. Save progress before closing.',!!db.skipped);
 render();
}
$('try').onclick=()=>{
 const next=makeDB();
 const samples=['@Morgan That debate was weeks ago. What changed?','A field note on building software.','Our team took a vote on the next prototype.','The election is over. Here is what I learned.','RT @Sample: A reminder about early voting.','@Jess I still stand by that argument.'];
 indexRows(samples.map((text,i)=>({tweet:{id_str:'900000000000000000'+i,full_text:text,created_at:'2026-10-'+(11+i)+'T17:00:00Z',in_reply_to_status_id_str:text.startsWith('@')?'2':null}})),next);
 ready(next,true);
};
$('browse').onclick=()=>$('pick').click();
$('pick').onchange=async()=>{
 const files=[...$('pick').files];if(!files.length)return;
 $('browse').disabled=$('try').disabled=true;
 try{
  const next=makeDB();
  for(const [i,file] of files.entries()){
   say('Reading file '+(i+1)+' of '+files.length+' locally…');
   if(!/\.(?:js|json)$/i.test(file.name))throw Error('Extract the archive first.');
   indexRows(readArray(await file.text()),next);
  }
  if(!next.items.size)throw Error('No readable posts.');
  ready(next,false);
 }catch{say('Could not read the complete selection. Extract the ZIP first and choose only tweet.js, tweets.js or corresponding post parts. No partial selection was loaded.',true)}
 finally{$('pick').value='';$('browse').disabled=$('try').disabled=false}
};
$('reset').onclick=()=>{if(!sample&&dirty&&!confirm('Discard your unsaved local review?'))return;clearTimeout(wait);db=makeDB();choices.clear();undo=[];dirty=false;sample=false;setF(defaults);$('list').replaceChildren();$('review').hidden=true;$('start').hidden=false;say('');$('browse').focus()};
$('reveal').onclick=()=>$('reveal').setAttribute('aria-expanded',String($('filters').classList.toggle('shown')));
for(const name of Object.keys(defaults))$(name).oninput=()=>{
 clearTimeout(wait);dirty=true;page=0;
 wait=setTimeout(render,130);
};
$('clear').onclick=()=>{setF({...filters(),terms:'',kind:'',from:'',through:''});dirty=true;tab='All';page=0;render()};
$('undo').onclick=()=>{if(!undo.length)return;const [id,old]=undo.pop();if(Array.isArray(id))id.forEach(x=>choices.delete(x));else if(old==='Unreviewed')choices.delete(id);else choices.set(id,old);dirty=true;render()};
for(const name of ['prev','next'])$(name).onclick=()=>{page+=name==='prev'?-1:1;render();$('tabs').scrollIntoView()};
$('export').onclick=()=>{
 if(sample)return;
 const data=JSON.stringify({format:'x-review-1',sample:false,filters:filters(),decisions:[...choices]},null,2);
 const link=el('a','Save');link.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));link.download='post-review-'+new Date().toISOString().replace(/\D/g,'').slice(0,14)+'.json';document.body.append(link);link.click();link.remove();setTimeout(()=>URL.revokeObjectURL(link.href),12000);dirty=false;say('Download requested. Verify the JSON file before closing. Keep it private. It contains IDs, decisions and filters.');
};
$('import').onclick=()=>$('resume').click();
$('resume').onchange=async()=>{
 const file=$('resume').files[0];if(!file)return;
 $('review').inert=true;
 try{
  const restored=readProgress(JSON.parse(await file.text()),db);
  if((dirty||choices.size)&&!confirm('Replace your current filters and decisions with this saved review?'))return;
  choices=restored.choices;setF(restored.f);undo=[];tab='All';page=0;dirty=false;
  say('Restored '+choices.size+' decisions. '+restored.missing+' saved IDs absent from these files.');render();
 }catch{say('Use a JSON file exported by Save progress. Your current decisions are unchanged.',true)}
 finally{$('resume').value='';$('review').inert=false}
};
window.addEventListener('beforeunload',event=>{if(!sample&&dirty){event.preventDefault();event.returnValue=''}});
