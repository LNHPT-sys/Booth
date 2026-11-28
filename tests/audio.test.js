/* BOOTH recording + export checks (headless Chromium with a fake mic).
   Run: python3 -m http.server 8765 (in the repo) and then: node tests/audio.test.js */
const {chromium}=require('playwright');
const fs=require('fs'), os=require('os'), path=require('path');
const URL_='http://127.0.0.1:8765/';
const EXE=fs.existsSync('/opt/pw-browsers/chromium')?'/opt/pw-browsers/chromium':undefined;
const tmp=fs.mkdtempSync(path.join(os.tmpdir(),'booth-'));
let fails=0;
const ok=(c,m)=>{ if(!c) fails++; console.log((c?'PASS':'FAIL')+'  '+m); };

function wav(sec,nc,fn,sr=48000){
  const n=Math.floor(sr*sec), b=Buffer.alloc(44+n*2*nc);
  b.write('RIFF',0); b.writeUInt32LE(36+n*2*nc,4); b.write('WAVEfmt ',8); b.writeUInt32LE(16,16); b.writeUInt16LE(1,20);
  b.writeUInt16LE(nc,22); b.writeUInt32LE(sr,24); b.writeUInt32LE(sr*2*nc,28); b.writeUInt16LE(2*nc,32); b.writeUInt16LE(16,34);
  b.write('data',36); b.writeUInt32LE(n*2*nc,40);
  for(let i=0;i<n;i++) for(let c=0;c<nc;c++) b.writeInt16LE(Math.round(32767*Math.max(-1,Math.min(1,fn(i/sr,c)))),44+(i*nc+c)*2);
  return b;
}
const file=(name,buf)=>{ const p=path.join(tmp,name); fs.writeFileSync(p,buf); return p; };
const MIC={
  stereo: file('stereo.wav',wav(4,2,(t,c)=>0.4*Math.sin(2*Math.PI*(c?330:220)*t))),
  same:   file('same.wav',wav(4,2,t=>0.4*Math.sin(2*Math.PI*220*t))),
  left:   file('left.wav',wav(4,2,(t,c)=>c?0:0.4*Math.sin(2*Math.PI*220*t))),
};
const BEAT=wav(20,1,t=>0.99*Math.sin(2*Math.PI*110*t),44100);

function hdr(b){ /* WAV header facts */
  const fmtAt=b.indexOf('fmt '), dataAt=b.indexOf('data');
  return {tag:b.readUInt16LE(fmtAt+8),nc:b.readUInt16LE(fmtAt+10),sr:b.readUInt32LE(fmtAt+12),bits:b.readUInt16LE(fmtAt+22),data:dataAt+8};
}
function unzip(buf){ /* stored (uncompressed) zip entries */
  const out={}; let o=0;
  while(o+30<=buf.length&&buf.readUInt32LE(o)===0x04034b50){
    const size=buf.readUInt32LE(o+18), nl=buf.readUInt16LE(o+26), xl=buf.readUInt16LE(o+28);
    const name=buf.slice(o+30,o+30+nl).toString(); const s=o+30+nl+xl;
    out[name]=buf.slice(s,s+size); o=s+size;
  }
  return out;
}
async function launch(mic,init){
  const br=await chromium.launch({executablePath:EXE,args:['--no-proxy-server','--autoplay-policy=no-user-gesture-required',
    '--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream'].concat(mic?['--use-file-for-fake-audio-capture='+mic]:[])});
  const ctx=await br.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,permissions:['microphone'],acceptDownloads:true});
  if(init) await ctx.addInitScript(init);
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto(URL_); await p.waitForTimeout(800);
  await p.evaluate(()=>{ const b=document.getElementById('tgCount'); if(b.getAttribute('aria-pressed')==='true') b.click(); });
  return {br,ctx,p,errs};
}
const nTakes=p=>p.$$eval('#trackList .row.trk',e=>e.length);
async function record(p,ms){
  const n0=await nTakes(p);
  await p.click('#recBtn'); await p.waitForTimeout(ms); await p.click('#recBtn');
  for(let i=0;i<40&&await nTakes(p)===n0;i++) await p.waitForTimeout(150);
  await p.waitForTimeout(1200);           /* autosave */
}
/* the saved session, straight from IndexedDB */
const saved=p=>p.evaluate(async()=>{
  const db=await new Promise(r=>{ const q=indexedDB.open('booth_v2',1); q.onsuccess=()=>r(q.result); });
  const st=db.transaction('proj').objectStore('proj');
  const keys=await new Promise(r=>{ const q=st.getAllKeys(); q.onsuccess=()=>r(q.result); });
  const k=keys.find(k=>String(k).startsWith('p:'));
  const v=await new Promise(r=>{ const q=db.transaction('proj').objectStore('proj').get(k); q.onsuccess=()=>r(q.result); });
  const out=[];
  for(const t of v.takes) out.push({mime:t.mime,type:t.blob.type,size:t.blob.size,offset:t.offset,head:Array.from(new Uint8Array(await t.blob.slice(0,80).arrayBuffer()))});
  return out;
});
async function exportAs(p,fmt){
  await p.click('#navExport'); await p.waitForTimeout(400);
  await p.click('[data-wavfmt="'+fmt+'"]');
  const [dl]=await Promise.all([p.waitForEvent('download'),p.click('#exportBtn')]);
  const buf=fs.readFileSync(await dl.path());
  await p.evaluate(()=>{ const b=document.querySelector('#sh-export [data-close]'); b&&b.click(); }); await p.waitForTimeout(400);
  return unzip(buf);
}

