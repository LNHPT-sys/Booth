/* BOOTH backup / restore, install and offline checks (headless Chromium).
   Run: python3 -m http.server 8765 (in the repo) and then: node tests/backup.test.js */
const {chromium}=require('playwright');
const fs=require('fs');
const EXE=fs.existsSync('/opt/pw-browsers/chromium')?'/opt/pw-browsers/chromium':undefined;
let fails=0;
const ok=(c,m)=>{ if(!c) fails++; console.log((c?'PASS':'FAIL')+'  '+m); };
function wav(sec,fn,sr=22050){const n=Math.floor(sr*sec),b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);
b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
b.write('data',36);b.writeUInt32LE(n*2,40);for(let i=0;i<n;i++)b.writeInt16LE(Math.round(32767*Math.max(-1,Math.min(1,fn(i/sr)))),44+i*2);return b;}
const beat=t=>0.5*Math.sin(6.283*70*t)*Math.exp(-(t%0.5)*10);
const vox=t=>0.45*Math.max(0,Math.sin(Math.PI*((t*2.2)%1)))*Math.sin(6.283*150*t);
function unzip(buf){ const out={}; let o=0;
  while(o+30<=buf.length&&buf.readUInt32LE(o)===0x04034b50){ const size=buf.readUInt32LE(o+18), nl=buf.readUInt16LE(o+26), xl=buf.readUInt16LE(o+28);
    const name=buf.slice(o+30,o+30+nl).toString(), s=o+30+nl+xl; out[name]=buf.slice(s,s+size); o=s+size; } return out; }
