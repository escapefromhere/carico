/* Carico, guscio pubblico. Non contiene dati né contenuti personali: codice dell'app e storico
   stanno in un archivio privato e si caricano solo con la chiave di accesso.
   Fa da ponte tra l'app e un repository privato: stato in state.json e una seduta per file in sessions/, sul ramo carico-dati di polar-cardio,
   sedute Polar lette dal ramo principale dello stesso repository. Senza rete scrive in una coda locale e invia appena torna la connessione. */
(()=>{
const OWNER='escapefromhere',REPO='polar-cardio',BRANCH='carico-dati',DIR='',POLAR_REPO='polar-cardio',POLAR_PATH='data/carico.json';
const KA='carico:app:code',KAS='carico:app:sha',KT='carico:gh:token',KO='carico:gh:outbox',KS='carico:gh:sha',KC='carico:gh:sesscache',KSEED='carico:gh:seeded';
const ls={get(k,d){try{const v=localStorage.getItem(k);return v==null?d:JSON.parse(v)}catch(e){return d}},set(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}};
const tok=()=>{try{return localStorage.getItem(KT)||''}catch(e){return ''}};
const url=(repo,path,data=repo===REPO&&path!==POLAR_PATH)=>`https://api.github.com/repos/${OWNER}/${repo}/contents${path?'/'+path:''}`+(data?'?ref='+BRANCH:'');
const hdr=()=>({Authorization:'Bearer '+tok(),Accept:'application/vnd.github+json','X-GitHub-Api-Version':'2022-11-28'});
const enc=s=>{const b=new TextEncoder().encode(s);let o='';for(let i=0;i<b.length;i+=0x8000)o+=String.fromCharCode.apply(null,b.subarray(i,i+0x8000));return btoa(o)};
const dec=s=>new TextDecoder().decode(Uint8Array.from(atob(String(s).replace(/\s/g,'')),c=>c.charCodeAt(0)));
let why='',busy=false,again=false,stT=null;
let sha=ls.get(KS,{}),outbox=ls.get(KO,{});
function label(on,txt){why=on?'':txt;const el=document.querySelector('#sync');if(!el)return;el.classList.toggle('on',on);el.querySelector('span').textContent=txt}
function fail(e){const s=e&&e.status;return s===401||s===403?'Chiave di accesso non valida':s===404?'Archivio non trovato':'Senza rete, salvo qui'}
async function req(u,opt={}){let r;try{r=await fetch(u,{cache:'no-store',...opt,headers:{...hdr(),...(opt.headers||{})}})}catch(e){throw {status:0}}
  if(r.status===404)return null;if(!r.ok)throw {status:r.status};return r.json()}
async function getFile(repo,path){const j=await req(url(repo,path));if(!j)return null;if(path!==POLAR_PATH){sha[path]=j.sha;ls.set(KS,sha)}
  let txt=j.content?dec(j.content):null;if(txt==null||j.encoding==='none'){const r=await fetch(url(repo,path),{cache:'no-store',headers:{...hdr(),Accept:'application/vnd.github.raw+json'}});if(!r.ok)throw {status:r.status};txt=await r.text()}
  return JSON.parse(txt)}
async function putFile(path,text){const body=()=>JSON.stringify({message:'Carico: '+path,content:enc(text),branch:BRANCH,...(sha[path]?{sha:sha[path]}:{})});
  const send=async()=>{const r=await fetch(url(REPO,path),{method:'PUT',cache:'no-store',headers:hdr(),body:body()}).catch(()=>{throw {status:0}});if(r.ok){const j=await r.json();sha[path]=j.content.sha;ls.set(KS,sha);return true}if(r.status===409||r.status===422)return false;throw {status:r.status}};
  if(await send())return;const j=await req(url(REPO,path));if(j)sha[path]=j.sha;else delete sha[path];if(!(await send()))throw {status:409}}
async function flush(){if(!tok())return;if(busy){again=true;return}busy=true;let err=null;
  try{for(const path of Object.keys(outbox)){const text=outbox[path];await putFile(path,text);if(outbox[path]===text){delete outbox[path];ls.set(KO,outbox)}}}catch(e){err=e}
  busy=false;if(err){label(false,err.status===0?'Da inviare al ritorno della rete':fail(err));throw err}
  if(again){again=false;return flush()}label(true,'Sincronizzato')}
function enqueue(path,obj,wait){outbox[path]=JSON.stringify(obj,null,1);ls.set(KO,outbox);clearTimeout(stT);if(wait)stT=setTimeout(()=>flush().catch(()=>{}),wait);else flush().catch(()=>{})}
async function listSessions(){const dir=await req(url(REPO,'sessions'));const cache=ls.get(KC,{}),out=[],keep={};
  for(const f of (Array.isArray(dir)?dir:[])){if(!/\.json$/.test(f.name))continue;sha['sessions/'+f.name]=f.sha;let c=cache[f.name];
    if(!c||c.sha!==f.sha)c={sha:f.sha,v:await getFile(REPO,'sessions/'+f.name)};keep[f.name]=c;out.push(c.v)}
  ls.set(KC,keep);ls.set(KS,sha);return out}
const db={doc(){return {
  async get(){try{await flush();const v=await getFile(REPO,'state.json');const first=!ls.get(KSEED,0);ls.set(KSEED,1);/* primo collegamento di un dispositivo: vale sempre l'archivio */return {exists:!!v,data:()=>first&&v?{...v,updatedAt:Number.MAX_SAFE_INTEGER}:v}}catch(e){label(false,fail(e));throw e}},
  async set(o){if(!ls.get(KSEED,0))return;enqueue('state.json',o,20000)},
  collection(n){return {
    async get(){if(n==='sessions')return {docs:(await listSessions()).map(v=>({data:()=>v}))};
      if(n==='polar'){const a=await getFile(POLAR_REPO,POLAR_PATH);return {docs:(Array.isArray(a)?a:[]).map(v=>({data:()=>v}))}}return {docs:[]}},
    doc(id){return {async set(o){enqueue(n+'/'+id+'.json',o,0)}}}}}}}};
const downloads={async save({filename,data}){const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type:'application/json'}));a.download=filename;document.body.appendChild(a);a.click();setTimeout(()=>{URL.revokeObjectURL(a.href);a.remove()},2000)}};
window.claude={use:async n=>n==='downloads'?downloads:!tok()?null:n==='db'?db:n==='user'?{id:async()=>'me'}:null};
window.addEventListener('online',()=>flush().catch(()=>{}));
document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='hidden'&&Object.keys(outbox).length){clearTimeout(stT);flush().catch(()=>{})}});

