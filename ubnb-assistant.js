(() => {
 const trigger = document.querySelector('[data-ubnb-assistant]');
 if (!trigger) return;
 const area = trigger.dataset.ubnbAssistant === 'keuangan' ? 'keuangan' : 'warung';
 const app = document.getElementById('app');
 if (!app) return;
 const launcher = document.createElement('aside');
 launcher.className = 'ubnb-ai-launcher';
 launcher.hidden = true;
 launcher.innerHTML = '<section class="ubnb-ai-greeting" hidden aria-label="Sapaan Asisten UBNB"><p data-greeting></p><div><button type="button" data-dismiss>Tidak ada</button><button type="button" data-accept>Ya, ada</button></div></section><div class="ubnb-ai-fab-wrap"><button type="button" class="ubnb-ai-fly" aria-label="Buka Asisten UBNB" title="Ketuk untuk membuka, seret untuk memindahkan">✦</button><button type="button" class="ubnb-ai-hide" aria-label="Sembunyikan tombol Asisten UBNB">×</button></div>';
 const style = document.createElement('style');
 style.textContent = `
 .ubnb-ai-launcher{position:fixed;right:max(12px,env(safe-area-inset-right));bottom:calc(72px + env(safe-area-inset-bottom));z-index:8400;display:grid;justify-items:end;gap:8px;font:inherit}
 .ubnb-ai-launcher[hidden],.ubnb-ai-greeting[hidden]{display:none}
 .ubnb-ai-greeting{width:min(290px,calc(100vw - 24px));padding:14px;box-sizing:border-box;border:1px solid #c6ded2;border-radius:16px;background:white;color:#142820;box-shadow:0 4px 20px #14282026}
 .ubnb-ai-greeting p{margin:0 0 12px;line-height:1.5}
 .ubnb-ai-greeting div{display:flex;justify-content:flex-end;gap:8px}
 .ubnb-ai-launcher button,.ubnb-ai-chat header button{padding:8px 12px;border:1px solid #c6ded2;border-radius:9px;background:white;color:#0f6e56;font:inherit;cursor:pointer}
 .ubnb-ai-launcher [data-accept]{background:#0f6e56;color:white}
 .ubnb-ai-fab-wrap{position:relative}
 .ubnb-ai-launcher .ubnb-ai-fly{background:#6542bb;color:white;border-color:#6542bb;touch-action:none;cursor:grab}
 .ubnb-ai-launcher .ubnb-ai-hide{position:absolute;right:-5px;top:-7px;display:grid;place-items:center;width:24px;height:24px;padding:0;border-radius:50%;background:#fff;color:#35235e;font-size:18px;line-height:1}
 .ubnb-ai-launcher .ubnb-ai-fly{width:44px;height:44px;padding:0;border-radius:50%;font-size:24px;box-shadow:0 4px 14px #14282033}
 .ubnb-ai-chat{position:fixed;inset:0;margin:0;width:100%;height:100dvh;max-width:none;max-height:none;box-sizing:border-box;padding:max(14px,env(safe-area-inset-top)) max(14px,env(safe-area-inset-right)) max(14px,env(safe-area-inset-bottom)) max(14px,env(safe-area-inset-left));border:0;background:#fff;color:#172920}
 .ubnb-ai-chat[open]{display:grid;grid-template-rows:auto minmax(0,1fr) auto;gap:12px}
 .ubnb-ai-chat header{display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #dce9e3;padding-bottom:10px}
 .ubnb-ai-chat [role=log]{min-height:0;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere}
 .ubnb-ai-chat form{display:grid;grid-template-columns:minmax(0,1fr) auto;align-items:end;gap:8px}
 .ubnb-ai-chat .ubnb-ai-attachments{grid-column:1/-1;display:flex;flex-wrap:wrap;align-items:center;gap:8px;min-width:0}
 .ubnb-ai-attachments button{font:inherit;font-size:14px;padding:6px 9px;border:1px solid #c6ded2;border-radius:8px;background:white;color:#0f6e56}
 .ubnb-ai-attachments [role=status]{font-size:14px;overflow-wrap:anywhere}
 .ubnb-ai-chat textarea{min-width:0;box-sizing:border-box;resize:vertical;padding:10px;border:1px solid #c6ded2;border-radius:9px;font:inherit;font-size:16px}
 `;
 document.head.append(style);
 document.body.append(launcher);
 const greeting = launcher.querySelector('.ubnb-ai-greeting');
 const dialog = document.createElement('dialog');
 dialog.className = 'ubnb-ai-chat';
 dialog.setAttribute('aria-labelledby','ubnb-assistant-title');
 dialog.innerHTML = '<header><strong id="ubnb-assistant-title">Asisten UBNB</strong><button type="button">Tutup</button></header><div role="log" aria-live="polite"></div><form><div class="ubnb-ai-attachments"><button type="button" data-attach>📎 Lampiran</button><button type="button" data-camera>📷 Kamera</button><input type="file" data-file accept="image/jpeg,image/png,image/webp,application/pdf,.pdf" hidden><input type="file" data-capture accept="image/*" capture="environment" hidden><span role="status"></span><button type="button" data-remove hidden>Hapus lampiran</button></div><textarea aria-label="Pesan untuk Asisten UBNB" rows="2" maxlength="1500" placeholder="Tulis pesan…" autofocus></textarea><button type="submit" style="background:#0f6e56;color:white;padding:10px;border:0;border-radius:8px">Kirim</button></form>';
 document.body.append(dialog);
 const log = dialog.querySelector('[role=log]');
 const form = dialog.querySelector('form');
 const field = form.querySelector('textarea');
 const send = form.querySelector('button[type=submit]');
 const file = form.querySelector('[data-file]');
 const camera = form.querySelector('[data-capture]');
 const attach = form.querySelector('[data-attach]');
 const capture = form.querySelector('[data-camera]');
 const remove = form.querySelector('[data-remove]');
 const fileStatus = form.querySelector('[role=status]');
 let attachment = null;
 function selectAttachment(value) {
   attachment = null;
   remove.hidden = true;
   fileStatus.textContent = '';
   if (!value) return;
   const type = value.type || (/\.pdf$/i.test(value.name) ? 'application/pdf' : '');
   if (!['image/jpeg','image/png','image/webp','application/pdf'].includes(type) || !value.size || value.size > 4194304) {
     fileStatus.textContent = 'Pilih foto JPG, PNG, WebP, atau PDF maksimal 4 MB.';
     return;
   }
   attachment = {file:value,type};
   fileStatus.textContent = value.name;
   remove.hidden = false;
 }
 attach.onclick = () => file.click();
 capture.onclick = () => camera.click();
 remove.onclick = () => selectAttachment(null);
 for (const picker of [file,camera]) picker.onchange = () => {
   if (picker.files?.length) selectAttachment(picker.files[0]);
   picker.value = '';
 };
 function encodeAttachment(value, signal) {
   return new Promise((resolve,reject) => {
     const reader = new FileReader();
     const abort = () => reader.abort();
     reader.onload = () => resolve({name:value.file.name,data:reader.result});
     reader.onerror = reader.onabort = () => reject(new Error('Lampiran gagal dibaca.'));
     reader.onloadend = () => signal.removeEventListener('abort',abort);
     signal.addEventListener('abort',abort,{once:true});
     if (signal.aborted) { reject(new Error('Dibatalkan.')); return; }
     reader.readAsDataURL(value.file.type ? value.file : value.file.slice(0,value.file.size,value.type));
   });
 }
 let pending;
 let history = [];
 let historyKey;
 const staffToken = () => localStorage.getItem('ubnb_secure_staff');
 let greetedToken;
 let launcherDismissed = false;
 function syncLauncher() {
   const token = staffToken();
   const visible = Boolean(token && app.getClientRects().length);
   launcher.hidden = !visible || launcherDismissed;
   if (!visible) {
     greeting.hidden = true;
     greetedToken = undefined;
     if (dialog.open) dialog.close();
     return;
   }
   if (greetedToken === token) return;
   greetedToken = token;
   let profile;
   try { profile = JSON.parse(localStorage.getItem('ubnb_sso') || 'null'); } catch {}
   const name = String(profile?.nama || profile?.username || '').trim();
   const prefix = /^(pak|mas|bu|mba|mbak|ibu|bapak)\b/i.test(name) ? '' :
     /^(pak|mas|bu|mba|mbak|ibu|bapak)$/i.test(profile?.sapaan || '') ? profile.sapaan+' ' : '';
   launcher.querySelector('[data-greeting]').textContent = "Assalaamu'alaikum"+(name ? ', '+prefix+name : '')+". Ada yang bisa saya bantu kerjakan?";
   greeting.hidden = false;
 }
 new MutationObserver(syncLauncher).observe(app,{attributes:true,attributeFilter:['style','class','hidden']});
 window.addEventListener('storage',syncLauncher);
 window.addEventListener('pageshow',syncLauncher);
 syncLauncher();
 async function conversationKey(token) {
   if (!token) return null;
   const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));
   return 'ubnb-assistant-history:'+(area === 'keuangan' ? 'keuangan:' : '')+Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
 }
 const fmt = new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0});
 const date = new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeZone:'Asia/Jakarta'});
 function show(text, own = false) {
   const p = document.createElement('p');
   p.textContent = text;
   p.style.cssText = 'margin:6px 0;padding:7px 10px;border-radius:9px;background:'+ (own ? '#dcf3e9;text-align:right' : '#f3f6f4');
   log.append(p);
   log.scrollTop = log.scrollHeight;
   return p;
 }
 const openChat = async () => {
   greeting.hidden = true;
   const token = staffToken();
   const key = await conversationKey(token);
   if (!token || token !== staffToken() || dialog.open) return;
   historyKey = key;
   history = [];
   if (key) {
     try {
       const stored = JSON.parse(sessionStorage.getItem(key) || '[]');
       if (Array.isArray(stored)) history = stored.slice(-20);
     } catch {}
   }
   log.replaceChildren();
   if (!history.length) show('Silakan sampaikan apa yang harus saya kerjakan.');
   for (const message of history) show(message.content,message.role==='user');
   if (typeof window.closeSidebar === 'function') window.closeSidebar();
   dialog.showModal();
 };
 const fly = launcher.querySelector('.ubnb-ai-fly');
 let drag = null;
 let position = null;
 let suppressClick = false;
 function moveLauncher(x,y) {
   const left = Math.max(10,Math.min(x,document.documentElement.clientWidth-fly.offsetWidth-10));
   const top = Math.max(10,Math.min(y,window.innerHeight-fly.offsetHeight-10));
   position = {x:left,y:top};
   Object.assign(launcher.style,{left:left+'px',top:top+'px',right:'auto',bottom:'auto'});
 }
 fly.addEventListener('pointerdown',event => {
   if (!event.isPrimary || event.button !== 0) return;
   suppressClick = false;
   const rect = fly.getBoundingClientRect();
   drag = {id:event.pointerId, x:event.clientX, y:event.clientY, left:rect.left, top:rect.top};
   fly.setPointerCapture(event.pointerId);
 });
 fly.addEventListener('pointermove',event => {
   if (!drag || drag.id !== event.pointerId) return;
   const dx = event.clientX-drag.x;
   const dy = event.clientY-drag.y;
   if (!suppressClick && Math.hypot(dx,dy)<7) return;
   suppressClick = true;
   greeting.hidden = true;
   moveLauncher(drag.left+dx,drag.top+dy);
 });
 fly.addEventListener('lostpointercapture',() => { drag = null; });
 fly.onclick = event => {
   if (event.detail && suppressClick) { suppressClick = false; return; }
   openChat();
 };
 window.addEventListener('resize',() => {
   if (position && !launcher.hidden) moveLauncher(position.x,position.y);
 });
 launcher.querySelector('.ubnb-ai-hide').onclick = () => {
   launcherDismissed = true;
   greeting.hidden = true;
   launcher.hidden = true;
 };
 trigger.onclick = () => {
   launcherDismissed = false;
   syncLauncher();
   if (position && !launcher.hidden) moveLauncher(position.x,position.y);
   openChat();
 };
 launcher.querySelector('[data-accept]').onclick = openChat;
 launcher.querySelector('[data-dismiss]').onclick = () => { greeting.hidden = true; };
 dialog.querySelector('header button').onclick = () => dialog.close();
 dialog.onclose = () => {
   pending?.abort();
   pending = undefined;
   log.replaceChildren();
   field.value = '';
   selectAttachment(null);
   send.disabled = attach.disabled = capture.disabled = remove.disabled = false;
 };
 form.onsubmit = async event => {
   event.preventDefault();
   const message = field.value.trim();
   if (pending || (!message && !attachment)) return;
   const token = staffToken();
   if (!token || await conversationKey(token) !== historyKey || token !== staffToken()) { show('Buka kembali asisten setelah masuk ke UBNB.'); return; }
   if (pending || !dialog.open) return;
   const controller = new AbortController();
   pending = controller;
   send.disabled = attach.disabled = capture.disabled = remove.disabled = true;
   const selected = attachment;
   const transcript = [message,selected ? '📎 '+selected.file.name : ''].filter(Boolean).join('\n');
   show(transcript,true);
   const status = show('Sedang memproses…');
   try {
     const encoded = selected ? await encodeAttachment(selected,controller.signal) : null;
     const response = await fetch('https://skltbmcrqutevmtcxqxj.supabase.co/functions/v1/ubnb-assistant',{
       method:'POST',signal:controller.signal,
       headers:{'Content-Type':'application/json','x-ubnb-staff':token},
       body:JSON.stringify({area,message,attachment:encoded,history:history.slice(-10)}),
     });
     const result = await response.json();
     if (controller.signal.aborted || token !== staffToken()) return;
     status.textContent = result.error || result.reply || 'Jawaban belum tersedia.';
     if (response.ok && result.reply) {
       field.value = '';
       selectAttachment(null);
       history.push({role:'user',content:transcript},{role:'assistant',content:result.reply});
       if (history.length > 20) history.splice(0,history.length-20);
       try { sessionStorage.setItem(historyKey,JSON.stringify(history)); } catch {}
     }
     if (response.ok && area === 'keuangan' && result.financeMenu) {
       const menu = result.financeMenu;
       const target = typeof menu.id === 'string' && /^[a-z-]+$/.test(menu.id)
         ? (menu.id === 'kas-umum' ? app.querySelector('[onclick="openModalMutasiKas()"]')
           : app.querySelector('button.nav-item[data-page="'+menu.id+'"]')) : null;
       if (target && typeof menu.label === 'string') {
         const button = document.createElement('button');
         button.type = 'button';
         button.textContent = 'Buka '+menu.label;
         button.style.cssText = 'cursor:pointer;padding:9px 12px;color:white;background:#0f6e56;border:0;border-radius:8px;font:inherit';
         button.onclick = () => {
           if (token !== staffToken()) { status.textContent = 'Silakan masuk kembali ke UBNB.'; return; }
           dialog.close();
           if (typeof window.closeSidebar === 'function') window.closeSidebar();
           if (menu.id === 'kas-umum' && result.financeDraft) {
             app.dispatchEvent(new CustomEvent('ubnb-finance-cash-draft',{detail:result.financeDraft}));
           } else target.click();
         };
         status.after(button);
         log.scrollTop = log.scrollHeight;
       }
     }
     if (response.ok && Array.isArray(result.rows)) {
       if (!result.rows.length) show(result.kind === 'jual' ? 'Tidak ada penjualan yang cocok.' : 'Tidak ada pembelian pada periode itu.');
       for (const row of result.rows) {
         const detail = ['#'+row.id,row.tanggal ? date.format(new Date(row.tanggal)) : '',result.kind === 'jual' ? row.pelanggan || 'Umum' : row.supplier || 'Tanpa supplier',fmt.format(row.total),row.status ? row.status[0].toUpperCase()+row.status.slice(1) : 'Status belum tercatat'].filter(Boolean).join(' · ');
         const items = Array.isArray(row.barang) ? row.barang.map(item=>item.nama+(item.qty ? ' ×'+item.qty : '')).join(', ') : '';
         show(items ? detail+'\n'+items : detail);
       }
       if (result.rows.length === 100) show('Menampilkan hingga 100 transaksi. Perpendek rentang tanggal untuk memeriksa hasil lainnya.');
     }
   } catch {
     if (!controller.signal.aborted) status.textContent = 'Sambungan ke asisten gagal.';
   } finally {
     if (pending === controller) { pending = undefined; send.disabled = attach.disabled = capture.disabled = remove.disabled = false; }
   }
 };
})();