async function newPage(br,host){
  const ctx=await br.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,acceptDownloads:true});
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://'+(host||'127.0.0.1')+':8765/'); await p.waitForTimeout(900);
  return {ctx,p,errs};
}
const toastText=p=>p.$$eval('.toast',e=>e.map(x=>x.textContent).join(' | '));
async function download(p,btn){
  await p.click('#navSessions'); await p.waitForTimeout(400);
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click(btn)]);
  const buf=fs.readFileSync(await dl.path()); const name=dl.suggestedFilename();
  await p.evaluate(()=>{ const b=document.querySelector('#sh-sessions [data-close]'); b&&b.click(); }); await p.waitForTimeout(400);
  return {buf,name};
}
(async()=>{
  const br=await chromium.launch({executablePath:EXE,args:['--no-proxy-server','--autoplay-policy=no-user-gesture-required']});
  /* ---- make two sessions with settings worth keeping ---- */
  let {ctx,p,errs}=await newPage(br);
  await p.setInputFiles('#beatFile',{name:'night shift.wav',mimeType:'audio/wav',buffer:wav(20,beat)}); await p.waitForTimeout(1200);
  await p.setInputFiles('#takeFile',{name:'verse.wav',mimeType:'audio/wav',buffer:wav(6,vox)}); await p.waitForTimeout(700);
  const lane=await (await p.$$('#trackList .row.trk .lane'))[0].boundingBox();
  await p.mouse.click(lane.x+lane.width*0.05,lane.y+25); await p.waitForTimeout(500);
  const setRange=(act,v)=>p.$eval('#sh-take input[data-act='+act+']',(e,v)=>{ e.value=v; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); },v);
  await setRange('gain','0.5'); await setRange('nudge','200');
  await p.click('[data-act=barfwd]'); await p.waitForTimeout(300);
  await p.click('#sh-take [data-act=close]'); await p.waitForTimeout(400);
  await p.waitForTimeout(1000);
  const one=await download(p,'#backupOne');
  ok(/\.booth\.zip$/.test(one.name),'Back up this session saves a .booth.zip ('+one.name+')');
  const z1=unzip(one.buf), j1=JSON.parse(z1['booth.json']);
  ok(j1.app==='BOOTH'&&j1.sessions.length===1,'backup holds booth.json with one session');
  const tk=j1.sessions[0].takes[0];
  ok(tk&&tk.nudge===200&&tk.gain===0.5&&Math.abs(tk.offset-2)<0.01,'take placement and mix are in the backup (start '+(tk&&tk.offset)+' s, timing 200 ms, level 50%)');
  ok(z1[j1.sessions[0].beat.file]&&z1[tk.file]&&z1[tk.file].length>1000,'beat and take audio are inside, untouched ('+j1.sessions[0].beat.file+', '+tk.file+')');
  /* second session */
  await p.click('#navSessions'); await p.waitForTimeout(300); await p.click('#newSess'); await p.waitForTimeout(800);
  await p.setInputFiles('#beatFile',{name:'second beat.wav',mimeType:'audio/wav',buffer:wav(8,beat)}); await p.waitForTimeout(1200);
  const all=await download(p,'#backupAll');
  const jall=JSON.parse(unzip(all.buf)['booth.json']);
  ok(jall.sessions.length===2,'Back up all sessions holds both sessions');
  ok(errs.length===0,'no page errors while backing up '+errs.join(' | '));
  await ctx.close();

  /* ---- restore into a brand-new browser (like a new phone, or the home-screen app) ---- */
  ({ctx,p,errs}=await newPage(br));
  const allPath=require('path').join(require('os').tmpdir(),'booth_all.booth.zip'); fs.writeFileSync(allPath,all.buf);
  await p.click('#navSessions'); await p.waitForTimeout(300);
  await p.setInputFiles('#restoreFile',allPath); await p.waitForTimeout(3000);
  ok(/Restored 2 sessions/.test(await toastText(p)),'restoring adds both sessions ('+(await toastText(p))+')');
  const restoredNames=await p.evaluate(()=>[...document.querySelectorAll('#sessList .sess .nm')].map(x=>x.textContent));
  await p.click('#navSessions'); await p.waitForTimeout(300);
  const names=await p.$$eval('#sessList .sess .nm',e=>e.map(x=>x.textContent));
  ok(names.length===2&&names.includes('Session 1'),'the empty starter session makes way, names stay as they were ('+names.join(', ')+')');
  await p.evaluate(()=>{ const b=document.querySelector('#sh-sessions [data-close]'); b&&b.click(); }); await p.waitForTimeout(300);
  /* open the one with the take */
  await p.click('#navSessions'); await p.waitForTimeout(300);
  const rows=await p.$$('#sessList .sess');
  for(const r of rows){ const sub=await r.$eval('.sub',e=>e.textContent); if(/1 take/.test(sub)){ await (await r.$('[data-sact=open]')).click(); break; } }
  await p.waitForTimeout(2500);
  const trk=await p.$$eval('#trackList .row.trk',e=>e.length);
  ok(trk===1&&/night shift/i.test(await p.evaluate(()=>document.getElementById('beatName').textContent)),'restored session has its beat and take');
  const ln=await (await p.$$('#trackList .row.trk .lane'))[0].boundingBox();
  const clip=await p.$eval('#trackList .row.trk .clip',e=>parseFloat(e.style.left));
  ok(clip>0,'the take is still where it was, not back at 0:00');
  await p.mouse.click(ln.x+clip+20,ln.y+25); await p.waitForTimeout(500);
  const vals=await p.$$eval('#sh-take .slider .v',e=>e.map(x=>x.textContent));
  ok(/50%/.test(vals[0])&&/200/.test(vals[2]),'its level and timing came back ('+vals.join(', ')+')');
  await p.click('#sh-take [data-act=close]'); await p.waitForTimeout(300);
  /* restoring again never replaces anything */
  await p.click('#navSessions'); await p.waitForTimeout(300);
  await p.setInputFiles('#restoreFile',allPath); await p.waitForTimeout(3000);
  await p.click('#navSessions'); await p.waitForTimeout(300);
  const names2=await p.$$eval('#sessList .sess .nm',e=>e.map(x=>x.textContent));
  ok(names2.length===4&&names2.some(n=>/\(2\)$/.test(n)),'restoring twice adds copies with new names ('+names2.join(', ')+')');
  /* wrong files are refused politely */
  const bad=require('path').join(require('os').tmpdir(),'not_booth.zip'); fs.writeFileSync(bad,Buffer.from('hello, not a zip'));
  await p.setInputFiles('#restoreFile',bad); await p.waitForTimeout(800);
  ok(/isn't a BOOTH backup/.test(await toastText(p)),'a random file is refused with a clear message');
  ok(errs.length===0,'no page errors while restoring '+errs.join(' | '));
  /* ---- install pieces ---- */
  const man=await p.evaluate(async()=>{ const r=await fetch(document.querySelector('link[rel=manifest]').href); return r.json(); });
  ok(man.name==='BOOTH'&&man.display==='standalone'&&man.icons.length===3,'web app manifest is served and valid');
  const icons=await p.evaluate(async()=>Promise.all(['icon-192.png','icon-512.png','icon-maskable-512.png','apple-touch-icon.png'].map(async f=>(await fetch(f)).status)));
  ok(icons.every(s=>s===200),'app icons load ('+icons.join(',')+')');
  await p.click('#navSettings'); await p.waitForTimeout(300);
  ok(/home screen/i.test(await p.textContent('#installCard')),'Settings shows how to install BOOTH');
  ok(/Kept safe/.test(await p.textContent('#ckRows')),'mic check shows whether data is kept safe');
  await ctx.close();

  /* ---- offline: once opened, BOOTH still opens with no connection ---- */
  ({ctx,p,errs}=await newPage(br,'localhost'));
  await p.waitForFunction(()=>navigator.serviceWorker&&navigator.serviceWorker.controller,null,{timeout:10000}).catch(()=>{});
  await p.reload(); await p.waitForTimeout(1500);
  await ctx.setOffline(true);
  let offOk=false; try{ await p.reload({timeout:8000}); offOk=await p.isVisible('#hero')||await p.isVisible('#tl'); }catch(e){}
  ok(offOk,'with the connection off, BOOTH still opens');
  await ctx.setOffline(false);
  ok(errs.length===0,'no page errors offline '+errs.join(' | '));
  await br.close();
  console.log(fails?fails+' FAILED':'all passed');
  process.exit(fails?1:0);
})();
