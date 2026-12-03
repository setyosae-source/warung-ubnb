(() => {
 const trigger = document.querySelector('[data-ubnb-assistant]');
 if (!trigger) return;
 const dialog = document.createElement('dialog');
 dialog.style.cssText = 'position:fixed;inset:0;margin:auto;width:min(90vw,460px);max-height:82dvh;border:1px solid #c6ded2;border-radius:16px;padding:16px;background:white;color:#172920';
 dialog.setAttribute('aria-labelledby','ubnb-assistant-title');
 dialog.innerHTML = '<header style="display:flex;justify-content:space-between"><strong id="ubnb-assistant-title">Asisten UBNB</strong><button type="button">Tutup</button></header><p>Riwayat Beli · Uji coba baca</p><div role="log" style="max-height:44dvh;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere"></div><form style="display:grid;gap:8px"><label for="ubnb-ai-question">Pertanyaan</label><textarea id="ubnb-ai-question" rows="2" required maxlength="1500" placeholder="Contoh: tampilkan pembelian hari ini"></textarea><button type="submit" style="background:#0f6e56;color:white;padding:8px;border:0;border-radius:8px">Kirim</button></form>';
 document.body.append(dialog);
 const log = dialog.querySelector('[role=log]');
 const form = dialog.querySelector('form');
 const field = form.querySelector('textarea');
 const send = form.querySelector('button');
 let pending;
 const fmt = new Intl.NumberFormat('id-ID',{style:'currency',currency:'IDR',maximumFractionDigits:0});
 const date = new Intl.DateTimeFormat('id-ID',{dateStyle:'medium',timeZone:'Asia/Jakarta'});
 function show(text) {
   const p = document.createElement('p');
   p.textContent = text;
   log.append(p);
   log.scrollTop = log.scrollHeight;
   return p;
 }
 trigger.onclick = () => {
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
   const token = localStorage.getItem('ubnb_secure_staff');
   if (!token) { show('Silakan masuk kembali ke UBNB.'); return; }
   const controller = new AbortController();
   pending = controller;
   send.disabled = true;
   field.value = '';
   show(message);
   const status = show('Sedang memproses…');
   try {
     const response = await fetch('https://skltbmcrqutevmtcxqxj.supabase.co/functions/v1/ubnb-assistant',{
       method:'POST',signal:controller.signal,
       headers:{'Content-Type':'application/json','x-ubnb-staff':token},
       body:JSON.stringify({message}),
     });
     const result = await response.json();
     if (controller.signal.aborted) return;
     status.textContent = result.error || result.reply || 'Jawaban belum tersedia.';
     if (response.ok && Array.isArray(result.rows)) {
       if (!result.rows.length) show('Tidak ada pembelian pada periode itu.');
       for (const row of result.rows) show(['#'+row.id,date.format(new Date(row.tanggal)),row.supplier || 'Tanpa supplier',fmt.format(row.total),row.status || 'Status belum tercatat'].join(' · '));
       if (result.rows.length === 100) show('Menampilkan hingga 100 pembelian. Perpendek rentang tanggal untuk memeriksa hasil lainnya.');
     }
   } catch {
     if (!controller.signal.aborted) status.textContent = 'Sambungan ke asisten gagal.';
   } finally {
     if (pending === controller) { pending = undefined; send.disabled = false; }
   }
 };
})();
