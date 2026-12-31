'use strict';
const API='https://skltbmcrqutevmtcxqxj.supabase.co/rest/v1/rpc/';
const KEY='sb_publishable_-_oDmSzXdOTzEBcthp8v9w_p3zA1VXX';
const LIVE='74018c1b-8bde-45f0-8ac9-23386a1bc30d';
const role=document.body.dataset.role,params=new URLSearchParams(location.search),$=id=>document.getElementById(id);
let event=params.get('event')||LIVE,token=role==='board'?(params.get('key')||''):sessionStorage.getItem(role==='admin'?'fr-admin':'fr-'+event)||'',state=null,offset=0,busy=false,polling=false,lastRender='',events=[],pending=null,resumeMode=false;
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const serverNow=()=>Date.now()+offset;
const labels=['A','B','C','D'];
function notice(s){$('notice').textContent=s;$('notice').hidden=!s;}
async function rpc(name,args){const start=Date.now();const r=await fetch(API+name,{method:'POST',headers:{apikey:KEY,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(15000)});const v=await r.json();if(!r.ok||v.ok===false)throw Error(v.error||v.message||'Permintaan belum berhasil');if(v.server_now)offset=new Date(v.server_now).getTime()-(start+Date.now())/2;return v;}
async function call(action,data={}){return rpc('family_rush',{p_action:action,p_event:event,p_token:token,p_data:data});}
async function task(fn){if(busy)return;busy=true;notice('');try{await fn();}catch(e){notice(e.message);}finally{busy=false;}}
const phaseLabel={registration:'Pendaftaran',teams:'Pembagian tim',voting:'Pemilihan ketua',ready:'Tim siap!',question:'Game berlangsung',reveal:'Hasil soal',finished:'Juara FAMILY RUSH'};
function timer(until){return '<strong class="timer" data-until="'+esc(until)+'">--:--</strong>';}
function tick(){if(state&&role==='admin'){const form=$('app').querySelector('[data-act="form_teams"]');if(form)form.disabled=serverNow()<Date.parse(state.closes_at);}document.querySelectorAll('[data-until]').forEach(el=>{const n=Math.max(0,Math.ceil((new Date(el.dataset.until).getTime()-serverNow())/1000));el.textContent=Math.floor(n/60).toString().padStart(2,'0')+':'+(n%60).toString().padStart(2,'0');});if(state&&state.phase==='question'&&state.question?.memory&&state.question.visual&&serverNow()>=new Date(state.question_at).getTime()+state.question.memory*1000){const v=$('memory-visual');if(v)v.replaceChildren();document.querySelectorAll('.choice').forEach(b=>b.disabled=true);if($('memory-hint'))$('memory-hint').textContent='Gambar disembunyikan. Memuat pertanyaan…';}if(state?.phase==='registration'){const b=$('joinbtn');if(b)b.disabled=!resumeMode&&(serverNow()<Date.parse(state.opens_at)||serverNow()>=Date.parse(state.closes_at));}}
function boardLink(s){return new URL('layar.html?event='+encodeURIComponent(s.id)+'&key='+encodeURIComponent(s.board_key),location.href).href;}
function playerLink(){return new URL('./?event='+encodeURIComponent(event),location.href).href;}
function teamFor(s){return (s.teams||[]).find(t=>t.id===s.me?.team_id);}
function scoreTable(s){return '<table class="scores"><thead><tr><th>#</th><th>Tim</th><th>Benar</th><th>Poin</th></tr></thead><tbody>'+(s.leaderboard||[]).slice(0,role==='board'?10:100).map(t=>'<tr class="'+(t.id===s.me?.team_id?'me':'')+'"><td>'+t.rank+'</td><td>'+esc(t.label)+'<br><small>'+(t.captain?'Ketua: '+esc(t.captain):t.members+' peserta')+'</small></td><td>'+t.correct+'</td><td><span class="score">'+t.points+'</span></td></tr>').join('')+'</tbody></table>';}
function teams(s){return '<div class="teamgrid">'+(s.teams||[]).map(t=>'<article class="team"><h3>'+esc(t.label)+'</h3><span class="pill">'+t.members.length+' peserta</span><ul class="list">'+t.members.map(m=>'<li>'+esc(m.name)+(m.id===t.captain?' <span class="captain">★ Ketua</span>':'')+'<br><small>'+esc(m.family)+'</small></li>').join('')+'</ul></article>').join('')+'</div>';}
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
function adminControls(s){return '<section class="panel"><div class="row"><label>Acara<select id="events">'+events.map(e=>'<option value="'+esc(e.id)+'" '+(e.id===event?'selected':'')+'>'+esc(e.title)+' · '+esc(e.mode)+'</option>').join('')+'</select></label><button id="new-test">Buat sesi latihan</button><a href="'+esc(boardLink(s))+'" target="_blank" rel="noopener">Buka layar utama ↗</a></div><p><span class="pill">'+esc(s.mode==='test'?'LATIHAN — terpisah dari acara resmi':'ACARA RESMI')+'</span></p><div class="row"><img id="qr" alt="QR masuk FAMILY RUSH" src="qr-live.svg" '+(event!==LIVE?'hidden':'')+'><div><h3>Link peserta</h3><p class="linktext">'+esc(playerLink())+'</p><button id="copy">Salin link peserta</button></div></div><p class="muted">Acara resmi: 31 Desember 2026, pendaftaran 19.50–20.00 WIB. Link boleh disiapkan lebih awal, pendaftaran mengikuti waktu server.</p><div class="actions">'+(s.mode==='test'&&s.phase==='registration'?'<button data-act="close_test">Tutup pendaftaran latihan</button>':'')+(s.phase==='registration'?'<button class="primary" data-act="form_teams" '+(serverNow()<Date.parse(s.closes_at)?'disabled':'')+'>Bentuk Tim</button>':'')+(s.phase==='teams'?'<button class="primary" data-act="start_vote">Mulai pilih ketua · 30 detik</button>':'')+(['ready','reveal'].includes(s.phase)?'<button class="primary" data-act="next">'+(s.question_no>=s.total_questions-1?'Tampilkan podium':s.phase==='ready'?'Mulai game':'Lanjut soal '+(s.question_no+2))+'</button>':'')+'</div></section>';}
function question(s){const q=s.question;if(!q)return '';const memory=s.phase==='question'&&q.memory&&serverNow()<Date.parse(s.question_at)+q.memory*1000;const active=s.phase==='question'&&!memory&&serverNow()<Date.parse(s.deadline);const t=teamFor(s),captain=t&&t.captain===s.me?.id;const answered=s.team_answer!==null&&s.team_answer!==undefined;return '<section class="panel question"><div class="row between"><span class="pill">Babak '+q.round+' · '+esc(q.title)+' · Soal '+(s.question_no+1)+'/'+s.total_questions+'</span>'+timer(memory?new Date(Date.parse(s.question_at)+q.memory*1000).toISOString():s.deadline)+'</div><h2 style="margin-top:20px">'+(memory?'Ingat gambar ini bersama tim!':esc(q.prompt||'Menyiapkan soal…'))+'</h2><div id="memory-visual">'+visual(q.visual)+'</div>'+(memory?'<p id="memory-hint" class="hint">Amati baik-baik. Pertanyaan muncul setelah gambar disembunyikan.</p>':'')+'<div class="stack">'+(q.options||[]).map((v,i)=>'<button class="choice '+(q.correct===i?'correct ':s.my_suggestion===i?'selected ':'')+'" data-choice="'+i+'" '+(!active||!s.me?'disabled':'')+'><b>'+labels[i]+'</b><span>'+esc(v)+'</span></button>').join('')+'</div>'+(s.me&&active?'<p class="hint">'+(answered?'Jawaban resmi tim: '+labels[s.team_answer]+'. Sudah dikunci.':captain?'Anda ketua tim. Pilih jawaban lalu tekan tombol kirim resmi.':'Pilih untuk mengusulkan jawaban. Ketua akan mengirim keputusan tim.')+'</p>'+(captain&&!answered?'<button id="final-answer" class="primary" '+(s.my_suggestion===null||s.my_suggestion===undefined?'disabled':'')+'>Kirim jawaban resmi tim'+(s.my_suggestion!=null?' · '+labels[s.my_suggestion]:'')+'</button>':'')+'<h3 style="margin-top:22px">Usulan anggota</h3><ul class="list">'+(s.suggestions||[]).map(a=>'<li>'+esc(a.name)+' <b>'+labels[a.answer]+'</b></li>').join('')+'</ul>':'')+(q.explanation?'<p class="hint"><b>Jawaban '+labels[q.correct]+': '+esc(q.options[q.correct])+'</b><br>'+esc(q.explanation)+'</p>':'')+'</section>';}
function render(s){const root=$('app');if(role==='admin'&&!s.admin){token='';sessionStorage.removeItem('fr-admin');showLogin();return;}if(role==='player'&&!s.me){if(!root.querySelector('#login')||lastRender!=='login'){root.innerHTML=loginForm();bindLogin();lastRender='login';}tick();return;}if(role==='board'&&!s.teams){root.innerHTML='<div class="panel">Link layar tidak valid. Buka layar utama dari panel panitia.</div>';return;}
const signature=JSON.stringify(s,(k,v)=>k==='server_now'?undefined:v);if(signature===lastRender){tick();return;}lastRender=signature;
let html='<div class="row between"><div><div class="eyebrow">'+esc(s.mode==='test'?'Sesi latihan':'Malam GLOW UP')+'</div><h1>'+esc(phaseLabel[s.phase]||s.phase)+'</h1></div><span class="pill">'+s.registered+' peserta</span></div>';
if(role==='admin')html+=adminControls(s);
const t=teamFor(s);if(s.me)html+='<div class="panel"><div class="eyebrow">'+esc(s.me.name)+'</div><h2>'+esc(t?.label||'Keluarga '+s.me.family)+'</h2><p>'+(t?'<b>'+t.members.length+' peserta</b> · '+(t.captain?'Ketua: '+esc(t.members.find(m=>m.id===t.captain)?.name||''):'Menunggu pemilihan ketua'):'Sudah terdaftar. Tim dibentuk panitia setelah pukul 20.00.')+'</p></div>';
if(s.phase==='registration')html+='<section class="panel"><h2>Pendaftaran keluarga</h2><p>Tutup otomatis pukul '+new Date(s.closes_at).toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit'})+' WIB.</p>'+timer(s.closes_at)+'<p class="muted">Ajak anggota keluarga mendaftar dari HP masing-masing. Minimal tiga peserta per tim; keluarga kecil digabung otomatis.</p></section>';
if(s.phase==='voting'){html+='<section class="panel"><h2>Tentukan ketua tim</h2>'+timer(s.vote_until)+'<p>Pilih satu calon ketua. Suara terbanyak menang. Seri atau tidak ada suara: sistem mengacak.</p>'+(t?'<div class="stack">'+t.members.map(m=>'<button data-vote="'+m.id+'" class="choice '+(s.vote===m.id?'selected':'')+'">'+esc(m.name)+'</button>').join('')+'</div>':'')+'</section>';}
if(['teams','voting','ready'].includes(s.phase))html+='<section class="panel"><h2>Pembagian tim & ketua</h2>'+teams(s)+'</section>';
if(['question','reveal','finished'].includes(s.phase))html+=question(s);
if(s.phase==='finished'){html+='<section class="panel"><div class="eyebrow">Tiga hadiah · tiga tim terbaik</div><h1>Selamat, juara!</h1><div class="teamgrid">'+(s.leaderboard||[]).slice(0,3).map((x,i)=>'<article class="team podium"><div class="medal">'+['🥇','🥈','🥉'][i]+'</div><h2>'+esc(x.label)+'</h2><div class="score">'+x.points+' poin</div><p>Ketua: '+esc(x.captain)+'</p></article>').join('')+'</div></section>';}
if(s.teams?.length)html+='<section class="panel"><h2>Top Chart '+(s.phase==='finished'?'Akhir':'Live')+'</h2>'+scoreTable(s)+'</section>';
root.innerHTML=html;
root.querySelectorAll('[data-act]').forEach(b=>b.onclick=()=>task(async()=>{const result=await call(b.dataset.act);state=result;render(result);}));
root.querySelectorAll('[data-vote]').forEach(b=>b.onclick=()=>task(async()=>{state=await call('vote',{candidate:b.dataset.vote});render(state);}));
root.querySelectorAll('[data-choice]').forEach(b=>b.onclick=()=>task(async()=>{state=await call('suggest',{answer:Number(b.dataset.choice),question_no:s.question_no});render(state);}));
if($('final-answer'))$('final-answer').onclick=()=>task(async()=>{state=await call('answer',{answer:s.my_suggestion,question_no:s.question_no});render(state);});
if($('copy'))$('copy').onclick=()=>task(async()=>{await navigator.clipboard.writeText(playerLink());$('copy').textContent='Link disalin';});
if($('events'))$('events').onchange=()=>{event=$('events').value;history.replaceState(null,'','?event='+event);lastRender='';refresh();};
if($('new-test'))$('new-test').onclick=()=>task(async()=>{const r=await call('create_test');event=r.id;await loadEvents();history.replaceState(null,'','?event='+event);lastRender='';await refresh();});
tick();}
async function refresh(){if(polling||busy)return;polling=true;try{if(role==='admin'&&!token){showLogin();$('network').textContent='Silakan masuk sebagai panitia';return;}const s=await call('state');state=s;render(s);$('network').textContent='● Terhubung · waktu server';}catch(e){$('network').textContent='Menghubungkan ulang…';if(!state)notice(e.message);}finally{polling=false;}}
async function boot(){if(role==='admin'&&token){try{await loadEvents();}catch(e){token='';sessionStorage.removeItem('fr-admin');}}await refresh();setInterval(refresh,1500);setInterval(tick,200);document.addEventListener('visibilitychange',()=>{if(!document.hidden)refresh();});}
boot();
