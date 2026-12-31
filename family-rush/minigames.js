/* Original FAMILY RUSH mini-games. No external game engine or audio. */
(function(){'use strict';
let active=null;const esc=s=>String(s??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const formula=(kind,s)=>kind==='mole'?(s*7+3)%9:kind==='tree'?(s*2+1)%3:(s*5+1)%3;
const hero=gender=>'<div class="young-person '+(gender==='female'?'female':'male')+'"><div class="person-head"><i></i><b></b></div><div class="person-body"></div><div class="person-leg left-leg"></div><div class="person-leg right-leg"></div></div>';
function scene(q,g){
 if(q.kind==='mole')return '<div class="mole-field">'+Array.from({length:9},(_,i)=>'<button class="mole-hole" data-game-choice="'+i+'" aria-label="Lubang '+(i+1)+'"><span class="mole-creature"><i></i><b></b><em></em></span><span class="hole-number">'+(i+1)+'</span></button>').join('')+'</div>';
 if(q.kind==='tree')return '<div class="orchard"><div class="orchard-sun">☀</div><div class="tree-growth"><div class="tree-crown"><span>🍎</span><span>🍋</span><span>🍎</span><span>🍋</span></div><div class="tree-trunk"></div></div><div class="orchard-ground"></div><div class="tree-need" aria-live="polite"></div></div><div class="game-controls resource-controls">'+['💧 Air','☀️ Matahari','🌱 Pupuk'].map((t,i)=>'<button data-game-choice="'+i+'">'+t+'</button>').join('')+'</div>';
 if(q.kind==='runner')return '<div class="runner-story"></div><div class="runner-track"><div class="runner-sky"><span>☁</span><span>☁</span></div><div class="runner-scenery left-scenery">🌳 🏠 🌴</div><div class="runner-scenery right-scenery">🌴 🏡 🌳</div><div class="speed-streaks"></div><div class="track-lines"></div><div class="runner-sparkles" aria-hidden="true">✦ ✨ ✦</div><div class="runner-smoke" aria-hidden="true">💨</div><div class="runner-goal">🕌 PENGAJIAN</div><div class="road-items">'+[0,1,2].map(i=>'<div class="road-item" data-lane="'+i+'"></div>').join('')+'</div><div class="runner-avatar">'+hero(g)+'<span class="motorbike">🏍️<i>🪖 🪖</i></span></div></div><div class="game-controls lane-controls"><button data-move="-1" aria-label="Ke kiri">◀ Kiri</button><span>Geser / tombol panah</span><button data-move="1" aria-label="Ke kanan">Kanan ▶</button></div>';
 return '<div class="choice-world"><div class="story-caption"></div><div class="story-options">'+[0,1].map(i=>'<button class="story-option" data-game-choice="'+i+'"><span class="path-icon">'+(i?'↗':'↖')+'</span><span class="option-text"></span></button>').join('')+'</div><div class="choice-character">'+hero(g)+'</div><div class="family-support"><span>👨‍👩‍👧</span><b>Anak & orang tua<br>saling menguatkan</b></div></div>';
}
function stop(){if(!active)return;clearInterval(active.timer);document.removeEventListener('keydown',active.keyboard);active=null;}
function mount(el,s,config){
 if(!el){stop();return;}
 const key=el.dataset.key;if(active?.key===key){active.s=s;active.config=config;merge(active,s.my_game);draw(active);return;}
 stop();const gender=sessionStorage.getItem('fr-avatar-'+(s.me?.id||'preview'))||s.me?.gender||'male';const a=active={el,key,s,config,lane:1,slot:-1,attempts:new Map(),pending:new Set(),gender,points:0,flash:'',lastRunnerSlot:-1,run:{position:0,attempts:0,completed:false},lesson:'',lastEffect:0};
 el.innerHTML='<div class="game-top"><span class="pill">'+esc(s.question.title)+'</span><span class="game-live-score">0 poin</span><label class="avatar-picker">Tokoh <select aria-label="Pilih tokoh"><option value="male">Remaja laki-laki</option><option value="female">Remaja perempuan</option></select></label></div><section class="game-intro"><div class="intro-book">📖</div><h3>Baca petunjuk dulu</h3><p>'+esc(s.question.prompt)+'</p><strong class="intro-countdown"></strong><small>Waktu bermain mulai setelah hitung mundur.</small></section><div class="mini-scene">'+scene(s.question,gender)+'</div><div class="reflection-panel" hidden><div class="reflection-text"></div><button class="primary" data-reflect-next>Lanjut renungan →</button></div><div class="game-status" aria-live="polite"></div><div class="game-personal-time"></div><div class="game-feedback" aria-live="polite"></div>';
 const picker=el.querySelector('select');picker.value=gender;picker.onchange=()=>{a.gender=picker.value;sessionStorage.setItem('fr-avatar-'+(s.me?.id||'preview'),a.gender);el.querySelectorAll('.young-person').forEach(n=>{const box=document.createElement('div');box.innerHTML=hero(a.gender);n.replaceWith(box.firstChild)});};
 el.querySelector('[data-reflect-next]').onclick=()=>{a.lesson='';draw(a);};
 el.querySelectorAll('[data-game-choice]').forEach(b=>b.onclick=()=>input(a,Number(b.dataset.gameChoice)));
 el.querySelectorAll('[data-move]').forEach(b=>b.onclick=()=>move(a,Number(b.dataset.move)));
 a.keyboard=e=>{if(config.role!=='player'||s.question.kind!=='runner'||/INPUT|SELECT|TEXTAREA/.test(e.target.tagName))return;if(e.key==='ArrowLeft'||e.key==='a'){e.preventDefault();move(a,-1)}if(e.key==='ArrowRight'||e.key==='d'){e.preventDefault();move(a,1)}};document.addEventListener('keydown',a.keyboard);
 let touchX=null;el.addEventListener('touchstart',e=>{touchX=e.touches[0].clientX},{passive:true});el.addEventListener('touchend',e=>{if(touchX!==null&&s.question.kind==='runner'){const dx=e.changedTouches[0].clientX-touchX;if(Math.abs(dx)>25)move(a,dx>0?1:-1)}touchX=null},{passive:true});
 merge(a,s.my_game);draw(a);a.timer=setInterval(()=>draw(a),50);
}
function merge(a,g){if(!g)return;for(const x of g.actions||[]){a.attempts.set(x.slot,x);a.pending.delete(x.slot)}if(a.s.question.pacing==='completion'){if((g.position||0)>=(a.run.position||0)&&(!a.run.completed||g.completed))a.run={...a.run,...g};a.points=a.run.position||0;}else a.points=Math.max(0,[...a.attempts.values()].reduce((n,x)=>n+x.points,0));}
function move(a,d){if(!playable(a))return;a.lane=Math.max(0,Math.min(2,a.lane+d));draw(a);}
function playable(a){const t=a.config.now();return a.config.role==='player'&&!!a.s.me&&a.s.phase==='question'&&t>=Date.parse(a.s.question_at)&&(!a.s.deadline||t<Date.parse(a.s.deadline))&&!a.run.completed;}
function requestId(){return window.crypto?.randomUUID?.()||'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g,c=>{const r=Math.random()*16|0;return(c==='x'?r:(r&3|8)).toString(16)});}
function impact(a,choice,good){const kind=a.s.question.kind;if(kind==='mole'){const b=a.el.querySelector('[data-game-choice="'+choice+'"]');if(b){b.classList.remove('mole-hit','mole-miss');void b.offsetWidth;b.classList.add(good?'mole-hit':'mole-miss');b.onanimationend=()=>b.classList.remove('mole-hit','mole-miss');}}if(kind==='tree'&&good){const tree=a.el.querySelector('.tree-growth');tree.classList.remove('grow-burst');void tree.offsetWidth;tree.classList.add('grow-burst');tree.onanimationend=()=>tree.classList.remove('grow-burst');}if(kind==='runner'){const road=a.el.querySelector('.runner-track');road.classList.remove('collect-star','hit-obstacle');void road.offsetWidth;road.classList.add(good?'collect-star':'hit-obstacle');road.onanimationend=()=>road.classList.remove('collect-star','hit-obstacle');}a.lastEffect=a.config.now();}
async function input(a,c,slot=a.slot){
 const sequential=a.s.question.pacing==='completion';
 if(!playable(a)||a.lesson||slot<0||slot>=a.s.question.slots||a.pending.has(slot)||(!sequential&&a.attempts.has(slot)))return;
 a.pending.add(slot);draw(a);
 try{const r=await a.config.send({slot,choice:c,question_no:a.s.question_no,request_id:requestId()});if(active!==a)return;
 if(r.stale){a.flash='Langkah sudah lewat — lanjut ke berikutnya.';a.attempts.set(slot,{slot,choice:c,points:0});}
 else{merge(a,r.game);const good=sequential?r.correct===true:(a.attempts.get(slot)?.points>0);a.flash=r.feedback||(good?'✨ Tepat! +1':a.attempts.get(slot)?.points<0?'Ups, −1. Tetap semangat!':'Jalur aman · 0');if(!r.duplicate)impact(a,c,good);if(sequential&&a.s.question.kind==='choices'&&good&&!a.run.completed)a.lesson=r.feedback||'Pilihan yang baik. Mari lanjut.';}
 a.el.querySelector('.game-feedback').textContent=a.flash;
 }catch(e){if(active===a)a.el.querySelector('.game-feedback').textContent='Belum terkirim: '+e.message;}
 finally{a.pending.delete(slot);if(active===a)draw(a)}
}
function draw(a){
 const {s,el}=a,q=s.question,t=a.config.now(),elapsed=t-Date.parse(s.question_at),sequential=q.pacing==='completion',duration=q.slots*q.step_ms;
 const slot=sequential?Math.min(q.slots-1,a.run.position||0):Math.max(0,Math.min(q.slots-1,Math.floor(elapsed/q.step_ms)));a.slot=slot;
 const inGame=playable(a),done=s.phase!=='question'||(sequential?a.run.completed:elapsed>=duration),preparing=s.phase==='question'&&elapsed<0;
 el.querySelector('.game-live-score').textContent=sequential?a.points+' / '+q.slots+' selesai':a.points+' poin / '+q.slots;
 const seconds=ms=>(Math.max(0,ms)/1000).toLocaleString('id-ID',{minimumFractionDigits:3,maximumFractionDigits:3});
 if(sequential){el.querySelector('.game-personal-time').textContent=a.config.role==='player'?'Waktu Anda: '+seconds(a.run.completed?a.run.elapsed_ms:done&&s.my_time_ms!=null?s.my_time_ms:elapsed)+' detik'+(a.run.completed?' · Selesai!':' · Tanpa batas waktu'):'';}
 else{const times=[...a.attempts.values()].filter(x=>Number.isFinite(x.latency_ms));el.querySelector('.game-personal-time').textContent=times.length?'Respons Anda: '+seconds(times.reduce((v,x)=>v+x.latency_ms,0)/times.length)+' detik rata-rata':'Waktu respons setiap langkah dicatat.';}
 el.querySelector('.game-status').textContent=done?(sequential&&a.run.completed?'🎉 Selesai! Waktu tersimpan. Menunggu peserta lain.':'Tantangan selesai · hasil dihitung server'):preparing?'Baca petunjuk · mulai dalam '+Math.ceil(-elapsed/1000)+' detik':sequential?(a.config.role!=='player'?'Menunggu semua peserta selesai · panitia dapat menutup tantangan.':a.lesson?'Renungkan dahulu, lalu lanjut saat siap.':'Langkah '+(slot+1)+' / '+q.slots+' · selesaikan dengan tenang'):'Langkah '+(slot+1)+' / '+q.slots+' · '+Math.max(0,Math.ceil((duration-elapsed)/1000))+' detik';
 el.querySelector('.game-intro').hidden=!preparing;el.querySelector('.intro-countdown').textContent=Math.max(0,Math.ceil(-elapsed/1000));
 el.querySelector('.mini-scene').hidden=preparing;
 const reflection=el.querySelector('.reflection-panel');reflection.hidden=!a.lesson||done;el.querySelector('.reflection-text').textContent=a.lesson;
 el.classList.toggle('game-done',done);el.classList.toggle('game-preparing',preparing);el.classList.toggle('is-reflecting',!!a.lesson&&!done);
 el.querySelectorAll('[data-game-choice]').forEach(b=>b.disabled=!inGame||!!a.lesson||a.pending.has(slot)||(!sequential&&a.attempts.has(slot)));el.querySelectorAll('[data-move]').forEach(b=>b.disabled=!inGame);
 const visibleRunning=s.phase==='question'&&elapsed>=0&&!done;
 if(q.kind==='mole')el.querySelectorAll('.mole-hole').forEach((b,i)=>{b.classList.toggle('mole-up',visibleRunning&&i===formula('mole',slot)&&!a.attempts.has(slot));});
 if(q.kind==='tree'){
  const need=formula('tree',slot);el.querySelector('.tree-need').textContent=done?(a.run.completed?'🍎 Pohon berbuah!':'Rawat kebaikan setiap hari'):elapsed<0?'Bibit siap ditanam':'Butuh '+['💧 air','☀️ matahari','🌱 pupuk'][need];
  const growth=Math.min(1,a.points/(sequential?q.slots:9));el.querySelector('.tree-growth').style.setProperty('--growth',growth);el.querySelector('.tree-growth').classList.toggle('fruiting',a.points>=(sequential?q.slots:9));el.querySelector('.tree-growth').classList.toggle('seedling',a.points<2);
 }
 if(q.kind==='runner'){
  const reward=formula('runner',slot),hazard=(reward+1+slot%2)%3;const fraction=Math.max(0,Math.min(1,(elapsed-slot*q.step_ms)/q.step_ms));
  el.querySelector('.runner-avatar').style.left=(16.66+a.lane*33.33)+'%';el.querySelector('.runner-avatar').classList.toggle('on-motor',slot<4);el.querySelector('.runner-track').classList.toggle('motor-broken',slot===4);el.querySelector('.runner-track').classList.toggle('walking-route',slot>=4);el.querySelector('.runner-goal').style.transform='scale('+(1+Math.min(1,Math.max(0,elapsed/duration))*.2)+')';
  el.querySelector('.runner-story').textContent=slot<4?'Berangkat berdua · pakai helm!':slot===4?'Motor mogok! Parkir aman, lanjut berjalan.':'Jalan terus menuju ilmu · hindari rintangan!';
  el.querySelectorAll('.road-item').forEach((n,i)=>{n.textContent=i===reward?'⭐':i===hazard?'🚧':'';n.style.top=(8+fraction*68)+'%';n.style.transform='translate(-50%,-50%) scale('+(0.4+fraction*.9)+')';});
  if(inGame&&fraction>=.72&&a.lastRunnerSlot!==slot){a.lastRunnerSlot=slot;input(a,a.lane,slot);}
 }
 if(q.kind==='choices'){
  const shownSlot=sequential&&a.lesson?Math.max(0,slot-1):slot;const step=q.steps[shownSlot];el.querySelector('.story-caption').textContent=step.prompt;
  el.querySelectorAll('.story-option').forEach((n,i)=>{n.querySelector('.option-text').textContent=step.options[i];n.classList.toggle('picked',a.attempts.get(shownSlot)?.choice===i);});
  el.querySelector('.choice-character').classList.toggle('take-left',a.attempts.get(shownSlot)?.choice===0);el.querySelector('.choice-character').classList.toggle('take-right',a.attempts.get(shownSlot)?.choice===1);
 }
}
window.FRGame={mount,stop,formula};
})();
