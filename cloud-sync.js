/* Nick's Budget Planner — private encrypted GitHub storage. No credentials in source. */
(() => {
  'use strict';
  const REPO='NickBWilliams/nick-budget-cloud', PATH='budget-v1.json';
  const CRED='nickBudgetCloudCredentialsV1', BASE='nickBudgetCloudBaseV1', RECOVERY='nickBudgetCloudRecoveryV1';
  const api='https://api.github.com/repos/'+REPO;
  const enc=new TextEncoder(), dec=new TextDecoder();
  const $=id=>document.getElementById(id);
  const parse=(s,f=null)=>{try{return s?JSON.parse(s):f}catch{return f}};
  const get=(storage,key)=>{try{return storage.getItem(key)}catch{return null}};
  const put=(storage,key,value)=>{storage.setItem(key,value)};
  const remove=(storage,key)=>{try{storage.removeItem(key)}catch{}};
  let credentials=parse(get(sessionStorage,CRED))||parse(get(localStorage,CRED));
  let base=get(localStorage,BASE), busy=false, timer=0, retryPending=false, resolving=null, generation=0, last='Cloud not connected · saved on device';
  // Canonical JSON prevents a false conflict from a different object property order.
  function stable(x){if(Array.isArray(x))return x.map(stable);if(x&&typeof x==='object')return Object.fromEntries(Object.keys(x).sort().map(k=>[k,stable(x[k])]));return x}
  const serial=x=>JSON.stringify(stable(x));
  const b64=bytes=>{let s='';for(let i=0;i<bytes.length;i+=8192)s+=String.fromCharCode(...bytes.subarray(i,i+8192));return btoa(s)};
  const unb64=s=>Uint8Array.from(atob(s.replace(/\s/g,'')),c=>c.charCodeAt(0));
  const sha=async s=>b64(new Uint8Array(await crypto.subtle.digest('SHA-256',enc.encode(s))));
  const derive=async (password,salt)=>crypto.subtle.deriveKey({name:'PBKDF2',salt,iterations:600000,hash:'SHA-256'},await crypto.subtle.importKey('raw',enc.encode(password),'PBKDF2',false,['deriveKey']),{name:'AES-GCM',length:256},false,['encrypt','decrypt']);
  async function encrypt(data,password){
    const salt=crypto.getRandomValues(new Uint8Array(16)), iv=crypto.getRandomValues(new Uint8Array(12));
    const cipher=await crypto.subtle.encrypt({name:'AES-GCM',iv,additionalData:enc.encode(REPO+'/'+PATH)},await derive(password,salt),enc.encode(serial(data)));
    return JSON.stringify({format:'nick-budget-encrypted-v1',salt:b64(salt),iv:b64(iv),ciphertext:b64(new Uint8Array(cipher))});
  }
  async function decrypt(body,password){
    const x=parse(body);
    if(!x||x.format!=='nick-budget-encrypted-v1')throw Error('The cloud file is not a recognized encrypted budget. No changes were made.');
    try{
      const salt=unb64(x.salt), iv=unb64(x.iv);
      if(salt.length!==16||iv.length!==12)throw Error();
      const clear=await crypto.subtle.decrypt({name:'AES-GCM',iv,additionalData:enc.encode(REPO+'/'+PATH)},await derive(password,salt),unb64(x.ciphertext));
      return JSON.parse(dec.decode(clear));
    }catch{throw Error('The cloud passphrase is incorrect or the file is damaged. No data was overwritten.')}
  }
  function snapshot(){
    return {version:1,incomes:realIncomes,expenses:realExpenses,customLedger:realLedger,vaults:realVaults,scopeBalances:scopeBalances,accounts:JSON.parse(realAccountsJSON),privateCashPlan:parse(get(localStorage,'privateCashPlanV1'))};
  }
  function valid(x){
    return x&&x.version===1&&['incomes','expenses','customLedger','vaults'].every(k=>Array.isArray(x[k]))&&['nick','kiana','va'].every(id=>x.incomes.some(i=>i.id===id&&Number.isFinite(i.amt)))&&
      x.expenses.every(b=>b&&typeof b.name==='string'&&Number.isFinite(b.amt))&&
      x.scopeBalances&&['nick','kiana','household'].every(k=>Number.isFinite(x.scopeBalances[k]))&&
      x.accounts&&['nick','kiana'].every(k=>x.accounts[k]&&Number.isFinite(x.accounts[k].checking)&&Number.isFinite(x.accounts[k].savings)&&validBudgetDate(x.accounts[k].asOf))&&Array.isArray(x.accounts.transfers)&&
      (x.privateCashPlan===null||(typeof x.privateCashPlan==='object'&&Array.isArray(x.privateCashPlan.rows)));
  }
  const copy=x=>JSON.parse(JSON.stringify(x));
  function backup(data){
    const history=parse(get(localStorage,RECOVERY),[]);
    const entries=Array.isArray(history)?history:[];
    put(localStorage,RECOVERY,JSON.stringify([{at:new Date().toISOString(),data:copy(data)},...entries].slice(0,3)));
  }
  function apply(data){
    if(!valid(data))throw Error('Cloud budget validation failed. Your local data is unchanged.');
    backup(snapshot());
    const x=copy(data);
    realIncomes=incomes=x.incomes;realExpenses=expenses=x.expenses;realLedger=customLedger=x.customLedger;realVaults=vaults=x.vaults;
    accounts=x.accounts;realAccountsJSON=JSON.stringify(accounts);scopeBalances=x.scopeBalances;realStartBal=scopeBalances.nick;startBal=scopeBalances[budgetView];
    put(localStorage,ACCOUNT_KEY,realAccountsJSON);put(localStorage,'apexStartV38',String(realStartBal));
    put(localStorage,'apexScopeBalancesV1',JSON.stringify(scopeBalances));put(localStorage,'apexIncScreenshotV1',JSON.stringify(incomes));put(localStorage,'apexExpScreenshotV1',JSON.stringify(expenses));put(localStorage,'apexLedV38',JSON.stringify(customLedger));put(localStorage,'apexVaultsV38',JSON.stringify(vaults));
    if(x.privateCashPlan===null)remove(localStorage,'privateCashPlanV1');else put(localStorage,'privateCashPlanV1',JSON.stringify(x.privateCashPlan));
    window.dispatchEvent(new Event('budget-cloud-applied'));runEngine();
  }
  const dialog=document.createElement('dialog');
  dialog.id='budget-cloud-dialog';
  dialog.style.cssText='width:min(94vw,510px);max-height:86dvh;overflow:auto;border:1px solid #cbd5e1;border-radius:16px;padding:20px;background:white;color:#17243a;box-sizing:border-box';
  dialog.innerHTML='<style>#budget-cloud-dialog label{display:block;font-size:.87rem;font-weight:700;margin:12px 0 5px}#budget-cloud-dialog input:not([type=checkbox]){width:100%;box-sizing:border-box;padding:11px;border:1px solid #a8b7c9;border-radius:8px;font:inherit}#budget-cloud-dialog button{padding:10px 12px;border:1px solid #bac8d8;background:white;color:#253a55;border-radius:9px;font:inherit;font-weight:700;cursor:pointer}#budget-cloud-dialog .primary{background:#3975bd;border-color:#3975bd;color:white}#budget-cloud-dialog .cloud-actions{display:flex;flex-wrap:wrap;gap:8px;margin-top:12px}#budget-cloud-dialog p,#budget-cloud-dialog li{font-size:.9rem;line-height:1.45}#budget-cloud-dialog a{color:#245eaa}#budget-cloud-dialog [hidden]{display:none!important}</style><div style="display:flex;justify-content:space-between;align-items:center;gap:8px"><h2 style="margin:0;font-size:1.25rem">Private cloud sync</h2><button type="button" id="bc-close">Close</button></div><p id="bc-detail" role="status" style="padding:10px;background:#edf4fc;border-radius:8px"></p><section id="bc-conflict" hidden style="padding:12px;border:1px solid #f2bc82;border-radius:9px;background:#fff8ef"><strong>Two different saved budgets</strong><p id="bc-conflict-text">Choose which copy to use. The other copy will be preserved in a recovery backup on this device.</p><div class="cloud-actions"><button id="bc-use-cloud">Use cloud copy</button><button id="bc-use-local">Keep this device</button></div></section><form id="bc-form"><p>Your budget stays on this GitHub Pages site. Only encrypted budget data is sent to your separate private GitHub repository.</p><details id="bc-instructions"><summary style="font-weight:700;cursor:pointer">One-time GitHub setup</summary><ol><li><a href="https://github.com/new" target="_blank" rel="noopener noreferrer">Create a new repository</a> named <strong>nick-budget-cloud</strong> under NickBWilliams. Choose <strong>Private</strong> and initialize it with a README.</li><li><a href="https://github.com/settings/personal-access-tokens/new?name=Nick%20Budget%20Cloud&amp;target_name=NickBWilliams&amp;contents=write&amp;expires_in=90" target="_blank" rel="noopener noreferrer">Create a fine-grained access token</a>. Select only the new private repository, with Contents: Read and write. Do not grant other repositories access.</li><li>Paste that token here and set a strong, unique encryption passphrase. Use the same passphrase on each device. Save it safely; it cannot be recovered by GitHub.</li></ol></details><label for="bc-token">Fine-grained GitHub token</label><input id="bc-token" type="password" required autocomplete="off" spellcheck="false" placeholder="github_pat_…"><label for="bc-password">Encryption passphrase (at least 12 characters)</label><input id="bc-password" type="password" required minlength="12" autocomplete="off" placeholder="Your private passphrase"><label style="font-weight:500"><input type="checkbox" id="bc-remember"> Remember credentials on this trusted device</label><p style="color:#59697d;font-size:.8rem;margin-top:5px">If unchecked, credentials are kept only for this tab session. If checked, the token and passphrase remain in this browser’s storage; avoid on shared devices.</p><div class="cloud-actions"><button class="primary" id="bc-connect" type="submit">Connect and sync</button></div></form><div class="cloud-actions"><button id="bc-now" hidden>Sync now</button><button id="bc-disconnect" hidden>Disconnect</button><button id="bc-recovery" hidden>Download recovery backup</button></div><p style="font-size:.8rem;color:#59697d">GitHub access tokens expire according to your chosen settings. If syncing stops, reconnect with a new token. Your local saves continue working offline.</p>';
  document.body.append(dialog);
  function show(){if(!dialog.open)dialog.showModal();$('bc-instructions').open=!credentials;refreshControls()}
  function refreshControls(){
    $('bc-detail').textContent=last;
    $('bc-now').hidden=!credentials;$('bc-disconnect').hidden=!credentials;
    $('bc-recovery').hidden=!get(localStorage,RECOVERY);
    $('bc-form').hidden=!!credentials;
    $('bc-conflict').hidden=!resolving;
    $('bc-now').disabled=busy;$('bc-disconnect').disabled=busy;
    $('bc-use-cloud').disabled=busy;$('bc-use-local').disabled=busy;$('bc-connect').disabled=busy;
  }
  const badge=document.createElement('button');badge.type='button';badge.style.cssText='border:1px solid #b8cae1;background:#eef5ff;color:#2b5385;border-radius:9px;padding:8px 10px;font-size:.8rem;font-weight:700;cursor:pointer';badge.textContent='Cloud: not connected';badge.onclick=show;
  $('manual-save-budget').after(badge);
  function status(message,short){
    last=message;badge.textContent=short||message;
    $('manual-save-status').textContent=last;
    if($('save-status'))$('save-status').textContent=last;
    refreshControls();
  }
  function mark(hash){base=hash;put(localStorage,BASE,hash)}
  const blocked=()=>isSandbox||[...document.querySelectorAll('dialog[open]')].some(d=>d!==dialog);
  function plan(localHash,remoteHash,baseHash){
    if(localHash===remoteHash)return 'same';
    if(!remoteHash)return baseHash?'missing':'push';
    if(!baseHash)return 'conflict';
    if(localHash===baseHash)return 'pull';
    if(remoteHash===baseHash)return 'push';
    return 'conflict';
  }
  async function request(path,c,options={}){
    const r=await fetch(api+path,{cache:'no-store',...options,headers:{Accept:'application/vnd.github+json',Authorization:'Bearer '+c.token,'X-GitHub-Api-Version':'2022-11-28',...(options.headers||{})}});
    if(r.status===401||r.status===403)throw Error('GitHub authorization failed or rate limit reached. Check the token and repository permissions.');
    return r;
  }
  async function repository(c){
    const r=await request('',c);
    if(!r.ok)throw Error('Private repository not found. Create NickBWilliams/nick-budget-cloud and allow your token to access it.');
    const data=await r.json();
    if(data.private!==true||String(data.full_name).toLowerCase()!==REPO.toLowerCase())throw Error('Sync blocked: the storage repository must be private and match the specified name.');
    return data.default_branch;
  }
  async function readRemote(c,branch){
    const r=await request('/contents/'+PATH+'?ref='+encodeURIComponent(branch),c);
    if(r.status===404)return null;
    if(!r.ok)throw Error('Could not read cloud copy (GitHub '+r.status+').');
    const f=await r.json();
    if(f.type!=='file'||f.encoding!=='base64'||!f.content||!f.sha)throw Error('Cloud file cannot be read. No changes were made.');
    const data=await decrypt(dec.decode(unb64(f.content)),c.password);
    if(!valid(data))throw Error('Cloud budget data could not be validated. Your local data is safe.');
    return {data,hash:await sha(serial(data)),blob:f.sha};
  }
  async function writeRemote(c,branch,data,remote){
    if(!valid(data))throw Error('Local budget data could not be validated. No cloud file was changed.');
    // Recheck visibility on every upload; authentication is never sent anywhere but GitHub.
    if(await repository(c)!==branch)throw Error('Repository branch changed. Retry sync.');
    const body=await encrypt(data,c.password);
    const content=b64(enc.encode(body));
    const r=await request('/contents/'+PATH,c,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({message:'Sync encrypted budget',content,branch,...(remote?{sha:remote.blob}:{})})});
    if(r.status===409||r.status===422){retryPending=true;throw Error('Cloud changed during the save. Checking both versions again.')}
    if(!r.ok)throw Error('GitHub did not accept the cloud save (HTTP '+r.status+'). Check Contents: Read and write permission.');
    const result=await r.json();if(!result.content?.sha)throw Error('Cloud write not confirmed. Will verify at the next sync.');
  }
  function defer(ms=1800){clearTimeout(timer);timer=setTimeout(()=>sync(),ms)}
  async function sync(choice=null){
    if(!credentials)return;
    if(busy){retryPending=true;return;}
    if(blocked()){status('Local changes safe · sync waits until editing or Sandbox is closed','Cloud: waiting');defer(4000);return;}
    if(resolving&&!choice){status('Both copies saved · choose which to use','Cloud: review needed');return;}
    busy=true;refreshControls();
    const c=credentials, epoch=generation;
    status('Checking private cloud…','Cloud: syncing');
    try{
      const branch=await repository(c),remote=await readRemote(c,branch);
      if(epoch!==generation)return;
      const local=copy(snapshot()), localString=serial(local), localHash=await sha(localString);
      if(blocked()||serial(snapshot())!==localString){retryPending=true;return;}
      let action=plan(localHash,remote?.hash||null,base);
      if(choice&&resolving){
        if(!remote||remote.blob!==resolving.blob){resolving=null;retryPending=true;status('Cloud changed again; checking the latest copy.','Cloud: checking');return}
        action=choice==='cloud'?'pull':'push';
        // Both alternatives are recoverable locally before replacing either copy.
        backup(remote.data);backup(local);
      }
      if(action==='missing')throw Error('Previously synced cloud file is missing. Local data was kept. Reconnect after restoring the cloud file.');
      if(action==='conflict'){
        resolving=remote;backup(local);status('Different local and cloud versions. Choose which to keep.','Cloud: review needed');show();return;
      }
      if(action==='pull'){if(blocked()||serial(snapshot())!==localString){retryPending=true;return}apply(remote.data);mark(remote.hash)}
      else if(action==='push'){await writeRemote(c,branch,local,remote);mark(localHash)}
      else mark(localHash);
      resolving=null;
      status('Cloud synced at '+new Date().toLocaleTimeString([], {hour:'numeric',minute:'2-digit'}),'Cloud: synced');
      if(serial(snapshot())!==(action==='pull'?serial(remote.data):localString))retryPending=true;
    }catch(e){status((e&&e.message?e.message:'Cloud unavailable.')+' Local data kept.','Cloud: not synced')}
    finally{busy=false;refreshControls();if(retryPending){retryPending=false;defer(2500)}}
  }
  $('bc-form').onsubmit=async e=>{
    e.preventDefault();if(busy)return;
    const token=$('bc-token').value.trim(),password=$('bc-password').value;
    if(!token.startsWith('github_pat_')){status('Use a fine-grained GitHub token restricted to the private storage repository.','Cloud: not connected');return;}
    if(password.length<12){status('Choose a passphrase of at least 12 characters.','Cloud: not connected');return;}
    credentials={token,password};generation++;
    try{
      // Always retain credentials for this tab; remember on disk only when explicitly chosen.
      put(sessionStorage,CRED,JSON.stringify(credentials));if($('bc-remember').checked)put(localStorage,CRED,JSON.stringify(credentials));else remove(localStorage,CRED);
    }catch{status('Credentials held only in memory; browser storage is unavailable.','Cloud: connecting');}
    $('bc-token').value='';$('bc-password').value='';
    await sync();
  };
  $('bc-close').onclick=()=>dialog.close();
  $('bc-now').onclick=()=>sync();
  $('bc-disconnect').onclick=()=>{if(busy)return;if(!confirm('Disconnect cloud sync on this device? Your saved budget and cloud copy will remain.'))return;generation++;credentials=null;resolving=null;clearTimeout(timer);remove(sessionStorage,CRED);remove(localStorage,CRED);status('Cloud disconnected · saved on this device','Cloud: not connected');};
  $('bc-use-cloud').onclick=()=>{if(confirm('Use the encrypted cloud copy? Your current device copy will be kept as a recovery backup.'))sync('cloud')};
  $('bc-use-local').onclick=()=>{if(confirm('Upload this device’s saved budget instead? The previous cloud copy will be backed up and remains in GitHub history.'))sync('local')};
  $('bc-recovery').onclick=()=>{const raw=get(localStorage,RECOVERY);if(!raw)return;const url=URL.createObjectURL(new Blob([raw],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='nick-budget-recovery.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)};
  window.BudgetCloud={open:show,message:()=>last,changed:()=>{if(!isSandbox&&credentials){status('Saved on device · waiting for cloud','Cloud: pending');defer()}else if(!isSandbox)status('Saved on this device · cloud not connected','Cloud: not connected')},syncNow:()=>{if(credentials){clearTimeout(timer);sync()}}};
  window.addEventListener('online',()=>sync());window.addEventListener('focus',()=>{if(credentials&&!document.hidden)sync()});
  setInterval(()=>{if(credentials&&!document.hidden)sync()},20000);
  if(credentials){status('Connecting to private cloud…','Cloud: syncing');defer(500)}else status('Saved on this device · cloud not connected','Cloud: not connected');
})();
