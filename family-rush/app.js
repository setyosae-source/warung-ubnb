'use strict';
const API='https://skltbmcrqutevmtcxqxj.supabase.co/rest/v1/rpc/';
const KEY='sb_publishable_-_oDmSzXdOTzEBcthp8v9w_p3zA1VXX';
const BUILD='20261231-v5';
const LIVE='74018c1b-8bde-45f0-8ac9-23386a1bc30d';
const role=document.body.dataset.role,params=new URLSearchParams(location.search),$=id=>document.getElementById(id);
let event=params.get('event')||LIVE,token=role==='board'?(params.get('key')||''):sessionStorage.getItem(role==='admin'?'fr-admin':'fr-'+event)||'',state=null,offset=0,busy=false,polling=false,lastRender='',events=[],pending=null,resumeMode=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const serverNow=()=>Date.now()+offset;
const labels=['A','B','C','D'];
function notice(s){$('notice').textContent=s;$('notice').hidden=!s;}
async function rpc(name,args){const start=Date.now();const r=await fetch(API+name,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});const v=await r.json();if(!r.ok||v.ok===false)throw Error(v.error||v.message||'Permintaan belum berhasil');if(v.server_now)offset=new Date(v.server_now).getTime()-(start+Date.now())/2;return v;}
async function call(action,data={}){return rpc('family_rush',{p_action:action,p_event:event,p_token:token,p_data:data});}
async function task(fn){if(busy)return;busy=true;notice('');try{await fn();}catch(e){notice(e.message);}finally{busy=false;syncAnswerControls();}}
const phaseLabel={registration:'Pendaftaran',teams:'Pembagian tim',voting:'Tim siap!',ready:'Tim siap!',question:'Game berlangsung',reveal:'Hasil soal',finished:'Juara FAMILY RUSH'};
function timer(until){return '<strong class="timer" data-until="'+esc(until)+'">--:--</strong>';}
function answerAvailability(s){
 if(role!=='player')return {enabled:false,message:'Tampilan pemantauan. Jawaban dikirim dari halaman peserta.'};
 if(!s?.me)return {enabled:false,message:'Masuk sebagai peserta untuk menjawab.'};
 if(s.my_answer!==null&&s.my_answer!==undefined)return {enabled:false,message:'Jawaban Anda '+labels[s.my_answer]+' sudah dikunci · '+seconds(s.my_time_ms)};
 if(s.phase!=='question')return {enabled:false,message:s.phase==='reveal'?'Waktu habis. Tunggu soal berikutnya.':'Tunggu panitia memulai soal.'};
 if(serverNow()>=Date.parse(s.deadline))return {enabled:false,message:'Waktu menjawab habis. Menunggu hasil…'};
 if(serverNow()<Date.parse(s.question_at)+(Number(s.question?.memory)||0)*1000)return {enabled:false,message:'Amati gambar terlebih dahulu. Jawaban dibuka setelah gambar disembunyikan.'};
 if(!s.question?.options?.length)return {enabled:false,message:'Memuat pilihan jawaban…'};
 return {enabled:true,message:'Silakan jawab sekarang. Semua anggota boleh menjawab; jawaban pertama dikunci.'};
}
function syncAnswerControls(){const availability=answerAvailability(state);document.querySelectorAll('[data-choice]').forEach(b=>b.disabled=!availability.enabled||busy);const clock=$('personal-response-time');if(clock){const start=Date.parse(state.question_at)+(Number(state.question?.memory)||0)*1000;clock.textContent='Waktu Anda: '+seconds(state.my_time_ms??Math.max(0,Math.min(10000,serverNow()-start)));}const hint=$('answer-status');if(hint)hint.textContent=availability.message;}
function tick(){syncAnswerControls();if(state&&role==='admin'){const form=$('app').querySelector('[data-act="form_teams"]');if(form)form.disabled=serverNow()<Date.parse(state.closes_at);}document.querySelectorAll('[data-until]').forEach(el=>{const n=Math.max(0,Math.ceil((new Date(el.dataset.until).getTime()-serverNow())/1000));el.textContent=Math.floor(n/60).toString().padStart(2,'0')+':'+(n%60).toString().padStart(2,'0');});if(state&&state.phase==='question'&&state.question?.memory&&state.question.visual&&serverNow()>=new Date(state.question_at).getTime()+state.question.memory*1000){const v=$('memory-visual');if(v)v.replaceChildren();document.querySelectorAll('.choice').forEach(b=>b.disabled=true);if($('memory-hint'))$('memory-hint').textContent='Gambar disembunyikan. Memuat pertanyaan…';}if(state?.phase==='registration'){const b=$('joinbtn');if(b)b.disabled=!resumeMode&&(serverNow()<Date.parse(state.opens_at)||serverNow()>=Date.parse(state.closes_at));}}
function boardLink(s){return new URL('layar.html?event='+encodeURIComponent(s.id)+'&key='+encodeURIComponent(s.board_key),location.href).href;}
function playerLink(){return new URL('./?event='+encodeURIComponent(event)+'&v='+BUILD,location.href).href;}
function teamFor(s){return (s.teams||[]).find(t=>t.id===s.me?.team_id);}
function visual(v){if(!v)return '';return '<div class="visual">'+v.items.map(x=>v.kind==='shapes'?'<span class="circle '+esc(x)+'"></span>':'<span class="symbol">'+esc(x)+'</span>').join('')+'</div>';}
function loginForm(){
 const admin=role==='admin',opened=state&&serverNow()>=Date.parse(state.opens_at),closed=state&&(serverNow()>=Date.parse(state.closes_at)||state.phase!=='registration');
 const hero=admin?'<section class="hero panel"><div class="eyebrow">Kontrol panitia</div><h1>Masuk dengan UBAID.</h1><p>Akses khusus <b>Setyo Nugroho</b>. Gunakan kode absen atau cari nama Bapak. Kunci login mengikuti PIN UBAID yang sudah aktif.</p></section>':'<section class="hero panel"><div class="eyebrow">3 hadiah · 3 tim terbaik</div><h1>Kompak keluarga.<br>Rebut puncaknya!</h1><p>Satu anggota, satu HP. Tim keluarga dibentuk otomatis setelah pendaftaran ditutup.</p><div class="row between"><div><small>'+(closed?'Pendaftaran sudah ditutup':opened?'Pendaftaran ditutup pukul '+new Date(state.closes_at).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'})+' WIB':'Pendaftaran dibuka pukul '+new Date(state.opens_at).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'})+' WIB')+'</small><br>'+timer(opened?state.closes_at:state.opens_at)+'</div><span class="pill">'+(state?.registered||0)+' peserta</span></div></section>';
 return hero+'<section class="panel"><h2>'+(admin?'Identitas panitia':'Masuk sebagai peserta')+'</h2><form id="login"><label for="identity-query">Kode absen atau nama</label><input id="identity-query" type="text" autocomplete="off" maxlength="100" placeholder="Ketik 4 digit kode absen, atau cari nama" required><p class="muted">Lupa kode? Ketik minimal dua huruf nama, lalu pilih identitas yang sesuai.</p><div id="identity-results" class="stack" aria-live="polite"></div><div class="actions"><button id="joinbtn" class="primary" '+(!admin&&(!opened||closed)?'disabled':'')+'>Cari / Masuk</button></div></form>'+(!admin?'<p class="muted">Sudah terdaftar tetapi HP terputus? <button id="resume" type="button">Masuk kembali</button></p><small>Identitas dan keluarga mengikuti data UBAID. Satu orang tetap dihitung satu peserta meskipun masuk dari beberapa HP.</small>':'')+'</section>';
}
let lookupSequence=0,lookupTimer=null;
function canJoin(){return role==='admin'||resumeMode||state&&state.phase==='registration'&&serverNow()>=Date.parse(state.opens_at)&&serverNow()<Date.parse(state.closes_at);}
async function acceptIdentity(person){
 if(role==='admin'){
  const access=window.UBNBModuleAccess;if(!access)throw Error('Modul UBAID belum termuat. Muat ulang halaman.');
  access.configure('https://skltbmcrqutevmtcxqxj.supabase.co',KEY);
  await access.select(person.did);
  const verified=await access.gate('database',{initial:true,requirePin:true,purpose:'Panitia FAMILY RUSH'});
  if(!verified)return;
  const r=await rpc('family_rush_identity',{p_action:'owner_login',p_query:'',p_data:{entry:verified.entry_token}});
  token=r.token;sessionStorage.setItem('fr-admin',token);await loadEvents();
 }else{
  if(!canJoin())throw Error('Pendaftaran belum dibuka atau sudah ditutup.');
  const r=await call('join',{did:person.did});token=r.token;sessionStorage.setItem('fr-'+event,token);
 }
 lastRender='';state=await call('state');render(state);
}
async function lookupIdentity(enter=false){
 const input=$('identity-query');if(!input)return;
 const query=input.value.trim(),generation=++lookupSequence,target=$('identity-results');
 if(query.length<2){target.replaceChildren();return;}
 target.textContent='Mencari identitas UBAID…';
 try{
  const r=await rpc('family_rush_identity',{p_action:role==='admin'?'lookup_owner':'lookup',p_query:query,p_data:{}});
  if(generation!==lookupSequence||!$('identity-query')||$('identity-query').value.trim()!==query)return;
  const people=r.people||[];
  if(!people.length){target.textContent=role==='admin'?'Identitas tidak cocok. Panel panitia hanya untuk Setyo Nugroho.':'Tidak ditemukan. Periksa kode atau coba potongan nama lain.';return;}
  if(enter&&people.length===1&&canJoin()){await acceptIdentity(people[0]);return;}
  target.innerHTML=people.map((p,i)=>'<button type="button" class="choice" data-identity="'+i+'"><span><b style="display:block;background:transparent;padding:0">'+esc(p.nama)+'</b><small>'+esc(p.kelompok)+' · Keluarga '+esc(p.keluarga)+'</small></span></button>').join('');
  target.querySelectorAll('[data-identity]').forEach(b=>b.onclick=()=>task(()=>acceptIdentity(people[Number(b.dataset.identity)])));
 }catch(e){if(generation===lookupSequence)target.textContent=e.message;}
}
function bindLogin(){
 if(!$('login'))return;
 $('login').onsubmit=e=>{e.preventDefault();clearTimeout(lookupTimer);task(()=>lookupIdentity(true));};
 $('identity-query').oninput=()=>{clearTimeout(lookupTimer);++lookupSequence;lookupTimer=setTimeout(()=>lookupIdentity(false),300);};
 if($('resume'))$('resume').onclick=()=>{resumeMode=true;$('joinbtn').disabled=false;$('joinbtn').textContent='Cari / Masuk kembali';$('resume').disabled=true;notice('Masuk kembali hanya untuk peserta yang sudah terdaftar sebelum pendaftaran ditutup.');};
}
function showLogin(){if(!$('login')){$('app').innerHTML=loginForm();bindLogin();}lastRender='login';}
async function loadEvents(){const r=await call('admin_events');events=r.events;}
const percent=x=>(Number(x)||0).toLocaleString('id-ID',{maximumFractionDigits:4})+'%';
const seconds=x=>((Number(x)||0)/1000).toLocaleString('id-ID',{minimumFractionDigits:3,maximumFractionDigits:3})+' dtk';
function registrationStage(s){return s.phase!=='registration'?'':serverNow()<Date.parse(s.opens_at)?'before':serverNow()<Date.parse(s.closes_at)?'open':'closed';}
function scoreTable(s){return '<table class="scores"><thead><tr><th>#</th><th>Tim</th><th>Nilai rata-rata</th><th>Waktu rata-rata</th></tr></thead><tbody>'+(s.leaderboard||[]).slice(0,role==='board'?10:100).map(t=>'<tr class="'+(t.id===s.me?.team_id?'me':'')+'"><td>'+t.rank+'</td><td>'+esc(t.label)+'<br><small>'+t.members+' peserta</small></td><td><span class="score">'+(t.completed?percent(t.accuracy):'—')+'</span></td><td>'+(t.completed?seconds(t.avg_time_ms):'—')+'</td></tr>').join('')+'</tbody></table><p class="muted scoring-note">Urutan: nilai rata-rata tertinggi, lalu respons rata-rata tercepat. Kuis: benar 100%, salah 0%. Game: poin ÷ target, minimum 0%. Tiap tantangan berbobot sama; anggota yang tidak bermain bernilai 0%.</p>';}
function teams(s){return '<div class="teamgrid">'+(s.teams||[]).map(t=>'<article class="team"><h3>'+esc(t.label)+'</h3><span class="pill">'+t.members.length+' peserta</span><ul class="list">'+t.members.map(m=>'<li>'+esc(m.name)+'<br><small>'+esc(m.family)+'</small></li>').join('')+'</ul></article>').join('')+'</div>';}
function qrMarkup(){return '<div class="qr-box" data-qr-url="'+esc(playerLink())+'" aria-label="QR pendaftaran peserta"></div><p class="linktext">'+esc(playerLink())+'</p>';}
function paintQR(){document.querySelectorAll('[data-qr-url]').forEach(el=>{if(!el.childNodes.length&&window.QRCode)new window.QRCode(el,{text:el.dataset.qrUrl,width:250,height:250,colorDark:'#091322',colorLight:'#ffffff',correctLevel:window.QRCode.CorrectLevel.M});});}
function participantProgress(s){return '<div class="progress-summary"><span class="score">'+(s.answered||0)+' / '+s.registered+'</span><span> peserta sudah berpartisipasi</span></div><div class="response-teams">'+(s.progress||[]).map(t=>'<div class="team-response"><div class="row between"><b>'+esc(t.label)+'</b><span>'+t.answered+'/'+t.members+'</span></div><progress max="'+t.members+'" value="'+t.answered+'"></progress></div>').join('')+'</div>';}
function podium(s){const top=(s.leaderboard||[]).slice(0,3);const order=[1,0,2];return '<section class="podium-scene" aria-label="Podium juara"><div class="confetti" aria-hidden="true">'+Array.from({length:26},(_,i)=>'<i style="--x:'+(i*37%100)+'%;--delay:'+(i%8*.17)+'s;--drift:'+((i%2?1:-1)*(20+i*3))+'px;--hue:'+(i%3===0?'#8ce7b9':i%3===1?'#ffd467':'#9abfff')+'"></i>').join('')+'</div><div class="eyebrow">FAMILY RUSH · Perwira 4</div><h1 class="podium-title">Keluarga paling kompak!</h1><p>Selamat kepada tiga tim terbaik</p><div class="podium-platforms">'+order.map(i=>{const t=top[i];return '<article class="podium-winner rank-'+(i+1)+'"><div class="winner-content"><div class="medal">'+['🥇','🥈','🥉'][i]+'</div><h2>'+esc(t?.label||'—')+'</h2><div class="score">'+(t?percent(t.accuracy):'—')+'</div><p>'+(t?seconds(t.avg_time_ms):'Belum ada tim')+'</p></div><div class="podium-step">'+(i+1)+'</div></article>';}).join('')+'</div></section><section class="panel"><h2>Hasil akhir</h2>'+scoreTable(s)+'</section>';}
function boardRegistration(s){const stage=registrationStage(s);if(stage==='before')return '<section class="panel registration-screen"><div class="eyebrow">Bersiap, keluarga Perwira 4!</div><h1>Link segera dibuka</h1><p>Pendaftaran dimulai pukul '+new Date(s.opens_at).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'})+' WIB</p>'+timer(s.opens_at)+'<p>Siapkan HP dan kode absen. Lupa kode? Gunakan pencarian nama.</p></section>';
return '<section class="panel registration-screen"><div class="eyebrow">'+(stage==='open'?'Pendaftaran dibuka':'Pendaftaran ditutup')+'</div><h1>'+(stage==='open'?'Scan, masuk, dan kumpulkan keluarga!':'Peserta sudah terkumpul')+'</h1><div class="registration-grid"><div>'+(stage==='open'?qrMarkup():'<div class="score">Menunggu panitia membentuk tim</div>')+'</div><div><div class="registered-big">'+s.registered+'</div><p>peserta terdaftar</p>'+(stage==='open'?'<p>Sisa waktu mendaftar</p>'+timer(s.closes_at):'<p>Peserta baru tidak dapat mendaftar lagi.</p>')+'<div class="roster-stream">'+(s.roster||[]).slice(-14).reverse().map(p=>'<div>✓ '+esc(p.name)+' <small>· '+esc(p.family)+'</small></div>').join('')+'</div></div></div></section>';}
function renderBoard(s){const signature=JSON.stringify(s,(k,v)=>k==='server_now'?undefined:v)+registrationStage(s);if(signature===lastRender){tick();return;}lastRender=signature;const root=$('app');if(!s.teams){root.innerHTML='<section class="panel">Link layar tidak valid. Buka dari panel panitia.</section>';return;}
if(s.phase==='finished'){setGameContent(root,podium(s),s);tick();return;}
if(s.phase==='registration'){setGameContent(root,boardRegistration(s),s);paintQR();tick();return;}
let status='<div class="row between"><h1>'+esc(phaseLabel[s.phase]||s.phase)+'</h1><span class="pill">'+s.registered+' peserta · '+s.teams.length+' tim</span></div>';
if(s.phase==='ready'||s.phase==='teams')status+='<p>20 tantangan · 4 bagian. Kuis 10 detik, lalu 5 game interaktif. Semua anggota bermain dari HP/laptop masing-masing.</p>'+teams(s);
if(s.phase==='question'||s.phase==='reveal')status+=question(s)+participantProgress(s);
setGameContent(root,'<div class="board-layout"><aside class="panel chart-pane"><div class="eyebrow">Perlombaan keluarga</div><h2>TOP CHART LIVE</h2>'+scoreTable(s)+'</aside><section class="status-pane">'+status+'</section></div>',s);tick();}
function adminControls(s){return '<section class="panel"><div class="row"><label>Acara<select id="events">'+events.map(e=>'<option value="'+esc(e.id)+'" '+(e.id===event?'selected':'')+'>'+esc(e.title)+' · '+esc(e.mode)+'</option>').join('')+'</select></label><button id="new-test">Buat sesi latihan · 20 tantangan</button><button id="new-games">Latihan 5 game saja</button><a href="'+esc(boardLink(s))+'" target="_blank" rel="noopener">Buka layar utama ↗</a></div><p><span class="pill">'+esc(s.mode==='test'?'LATIHAN — terpisah dari acara resmi':'ACARA RESMI')+'</span></p><details><summary>QR dan link peserta</summary>'+qrMarkup()+'<button id="copy">Salin link peserta</button></details><p class="muted">Registrasi mengikuti waktu server. Setiap anggota menjawab sendiri; nilai tim dirata-ratakan.</p><div class="actions">'+(s.mode==='test'&&s.phase==='registration'?'<button data-act="close_test">Tutup pendaftaran latihan</button>':'')+(s.phase==='registration'?'<button class="primary" data-act="form_teams" '+(serverNow()<Date.parse(s.closes_at)?'disabled':'')+'>Bentuk Tim</button>':'')+(['ready','teams'].includes(s.phase)?'<button class="primary" data-act="next">Mulai Game</button>':'')+(s.phase==='reveal'&&s.question_no<s.total_questions-1?'<button class="primary" data-act="next">Lanjut soal '+(s.question_no+2)+'</button>':'')+(s.phase==='reveal'&&s.question_no===s.total_questions-1?'<button class="primary" data-act="finish">Tutup Permainan · Tampilkan Podium</button>':'')+'</div></section>';}
function gameQuestion(s){const q=s.question;return '<section class="panel question"><div class="row between"><span class="pill">Bagian '+q.round+' · Tantangan '+(s.question_no+1)+'/'+s.total_questions+'</span>'+timer(s.deadline)+'</div><h2 style="margin-top:15px">'+esc(q.title)+'</h2><p class="game-instruction">'+esc(q.prompt)+'</p><div id="mini-game" class="game-shell" data-key="'+esc(s.id+':'+s.question_no)+'"></div>'+(s.phase==='reveal'?'<div class="game-lesson"><b>Hikmah & hasil</b><p>'+esc(q.explanation)+(q.source?'<br><a href="'+esc(q.source)+'" target="_blank" rel="noopener">Rujukan dalil ↗</a>':'')+'</p>'+(s.my_game?'<p>Anda: '+s.my_game.points+' / '+q.slots+' poin · '+s.my_game.attempted+' langkah terkirim.</p>':'')+(q.steps?'<ol>'+q.steps.map(x=>'<li>'+esc(x.lesson)+'</li>').join('')+'</ol>':'')+'</div>':'')+'</section>';}
function setGameContent(root,html,s){const old=$('mini-game');root.innerHTML=html;const next=$('mini-game');if(old&&next&&old.dataset.key===next.dataset.key)next.replaceWith(old);if(window.FRGame)window.FRGame.mount($('mini-game'),s,{role,now:serverNow,send:data=>call('game_input',data)});}
function question(s){const q=s.question;if(!q)return '';if(q.kind&&q.kind!=='quiz')return gameQuestion(s);const memory=s.phase==='question'&&q.memory&&serverNow()<Date.parse(s.question_at)+q.memory*1000;const availability=answerAvailability(s);const active=availability.enabled;const answered=s.my_answer!==null&&s.my_answer!==undefined;return '<section class="panel question"><div class="row between"><span class="pill">Babak '+q.round+' · '+esc(q.title)+' · Soal '+(s.question_no+1)+'/'+s.total_questions+'</span>'+timer(memory?new Date(Date.parse(s.question_at)+q.memory*1000).toISOString():s.deadline)+'</div><h2 style="margin-top:20px">'+(memory?'Ingat gambar ini bersama tim!':esc(q.prompt||'Menyiapkan soal…'))+'</h2><div id="memory-visual">'+visual(q.visual)+'</div>'+(memory?'<p id="memory-hint" class="hint">Amati baik-baik. Pertanyaan muncul setelah gambar disembunyikan.</p>':'')+'<div class="stack">'+(q.options||[]).map((v,i)=>'<button class="choice '+(q.correct===i?'correct ':s.my_answer===i?'selected ':'')+'" data-choice="'+i+'" '+(!active||!s.me||answered?'disabled':'')+'><b>'+labels[i]+'</b><span>'+esc(v)+'</span></button>').join('')+'</div>'+(s.me?'<p id="personal-response-time" class="response-clock"></p>':'')+'<p id="answer-status" class="hint" aria-live="polite">'+esc(availability.message)+'</p>'+(s.my_team_progress?'<div class="member-response-list">'+s.my_team_progress.map(m=>'<span class="pill">'+(m.answered?'✓ ':'… ')+esc(m.name)+'</span>').join(' ')+'</div>':'')+(q.explanation?'<p class="hint"><b>Jawaban '+labels[q.correct]+': '+esc(q.options[q.correct])+'</b><br>'+esc(q.explanation)+(q.source?'<br><a href="'+esc(q.source)+'" target="_blank" rel="noopener">Rujukan dalil ↗</a>':'')+'</p>':'')+'</section>';}
function render(s){const root=$('app');if(role==='admin'&&!s.admin){token='';sessionStorage.removeItem('fr-admin');showLogin();return;}if(role==='player'&&!s.me){if(!root.querySelector('#login')||lastRender!=='login'){root.innerHTML=loginForm();bindLogin();lastRender='login';}tick();return;}if(role==='board'){renderBoard(s);return;}
const signature=JSON.stringify(s,(k,v)=>k==='server_now'?undefined:v)+registrationStage(s);if(signature===lastRender){tick();return;}lastRender=signature;
let html='<div class="row between"><div><div class="eyebrow">'+esc(s.mode==='test'?'Sesi latihan':'Malam GLOW UP')+'</div><h1>'+esc(phaseLabel[s.phase]||s.phase)+'</h1></div><span class="pill">'+s.registered+' peserta</span></div>';
if(role==='admin')html+=adminControls(s);
const t=teamFor(s);if(s.me)html+='<div class="panel"><div class="eyebrow">'+esc(s.me.name)+'</div><h2>'+esc(t?.label||'Keluarga '+s.me.family)+'</h2><p>'+(t?'<b>'+t.members.length+' peserta</b> · Semua anggota menjawab sendiri.':'Sudah terdaftar. Tim dibentuk setelah pendaftaran ditutup.')+'</p></div>';
if(s.phase==='registration')html+='<section class="panel"><h2>Pendaftaran keluarga</h2><p>Tutup otomatis pukul '+new Date(s.closes_at).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'})+' WIB.</p>'+timer(s.closes_at)+'<p class="muted">Ajak anggota keluarga mendaftar. Minimal tiga peserta per tim; keluarga kecil digabung otomatis.</p></section>';
if(['teams','ready'].includes(s.phase))html+='<section class="panel"><h2>Pembagian tim</h2><p>20 tantangan · 4 bagian × 5. Dalil & penerapan, semangat beramal, matematika, dan game interaktif. Semua anggota bermain dari HP/laptop masing-masing. Kuis 10 detik; game 18–30 detik dengan persiapan 3 detik.</p>'+teams(s)+'</section>';
if(s.phase==='question'||s.phase==='reveal'){html+=question(s);if(role==='admin')html+='<section class="panel"><h2>Status jawaban peserta</h2>'+participantProgress(s)+'</section>';}
if(s.phase==='finished')html+=podium(s);
if(s.teams?.length&&s.phase!=='finished')html+='<section class="panel"><h2>Top Chart Live</h2>'+scoreTable(s)+'</section>';
setGameContent(root,html,s);
root.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>task(async()=>{state=await call(b.dataset.act);render(state);}));
root.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>task(async()=>{state=await call('answer',{answer:Number(b.dataset.choice),question_no:s.question_no});render(state);}));
if($('copy'))$('copy').onclick=()=>task(async()=>{await navigator.clipboard.writeText(playerLink());$('copy').textContent='Link disalin';});
if($('events'))$('events').onchange=()=>{event=$('events').value;history.replaceState(null,'','?event='+event);lastRender='';refresh();};
async function createPractice(gamesOnly){const r=await call('create_test',{games_only:gamesOnly});event=r.id;await loadEvents();history.replaceState(null,'','?event='+event);lastRender='';state=await call('state');render(state);}
if($('new-test'))$('new-test').onclick=()=>task(()=>createPractice(false));
if($('new-games'))$('new-games').onclick=()=>task(()=>createPractice(true));
paintQR();tick();}
async function refresh(){if(polling||busy)return;polling=true;try{if(role==='admin'&&!token){showLogin();$('network').textContent='Silakan masuk sebagai panitia';return;}const s=await call('state');state=s;render(s);$('network').textContent='● Terhubung · '+BUILD;}catch(e){$('network').textContent='Menghubungkan ulang…';if(!state)notice(e.message);}finally{polling=false;}}
async function boot(){if(role==='admin'&&token){try{await loadEvents();}catch(e){token='';sessionStorage.removeItem('fr-admin');}}await refresh();setInterval(refresh,1500);setInterval(tick,200);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});}
boot();
