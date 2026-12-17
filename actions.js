'use strict';
(() => {
  let frozen, io, tested=false, busy=false, stopping=false, offset=0, details=[];
  const note = (message, error=false) => {
    $('runInfo').textContent=message;
    $('runInfo').classList.toggle('alert',error);
  };
  function resetPlan() {
    frozen=null; io=null; tested=false; details=[]; offset=0;
    $('detail').replaceChildren();
    $('reviewPage').hidden=$('live').hidden=$('arm').hidden=true;
    $('typed').value=''; $('pin').checked=false;
    $('execute').disabled=true;note('');
  }
  function lock(value) {
    busy=value;
    for(const id of ['close','handle','plan','size','preflight','typed','pin']) $(id).disabled=value;
    $('execute').disabled=true;
  }
  function list() {
    const nodes=details.slice(offset,offset+12).map(({p,label})=>{
      const line=el('p','');
      const link=el('a','Open on X');
      link.href='https://x.com/i/status/'+p.id;link.target='_blank';link.rel='noopener noreferrer';
      line.append(el('b',label+' · '+p.kind+' · '+p.day+' · '+p.id),link,el('span','\n'+p.text));
      return line;
    });
    $('detail').replaceChildren(...nodes);$('detail').scrollTop=0;
    $('reviewPage').hidden=details.length<=12;
    $('less').disabled=offset===0;$('more').disabled=offset+12>=details.length;
    $('part').textContent=(offset+1)+'–'+Math.min(offset+12,details.length)+' of '+details.length;
  }
  $('less').onclick=()=>{offset=Math.max(0,offset-12);list()};
  $('more').onclick=()=>{if(offset+12<details.length)offset+=12;list()};
  $('bulk').onclick=()=>{
    if(sample||$('bulk').disabled||busy)return;
    const f=filters();
    if(!(splitWords(f.terms).length||f.kind||f.from||f.through))return;
    const result=selectRows(db.items,f,choices,'Unreviewed');
    if(result.bad||!result.rows.length)return;
    const ids=result.rows.map(x=>x.p.id);
    if(!confirm('Shortlist '+ids.length+' unreviewed matches across all filtered pages? No posts will be deleted.'))return;
    undo.push([ids]);if(undo.length>200)undo.shift();
    for(const id of ids)choices.set(id,'Shortlist');
    dirty=true;tab='Shortlist';page=0;render();
    say('Review the shortlist. Use Keep to exclude a post. Save progress to resume later.');
  };
  $('prepare').onclick=()=>{
    if(sample||busy)return;
    if(globalThis.location.protocol!=='chrome-extension:'||!globalThis.chrome?.storage?.local||!navigator.locks){
      say('Open this tool from the Chrome extension to enable removal. Local review remains available.',true);return;
    }
    resetPlan();$('size').value='1';$('modal').showModal();
  };
  $('handle').oninput=$('size').onchange=resetPlan;
  $('modal').oncancel=e=>{if(busy)e.preventDefault()};
  $('close').onclick=()=>{if(!busy)$('modal').close()};
  $('modal').onclose=()=>{resetPlan();render()};
  $('plan').onclick=async()=>{
    if(busy||sample)return;
    resetPlan();lock(true);
    try{
      const records=await DT.storage().all();
      const plan=DT.collect(db,filters(),choices,$('handle').value,records);
      const max=$('size').value==='all'?plan.items.length:Number($('size').value);
      if(!Number.isSafeInteger(max)||max<0)throw Error('Invalid batch size.');
      const items=plan.items.slice(0,max);
      frozen={handle:plan.handle,items};
      for(const [group,label] of [[items,'Selected'],[plan.review,'Check manually'],[plan.manual,'Repost · manual'],[plan.done,'Previously acknowledged']])
        for(const p of group)details.push({p,label});
      list();
      note('@'+plan.handle+' · '+items.length+' selected · '+(plan.items.length-items.length)+' for later · '+plan.done.length+' acknowledged · '+plan.manual.length+' reposts · '+plan.review.length+' uncertain. Review every selected post before proceeding.');
      $('live').hidden=!items.length;
      $('phrase').textContent='To confirm this exact batch, type '+DT.approval(frozen.handle,items.length);
    }catch(e){note(e.message,true)}
    finally{lock(false)}
  };
  function arm(){
    $('execute').disabled=busy||!tested||!frozen||!$('pin').checked||
      $('typed').value!==DT.approval(frozen.handle,frozen.items.length);
  }
  $('pin').onchange=$('typed').oninput=arm;
  $('preflight').onclick=async()=>{
    if(!frozen?.items.length||busy||sample)return;
    tested=false;$('typed').value='';$('arm').hidden=true;lock(true);
    note('Checking the first post in a separate X tab. Nothing will be submitted.');
    try{
      io=DT.workTab();
      const target={handle:frozen.handle,id:frozen.items[0].id};
      const r=await io.open(target);
      if(r?.state!=='ready'||r.id!==target.id)throw Error(r?.reason||'Could not verify the post.');
      tested=true;$('arm').hidden=false;
      note('Matched @'+target.handle+' and the first post. No deletion was attempted. Each post will be checked again.');
    }catch(e){note('Check stopped. '+e.message,true)}
    finally{lock(false);arm()}
  };
  $('pause').onclick=()=>{stopping=true;$('pause').disabled=true;note('Stopping. A submission already in progress may finish.')};
  $('execute').onclick=async()=>{
    if(!tested||!frozen||busy||sample||!$('pin').checked||$('execute').disabled)return;
    const plan=frozen,typed=$('typed').value;
    if(!plan.items.length||typed!==DT.approval(plan.handle,plan.items.length))return;
    const selection=DT.collect(db,filters(),choices,plan.handle,{}).items;
    const allowed=new Set(selection.map(p=>p.id));
    if(plan.items.some(p=>!allowed.has(p.id))){resetPlan();note('Selection changed. Rebuild the preview.',true);return}
    tested=false;stopping=false;lock(true);$('pause').hidden=false;$('pause').disabled=false;
    $('live').hidden=true;
    try{
      const outcome=await navigator.locks.request('dt2-execution',{ifAvailable:true},async lock=>{
        if(!lock)throw Error('Another run is active in this Chrome profile.');
        return DT.run(plan,typed,io,()=>stopping,(count,id,state)=>{
          if(state==='X acknowledged'){
            choices.set(id,'Checked');dirty=true;undo=[];
          }
          note(count+' of '+plan.items.length+' acknowledged · '+state+' · '+id);
        });
      });
      note(outcome.acknowledged+' of '+plan.items.length+' acknowledged. '+outcome.reason+
        (outcome.id?' Post '+outcome.id+'.':'')+(outcome.uncertain?' Automatic retry is blocked.':'')+
        ' Inspect X before continuing. Save progress after closing.',Boolean(outcome.id));
    }catch(e){note('Stopped. '+e.message+' Review X and rebuild the preview before continuing.',true)}
    finally{
      $('pause').hidden=true;lock(false);frozen=null;io=null;details=[];$('detail').replaceChildren();
      $('reviewPage').hidden=true;$('arm').hidden=true;$('typed').value='';$('pin').checked=false;
    }
  };
  window.addEventListener('beforeunload',e=>{if(busy){e.preventDefault();e.returnValue=''}});
})();