/* ---------- impostazioni: chiave di accesso e importazione ---------- */
const E=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const sheet=h=>{if(window.openSheet)return openSheet(h);const c=document.querySelector('#sheetCard');c.innerHTML=h;document.querySelector('#sheet').classList.add('show');c.querySelectorAll('[data-close]').forEach(b=>b.onclick=()=>document.querySelector('#sheet').classList.remove('show'))};
const say=m=>{if(window.toast)return toast(m);const t=document.querySelector('#toast');t.textContent=m;t.classList.add('show');setTimeout(()=>t.classList.remove('show'),2600)};
function setup(){const has=!!tok(),n=Object.keys(outbox).length;
  sheet(`<h3>Archivio</h3>
  <p class="note" style="margin-top:0">App e storico stanno in un archivio privato. Su ogni dispositivo va incollata una sola volta la chiave di accesso.</p>
  <p class="note">Stato attuale <strong>${has?(why||'collegato'):'non collegato, i dati restano solo qui'}</strong>${n?`. Modifiche in attesa di invio ${n}`:''}</p>
  <label class="field">Chiave di accesso<input id="ghTok" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="${has?'Già salvata, incolla per sostituirla':'github_pat_...'}"></label>
  <button class="btn" id="ghSave">Salva e sincronizza</button>
  ${has?'<button class="btn sec" id="ghOff">Scollega questo dispositivo</button>':''}
  <button class="btn sec" data-close>Chiudi</button>`);
  document.querySelector('#ghSave').onclick=async()=>{const v=document.querySelector('#ghTok').value.trim();if(!v){say('Incolla la chiave di accesso');return}
    try{const r=await fetch(`https://api.github.com/repos/${OWNER}/${REPO}`,{cache:'no-store',headers:{Authorization:'Bearer '+v,Accept:'application/vnd.github+json'}});if(!r.ok){say(r.status===404?'La chiave non vede l\'archivio':'Chiave non valida');return}}catch(e){say('Senza rete, riprova');return}
    localStorage.setItem(KT,v);location.reload()};
  const off=document.querySelector('#ghOff');if(off)off.onclick=()=>{[KT,KS,KC,KSEED,KA,KAS].forEach(k=>localStorage.removeItem(k));location.reload()}}
function importFile(){if(!window.ask)return;const i=document.createElement('input');i.type='file';i.accept='.json,application/json';
  i.onchange=async()=>{const f=i.files&&i.files[0];if(!f)return;let d;try{d=JSON.parse(await f.text())}catch(e){toast('File non leggibile');return}
    if(!d||!d.state||!Array.isArray(d.sessions)){toast('Non è un backup di Carico');return}
    const ok=await ask(`Importare ${d.sessions.length} sedute dal backup? I dati presenti su questo dispositivo vengono sostituiti.`,'Importa');if(!ok)return;
    localStorage.setItem('carico:v1',JSON.stringify({...d.state,updatedAt:Date.now()}));localStorage.setItem('carico:sessions:v1',JSON.stringify(d.sessions));if(Array.isArray(d.polar))localStorage.setItem('carico:polar:v1',JSON.stringify(d.polar));
    ls.set(KSEED,1);location.reload()};i.click()}
window.CaricoStore={setup,importFile,why:()=>why,flush};
/* ---------- avvio: esegue il codice dell'app tenuto in copia locale, poi controlla se nell'archivio ce n'è uno più nuovo ---------- */
function run(code){const s=document.createElement('script');s.textContent=code;document.body.appendChild(s)}
async function boot(){let code=null;try{code=localStorage.getItem(KA)}catch(e){}
  if(code)run(code);else if(!tok()){label(false,'Non collegato');setup();return}
  if(!tok())return;
  try{const dir=await req(url(REPO,''));const f=(Array.isArray(dir)?dir:[]).find(x=>x.name==='app.js');if(!f){if(!code)label(false,'Archivio senza app');return}
    if(code&&ls.get(KAS,'')===f.sha)return;
    const r=await fetch(url(REPO,'app.js'),{cache:'no-store',headers:{...hdr(),Accept:'application/vnd.github.raw+json'}});if(!r.ok)throw {status:r.status};
    const neu=await r.text();localStorage.setItem(KA,neu);ls.set(KAS,f.sha);if(!code)run(neu);else say('Nuova versione pronta, si attiva alla prossima apertura')}
  catch(e){if(!code){label(false,fail(e));setup()}}}
boot();
if('serviceWorker' in navigator)window.addEventListener('load',()=>navigator.serviceWorker.register('sw.js').catch(()=>{}));
})();
