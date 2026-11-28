/* BOOTH main-flow regression checks (headless Chromium, phone-sized, fake mic).
   Run: python3 -m http.server 8765 (in the repo) and then: node tests/app.test.js */
const {chromium}=require('playwright');
const fs=require('fs');
const EXE=fs.existsSync('/opt/pw-browsers/chromium')?'/opt/pw-browsers/chromium':undefined;
let fails=0;
const ok=(c,m)=>{ if(!c) fails++; console.log((c?'PASS':'FAIL')+'  '+m); };
function wav(sec,fn,sr=22050){const n=Math.floor(sr*sec),b=Buffer.alloc(44+n*2);b.write('RIFF',0);b.writeUInt32LE(36+n*2,4);b.write('WAVEfmt ',8);
b.writeUInt32LE(16,16);b.writeUInt16LE(1,20);b.writeUInt16LE(1,22);b.writeUInt32LE(sr,24);b.writeUInt32LE(sr*2,28);b.writeUInt16LE(2,32);b.writeUInt16LE(16,34);
b.write('data',36);b.writeUInt32LE(n*2,40);for(let i=0;i<n;i++)b.writeInt16LE(Math.round(32767*Math.max(-1,Math.min(1,fn(i/sr)))),44+i*2);return b;}
const beat=t=>0.5*Math.sin(6.283*70*t)*Math.exp(-(t%0.5)*10);   /* 120 BPM thump */
const vox=t=>0.45*Math.max(0,Math.sin(Math.PI*((t*2.2)%1)))*Math.sin(6.283*150*t);
const sec=s=>{ const m=s.match(/(\d+):(\d+)\.(\d)/); return +m[1]*60+(+m[2])+(+m[3])/10; };
(async()=>{
  const br=await chromium.launch({executablePath:EXE,args:['--no-proxy-server','--autoplay-policy=no-user-gesture-required','--use-fake-device-for-media-stream','--use-fake-ui-for-media-stream']});
  const ctx=await br.newContext({viewport:{width:390,height:844},hasTouch:true,isMobile:true,deviceScaleFactor:2,permissions:['microphone']});
  const p=await ctx.newPage(); const errs=[]; p.on('pageerror',e=>errs.push(e.message));
  await p.goto('http://127.0.0.1:8765/'); await p.waitForTimeout(900);
  ok(await p.isVisible('#hero'),'empty session shows the Load a beat screen');
  await p.setInputFiles('#beatFile',{name:'night shift.wav',mimeType:'audio/wav',buffer:wav(40,beat)}); await p.waitForTimeout(1500);
  ok(await p.textContent('#tcEnd')==='00:40.0','beat loads; song is 40 s');
  await p.setInputFiles('#takeFile',{name:'verse.wav',mimeType:'audio/wav',buffer:wav(10,vox)}); await p.waitForTimeout(800);
  const trk=()=>p.$$eval('#trackList .row.trk',e=>e.length);
  ok(await trk()===1,'importing a take adds a lane');
  /* play */
  await p.click('#playBtn'); await p.waitForTimeout(1500);
  const t1=sec(await p.textContent('#tcNow'));
  ok(t1>0.8,'play moves the playhead ('+t1+' s)');
  await p.click('#playBtn'); await p.click('#stopBtn'); await p.waitForTimeout(200);
  ok(await p.textContent('#tcNow')==='00:00.0','stop returns to the top');
  /* tap a take: editor with Mix / Sound / Edit */
  const lane=async()=>(await (await p.$$('#trackList .row.trk .lane'))[0].boundingBox());
  let L=await lane(); await p.mouse.click(L.x+L.width*0.1,L.y+25); await p.waitForTimeout(500);
  ok(await p.$eval('#sh-take',e=>e.classList.contains('open')),'tapping a take opens its editor');
  ok((await p.$$eval('#sh-take .tab',e=>e.map(x=>x.textContent))).join()==='Mix,Sound,Edit','editor has Mix, Sound and Edit');
  /* volume slider, then undo / redo */
  await p.$eval('#sh-take input[data-act=gain]',e=>{ e.value='0.5'; e.dispatchEvent(new Event('input',{bubbles:true})); e.dispatchEvent(new Event('change',{bubbles:true})); });
  ok(/50%/.test(await p.textContent('#sh-take .slider .v')),'volume slider changes the level');
  await p.click('#undoBtn'); await p.waitForTimeout(300);
  ok(/100%/.test(await p.textContent('#sh-take .slider .v')),'undo puts the level back');
  await p.click('#redoBtn'); await p.waitForTimeout(300);
  ok(/50%/.test(await p.textContent('#sh-take .slider .v')),'redo re-applies it');
  /* Sound tab renders a tone */
  await p.click('.tab[data-tab="sound"]'); await p.click('[data-act=fxpre][data-preset=radio]');
  let st=''; for(let i=0;i<40&&!/ready/.test(st);i++){ await p.waitForTimeout(250); st=await p.textContent('[data-fxst]'); }
  ok(/ready/.test(st),'a Tone renders ('+st+')');
  /* Edit: trim then undo */
  await p.click('.tab[data-tab="edit"]'); await p.waitForTimeout(300);
  const b=await p.$eval('#edBox',e=>{const r=e.getBoundingClientRect();return {x:r.x,y:r.y,w:r.width};}), X=f=>b.x+14+f*(b.w-28);
  await p.mouse.move(X(1),b.y+40); await p.mouse.down(); await p.mouse.move(X(0.5),b.y+40,{steps:4}); await p.mouse.up();
  await p.click('[data-act=edtrim]'); await p.waitForTimeout(500);
  ok(/of 5\.0 s/.test(await p.textContent('#edInfo')),'Keep only this trims the take to 5 s');
  await p.click('#undoBtn'); await p.waitForTimeout(400);
  ok(/of 10\.0 s/.test(await p.textContent('#edInfo')),'undo restores the full take');
  await p.click('#sh-take [data-act=close]'); await p.waitForTimeout(400);
  /* hold then drag moves the take (touch) */
  const cdp=await ctx.newCDPSession(p), tp=(type,pts)=>cdp.send('Input.dispatchTouchEvent',{type,touchPoints:pts});
  L=await lane(); const cy=L.y+25, cx=L.x+L.width*0.05;
  await tp('touchStart',[{x:cx,y:cy,id:1}]); await p.waitForTimeout(500);
  for(let i=1;i<=8;i++){ await tp('touchMove',[{x:cx+i*10,y:cy,id:1}]); await p.waitForTimeout(20); }
  await tp('touchEnd',[]); await p.waitForTimeout(500);
  const moved=await p.$eval('#trackList .row.trk .clip',e=>parseFloat(e.style.left));
  ok(moved>40,'hold then drag moves the take ('+moved.toFixed(0)+' px)');
  ok(!await p.$eval('#sh-take',e=>e.classList.contains('open')),'moving does not open the editor');
  await p.click('#undoBtn'); await p.waitForTimeout(300);
  ok(await p.$eval('#trackList .row.trk .clip',e=>parseFloat(e.style.left))<2,'undo puts it back');
  /* zoom */
  await p.click('#zoomIn'); await p.waitForTimeout(200);
  ok(!await p.$eval('#mini',e=>e.hidden),'zooming in shows the overview strip');
  await p.click('#zoomOut'); await p.waitForTimeout(200);
  ok(await p.$eval('#mini',e=>e.hidden),'zooming back out hides it');
  /* loop */
  await p.click('#loopBtn'); await p.waitForTimeout(200);
  ok(await p.$eval('#loopBtn',e=>e.getAttribute('aria-pressed'))==='true','Loop turns on');
  await p.click('#playBtn');
  let last=-1, wraps=0; for(let i=0;i<90;i++){ await p.waitForTimeout(100); const v=sec(await p.textContent('#tcNow')); if(last>=0&&v<last-0.5) wraps++; last=v; }
  ok(wraps>=1,'playback wraps at the end of the loop ('+wraps+' wraps in 9 s)');
  await p.click('#stopBtn'); await p.click('#loopBtn');
  /* record with count-in, from the fake mic */
  await p.click('#recBtn'); await p.waitForTimeout(2600);
  ok(await p.isVisible('#recMeter'),'mic meter shows while recording');
  await p.waitForTimeout(2000); await p.click('#recBtn');
  for(let i=0;i<30&&await trk()<2;i++) await p.waitForTimeout(150);
  ok(await trk()===2,'recording adds a take');
  /* sessions */
  await p.waitForTimeout(1000);
  await p.click('#navSessions'); await p.waitForTimeout(400);
  await p.click('#newSess'); await p.waitForTimeout(800);
  ok(await p.isVisible('#hero'),'New session starts empty');
  await p.click('#navSessions'); await p.waitForTimeout(400);
  const rows=await p.$$('#sessList .sess'); ok(rows.length===2,'both sessions are listed');
  await p.click('#sessList .sess:nth-child(2) [data-sact=open]'); await p.waitForTimeout(2500);
  ok(await trk()===2,'switching back brings its beat and takes');
  await p.reload(); await p.waitForTimeout(2500);
  ok(await trk()===2,'reload restores the session');
  ok(errs.length===0,'no page errors '+errs.join(' | '));
  await br.close();
  console.log(fails?fails+' FAILED':'all passed');
  process.exit(fails?1:0);
})();
