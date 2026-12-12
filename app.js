'use strict';
const $=id=>document.getElementById(id), status=t=>$('status').textContent=t;
let m, ready=false, held=new Map(), saveQueue=Promise.resolve(), saveEnabled=false;
let displayOff=false, acBusy=false;
// V8.6: one shared save path; no overlapping automatic captures.
let autosaveTimer=0, dirty=false, generation=0, savingAuto=false;
function scheduleAuto(){if(!ready||!saveEnabled)return;dirty=true;++generation;clearTimeout(autosaveTimer);autosaveTimer=setTimeout(flushAuto,1800)}
async function flushAuto(){if(!ready||!saveEnabled||held.size||!dirty||savingAuto)return;await commitSave(false)}
async function commitSave(manual){if(acBusy)return;if(!ready||(!manual&&!saveEnabled))return;if(savingAuto){if(manual){await saveQueue.catch(()=>{});return commitSave(true)}return}if(held.size&&!manual)return;clearTimeout(autosaveTimer);const g=generation;savingAuto=true;try{await save(true);if(g===generation)dirty=false;status('V10.0 FINAL – '+(manual?'Manuell':'Automatisch')+' gespeichert und gelesen ('+lastSavedLength+' Bytes)')}catch(e){dirty=true;status('V8.6 Speicherfehler: '+e.message)}finally{savingAuto=false;if(dirty&&!document.hidden){clearTimeout(autosaveTimer);autosaveTimer=setTimeout(flushAuto,1800)}}}
let lastSavedLength=0;