(async()=>{
  /* ---- 1. lossless stereo capture, placement, reload, export formats ---- */
  {
    const {br,ctx,p,errs}=await launch(MIC.stereo);
    await p.setInputFiles('#beatFile',{name:'beat.wav',mimeType:'audio/wav',buffer:BEAT}); await p.waitForTimeout(1200);
    ok(/lossless/.test(await p.evaluate(()=>document.getElementById('ckRows').textContent)),'mic check says the recorder is lossless');
    await record(p,3000);
    let t=(await saved(p))[0];
    const h=hdr(Buffer.from(t.head));
    ok(t&&t.mime==='audio/wav'&&t.type==='audio/wav','recorded take is stored as WAV, not AAC/Opus ('+(t&&t.mime)+')');
    ok(h.tag===1&&h.bits===24,'stored take is 24-bit PCM (tag '+h.tag+', '+h.bits+'-bit)');
    ok(h.nc===2,'a stereo mic gives a stereo take ('+h.nc+' ch)');
    ok(Math.abs(t.offset)<0.05,'take is placed at the record point, give or take a few ms ('+(t.offset*1000).toFixed(1)+' ms)');
    ok(t.size>h.sr*2*3*2,'take holds about 3 s of uncompressed audio ('+(t.size/1e6).toFixed(2)+' MB)');
    /* the audio itself: right pitch on each side, and no clicks where capture blocks join */
    const full=Buffer.from(await p.evaluate(async()=>{
      const db=await new Promise(r=>{ const q=indexedDB.open('booth_v2',1); q.onsuccess=()=>r(q.result); });
      const st=db.transaction('proj').objectStore('proj');
      const keys=await new Promise(r=>{ const q=st.getAllKeys(); q.onsuccess=()=>r(q.result); });
      const v=await new Promise(r=>{ const q=db.transaction('proj').objectStore('proj').get(keys.find(k=>String(k).startsWith('p:'))); q.onsuccess=()=>r(q.result); });
      return Array.from(new Uint8Array(await v.takes[0].blob.arrayBuffer()));
    }));
    const H=hdr(full), fr=(full.length-H.data)/6, at=(i,c)=>{ const o=H.data+(i*2+c)*3; return full.readIntLE(o,3)/8388608; };
    const pitch=c=>{ let z=0,prev=at(4800,c); for(let i=4801;i<fr-4800;i++){ const v=at(i,c); if(prev<0&&v>=0) z++; prev=v; } return z/((fr-9600)/H.sr); };
    let jump=0; for(let i=4801;i<fr-4800;i++) for(const c of [0,1]){ const d=Math.abs(at(i,c)-at(i-1,c)); if(d>jump) jump=d; }
    const pL=pitch(0), pR=pitch(1);
    ok(Math.abs(pL-220)<3&&Math.abs(pR-330)<3,'left and right come through as recorded ('+pL.toFixed(0)+' Hz / '+pR.toFixed(0)+' Hz)');
    ok(jump<0.05,'no clicks or gaps between capture blocks (largest sample step '+jump.toFixed(4)+')');
    await p.reload(); await p.waitForTimeout(2500);
    ok(await nTakes(p)===1,'reload brings the take back (decodes the 24-bit WAV)');
    const z16=await exportAs(p,'16'), z24=await exportAs(p,'24'), zf=await exportAs(p,'f32');
    const mixName=Object.keys(z24).find(n=>/_mix\.wav$/.test(n));
    const m16=hdr(z16[mixName]), m24=hdr(z24[mixName]), mf=hdr(zf[mixName]);
    ok(m16.tag===1&&m16.bits===16,'16-bit export is 16-bit PCM');
    ok(m24.tag===1&&m24.bits===24,'24-bit export is 24-bit PCM');
    ok(mf.tag===3&&mf.bits===32,'32-bit float export is IEEE float');
    const stem=Object.keys(z24).find(n=>/stems\/01_/.test(n));
    ok(stem&&hdr(z24[stem]).bits===24,'stems follow the chosen format too');
    const f=zf[mixName]; let pk=0; for(let o=mf.data;o+4<=f.length;o+=4){ const v=Math.abs(f.readFloatLE(o)); if(v>pk) pk=v; }
    const s=z16[mixName]; let pk16=0; for(let o=m16.data;o+2<=s.length;o+=2){ const v=Math.abs(s.readInt16LE(o)); if(v>pk16) pk16=v; }
    ok(pk>1.0,'float export keeps peaks above full scale instead of turning the mix down (peak '+pk.toFixed(2)+')');
    ok(pk16<=32767&&pk16>30000,'16-bit export is still turned down just enough to never clip (peak '+(pk16/32767).toFixed(3)+')');
    ok(/24-bit/.test((await exportAs(p,'24'))['session.txt'].toString()),'session notes say which format was used');
    await p.reload(); await p.waitForTimeout(1500);
    await p.click('#navExport'); await p.waitForTimeout(300);
    ok(await p.$eval('[data-wavfmt="24"]',e=>e.classList.contains('on')),'the chosen format is remembered');
    ok(errs.length===0,'no page errors '+errs.join(' | '));
    await br.close();
  }
  /* ---- 2. a "stereo" mic with both sides the same is stored as mono ---- */
  {
    const {br,p,errs}=await launch(MIC.same);
    await record(p,1500);
    const h=hdr(Buffer.from((await saved(p))[0].head));
    ok(h.nc===1,'identical left/right is saved as mono ('+h.nc+' ch)');
    ok(errs.length===0,'no page errors');
    await br.close();
  }
  /* ---- 3. a mono mic on one side of a 2-input interface isn't stuck in one ear ---- */
  {
    const {br,p,errs}=await launch(MIC.left);
    await record(p,1500);
    const t=(await saved(p))[0], h=hdr(Buffer.from(t.head));
    ok(h.nc===1,'one dead side is dropped and the take is mono ('+h.nc+' ch)');
    ok(errs.length===0,'no page errors');
    await br.close();
  }
  /* ---- 4. browsers without AudioWorklet still record (MediaRecorder) ---- */
  {
    const {br,p,errs}=await launch(MIC.same,()=>{ delete window.AudioWorkletNode; });
    await record(p,1500);
    const t=(await saved(p))[0];
    ok(t&&t.mime!=='audio/wav'&&t.size>1000,'no worklet: falls back to MediaRecorder ('+(t&&t.mime)+')');
    ok(t&&t.offset===0,'fallback keeps the old placement');
    ok(errs.length===0,'no page errors');
    await br.close();
  }
  /* ---- 5. a worklet that captures nothing never loses the take ---- */
  {
    const {br,p,errs}=await launch(MIC.same,()=>{
      window.AudioWorkletNode=function(c){ const g=c.createGain(); g.port={postMessage(){},onmessage:null}; return g; };
    });
    await record(p,1500);
    const t=(await saved(p))[0];
    ok(t&&t.mime!=='audio/wav'&&t.size>1000,'silent worklet: the MediaRecorder backup is used ('+(t&&t.mime)+')');
    ok(errs.length===0,'no page errors');
    await br.close();
  }
  /* ---- 6. re-record (punch-in) on a lossless take ---- */
  {
    const {br,p,errs}=await launch(MIC.stereo);
    await p.setInputFiles('#beatFile',{name:'beat.wav',mimeType:'audio/wav',buffer:BEAT}); await p.waitForTimeout(1200);
    await record(p,4000);
    const lane=await (await p.$$('#trackList .row.trk .lane'))[0].boundingBox();
    await p.mouse.click(lane.x+lane.width*0.05,lane.y+25); await p.waitForTimeout(500);
    await p.click('.tab[data-tab="edit"]'); await p.waitForTimeout(300);
    const b=await p.$eval('#edBox',e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width};});
    await p.mouse.move(b.x+14,b.y+40); await p.mouse.down(); await p.mouse.move(b.x+14+(b.w-28)*0.5,b.y+40,{steps:4}); await p.mouse.up();
    await p.click('[data-act=edrec]'); await p.waitForTimeout(3500); await p.click('#recBtn'); await p.waitForTimeout(2000);
    const ts=await saved(p);
    ok(ts.length===1&&ts[0].mime==='audio/wav'&&hdr(Buffer.from(ts[0].head)).bits===24,'re-record replaces inside the same 24-bit take');
    ok(errs.length===0,'no page errors '+errs.join(' | '));
    await br.close();
  }
  console.log(fails?fails+' FAILED':'all passed');
  process.exit(fails?1:0);
})();
