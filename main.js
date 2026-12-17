'use strict';
// DeleteTweets v2. The downloaded archive stays on the extension page.
// Only an exact handle and one selected post ID reach the isolated work tab.
const DT = (() => {
  const validId = id => typeof id === 'string' && /^[1-9]\d{0,19}$/.test(id);
  const key = id => 'dt2.' + id;
  function user(s) {
    const handle = s.trim().replace(/^@/,'').toLowerCase();
    if (!/^[a-z0-9_]{1,15}$/.test(handle)) throw Error('Enter your X handle.');
    return handle;
  }
  function collect(db,filters,choices,handle,records) {
    const q = prepare(filters);
    if (q.bad || (q.from && q.through && q.from > q.through)) throw Error('Check protected IDs and dates.');
    const visible = selectRows(db.items,filters,choices,'Shortlist').rows;
    const items = [],manual = [],review = [],done = [];
    for (const {p} of visible) {
      if (!validId(p.id) || !['Post','Reply'].includes(p.kind) || /^\s*RT\s+@/i.test(p.text)) { manual.push(p); continue; }
      if (guard(p,q) || choices.get(p.id) !== 'Shortlist') continue;
      const receipt = records[key(p.id)];
      if (receipt?.state === 'acknowledged') done.push(p);
      else if (receipt) review.push(p);
      else items.push(p);
    }
    return {items,manual,review,done,handle:user(handle)};
  }
  const approval = (handle,count) => 'DELETE ' + count + ' @' + handle;
  async function run(plan, typed, io, stop, update) {
    const handle = user(plan.handle);
    const ids = plan.items.map(p=>p.id);
    if (!ids.length || !ids.every(validId) || new Set(ids).size !== ids.length ||
        typed !== approval(handle,ids.length)) throw Error('No exact confirmation for this selection.');
    let acknowledged=0;
    for (const id of ids) {
      const target = {handle,id};
      const halt = (reason, uncertain=false) => ({acknowledged,reason,id,uncertain});
      if (stop()) return halt('Stopped before next post.');
      if (await io.receipt(id)) return halt('Previous attempt found. Inspect on X.');
      update(acknowledged,id,'Checking post');
      const check = await io.open(target);
      if (check?.state !== 'ready' || check.id !== id) return halt(check?.reason || 'Post check failed.');
      if (stop()) return halt('Stopped before menu.');
      const menu = await io.step(target,'menu');
      if (menu?.state !== 'prepared' || menu.id !== id) return halt(menu?.reason || 'Menu check failed.');
      if (stop()) return halt('Paused with a confirmation open. Close the work tab.');
      // Write before the irreversible click. A tab crash must never replay an uncertain request.
      await io.record(id,'pending');
      if (stop()) {await io.clear(id);return halt('Paused before submission. Close the work tab.');}
      update(acknowledged,id,'Waiting for X');
      try {
        const result = await io.step(target,'submit');
        if (result?.state === 'stopped') {
          await io.clear(id);
          return halt(result.reason || 'Confirmation changed.');
        }
        if (result?.state !== 'acknowledged' || result.id !== id)
          return halt(result?.reason || 'Missing acknowledgment. Verify directly on X.',true);
        await io.record(id,'acknowledged');
      } catch {
        return halt('Lost contact after submission. Verify directly on X.',true);
      }
      acknowledged++;
      update(acknowledged,id,'X acknowledged');
    }
    return {acknowledged,reason:'Queue finished.'};
  }
  function storage() {
    const local = chrome.storage.local;
    return {
      receipt: async id => (await local.get(key(id)))[key(id)],
      record: (id,state) => local.set({[key(id)]:{state,at:Date.now()}}),
      clear: id => local.remove(key(id)),
      all: () => local.get(null)
    };
  }
  function workTab() {
    let tabId, documentId;
    const step = async (target, phase) => {
      if (phase !== 'check') {
        const tab = await chrome.tabs.get(tabId);
        if (tab.active || tab.pendingUrl || tab.url?.toLowerCase() !== 'https://x.com/' + target.handle + '/status/' + target.id)
          throw Error('Work tab changed or active. Stopped.');
      }
      const dest = documentId ? {tabId, documentIds:[documentId]} : {tabId,frameIds:[0]};
      const results = await chrome.scripting.executeScript({target:dest,func:inspectPost,args:[target,phase]});
      if (results.length !== 1 || !results[0].documentId || results[0].frameId !== 0) throw Error('Missing work document.');
      documentId = results[0].documentId;
      return results[0].result;
    };
    async function open(target) {
      const {handle,id} = target;
      if (user(handle)!==handle || !validId(id)) throw Error('Invalid target.');
      const url = 'https://x.com/' + handle + '/status/' + id;
      if (tabId === undefined) {
        const tab = await chrome.tabs.create({active:false,url:'about:blank'});
        tabId = tab.id;
      } else {
        const tab = await chrome.tabs.get(tabId);
        if (!tab.url?.startsWith('https://x.com/') || tab.active || tab.pendingUrl)
          throw Error('Work tab in use or navigated away. Stopped.');
        if (documentId && tab.url.toLowerCase() === url) return step(target,'check');
      }
      documentId = undefined;
      await new Promise((resolve,reject) => {
        const stop = error => {
          clearTimeout(timer);
          chrome.tabs.onUpdated.removeListener(onUpdate);
          chrome.tabs.onRemoved.removeListener(onRemove);
          if (error) reject(error); else resolve();
        };
        function onRemove(id) { if(id === tabId) stop(Error('Work tab closed.')); }
        function onUpdate(id,change,tab) {
          if(id === tabId && change.status === 'complete' && tab.url?.toLowerCase() === url) stop();
        }
        const timer = setTimeout(() => stop(Error('Post did not open. Check X for sign-in or a limit.')),25000);
        chrome.tabs.onUpdated.addListener(onUpdate);
        chrome.tabs.onRemoved.addListener(onRemove);
        chrome.tabs.update(tabId,{url,active:false}).then(tab=>{
          if(tab.status==='complete' && tab.url?.toLowerCase()===url && !tab.pendingUrl) stop();
        }, stop);
      });
      return step(target,'check');
    }
    return {...storage(),open,step};
  }
  return {collect,run,user,approval,workTab,storage};
})();