function setDisplayOff(off){displayOff=off;$('lcd').style.visibility=off?'hidden':'visible';$('flags').style.visibility=off?'hidden':'visible';}
function shiftActive(){const p=call('status_alpha_ptr'),n=call('status_alpha_len');return !!(p&&n&&m.HEAPU8[p]>127);}
const labels=['SHIFT','ALPHA','MODE','FUNC','ON','LEFT','UP','DOWN','RIGHT','EXIT','FILE','FMLA','CALC','SOLVE','RCL','frac','sqrt','x^2','x^(','log','ln','sin','cos','tan','dms','i','S<>D','(',')',',','7','8','9','DEL','AC','4','5','6','*','/','1','2','3','+','-','0','.','*10^x','(-)','EXE','M+'];
const pretty={LEFT:'←',RIGHT:'→',UP:'↑',DOWN:'↓',frac:'a/b',sqrt:'√', 'x^2':'x²','x^(':'xʸ','*':'×','/':'÷','*10^x':'×10ˣ'};
const call=(name,...args)=>m['_casioemu_core_'+name](...args);
function release(id){if(held.has(id)){call('button_event',held.get(id),0);held.delete(id);scheduleAuto()}}
function releaseAll(){for(const id of held.keys())release(id)}
function db(){return new Promise((ok,no)=>{const r=indexedDB.open('fx5800p-local',1);r.onupgradeneeded=()=>r.result.createObjectStore('state');r.onsuccess=()=>ok(r.result);r.onerror=()=>no(r.error)})}
async function stored(value,key='ram'){const d=await db();return new Promise((ok,no)=>{const t=d.transaction('state',value?'readwrite':'readonly'),s=t.objectStore('state'),r=value?s.put(value,key):s.get(key);t.oncomplete=()=>{d.close();ok(r.result)};t.onerror=()=>{d.close();no(t.error)}})}
function bytes(data,fn){const p=m._malloc(data.length);if(!p)throw Error('Speicher voll');try{m.HEAPU8.set(data,p);return fn(p,data.length)}finally{m._free(p)}}
function captureLegacy(){const n=call('persistent_ram_size'),p=m._malloc(n);if(!n||!p)throw Error('Kein Speicher');try{if(call('save_persistent_ram',p,n)!==0)throw Error('Speichern fehlgeschlagen');return m.HEAPU8.slice(p,p+n)}finally{m._free(p)}}
function restoreLegacy(data){if(bytes(data,(p,n)=>call('load_persistent_ram',p,n))!==0)throw Error('Ungültiger Speicherstand')}
const snapshotMagic=new TextEncoder().encode('FX58SNAP2');
function capture(){releaseAll();call('stop');try{const rc=call('save_snapshot');if(rc!==0)throw Error('Snapshot fehlgeschlagen: '+rc);const p=call('snapshot_ptr'),n=call('snapshot_len');if(!p||!n)throw Error('Snapshot leer');const out=new Uint8Array(snapshotMagic.length+n);out.set(snapshotMagic);out.set(m.HEAPU8.subarray(p,p+n),snapshotMagic.length);return out}finally{call('start')}}
function restore(data){if(snapshotMagic.every((v,i)=>data[i]===v)){const rc=bytes(data.subarray(snapshotMagic.length),(p,n)=>call('load_snapshot',p,n));if(rc!==0)throw Error('Snapshot laden: '+rc)}else{restoreLegacy(data)}}
async function save(force=false){if(!ready||(!saveEnabled&&!force))return;const data=capture();const job=saveQueue.catch(()=>{}).then(async()=>{const previous=await stored(undefined,'snapshot-v2');if(previous)await stored(previous,'snapshot-previous-v6');await stored(data,'snapshot-v2');const check=await stored(undefined,'snapshot-v2');if(!check||check.length!==data.length||!data.every((v,i)=>v===check[i]))throw Error('Speicherprüfung fehlgeschlagen');saveEnabled=true;lastSavedLength=data.length});saveQueue=job;return job}
const flagNames=['S','A','M','STO','RCL','SD','REG','FMLA','PRGM','ENG','D','R','G','FIX','SCI','MATH','↓','↑','DISP'];
for(const f of flagNames){const e=document.createElement('span');e.textContent=f;e.style.opacity='0';$('flags').append(e)}
function draw(){if(!ready)return; if(call('update_frame')===0){const w=call('frame_width'),h=call('frame_height'),p=call('frame_ptr'),c=$('lcd');if(w&&h&&p){const visibleWidth=Math.min(w,96);if(c.width!==visibleWidth)c.width=visibleWidth;if(c.height!==h)c.height=h;c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(m.HEAPU8.slice(p,p+w*h*4)),w,h),0,0,0,0,visibleWidth,h)}const a=call('status_alpha_ptr'),n=call('status_alpha_len');for(let i=0;i<flagNames.length;i++)$('flags').children[i].style.opacity=a&&i<n?m.HEAPU8[a+i]/255:0}requestAnimationFrame(draw)}
async function get(path){const r=await fetch(path);if(!r.ok)throw Error(path+' fehlt');return new Uint8Array(await r.arrayBuffer())}
async function init(){const map={ON:255};for(const line of new TextDecoder().decode(await get('fx5800p.txt')).split(/\r?\n/)){const a=line.match(/^#?([0-9]{3}):(.+)$/);if(a)map[a[2]]=parseInt(a[1],16)}map.AC=0x70;for(const key of labels){const b=document.createElement('button');b.textContent=pretty[key]||key;b.dataset.key=key;b.disabled=true;$('keys').append(b);b.onpointerdown=e=>{if(!ready||acBusy)return;e.preventDefault();if(displayOff){if(key!=='AC'&&key!=='ON')return;setDisplayOff(false)}else if(key==='AC'&&shiftActive()){releaseAll();setDisplayOff(true);scheduleAuto();return}if(key==='AC'){pressAC();return}if(key==='ON'){protectedAC();return}b.setPointerCapture(e.pointerId);held.set(e.pointerId,map[key]);call('button_event',map[key],1)};b.onpointerup=b.onpointercancel=b.onlostpointercapture=e=>release(e.pointerId)}
if(!crossOriginIsolated)throw Error('HTTPS mit COOP/COEP erforderlich (siehe Anleitung).');await new Promise((ok,no)=>{const s=document.createElement('script');s.src='CasioEmuCore.js';s.onload=ok;s.onerror=()=>no(Error('WebAssembly-Kern fehlt: zuerst build.sh ausführen.'));document.head.append(s)});m=await CasioEmuCoreModule();const [rom,flash]=await Promise.all([stored(undefined,'rom'),stored(undefined,'flash')]);if(!rom||!flash)throw Error('Bitte ROM und Flash unten auswählen und importieren.');if(rom.length!==131072||flash.length!==524288)throw Error('Falsche ROM-/Flash-Größe');m.ccall('casioemu_core_set_model_id','number',['string'],['fx5800p']);const rc=bytes(rom,(p,n)=>bytes(flash,(q,l)=>call('init_real_rom_with_flash',p,n,q,l,0,6,0)));if(rc!==0)throw Error('ROM-Initialisierung: '+rc);if(call('start')!==0)throw Error('Start fehlgeschlagen');let warning=''; await new Promise(resolve=>setTimeout(resolve,1500));try{const old=await stored(undefined,'snapshot-v2')||await stored();if(old){releaseAll();call('stop');try{restore(old)}finally{call('start')}warning=' – Snapshot V6 wiederhergestellt';saveEnabled=true}else{warning=' – kein lokaler Snapshot vorhanden';saveEnabled=true}}catch(e){saveEnabled=false;warning=' – Wiederherstellung fehlgeschlagen: '+e.message+'; Backup laden'}ready=true;document.querySelectorAll('button').forEach(b=>b.disabled=false);status('V10.0 FINAL – ROM gestartet'+warning);draw();document.querySelector('details.settings').addEventListener('toggle',()=>{if(document.querySelector('details.settings').open&&dirty){clearTimeout(autosaveTimer);autosaveTimer=setTimeout(flushAuto,1800)}})}
$('save').onclick=()=>commitSave(true);$('backup').onclick=()=>{try{const u=URL.createObjectURL(new Blob([capture()]));const a=document.createElement('a');a.href=u;a.download='fx5800p-backup.bin';a.click();setTimeout(()=>URL.revokeObjectURL(u),3000)}catch(e){status(e.message)}};$('restore').onclick=()=>$('file').click();$('file').onchange=async()=>{try{const data=new Uint8Array(await $('file').files[0].arrayBuffer());saveEnabled=false;releaseAll();clearTimeout(autosaveTimer);generation++;dirty=false;await saveQueue.catch(()=>{});call('stop');try{restore(data)}finally{call('start')}await stored(data,'snapshot-v2');saveEnabled=true;status('Backup V6 geladen und gespeichert')}catch(e){status(e.message)}};$('reset').onclick=()=>{if(confirm('Prozessor neu starten?')){releaseAll();call('reset')}};document.addEventListener('visibilitychange',()=>{if(document.hidden&&ready){releaseAll();flushAuto()}});window.addEventListener('pagehide',()=>{if(ready){releaseAll();flushAuto()}});
$('import').onclick=async()=>{try{const r=$('rom').files[0],f=$('flash').files[0];if(!r||!f||r.size!==131072||f.size!==524288)throw Error('ROM 128 KiB und Flash 512 KiB auswählen');if((await stored(undefined,'snapshot-v2')||await stored())&&!confirm('Vorhandenen Speicherstand behalten? Abbrechen verhindert den Import.'))return;await stored(new Uint8Array(await r.arrayBuffer()),'rom');await stored(new Uint8Array(await f.arrayBuffer()),'flash');location.reload()}catch(e){status(e.message)}};
(async()=>{if(!('serviceWorker'in navigator))throw Error('HTTPS und Service Worker erforderlich');const reg=await navigator.serviceWorker.register('sw.js',{updateViaCache:'none'});if(navigator.onLine)reg.update().catch(()=>{});await navigator.serviceWorker.ready;if(!crossOriginIsolated){if(!sessionStorage.getItem('isolation-reload')){sessionStorage.setItem('isolation-reload','1');location.reload();return}throw Error('Browser-Isolation fehlt. Seite erneut öffnen.')}sessionStorage.removeItem('isolation-reload');$('offline').textContent='Offline-Dateien bereit';await init()})().catch(e=>status(e.message));

// V10.0 FINAL experimental: preserve persistent memory across the power reset,
// before the CPU resumes. Keep a separate recovery snapshot.
async function protectedAC(){
 if(acBusy||!ready)return;acBusy=true;clearTimeout(autosaveTimer);
 const enabled=saveEnabled;saveEnabled=false;let backup=null;
 try{
  releaseAll();await saveQueue.catch(()=>{});
  backup=capture();await stored(backup,'ac-recovery-v90');
  call('stop');try{
   const persistent=captureLegacy();
   call('button_event',255,1);call('button_event',255,0);
   restoreLegacy(persistent);
  }finally{call('start')}
  status('V10.0 FINAL – ON');
 }catch(e){if(backup){call('stop');try{restore(backup)}finally{call('start')}}status('ON: '+e.message)}
 finally{acBusy=false;saveEnabled=enabled;scheduleAuto()}
}
async function pressAC(){
 if(acBusy||!ready)return;acBusy=true;clearTimeout(autosaveTimer);
 const enabled=saveEnabled;saveEnabled=false;
 try{releaseAll();await saveQueue.catch(()=>{});
  call('button_event',0x70,1);
  try{await new Promise(r=>setTimeout(r,350))}finally{call('button_event',0x70,0)}
  await new Promise(r=>setTimeout(r,300));
 }catch(e){status('AC: '+e.message)}finally{acBusy=false;saveEnabled=enabled;scheduleAuto()}
}
