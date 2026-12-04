(() => {
 const trigger = document.querySelector('[data-ubnb-assistant]');
 if (!trigger) return;
 const dialog = document.createElement('dialog');
 dialog.style.cssText = 'position:fixed;inset:0;margin:auto;width:min(90vw,460px);max-height:82dvh;border:1px solid #c6ded2;border-radius:16px;padding:16px;background:white;color:#172920';
 dialog.setAttribute('aria-labelledby','ubnb-assistant-title');
 dialog.innerHTML = '<header style="display:flex;justify-content:space-between"><strong id="ubnb-assistant-title">Asisten UBNB</strong><button type="button">Tutup</button></header><p>Warung dan Kasir</p><div role="log" style="max-height:44dvh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere"></div><form style="display:grid;gap:8px"><label for="ubnb-ai-question">Pertanyaan</label><textarea id="ubnb-ai-question" rows="2" required maxlength="1500" placeholder="Contoh: penjualan terakhir ke Angripti"></textarea><button type="submit" style="background:#0f6e56;color:white;padding:8px;border:0;border-radius:8px">Kirim</button></form>';
 document.body.append(dialog);
 const log = dialog.querySelector('[role=log]');
 const form = dialog.querySelector('form');
 const field = form.querySelector('textarea');
 const send = form.querySelector('button');
 let pending;
 let history = [];
 let historyKey;
 const staffToken = () => localStorage.getItem('ubnb_secure_staff');
 async function conversationKey(token) {
   if (!token) return null;
   const digest = new Uint8Array(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(token)));
   return 'ubnb-assistant-history:'+Array.from(digest,byte=>byte.toString(16).padStart(2,'0')).join('');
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
 trigger.onclick = async () => {
   const token = staffToken();
   const key = await conversationKey(token);
   if (token !== staffToken() || dialog.open) return;
   historyKey = key;
   history = [];
   if (key) {
     try {
       const stored = JSON.parse(sessionStorage.getItem(key) || '[]');
       if (Array.isArray(stored)) history = stored.slice(-20);
     } catch {}
   }
   log.replaceChildren();
   for (const message of history) show(message.content,message.role==='user');
   if (typeof window.closeSidebar === 'function') window.closeSidebar();
   dialog.showModal();
 };
 dialog.querySelector('header button').onclick = () => dialog.close();
 dialog.onclose = () => {
   pending?.abort();
   pending = undefined;
   log.replaceChildren();
   field.value = '';
   send.disabled = false;
 };
 form.onsubmit = async event => {
   event.preventDefault();
   const message = field.value.trim();
   if (pending || !message) return;
   const token = staffToken();
   if (!token || await conversationKey(token) !== historyKey || token !== staffToken()) { show('Buka kembali asisten setelah masuk ke UBNB.'); return; }
   if (pending || !dialog.open) return;
   const controller = new AbortController();
   pending = controller;
   send.disabled = true;
   field.value = '';
   show(message,true);
   const status = show('Sedang memproses…');
   try {
     const response = await fetch('https://skltbmcrqutevmtcxqxj.supabase.co/functions/v1/ubnb-assistant',{
       method:'POST',signal:controller.signal,
       headers:{'Content-Type':'application/json','x-ubnb-staff':token},
       body:JSON.stringify({message,history:history.slice(-10)}),
     });
     const result = await response.json();
     if (controller.signal.aborted || token !== staffToken()) return;
     status.textContent = result.error || result.reply || 'Jawaban belum tersedia.';
     if (response.ok && result.reply) {
       history.push({role:'user',content:message},{role:'assistant',content:result.reply});
       if (history.length > 20) history.splice(0,history.length-20);
       try { sessionStorage.setItem(historyKey,JSON.stringify(history)); } catch {}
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
     if (pending === controller) { pending = undefined; send.disabled = false; }
   }
 };
})();
