'use strict';
const defaults={terms:'',kind:'',from:'',through:'',safe:'',ids:''};
const norm=s=>s.normalize('NFKC').toLowerCase().replace(/\s+/g,' ').trim();
const splitWords=s=>[...new Set(s.split(/[\n,]/).map(norm).filter(Boolean))];
const dayFormatter=new Intl.DateTimeFormat('sv-SE',{timeZone:'America/Chicago',year:'numeric',month:'2-digit',day:'2-digit'});
function readArray(input){
 const cleaned=input.replace(/^\uFEFF/,'').trim().replace(/^window\.YTD\.(?:tweet|tweets)\.part\d+\s*=\s*/,'').replace(/;\s*$/,'');
 const rows=JSON.parse(cleaned);
 if(!Array.isArray(rows)||rows.length&&!rows.some(x=>x&&x.tweet&&typeof x.tweet==='object'))throw Error('Expected an X post archive.');
 return rows;
}
function indexRows(rows,db){
 for(const record of rows){
  const t=record?.tweet;
  const raw=t?.id_str??t?.id;
  const id=typeof raw==='string'?raw:Number.isSafeInteger(raw)?String(raw):'';
  const text=t?.full_text??t?.text;
  const stamp=typeof t?.created_at==='string'?Date.parse(t.created_at):NaN;
  if(!/^[1-9]\d{0,19}$/.test(id)||!Number.isFinite(stamp)||typeof text!=='string'){db.skipped++;continue}
  const kind=/^RT\s+@/i.test(text)||t.retweeted_status_id_str?'Repost':t.in_reply_to_status_id_str||t.in_reply_to_status_id||t.in_reply_to_user_id_str||t.in_reply_to_screen_name?'Reply':'Post';
  if(db.conflicts.has(id)){db.skipped++;continue}
  if(db.items.has(id)){
    const existing=db.items.get(id);
    if(existing.text!==text||existing.stamp!==stamp||existing.kind!==kind){
      db.conflicts.add(id);db.items.delete(id);db.skipped+=2;
    }else db.duplicates++;
    continue
  }
  db.items.set(id,{id,stamp,day:dayFormatter.format(stamp),kind,text,lower:norm(text)});
 }
}
function makeDB(){return {items:new Map(),conflicts:new Set(),skipped:0,duplicates:0}}
const tabs=['Unreviewed','Shortlist','Keep','Checked','Protected','All'];
function prepare(f){
 const words=splitWords(f.terms),safe=splitWords(f.safe);
 const ids=new Set();let bad=0;
 for(const s of f.ids.split(/[\s,]+/).filter(Boolean)){
  const value=s.match(/^(?:https?:\/\/(?:www\.)?(?:x|twitter)\.com\/(?:[\w]+|i\/web)\/status\/)?([1-9]\d{0,19})(?:[?#/].*)?$/i);
  if(value)ids.add(value[1]);else bad++;
 }
 return {words,safe,ids,bad,kind:f.kind,from:f.from,through:f.through};
}
function guard(p,q){return q.ids.has(p.id)?'Protected ID':q.safe.find(w=>p.lower.includes(w))||''}
function selectRows(posts,f,choices,tab){
 const q=prepare(f),rows=[],counts=Object.fromEntries(tabs.map(t=>[t,0]));
 let held=0,short=0,unknown=0;
 for(const id of q.ids)if(!posts.has(id))unknown++;
 for(const p of posts.values()){
  const protect=guard(p,q);
  if(protect)held++;
  const state=protect?'Protected':choices.get(p.id)||'Unreviewed';
  if(state==='Shortlist')short++;
  if(q.kind&&p.kind!==q.kind||q.from&&p.day<q.from||q.through&&p.day>q.through)continue;
  const hit=q.words.find(w=>p.lower.includes(w));
  if(q.words.length&&!hit)continue;
  counts[state]++;counts.All++;
  if(tab==='All'||tab===state)rows.push({p,state,hit,protect});
 }
 return {rows,counts,held,short,bad:q.bad,unknown};
}
function readProgress(data,db){
 if(data?.format!=='x-review-1'||!Array.isArray(data.decisions)||data.sample!==false)throw Error('Unrecognized review file.');
 const f={...defaults},choices=new Map();
 for(const k of Object.keys(f)){
   if(typeof data.filters?.[k]!=='string'||data.filters[k].length>100000)throw Error('Unsupported filters.');
   f[k]=data.filters[k];
 }
 if(!['','Post','Reply','Repost'].includes(f.kind)||[f.from,f.through].some(x=>x&&!/^\d{4}-\d{2}-\d{2}$/.test(x)))throw Error('Invalid filter.');
 let missing=0;
 for(const pair of data.decisions){
  if(!Array.isArray(pair)||pair.length!==2||typeof pair[0]!=='string'||!['Keep','Shortlist','Checked'].includes(pair[1]))throw Error('Invalid decision.');
  if(choices.has(pair[0]))throw Error('Duplicate decision.');
  if(db.items.has(pair[0]))choices.set(...pair);else missing++;
 }
 return {choices,f,missing};
}
