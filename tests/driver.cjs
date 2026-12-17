'use strict';
const {test}=require('node:test');
const {strict:assert}=require('node:assert');
const {readFileSync}=require('node:fs'), vm=require('node:vm');
const driver=readFileSync(require('node:path').join(__dirname,'..','driver.js'),'utf8');
const target={id:'1812345678998765432',handle:'tester'};
const path='/tester/status/'+target.id;
function screen(){
  const history=[];
  const doc={},article={},caret={},profile={href:'https://x.com/tester'},author={},timeLink={href:'https://x.com'+path};
  const menu={},item={innerText:'Delete'},box={innerText:'Delete post? This cannot be undone. Delete Cancel'},button={innerText:'Delete'},toast={innerText:'Your post was deleted'};
  let phase='', pinned=false, extra=false;
  const lookup=(e,sel)=>{
    if(e===doc)return ({
      'a[data-testid="AppTabBar_Profile_Link"]':[profile],
      'article[data-testid="tweet"]':[article],
      '[data-testid="toast"]':phase==='toast'?[toast]:[],
      '[role="menu"]':phase==='menu'?[menu]:[],
      '[role="dialog"],[role="alertdialog"]':phase==='dialog'?[box]:[]
    })[sel]||[];
    if(e===article)return ({
      'a[href]':[timeLink],
      '[data-testid="User-Name"]':[author],
      '[data-testid="caret"]':[caret],
      '[data-testid="socialContext"]':pinned?[author]:[]
    })[sel]||[];
    if(e===author&&sel==='a[href]')return [profile];
    if(e===menu&&sel==='[role="menuitem"]')return extra?[item,item]:[item];
    if(e===box&&sel==='[data-testid="confirmationSheetConfirm"]')return [button];
    return [];
  };
  for(const el of [doc,article,profile,author,caret,timeLink,menu,item,box,button,toast]){
    el.querySelectorAll=s=>lookup(el,s);el.querySelector=s=>lookup(el,s)[0];
    el.closest=s=>s==='article'?article:null;
    el.getAttribute=()=>null;el.getClientRects=()=>[1];el.isConnected=true;
  }
  timeLink.querySelector=sel=>sel==='time';
  caret.click=()=>{history.push('caret');phase='menu'};
  item.click=()=>{history.push('menu');phase='dialog'};
  button.click=()=>{history.push('submit');phase='toast';box.isConnected=false};
  const window={};window.top=window;
  const location={origin:'https://x.com',pathname:path,search:'',hash:''};
  const c=vm.createContext({window,location,document:doc,getComputedStyle:()=>({visibility:'visible'}),URL,
    MutationObserver:class{observe(){}disconnect(){}},setTimeout:fn=>setTimeout(fn,10),clearTimeout});
  const inspect=vm.runInContext(driver+'\n;inspectPost',c);
  return {step:step=>inspect(target,step),history,profile,location,button,toast,item,box,timeLink,
    pin(){pinned=true},duplicate(){extra=true},replace(){box.isConnected=false},detach(){article.isConnected=false}};
}
test('Preview only checks identity. Exactly one confirmation needs the same document and matching success notice',async()=>{
  const s=screen();assert.equal((await s.step('check')).state,'ready');assert.equal(s.history.length,0);
  assert.equal((await s.step('menu')).state,'prepared');assert.deepEqual(s.history,['caret','menu']);
  assert.equal((await s.step('submit')).state,'acknowledged');
  assert.equal((await s.step('submit')).state,'stopped');
  assert.deepEqual(s.history,['caret','menu','submit']);
});
test('Never open the wrong status or a pinned post',async()=>{
  for(const change of [s=>s.pin(),s=>s.profile.href='https://x.com/other',s=>s.location.pathname+='/photo/1',s=>s.timeLink.href+='0']){
    const s=screen();change(s);assert.equal((await s.step('menu')).state,'stopped');assert.equal(s.history.length,0);
  }
});
test('No action on a duplicate menu, unsupported translation or mismatched dialog',async()=>{
  for(const change of [s=>s.duplicate(),s=>s.item.innerText='Eliminar',s=>s.box.innerText='Delete draft? No']){
    const s=screen();change(s);assert.equal((await s.step('menu')).state,'stopped');assert(!s.history.includes('submit'));
  }
});
test('Recheck user, post, dialog and document immediately before confirmation',async()=>{
  for(const change of [s=>s.profile.href='https://x.com/someone',s=>s.location.pathname+='1',s=>s.detach(),s=>s.replace(),s=>s.button.disabled=true,s=>s.button.innerText='Other']){
    const s=screen();assert.equal((await s.step('menu')).state,'prepared');change(s);
    assert.equal((await s.step('submit')).state,'stopped');assert(!s.history.includes('submit'));
  }
});
test('Unrecognized post-click notices stay unresolved',async()=>{
  const s=screen();s.toast.innerText='Too many attempts';
  await s.step('menu');assert.equal((await s.step('submit')).state,'uncertain');
});
