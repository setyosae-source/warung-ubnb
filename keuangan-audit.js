/* Keuangan UBNB - reconciliation and posted-journal reports, 2026-11-28. */
(function(){
'use strict';
const version='2026.11.29-R27';
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const num=v=>Number(v)||0;
const money=v=>`${num(v)<0?'−':''}Rp ${Math.abs(num(v)).toLocaleString('id-ID')}`;
const today=()=>new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Jakarta'}).format(new Date());
const agreedCutoff='2026-11-28';
let cutoff=agreedCutoff, recon=[], reconLoaded=false, reconError='', lastRows={};
const plGroups=new Set(['pendapatan','hpp','biaya','zakat']);
const selectedDate=y=>Math.min(Number(y),9999)+'-'+(String(cutoff).startsWith(y+'-')?cutoff.slice(5):Number(y)<Number(cutoff.slice(0,4))?'12-31':'01-01');
function ledger(y,dateOverride=null){
 const end=dateOverride||selectedDate(y), start=y+'-01-01';
 const heads=new Map((D.jurnal_umum||[]).filter(j=>j.status==='posted'&&j.tanggal<=end&&(Number(y)>=2026?(j.referensi==='NERACA-2025'||j.tanggal>= '2026-01-01'):(j.referensi==='NERACA-'+y))).map(j=>[j.id,j]));
 const coa=new Map((D.coa||[]).map(c=>[c.id,c]));
 const balances=new Map(), yearly=new Map(), unitAdjust={Warung:0,PPOB:0}, revenueAdjust={Warung:0,'Organisasi / lainnya':0};
 for(const d of D.jurnal_detail||[]){
  const j=heads.get(d.jurnal_id),c=coa.get(d.coa_id);if(!j||!c)continue;
  const v=num(d.debit)-num(d.kredit);balances.set(c.kode,(balances.get(c.kode)||0)+v);
  if(j.tanggal>=start&&plGroups.has(c.kelompok)){
   yearly.set(c.kode,(yearly.get(c.kode)||0)+v);
   // Admin of store improvement belongs to Warung, ordinary bank top-up fees to PPOB.
   if(c.kode==='4-401'&&String(j.referensi||'').startsWith('AUD2-WRG-OVERPAY-')){revenueAdjust.Warung-=v;revenueAdjust['Organisasi / lainnya']+=v;}
   if(c.kode==='6-113'&&String(j.referensi||'').startsWith('FIN-PW4-WORKS-')){unitAdjust.Warung-=v;unitAdjust.PPOB+=v;}
  }
 }
 const accounts=[...balances].map(([kode,saldo])=>({...D.coa.find(c=>c.kode===kode),saldo})).sort((a,b)=>a.kode.localeCompare(b.kode));
 const income=[...yearly].map(([kode,saldo])=>({...D.coa.find(c=>c.kode===kode),saldo})).sort((a,b)=>a.kode.localeCompare(b.kode));
 const sum=group=>accounts.filter(c=>c.kelompok===group).reduce((s,c)=>s+c.saldo,0);
 const profit=-income.reduce((s,c)=>s+c.saldo,0);
 const assets=sum('aktiva_lancar')+sum('aktiva_tetap'),liabilities=-sum('kewajiban'),equity=-sum('modal');
 const stats={};for(const n of ['Warung','PPOB','BMT','Laundry','Kerja Sama Servis - Pak Larjo','Organisasi / lainnya'])stats[n]={revenue:0,hpp:0,cost:0,gross:0,net:0};
 for(const c of income){let u='Organisasi / lainnya';if(['4-101','5-101','6-101','6-114'].includes(c.kode))u='Warung';else if(['4-201','4-403','5-201','6-113'].includes(c.kode))u='PPOB';else if(['4-301','4-302','5-302','6-102','6-107'].includes(c.kode))u='BMT';else if(c.kode==='4-402')u='Laundry';else if(c.kode==='4-404')u='Kerja Sama Servis - Pak Larjo';
  if(c.kelompok==='pendapatan')stats[u].revenue-=c.saldo;else if(c.kelompok==='hpp')stats[u].hpp+=c.saldo;else stats[u].cost+=c.saldo;
 }
 const units={};for(const [n,u] of Object.entries(stats)){u.cost-=unitAdjust[n]||0;u.revenue+=revenueAdjust[n]||0;u.gross=u.revenue-u.hpp;u.net=u.gross-u.cost;units[n]=u.net;}
 const totals=Object.values(stats).reduce((t,u)=>({revenue:t.revenue+u.revenue,hpp:t.hpp+u.hpp,gross:t.gross+u.gross,cost:t.cost+u.cost,net:t.net+u.net}),{revenue:0,hpp:0,gross:0,cost:0,net:0});
 const cash=accounts.filter(c=>/^1-10\d$/.test(c.kode)||['1-110','1-131','1-132','1-133','1-134','1-135'].includes(c.kode)).reduce((s,c)=>s+c.saldo,0);
 return {year:y,end,accounts,income,profit,assets,liabilities,equity,units,stats,totals,cash,difference:assets-liabilities-equity-profit,balances};
}
function validData(){if(window.financeLoadError||!D.jurnal_umum.length||!D.coa.length)throw Error('Jurnal belum lengkap. Muat ulang sebelum membaca laporan.');}
function tbl(headers,rows){return '<div class="tbl-wrap"><table class="tbl"><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+'</tr></thead><tbody>'+rows.map(r=>'<tr'+(/^(TOTAL|LABA |SELISIH)/.test(String(r[0]))?' class="row-subtotal"':'')+'>'+r.map((v,i)=>'<td'+(/^[-−]?Rp\s/.test(String(v))?' class="rp"':'')+'>'+v+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';}
function context(m){return `<div class="card"><strong>Laporan sementara berbasis jurnal posted · ${version}</strong><p>Per ${esc(m.end)}. Saldo awal memakai NERACA-2025, ditambah mutasi jurnal 2026; rekap laba rugi 2025 tidak dijumlahkan kembali. SHU dan ukhro laba 2025 mengurangi ekuitas. Kas fisik masih direkonsiliasi.</p><label class="no-print">Tanggal batas laporan <input type="date" value="${esc(m.end)}" onchange="FinanceAudit.setCutoff(this.value)"></label></div>`;}

const retainedCodes=new Set(['2-201','3-103','3-106']);
function reportHeads(m){
 return new Map((D.jurnal_umum||[]).filter(j=>j.status==='posted'&&j.tanggal<=m.end&&(Number(m.year)>=2026?(j.referensi==='NERACA-2025'||j.tanggal>='2026-01-01'):j.referensi==='NERACA-'+m.year)).map(j=>[j.id,j]));
}
function equityMovement(m){
 const heads=reportHeads(m),coa=new Map(D.coa.map(c=>[c.id,c])),start=m.year+'-01-01';
 let opening=0,shu=0,ukhro=0,adjustments=0;
 for(const d of D.jurnal_detail||[]){
  const j=heads.get(d.jurnal_id),c=coa.get(d.coa_id);if(!j||!c||!retainedCodes.has(c.kode))continue;
  const value=num(d.kredit)-num(d.debit);if(j.tanggal<start){opening+=value;continue;}
  if(String(j.referensi||'').startsWith('FIN-SHU-MPPS-'))shu+=value;
  else if(String(j.referensi||'').startsWith('FIN-UKHRO-'))ukhro+=value;
  else adjustments+=value;
 }
 const ending=m.accounts.filter(c=>retainedCodes.has(c.kode)).reduce((s,c)=>s-c.saldo,0);
 const capital=m.accounts.filter(c=>c.kelompok==='modal'&&!retainedCodes.has(c.kode));
 const check=opening+shu+ukhro+adjustments-ending;
 return {opening,shu,ukhro,adjustments,ending,capital,reserve:-num(m.balances.get('3-106')),difference:check};
}
function equityRows(m){
 if(Number(m.year)<2026)return m.accounts.filter(c=>c.kelompok==='modal'&&c.saldo!==0).map(c=>[c.kode+' '+c.nama,-c.saldo]).concat([['Laba berjalan '+m.year,m.profit]]);
 const e=equityMovement(m),rows=e.capital.filter(c=>c.saldo!==0).map(c=>[c.kode+' '+c.nama,-c.saldo]);
 rows.push(['Akumulasi saldo laba sebelumnya setelah pembagian',e.ending],['Laba berjalan '+m.year,m.profit]);
 return rows;
}
function shuTimingText(m){
 const year=Number(m.year);
 return 'SHU yang dibayarkan pada '+year+' bersumber dari laba yang sudah diterima menjadi kas sampai akhir '+(year-1)+'. Penerimaan laba selama '+year+', termasuk angsuran margin akad lama, masuk perhitungan SHU '+(year+1)+'; bukan sumber pembagian SHU '+year+'. Realisasi tidak menjadi laba baru lagi. Jumlah yang akan dibagikan tetap mengikuti penetapan, cadangan dan hak pemodal.';
}
function equityMovementRows(m){
 const e=equityMovement(m),rows=[['Akumulasi saldo laba awal '+m.year,e.opening],['SHU dibayar '+m.year+' — laba diterima sampai '+(Number(m.year)-1),e.shu],['Ukhro yang dibayarkan',e.ukhro]];
 if(e.adjustments)rows.push(['Penyesuaian dan reklasifikasi saldo laba',e.adjustments]);
 rows.push(['Akumulasi saldo laba sebelumnya setelah pembagian',e.ending]);
 return rows;
}
function equityHtml(m){
 const e=equityMovement(m);
 const rows=equityRows(m).map(([label,value])=>bsValueRow(label,value,'bs-account')).join('');
 const note=Number(m.year)>=2026?'<p class="pl-hint">Akumulasi saldo laba sebelumnya sudah termasuk cadangan pengembangan '+money(e.reserve)+'. Saldo laba bukan seluruhnya uang kas yang siap dibagikan.</p><p class="pl-hint">'+esc(shuTimingText(m))+'</p><details class="bs-notes"><summary>Penjelasan saldo laba dan pembagian SHU</summary>'+equityMovementRows(m).map(([label,value])=>bsValueRow(label,value,'bs-account')).join('')+bsValueRow('Selisih rekonsiliasi saldo laba',e.difference,'bs-subtotal')+'<details><summary>Rincian akun ekuitas</summary>'+bsGroup(m,'modal','Saldo akun setelah pembagian',-1)+'</details></details>':'';
 return '<div class="card bs-section"><h3>Ekuitas</h3>'+rows+bsValueRow('TOTAL EKUITAS',m.equity+m.profit,'bs-total')+note+'</div>';
}
function marginRealization(m){
 const heads=reportHeads(m),coa=new Map(D.coa.map(c=>[c.id,c])),akad=new Map((D.bmt_akad||[]).map(a=>[Number(a.id),a])),payments=new Map((D.bmt_angsuran||[]).map(a=>[Number(a.id),a])),start=m.year+'-01-01';
 const result={openingOld:0,newContracts:0,receivedOld:0,receivedNew:0,oldEnd:0,newEnd:0,unclassified:0,lines:[]};
 for(const d of D.jurnal_detail||[]){
  const j=heads.get(d.jurnal_id),c=coa.get(d.coa_id);if(!j||!c)continue;
  const ref=String(j.referensi||''),movement=num(d.debit)-num(d.kredit),formation=ref.match(/^(?:AUD|AUTO)-BMT-MARGIN-(\d+)$/),real=ref.match(/^AUD-BMT-REAL-(\d+)$/);
  if(c.kode==='1-112'&&ref==='NERACA-2025'){result.openingOld+=movement;continue;}
  if(c.kode==='1-112'&&formation){
   const a=akad.get(Number(formation[1]));if(!a){result.unclassified++;continue;}
   if(a.tanggal_akad<start)result.openingOld+=movement;else result.newContracts+=movement;
   continue;
  }
  // These source entries measure received margin; their policy reversals prevent recognition as new income.
  if(c.kode==='4-301'&&real){
   const p=payments.get(Number(real[1])),a=p&&akad.get(Number(p.akad_id));
   if(!p||!a){result.unclassified++;continue;}
   const received=-movement;
   if(j.tanggal<start){result.openingOld-=received;continue;}
   const old=a.tanggal_akad<start;if(old)result.receivedOld+=received;else result.receivedNew+=received;
   result.lines.push([j.tanggal,a.no_akad||String(a.id),old?'Akad sebelum '+m.year:'Akad '+m.year,p.id,received,j.id]);
  }
 }
 result.oldEnd=result.openingOld-result.receivedOld;result.newEnd=result.newContracts-result.receivedNew;
 result.receivable=num(m.balances.get('1-112'));result.difference=result.oldEnd+result.newEnd-result.receivable;
 result.reconciled=result.unclassified===0&&Math.abs(result.difference)<0.01;
 result.lines.sort((a,b)=>a[0].localeCompare(b[0])||a[3]-b[3]);return result;
}
function realizationRows(m){
 if(Number(m.year)<2026)return [];
 const r=marginRealization(m),rows=[
 ['Margin akad sebelum '+m.year+' — saldo piutang awal',r.openingOld],
 ['Realisasi selama '+m.year+' dari akad sebelum '+m.year,r.receivedOld],
 ['Sisa piutang margin akad sebelum '+m.year,r.oldEnd],
 ['Margin akad '+m.year+' yang dibentuk',r.newContracts],
 ['Realisasi selama '+m.year+' dari akad '+m.year,r.receivedNew],
 ['Sisa piutang margin akad '+m.year,r.newEnd],
 ['Total sisa piutang margin menurut jurnal',r.receivable],
 ['Selisih rekonsiliasi piutang margin',r.difference]];
 if(r.unclassified)rows.push(['Baris realisasi/akad belum teridentifikasi',r.unclassified]);
 return rows;
}
function realizationHtml(m){
 if(Number(m.year)<2026)return '';
 const r=marginRealization(m),values=realizationRows(m),old=values.slice(0,3),current=values.slice(3,6);
 const block=(title,rows)=>'<div class="bs-group"><h4>'+esc(title)+'</h4>'+rows.map(([label,value])=>bsValueRow(label,value,'bs-account')).join('')+'</div>';
 return '<div class="card bs-section"><h3>Realisasi dan piutang margin pembiayaan</h3><p class="pl-hint">Per '+esc(m.end)+'. Saat angsuran margin diterima, realisasi bertambah dan piutang berkurang. Penerimaan ini tidak menjadi laba baru lagi, dan bukan tambahan aset di luar kas serta piutang pada neraca.</p><p class="pl-hint">'+esc(shuTimingText(m))+'</p>'+
 block('Akad sebelum '+m.year,old)+block('Akad '+m.year,current)+bsValueRow('Total sisa piutang margin menurut jurnal',r.receivable,'bs-total')+bsValueRow('Selisih rekonsiliasi piutang margin',r.difference,'bs-subtotal')+
 '<p class="pl-hint">'+(r.reconciled?'Rincian cocok dengan akun piutang margin.':'Rincian belum lengkap atau belum cocok dengan akun piutang margin; jangan gunakan sebagai angka SHU final.')+' Realisasi adalah penerimaan margin, belum otomatis merupakan seluruh SHU yang boleh dibagikan. Cadangan, pembagian sebelumnya dan hak pemodal diperhitungkan dalam keputusan SHU.</p></div>';
}

function bsRows(m){const rows=[];
 const section=(group,title,sign)=>{rows.push([title,'']);for(const c of m.accounts.filter(c=>c.kelompok===group&&c.saldo!==0)){const name=c.kode==='2-201'?'Saldo laba lintas periode setelah pembagian':c.kode==='3-103'?'Laba tahun 2025 dibawa ke 2026':c.nama;rows.push([c.kode+' '+name,sign*c.saldo]);}};
 section('aktiva_lancar','ASET LANCAR',1);section('aktiva_tetap','ASET TETAP',1);rows.push(['TOTAL ASET',m.assets]);
 section('kewajiban','KEWAJIBAN',-1);rows.push(['TOTAL KEWAJIBAN',m.liabilities]);
 rows.push(['EKUITAS',''],...equityRows(m),['TOTAL EKUITAS',m.equity+m.profit],['TOTAL KEWAJIBAN + EKUITAS',m.liabilities+m.equity+m.profit],['SELISIH: ASET − (KEWAJIBAN + EKUITAS)',m.difference],['Catatan cadangan pengembangan (sudah termasuk saldo laba)',equityMovement(m).reserve],['Periode pembagian SHU',shuTimingText(m)]);return rows;}
function plUnit(c,j){
 if(c.kode==='4-401'&&String(j.referensi||'').startsWith('AUD2-WRG-OVERPAY-'))return 'Warung';
 if(c.kode==='6-113'&&String(j.referensi||'').startsWith('FIN-PW4-WORKS-'))return 'Warung';
 if(['4-101','5-101','6-101','6-114'].includes(c.kode))return 'Warung';
 if(['4-201','4-403','5-201','6-113'].includes(c.kode))return 'PPOB';
 if(['4-301','4-302','5-302','6-102','6-107'].includes(c.kode))return 'BMT';
 if(c.kode==='4-402')return 'Laundry';
 if(c.kode==='4-404')return 'Kerja Sama Servis - Pak Larjo';
 return 'Organisasi / lainnya';
}
function plDetails(m){
 const heads=new Map((D.jurnal_umum||[]).filter(j=>j.status==='posted'&&j.tanggal>=m.year+'-01-01'&&j.tanggal<=m.end).map(j=>[j.id,j]));
 const coa=new Map((D.coa||[]).map(c=>[c.id,c])),units={};
 for(const n of Object.keys(m.stats))units[n]=new Map();
 for(const d of D.jurnal_detail||[]){
  const j=heads.get(d.jurnal_id),c=coa.get(d.coa_id);if(!j||!c||!plGroups.has(c.kelompok))continue;
  const unit=plUnit(c,j),kind=c.kelompok==='pendapatan'?'revenue':c.kelompok==='hpp'?'hpp':'cost',value=(kind==='revenue'?-1:1)*(num(d.debit)-num(d.kredit));
  if(!value)continue;
  let a=units[unit].get(c.kode);if(!a){a={kode:c.kode,nama:c.kode==='4-401'&&unit==='Warung'?'Pendapatan Lain-lain Warung - Kelebihan Pembayaran':c.nama,kind,total:0,lines:[]};units[unit].set(c.kode,a);}
  a.total+=value;a.lines.push({id:d.id,journalId:j.id,date:j.tanggal,number:j.no_jurnal||'#'+j.id,reference:j.referensi||'',description:j.keterangan||'',debit:num(d.debit),credit:num(d.kredit),value});
 }
 for(const [n,accounts] of Object.entries(units)){
  units[n]=[...accounts.values()].sort((a,b)=>a.kode.localeCompare(b.kode));
  const actual={revenue:0,hpp:0,cost:0};for(const a of units[n]){actual[a.kind]+=a.total;a.lines.sort((a,b)=>a.date.localeCompare(b.date)||a.journalId-b.journalId||num(a.id)-num(b.id));}
  for(const kind of Object.keys(actual))if(Math.abs(actual[kind]-m.stats[n][kind])>0.01)throw Error('Rincian akun '+n+' belum sama dengan ringkasan; muat ulang data.');
 }
 return units;
}
function plAccountHtml(a){
 return '<div class="pl-account-name"><span class="pl-code">'+esc(a.kode)+'</span> '+esc(a.nama)+'</div><details class="pl-source"><summary>Transaksi ('+a.lines.length+')</summary><p class="pl-hint">Nilai negatif mengurangi kelompok akun ini; jurnal pembalik tetap ditampilkan.</p>'+tbl(['Tanggal / jurnal','Keterangan / referensi','Debit','Kredit','Nilai laporan'],a.lines.map(l=>[esc(l.date)+'<br>'+esc(l.number)+'<br><small>ID jurnal #'+l.journalId+' · baris #'+esc(l.id)+'</small>',esc(l.description)+(l.reference?'<br><small>'+esc(l.reference)+'</small>':''),money(l.debit),money(l.credit),money(l.value)]))+'</details>';
}
function plUnitTable(accounts,u){
 const rows=[];
 for(const [kind,title,total] of [['revenue','PENDAPATAN',u.revenue],['hpp','HPP',u.hpp],['cost','BIAYA DAN BEBAN',u.cost]]){
  if(kind==='cost')rows.push(['LABA KOTOR',money(u.gross)]);
  rows.push(['<strong>'+title+'</strong>','']);
  const selected=accounts.filter(a=>a.kind===kind);
  for(const account of selected)rows.push([plAccountHtml(account),money(account.total)]);
  if(!selected.length)rows.push(['<span class="pl-hint">Tidak ada jurnal</span>',money(0)]);
  rows.push(['TOTAL '+title,money(total)]);
 }
 rows.push(['LABA / RUGI BERSIH',money(u.net)]);
 return tbl(['Uraian / akun','Rupiah'],rows);
}
function plRows(m,details=plDetails(m)){
 const rows=[];
 for(const [n,u] of Object.entries(m.stats)){
  rows.push([n.toUpperCase(),'']);
  for(const [kind,title,total] of [['revenue','Pendapatan',u.revenue],['hpp','HPP / beban langsung',u.hpp],['cost','Biaya dan beban',u.cost]]){
   if(kind==='cost')rows.push(['LABA KOTOR SEBELUM BIAYA',u.gross]);
   rows.push([title,'']);for(const a of details[n].filter(a=>a.kind===kind))rows.push([a.kode+' '+a.nama,a.total]);
   rows.push(['TOTAL '+title.toUpperCase(),total]);
  }
  rows.push(['LABA / RUGI BERSIH '+n,u.net]);if(n==='Kerja Sama Servis - Pak Larjo')rows.push(['Catatan','Pendapatan hanya bagian hasil usaha servis yang diterima UB; bukan omzet penuh atau biaya mitra.']);
 }
 rows.push(['REKAP KESELURUHAN UBNB',''],['Total pendapatan',m.totals.revenue],['Total HPP / beban langsung',m.totals.hpp],['LABA KOTOR SEBELUM BIAYA',m.totals.gross],['Total biaya dan beban',m.totals.cost],['LABA BERSIH',m.profit]);return rows;
}
function bsValueRow(label,value,kind='',code=''){
 return '<div class="bs-row '+kind+'"><div class="bs-label">'+(code?'<small>'+esc(code)+'</small> ':'')+esc(label)+'</div><strong class="bs-amount">'+money(value)+'</strong></div>';
}
function bsGroup(m,group,title,sign){
 const accounts=m.accounts.filter(c=>c.kelompok===group&&c.saldo!==0);
 return '<div class="bs-group"><h4>'+esc(title)+'</h4>'+accounts.map(c=>bsValueRow(c.kode==='2-201'?'Saldo laba lintas periode setelah pembagian':c.kode==='3-103'?'Laba tahun 2025 dibawa ke 2026':c.nama,sign*c.saldo,'bs-account',c.kode)).join('')+'</div>';
}
function cutoffChoices(end){
 return '<div class="cutoff-choices no-print"><span>Cutoff laporan:</span>'+[['2026-10-31','31 Okt'],['2026-11-28','28 Nov']].map(([date,label])=>'<button type="button" class="'+(end===date?'selected':'')+'" onclick="FinanceAudit.setCutoff(\''+date+'\')">'+label+'</button>').join('')+'</div>';
}
function bsContext(m){
 return cutoffChoices(m.end)+'<div class="card bs-context"><div class="bs-heading"><strong>Neraca sementara · '+esc(m.year)+'</strong><small>'+esc(version)+'</small></div><label class="bs-date no-print">Posisi per tanggal<input type="date" value="'+esc(m.end)+'" onchange="FinanceAudit.setCutoff(this.value)"></label><details class="bs-notes"><summary>Dasar laporan dan catatan</summary><p>Saldo awal resmi akhir 2025 ditambah jurnal posted sampai tanggal laporan. SHU dan ukhro pembagian laba 2025 mengurangi ekuitas. Saldo kontra-aset ditampilkan negatif. Posisi uang aktual diperiksa melalui Rekonsiliasi Kas.</p><p>Persediaan mengikuti cutoff laporan. STO 27 November menjadi bahan rekonsiliasi mundur untuk cutoff Oktober; penyesuaian November tidak langsung dimasukkan ke Oktober. Nilai persediaan akhir 27 November termasuk stok lokasi lain diterima Setyo untuk laporan sementara 28 November. Renovasi PW4 belum siap dipakai, sehingga disajikan sebagai aset dalam pengerjaan dan belum disusutkan.</p></details></div>';
}
function bmtPolicyText(m){
 return Number(m.year)>=2026?'Dasar laporan manajemen UB mengikuti laporan historis 2025: margin murabahah diakui saat akad; penerimaan angsuran menambah kas dan mengurangi piutang, tanpa mengakui kembali margin yang sama. Penyesuaian transisi ekuitas awal Rp27.934.592 telah dibalik; saldo akun transisi dan margin tangguhan murabahah menjadi nol. Bagi hasil pemodal tetap mengikuti penerimaan sesuai perjanjiannya; akad ijarah mengikuti pencatatan sewa. Dasar ini belum merupakan kesimpulan kepatuhan SAK Syariah. Temuan saldo awal Kelompok 3 Rp100.000 serta alokasi uang muka Aries ditelusuri terpisah; laporan tetap sementara.':'';
}
function bmtPolicyHtml(m){const note=bmtPolicyText(m);return note?'<div class="card bmt-method-note"><strong>Dasar pengakuan margin BMT</strong><p>'+esc(note)+'</p></div>':'';}
function renderBS(y){try{
 validData();const m=ledger(y);lastRows.neraca=bsRows(m);window._neracaData={tahun:y,...m};
 const balanced=Math.abs(m.difference)<0.01;
 document.getElementById('neraca-content').innerHTML=bsContext(m)+
 '<div class="card bs-check"><h3>Ringkasan neraca</h3>'+bsValueRow('Total aset',m.assets,'bs-total')+bsValueRow('Total kewajiban + ekuitas',m.liabilities+m.equity+m.profit,'bs-total')+bsValueRow('Selisih',m.difference,'bs-difference '+(balanced?'is-balanced':'is-unbalanced'))+'<p class="bs-status">'+(balanced?'Seimbang secara matematis.':'Belum seimbang; periksa rincian akun.')+'</p></div>'+
 '<div class="card bs-section"><h3>Aset</h3>'+bsGroup(m,'aktiva_lancar','Aset lancar',1)+bsValueRow('Subtotal aset lancar',m.accounts.filter(c=>c.kelompok==='aktiva_lancar').reduce((s,c)=>s+c.saldo,0),'bs-subtotal')+bsGroup(m,'aktiva_tetap','Aset tetap',1)+bsValueRow('Subtotal aset tetap',m.accounts.filter(c=>c.kelompok==='aktiva_tetap').reduce((s,c)=>s+c.saldo,0),'bs-subtotal')+bsValueRow('TOTAL ASET',m.assets,'bs-total')+'</div>'+
 '<div class="card bs-section"><h3>Kewajiban</h3>'+bsGroup(m,'kewajiban','Rincian kewajiban',-1)+bsValueRow('TOTAL KEWAJIBAN',m.liabilities,'bs-total')+'</div>'+
 equityHtml(m)+
 '<div class="card bs-check"><h3>Pemeriksaan keseimbangan</h3>'+bsValueRow('Total aset',m.assets,'bs-total')+bsValueRow('Total kewajiban + ekuitas',m.liabilities+m.equity+m.profit,'bs-total')+bsValueRow('Selisih',m.difference,'bs-difference '+(balanced?'is-balanced':'is-unbalanced'))+'<p class="bs-status">Selisih nol menunjukkan keseimbangan jurnal. Kecocokan kas fisik tetap diperiksa pada Rekonsiliasi Kas.</p></div>'+realizationHtml(m)+bmtPolicyHtml(m);
 }catch(e){document.getElementById('neraca-content').textContent=e.message;}}
function plContext(m){
 return cutoffChoices(m.end)+'<div class="card pl-context"><div class="pl-context-top"><strong>Laba rugi sementara · '+esc(m.year)+'</strong><small>'+esc(version)+'</small></div><div class="pl-period"><span>Periode 01/01/'+esc(m.year)+' – '+esc(m.end.slice(8,10)+'/'+m.end.slice(5,7)+'/'+m.end.slice(0,4))+'</span><label class="no-print">Sampai tanggal<input type="date" value="'+esc(m.end)+'" onchange="FinanceAudit.setCutoff(this.value)"></label></div><details class="pl-hint"><summary>Dasar laporan</summary><p>Jurnal posted pada tahun dan tanggal yang dipilih, termasuk jurnal pembalik. Biaya bersama organisasi ditampilkan terpisah. SHU dan ukhro pembagian laba 2025 mengurangi ekuitas. Kas aktual masih direkonsiliasi.</p></details></div>';
}
function plSummary(m){
 const t=m.totals;
 return '<div class="card pl-recap"><h3>Rekap per usaha</h3><div class="pl-desktop">'+tbl(['Usaha / alokasi','Pendapatan','HPP','Laba kotor','Biaya','Laba bersih'],Object.entries(m.stats).map(([n,u])=>[esc(n),money(u.revenue),money(u.hpp),money(u.gross),money(u.cost),money(u.net)]).concat([['TOTAL UBNB',money(t.revenue),money(t.hpp),money(t.gross),money(t.cost),money(t.net)]]))+'</div><div class="pl-mobile">'+tbl(['Usaha','Laba / rugi bersih'],Object.entries(m.stats).map(([n,u])=>[esc(n),money(u.net)]).concat([['TOTAL UBNB',money(t.net)]]))+'</div><p class="pl-hint">Rincian pendapatan, HPP, dan biaya beserta akun penyusunnya langsung ditampilkan di bawah.</p></div>';
}
function renderPL(y){try{validData();const m=ledger(y),accounts=plDetails(m);lastRows.labarugi=plRows(m,accounts);window._lrData={tahun:y,labaBersih:m.profit,...m};
 const detail=Object.entries(m.stats).map(([n,u])=>`<div class="card pl-unit"><h3>${esc(n)}</h3>${n==='Kerja Sama Servis - Pak Larjo'?'<p class="pl-hint">Pendapatan hanya bagian hasil usaha servis yang diterima UB dari Pak Larjo; bukan omzet penuh usaha mitra. Biaya mitra tidak dicatat ulang.</p>':''}${plUnitTable(accounts[n],u)}</div>`).join('');
 const t=m.totals;document.getElementById('lr-content').innerHTML=plContext(m)+plSummary(m)+detail+`<div class="card"><h3>Rekap keseluruhan UBNB</h3>${tbl(['Uraian','Rupiah'],[['Total pendapatan',money(t.revenue)],['Total HPP / beban langsung',money(t.hpp)],['LABA KOTOR SEBELUM BIAYA',money(t.gross)],['Total biaya dan beban',money(t.cost)],['LABA BERSIH UBNB',money(m.profit)]])}<p>Laundry berdasarkan komisi. Kerja sama servis Pak Larjo hanya mencatat bagian hasil usaha UB. Pendapatan lain-lain Warung berasal dari kelebihan pembayaran pelanggan. Admin renovasi PW4 masuk Warung; admin top-up biasa masuk PPOB. Seluruh nilai memperhitungkan jurnal pembalik. Renovasi PW4 belum siap dipakai; dicatat sebagai aset dalam pengerjaan dan belum disusutkan. SHU dan ukhro pembagian laba 2025 tidak menjadi biaya 2026. Laba nol tanpa transaksi belum membuktikan unit tidak beroperasi.</p><details><summary>Rincian akun konsolidasi</summary>${tbl(['Akun','Rupiah'],m.income.filter(c=>c.saldo!==0).map(c=>[esc(c.kode+' '+c.nama),money(c.kelompok==='pendapatan'?-c.saldo:c.saldo)]))}</details></div>`+realizationHtml(m)+bmtPolicyHtml(m);
 }catch(e){document.getElementById('lr-content').textContent=e.message;}}
function exportReport(kind){if(!window.XLSX)return toast('Excel belum tersedia',true);try{validData();}catch(e){return toast(e.message,true);}const y=Number(document.getElementById(kind==='neraca'?'neraca-tahun':'lr-tahun').value),m=ledger(y);lastRows[kind]=kind==='neraca'?bsRows(m):plRows(m);const rows=[[kind==='neraca'?'NERACA UBNB':'LABA RUGI UBNB'],['Per',m.end],['Status','Sementara; jurnal posted'],[],...lastRows[kind]];const ws=XLSX.utils.aoa_to_sheet(rows);ws['!cols']=[{wch:65},{wch:24}];for(const [key,cell] of Object.entries(ws))if(cell&&typeof cell.v==='number')cell.z='#,##0;(#,##0);"-"';const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,kind==='neraca'?'Neraca':'Laba Rugi');if(kind==='labarugi'){
 const details=plDetails(m);
 const accountRows=[['Laba rugi per akun','Per '+m.end],['Usaha','Kelompok','Kode akun','Nama akun','Nilai','Baris jurnal']];
 const sourceRows=[['Sumber laba rugi','Per '+m.end],['Usaha','Kelompok','Kode akun','Nama akun','Tanggal','ID jurnal','Nomor jurnal','Referensi','Keterangan','ID baris','Debit','Kredit','Nilai laporan']];
 const names={revenue:'Pendapatan',hpp:'HPP / beban langsung',cost:'Biaya dan beban'};
 for(const [unit,accounts] of Object.entries(details))for(const a of accounts){
  accountRows.push([unit,names[a.kind],a.kode,a.nama,a.total,a.lines.length]);
  for(const l of a.lines)sourceRows.push([unit,names[a.kind],a.kode,a.nama,l.date,l.journalId,l.number,l.reference,l.description,l.id,l.debit,l.credit,l.value]);
 }
 for(const [name,data,widths] of [['Rincian Akun',accountRows,[25,24,12,40,22,14]],['Sumber Jurnal',sourceRows,[25,24,12,40,14,12,24,35,60,12,22,22,22]]]){
  const sheet=XLSX.utils.aoa_to_sheet(data);sheet['!cols']=widths.map(wch=>({wch}));
  const columns=name==='Rincian Akun'?[4]:[10,11,12];for(let r=2;r<data.length;r++)for(const c of columns){const cell=sheet[XLSX.utils.encode_cell({r,c})];if(cell)cell.z='#,##0;(#,##0);"-"';}
  XLSX.utils.book_append_sheet(wb,sheet,name);
 }
}
if(bmtPolicyText(m)){
 const noteSheet=XLSX.utils.aoa_to_sheet([
 ['Dasar pengakuan margin BMT'],['Per',m.end],
 ['Dasar laporan','Laporan manajemen UB: margin murabahah diakui saat akad, konsisten dengan laporan historis2025.'],
 ['Angsuran','Menambah kas dan mengurangi piutang; margin akad tidak diakui kembali.'],
 ['Saldo penyesuaian ekuitas awal',num(m.balances.get('3-104'))],
 ['Saldo margin ditangguhkan',-num(m.balances.get('1-114'))],
 ['Periode penerimaan dan pembagian SHU',shuTimingText(m)],
 ['Bagi hasil pemodal','Tetap berdasarkan penerimaan sesuai perjanjian; tidak disamakan dengan laba akad.'],
 ['Ijarah','Tetap mengikuti pencatatan sewa; perubahan ini hanya untuk murabahah.'],
 ['Temuan saldo awal','Kelompok3: angsuran2025 benarRp1.540.000, berbedaRp100.000 dari laporan lama; alokasi DP Aries ditelusuri terpisah.'],
 ['Status',bmtPolicyText(m)]
 ]);noteSheet['!cols']=[{wch:32},{wch:105}];XLSX.utils.book_append_sheet(wb,noteSheet,'Catatan BMT');
}
if(Number(m.year)>=2026){
 const er=[['Pergerakan ekuitas','Per '+m.end],['Uraian','Rupiah'],...equityMovementRows(m),['Cadangan pengembangan (termasuk saldo laba)',equityMovement(m).reserve],['Selisih rekonsiliasi saldo laba',equityMovement(m).difference],['Periode pembagian SHU',shuTimingText(m)]];
 const rr=[['Realisasi dan piutang margin','Per '+m.end],['Uraian','Rupiah'],...realizationRows(m),['Periode pembagian SHU',shuTimingText(m)],['Catatan','Realisasi menambah kas dan mengurangi piutang; tidak menambah laba atau ekuitas kembali. Bukan angka SHU final.']];
 const mr=[['Sumber realisasi margin','Per '+m.end],['Tanggal','Nomor akad','Kelompok akad','ID angsuran','Margin diterima','ID jurnal sumber'],...marginRealization(m).lines];
 for(const [name,data]of [['Pergerakan Ekuitas',er],['Realisasi Margin',rr],['Sumber Realisasi',mr]]){
  const sh=XLSX.utils.aoa_to_sheet(data);sh['!cols']=name==='Sumber Realisasi'?[{wch:14},{wch:26},{wch:24},{wch:15},{wch:22},{wch:18}]:[{wch:78},{wch:30}];
  for(const cell of Object.values(sh))if(cell&&typeof cell.v==='number')cell.z='#,##0;(#,##0);"-"';
  XLSX.utils.book_append_sheet(wb,sh,name);
 }
}
XLSX.writeFile(wb,`UBNB_${kind}_${m.end}.xlsx`);}
function setReportCutoff(v){
 if(!/^\d{4}-\d{2}-\d{2}$/.test(v)||!Number.isFinite(Date.parse(v+'T12:00:00Z'))||new Date(v+'T12:00:00Z').toISOString().slice(0,10)!==v)return;
 cutoff=v;lastRows={};window._neracaData=null;window._lrData=null;
 for(const id of ['dash-tahun','neraca-tahun','lr-tahun']){const el=document.getElementById(id);if(el){if(![...el.options].some(o=>o.value===v.slice(0,4)))el.add(new Option(v.slice(0,4),v.slice(0,4)));el.value=v.slice(0,4);}}
 updateCutoffTitles();refreshReports();
}
function updateCutoffTitles(){
 const label=cutoff.slice(8,10)+'/'+cutoff.slice(5,7)+'/'+cutoff.slice(0,4);
 for(const name of ['dashboard','neraca','labarugi'])if(PAGE_TITLES[name])PAGE_TITLES[name].sub='Cutoff '+label+' · '+version;
 const active=document.querySelector('.page.active')?.id?.replace('page-','');
 if(['dashboard','neraca','labarugi'].includes(active)){const el=document.getElementById('topbar-subtitle');if(el)el.textContent=PAGE_TITLES[active].sub;}
}
function refreshReports(){renderDashboard();const active=document.querySelector('.page.active')?.id;if(active==='page-neraca')renderNeraca();if(active==='page-labarugi')renderLabaRugi();if(active==='page-rekonsiliasi')renderRecon();if(active==='page-kas'){renderKasKu();renderKasSummaryKu();}}
window.financeFetchAll=async function(q){const rows=[];for(let offset=0;;offset+=500){const r=await q.range(offset,offset+499);if(r.error)throw r.error;rows.push(...(r.data||[]));if((r.data||[]).length<500)return rows;}};
const oldSaldo=getSaldoAkun;getSaldoAkun=function(k,y){if(Number(y)<2026)return oldSaldo(k,y);const c=D.coa.find(c=>c.kode===k);const v=ledger(y).balances.get(k)||0;return c?.jenis==='kredit'?-v:v;};
const oldProfit=hitungLabaBersih;hitungLabaBersih=function(y){return Number(y)>=2026?ledger(y).profit:oldProfit(y);};
const oldBS=renderNeraca,oldPL=renderLabaRugi,oldEN=exportNeraca,oldEL=exportLR;
renderNeraca=function(){const y=Number(document.getElementById('neraca-tahun').value);const group=document.getElementById('bs-compare-group');if(group)group.hidden=y>=2026;const b=document.getElementById('neraca-banding');if(b){b.disabled=y>=2026;b.title=y>=2026?'Perbandingan neraca tersedia pada Analisis Deviasi':'';}return y>=2026?renderBS(y):oldBS();};
renderLabaRugi=function(){const y=Number(document.getElementById('lr-tahun').value);const group=document.getElementById('lr-compare-group');if(group)group.hidden=y>=2026;const b=document.getElementById('lr-banding');if(b){b.disabled=y>=2026;b.title=y>=2026?'Pilih tahun2025 untuk membaca laporan historis; laporan2026 memakai jurnal yang diaudit':'';}return y>=2026?renderPL(y):oldPL();};
exportNeraca=function(){return Number(document.getElementById('neraca-tahun').value)>=2026?exportReport('neraca'):oldEN();};
exportLR=function(){return Number(document.getElementById('lr-tahun').value)>=2026?exportReport('labarugi'):oldEL();};
const oldDash=renderDashboard;renderDashboard=function(){const y=Number(document.getElementById('dash-tahun')?.value);if(y<2026)return oldDash();try{validData();const m=ledger(y);document.getElementById('dash-stats').innerHTML=[['Kas buku',m.cash],['Total aset',m.assets],['Ekuitas + laba',m.equity+m.profit],['Laba bersih',m.profit]].map(([n,v])=>`<div class="stat-card"><div class="stat-lbl">${n}</div><div class="stat-val" style="font-size:20px">${money(v)}</div><div class="stat-sub">Per ${esc(m.end)}</div></div>`).join('');document.getElementById('dash-neraca').innerHTML=tbl(['Neraca sementara','Rupiah'],[['Aset',money(m.assets)],['Kewajiban',money(m.liabilities)],['Ekuitas + laba',money(m.equity+m.profit)],['Selisih jurnal',money(m.difference)]]);document.getElementById('dash-lr').innerHTML=tbl(['Usaha / alokasi','Laba'],Object.entries(m.units).map(([n,v])=>[esc(n),money(v)]));document.getElementById('dash-aset').innerHTML='<p>Aset menurut jurnal: '+money(m.accounts.filter(c=>c.kelompok==='aktiva_tetap').reduce((s,c)=>s+c.saldo,0))+'</p><p>Renovasi PW4 belum siap dipakai; masih aset dalam pengerjaan, belum disusutkan. Buka Rekonsiliasi Kas untuk kecocokan uang aktual.</p>';}catch(e){document.getElementById('dash-stats').textContent=e.message;}};
const oldDev=renderDeviasi;renderDeviasi=function(){const y1=Number(document.getElementById('dev-t1').value),y2=Number(document.getElementById('dev-t2').value);if(y1<2026&&y2<2026)return oldDev();const m1=ledger(y1),m2=ledger(y2);document.getElementById('deviasi-content').innerHTML='<div class="card"><h3>Perbandingan neraca menurut jurnal</h3><p>2025 memakai saldo pembuka resmi akhir tahun, termasuk laba 2025. Tahun 2026 sampai '+esc(ledger(2026).end)+'. Periode tidak sama panjang.</p>'+tbl(['Pos',String(y1),String(y2),'Selisih'],[['Kas',m1.cash,m2.cash],['Aset',m1.assets,m2.assets],['Kewajiban',m1.liabilities,m2.liabilities],['Ekuitas tanpa tambahan laba',m1.equity,m2.equity]].map(([n,a,b])=>[n,money(a),money(b),money(a-b)]))+'</div>';};
// Preserve existing cash management controls but fix legacy Indogrosir routing and negative display.
const oldCode=getFnKodeCOA;getFnKodeCOA=function(id){return Number(id)===3?'1-106':oldCode(id);};
const oldBB=renderBukuBesar,oldEBB=exportBukuBesar;let auditedBook=null;
function buildBook(){const month=document.getElementById('bb-bulan')?.value||'',id=Number(document.getElementById('bb-akun')?.value);if(month&&Number(month.slice(0,4))<2026)return null;const c=D.coa.find(c=>c.id===id);if(!c)return null;const y=month?Number(month.slice(0,4)):Number(cutoff.slice(0,4)),end=month?[new Date(y,Number(month.slice(5)),0).toLocaleDateString('sv-SE'),selectedDate(y)].sort()[0]:selectedDate(y);const h=new Map(D.jurnal_umum.filter(j=>j.status==='posted'&&j.tanggal<=end&&(j.referensi==='NERACA-2025'||j.tanggal>='2026-01-01')).map(j=>[j.id,j]));let balance=0,opening=0;const all=D.jurnal_detail.filter(d=>d.coa_id===id&&h.has(d.jurnal_id)).slice().sort((a,b)=>h.get(a.jurnal_id).tanggal.localeCompare(h.get(b.jurnal_id).tanggal)||a.jurnal_id-b.jurnal_id||num(a.id)-num(b.id));const rows=[];for(const d of all){const j=h.get(d.jurnal_id);balance+=(c.jenis==='kredit'?-1:1)*(num(d.debit)-num(d.kredit));if(month&&!j.tanggal.startsWith(month)){opening=balance;continue;}rows.push([j.tanggal,j.no_jurnal||String(j.id),j.keterangan||'',num(d.debit),num(d.kredit),balance]);}return {name:c.kode+' '+c.nama,end,opening,rows};}
renderBukuBesar=function(){const m=buildBook();auditedBook=m;if(!m)return oldBB();document.getElementById('bb-content').innerHTML='<p>Buku besar jurnal posted, saldo awal resmi dan koreksi. Per '+esc(m.end)+'</p><h3>'+esc(m.name)+'</h3>'+tbl(['Tanggal','Jurnal','Keterangan','Debit','Kredit','Saldo'],[['Saldo sebelum periode','','','','',money(m.opening)],...m.rows.map(r=>r.map((v,i)=>i>=3?money(v):esc(v)))]);};
exportBukuBesar=function(){if(!auditedBook)return oldEBB();const m=auditedBook,ws=XLSX.utils.aoa_to_sheet([['Buku besar',m.name],['Per',m.end],['Saldo sebelum periode',m.opening],['Tanggal','Jurnal','Keterangan','Debit','Kredit','Saldo'],...m.rows]);ws['!cols']=[{wch:14},{wch:20},{wch:65},{wch:20},{wch:20},{wch:20}];for(const c of Object.values(ws))if(c&&typeof c.v==='number')c.z='#,##0;(#,##0);"-"';const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Buku Besar');XLSX.writeFile(wb,'UBNB_Buku_Besar_'+m.end+'.xlsx');};
const oldSummary=renderKasSummaryKu;renderKasSummaryKu=function(){oldSummary();const el=document.getElementById('kas-summary');if(el)el.insertAdjacentHTML('beforeend','<p>Saldo di sini adalah pembukuan. <button class="btn secondary sm" onclick="showPage(\'rekonsiliasi\')">Cocokkan uang aktual</button></p>');};
recalcAllSaldo=function(){const y=Number(today().slice(0,4));const rows=D.kas.filter(k=>num(k.saldo)!==0).map(k=>[k,num(k.saldo)-getSaldoAkun(getFnKodeCOA(k.id),y)]);const bad=rows.filter(([k,d])=>Math.abs(d)>0.01);toast(bad.length?bad.length+' kas berbeda dari jurnal. Buka Rekonsiliasi Kas; saldo belum diubah.':'Saldo kas dan jurnal cocok; tidak ada saldo diubah.',!!bad.length);renderKasKu();};
const oldRefresh=refreshAll;refreshAll=async function(){await oldRefresh();refreshReports();};
const oldShow=showPage;showPage=function(n,el){oldShow(n,el);if(n==='rekonsiliasi')loadRecon();};
function reconDate(){return document.getElementById('recon-date').value||today();}
let reconBookLoadedAt='';
async function fetchReconBookData(){
 const tables=['jurnal_umum','jurnal_detail','kas_mutasi','kas','coa'];
 const entries=await Promise.all(tables.map(async table=>{
  let q=sb.from(table).select('*').order('id',{ascending:true});
  if(table==='coa')q=q.eq('is_aktif',true);
  return [table,await financeFetchAll(q)];
 }));
 return Object.fromEntries(entries);
}
async function loadRecon(){
 reconLoaded=false;reconError='';reconBookLoadedAt='';renderRecon();
 try{
  if(!CU)throw Error('Masuk terlebih dahulu');
  const allowed=await sb.rpc('ubnb_finance_recon_allowed');
  if(allowed.error)throw allowed.error;
  if(!allowed.data)throw Error('Rekonsiliasi tersedia untuk pemilik/admin/bendahara/keuangan.');
  const [book,records]=await Promise.all([
   fetchReconBookData(),
   financeFetchAll(sb.from('keuangan_rekonsiliasi').select('*').or(`and(jenis.eq.aktual,tanggal.eq.${reconDate()}),and(jenis.eq.bukti,tanggal.lte.${reconDate()}))`).eq('diarsipkan',false).order('id'))
  ]);
  Object.assign(D,book);recon=records;reconLoaded=true;
  reconBookLoadedAt=new Date().toLocaleTimeString('id-ID',{timeZone:'Asia/Jakarta',hour:'2-digit',minute:'2-digit',second:'2-digit'});
 }catch(e){reconError=e.message;}
 renderRecon();
}
function actualRows(){return recon.filter(r=>r.jenis==='aktual');}
function matches(b){const rows=(D.kas_mutasi||[]).filter(m=>m.tipe==='keluar'&&num(m.jumlah)===num(b.jumlah)&&(!b.kas_id||m.kas_id===b.kas_id));return rows.sort((a,c)=>Math.abs(Date.parse(a.tanggal)-Date.parse(b.tanggal))-Math.abs(Date.parse(c.tanggal)-Date.parse(b.tanggal))).slice(0,15);}
let evidenceFilter='pending';
function isMatched(b){const m=(D.kas_mutasi||[]).find(m=>m.id===b.mutasi_id);return !!(m&&m.tipe==='keluar'&&num(m.jumlah)===num(b.jumlah)&&(!b.kas_id||m.kas_id===b.kas_id));}
function renderRecon(){
 const out=document.getElementById('recon-result');if(!out)return;
 if(!reconLoaded){out.innerHTML='<p>'+esc(reconError||'Memuat rekonsiliasi…')+'</p>';return;}
 const m=ledger(Number(reconDate().slice(0,4)),reconDate()),actual=actualRows(),known=actual.reduce((s,r)=>s+num(r.jumlah),0),pending=actual.filter(r=>r.jumlah===null||!r.terkonfirmasi);
 document.getElementById('recon-book-date').textContent='Saldo buku per '+m.end+' · Data dimuat '+reconBookLoadedAt+' WIB · Piutang tidak dihitung sebagai kas.';
 const note=r=>r.catatan?'<details class="rek-note"><summary>Catatan</summary><p>'+esc(r.catatan)+'</p></details>':'';
 const status=r=>'<span class="rek-badge '+(r.terkonfirmasi?'ok':'wait')+'">'+(r.terkonfirmasi?'Dikonfirmasi':'Belum dikonfirmasi')+'</span>';
 const amount=r=>r.jumlah===null?'Belum diketahui':money(r.jumlah);
 const label=r=>esc(r.label==='Rekening pada baris pertama foto'?'Rekening 1 (nama perlu dipastikan)':r.label);
 out.innerHTML='<div class="rek-summary">'+[['Kas buku',m.cash],['Uang teridentifikasi',known],['Selisih sementara',m.cash-known]].map(([n,v])=>'<div><span>'+n+'</span><strong>'+money(v)+'</strong></div>').join('')+'</div><p class="rek-notice">'+(actual.length?(pending.length?pending.length+' lokasi belum dikonfirmasi lengkap.':'Semua lokasi yang dicatat sudah dikonfirmasi.'):'Belum ada posisi aktual.')+' Selisih masih perlu ditelusuri.</p><h3>Posisi uang</h3>';
 out.innerHTML+='<div class="rek-desktop">'+tbl(['Rekening / pemegang','Nominal','Status / tindakan'],actual.map(r=>[label(r)+note(r),amount(r),status(r)+' <button class="btn secondary sm" onclick="FinanceAudit.edit('+r.id+')">Edit</button>']))+'</div>';
 out.innerHTML+='<div class="rek-mobile">'+actual.map(r=>'<article class="rek-position"><div class="rek-row"><strong>'+label(r)+'</strong><b class="rek-money">'+amount(r)+'</b></div><div class="rek-row">'+status(r)+'<button class="btn secondary sm" onclick="FinanceAudit.edit('+r.id+')">Edit</button></div>'+note(r)+'</article>').join('')+'</div>';
 const evidence=recon.filter(r=>r.jenis==='bukti'),matched=evidence.filter(isMatched),unmatched=evidence.length-matched.length;
 out.innerHTML+='<div class="rek-section"><h3>Bukti pengeluaran</h3><button class="btn secondary sm no-print" onclick="FinanceAudit.newEvidence()">+ Tambah bukti</button></div><p class="rek-meta">Cocokkan tanggal, penerima, dan keperluan. Nominal sama belum tentu transaksi yang sama.</p><div class="rek-tabs no-print">'+[['pending','Perlu diperiksa',unmatched],['matched','Sudah cocok',matched.length],['all','Semua',evidence.length]].map(([v,n,c])=>'<button class="'+(evidenceFilter===v?'selected':'')+'" onclick="FinanceAudit.filter(\''+v+'\')">'+n+' ('+c+')</button>').join('')+'</div>';
 const shown=evidence.filter(b=>evidenceFilter==='all'||(evidenceFilter==='matched'?isMatched(b):!isMatched(b)));
 out.innerHTML+=shown.length?shown.map(b=>{
  const ok=isMatched(b),opts=matches(b).map(x=>'<option value="'+x.id+'">#'+x.id+' · '+esc(x.tanggal)+' · '+esc(x.keterangan)+'</option>').join('');
  return '<article class="rek-evidence"><div class="rek-row"><div><small>'+esc(b.tanggal)+'</small><h4>'+esc(b.label.split(';')[0])+'</h4></div><strong class="rek-money">'+money(b.jumlah)+'</strong></div><span class="rek-badge '+(ok?'ok':'wait')+'">'+(ok?'Sudah cocok · Mutasi #'+b.mutasi_id:b.mutasi_id?'Pasangan berubah; periksa':opts?'Ada calon pasangan':'Belum ditemukan pasangan')+'</span><details class="rek-note"'+(!ok?' open':'')+'><summary>Rincian dan tindakan</summary><p>'+esc(b.label)+'</p>'+(b.catatan?'<p>'+esc(b.catatan)+'</p>':'')+(b.bukti_url?'<p><a target="_blank" rel="noopener" href="'+esc(b.bukti_url)+'">Lihat bukti</a></p>':'')+'<div class="rek-actions no-print">'+(!ok?'<select id="match-'+b.id+'"><option value="">Pilih mutasi keluar</option>'+opts+'</select><button class="btn secondary sm" onclick="FinanceAudit.match('+b.id+')">Tautkan</button>':'')+(b.mutasi_id?'<button class="btn secondary sm" onclick="FinanceAudit.unlink('+b.id+')">Lepas pasangan</button>':'')+'<button class="btn secondary sm" onclick="FinanceAudit.edit('+b.id+')">Edit bukti</button></div></details></article>';
 }).join(''):'<p class="rek-empty">'+(evidenceFilter==='pending'?'Semua bukti yang sudah dimasukkan telah cocok. Tambahkan bukti lain untuk memeriksa pengeluaran yang belum dicatat.':'Belum ada bukti pada kelompok ini.')+'</p>';
 out.innerHTML+='<details class="rek-note"><summary>Audit yang masih perlu diselesaikan</summary><ul><li>Laporan kas Akbar dan penelusuran sisa selisih kas. Rekening BMT RA sudah dipetakan sebagai lokasi Kas Utama.</li><li>Piutang, utang supplier, serta bukti pelunasan.</li><li>Persediaan akhir diterima untuk laporan sementara. Renovasi belum siap dipakai dan dicatat sebagai aset dalam pengerjaan.</li><li>Ringkasan SHU, dasar ekuitas transisi BMT, dan bukti penyelesaian setoran laundry.</li></ul></details>';
}
function formHtml(){return `<div class="card no-print"><h3>Catat lokasi uang atau bukti pembayaran</h3><input type="hidden" id="recon-id"><div class="form-grid"><div class="irow"><label>Tanggal posisi / bukti</label><input type="date" id="recon-item-date" value="${today()}"></div><div class="irow"><label>Jenis</label><select id="recon-kind"><option value="aktual">Posisi uang aktual</option><option value="bukti">Bukti pengeluaran</option></select></div><div class="irow"><label>Rekening / pemegang / keperluan</label><input id="recon-label" maxlength="200"></div><div class="irow"><label>Nominal (kosong = belum diketahui)</label><input type="number" min="0" step="0.01" id="recon-amount"></div><div class="irow"><label>Kas sumber bukti (opsional)</label><select id="recon-kas"><option value="">Semua kas</option></select></div><div class="irow"><label>Catatan / penerima</label><input id="recon-note"></div><div class="irow"><label>Link bukti https (opsional)</label><input type="url" id="recon-url"></div></div><label><input type="checkbox" id="recon-confirm"> Nominal posisi uang sudah dikonfirmasi</label><p><button class="btn primary" onclick="FinanceAudit.save(this)">Simpan catatan</button> <button class="btn secondary" onclick="FinanceAudit.reset()">Bersihkan</button></p><p>Posisi uang ditampilkan untuk tanggal pemeriksaan. Bukti pengeluaran ditampilkan sampai tanggal pemeriksaan. Simpan setiap bukti dengan tanggal pembayarannya. Menyimpan di sini tidak mengubah kas atau jurnal.</p></div>`;}
async function persist(row){const {id,...values}=row;const response=id?await sb.from('keuangan_rekonsiliasi').update(values).eq('id',id).select('id'):await sb.from('keuangan_rekonsiliasi').upsert(values,{onConflict:'jenis,tanggal,label'}).select('id');if(response.error)throw response.error;if(!response.data?.length)throw Error('Catatan tidak tersimpan. Periksa akses/sesi.');}
function reset(){document.getElementById('recon-item-date').value=reconDate();for(const id of ['recon-id','recon-label','recon-amount','recon-note','recon-url'])document.getElementById(id).value='';document.getElementById('recon-confirm').checked=false;document.getElementById('recon-kind').disabled=false;}
function edit(id){document.getElementById('recon-form').open=true;const r=recon.find(r=>r.id===id);if(!r)return;document.getElementById('recon-item-date').value=r.tanggal;document.getElementById('recon-id').value=r.id;document.getElementById('recon-kind').value=r.jenis;document.getElementById('recon-kind').disabled=true;document.getElementById('recon-label').value=r.label;document.getElementById('recon-amount').value=r.jumlah??'';document.getElementById('recon-note').value=r.catatan;document.getElementById('recon-url').value=r.bukti_url;document.getElementById('recon-kas').value=r.kas_id||'';document.getElementById('recon-confirm').checked=r.terkonfirmasi;document.getElementById('recon-label').scrollIntoView({block:'center'});}
async function save(btn){btn.disabled=true;try{const id=Number(document.getElementById('recon-id').value)||null,kind=document.getElementById('recon-kind').value,label=document.getElementById('recon-label').value.trim(),val=document.getElementById('recon-amount').value,amount=val===''?null:Number(val),url=document.getElementById('recon-url').value.trim();if(!label||amount!==null&&(!Number.isFinite(amount)||amount<0)||kind==='bukti'&&!(amount>0))throw Error('Isi keperluan dan nominal yang benar.');if(url&&!/^https:\/\//i.test(url))throw Error('Link bukti harus https.');const row={jenis:kind,tanggal:document.getElementById('recon-item-date').value||reconDate(),label,jumlah:amount,terkonfirmasi:document.getElementById('recon-confirm').checked,kas_id:Number(document.getElementById('recon-kas').value)||null,catatan:document.getElementById('recon-note').value.trim(),bukti_url:url};if(id)row.id=id;await persist(row);reset();await loadRecon();toast('Catatan tersimpan; kas dan jurnal tidak diubah');}catch(e){toast(e.message,true);}finally{btn.disabled=false;}}
async function link(id,remove=false){try{const row=recon.find(r=>r.id===id);if(!row)throw Error('Bukti tidak ditemukan');const mid=remove?null:Number(document.getElementById('match-'+id).value);if(!remove&&!mid)throw Error('Pilih mutasi keluar');await persist({id,mutasi_id:mid});await loadRecon();}catch(e){toast(e.message,true);}}
function exportRecon(){if(!reconLoaded||!window.XLSX)return toast('Muat data dulu',true);const rows=[['Rekonsiliasi kas UBNB',reconDate()],['Jenis','Tanggal','Label','Nominal','Terkonfirmasi','Mutasi ID','Catatan','Link bukti','Dicatat oleh'],...recon.map(r=>[r.jenis,r.tanggal,r.label,r.jumlah,r.terkonfirmasi?'Ya':'Belum',r.mutasi_id,r.catatan,r.bukti_url,r.updated_by])];const ws=XLSX.utils.aoa_to_sheet(rows);ws['!cols']=[{wch:12},{wch:13},{wch:40},{wch:20},{wch:16},{wch:14},{wch:60},{wch:35},{wch:20}];const wb=XLSX.utils.book_new();XLSX.utils.book_append_sheet(wb,ws,'Rekonsiliasi');XLSX.writeFile(wb,'UBNB_Rekonsiliasi_'+reconDate()+'.xlsx');}
const style=document.createElement('style');style.textContent="#page-rekonsiliasi{font-size:14px}#page-rekonsiliasi .card{padding:18px}#page-rekonsiliasi h3{font-size:18px;margin:0 0 12px}#page-rekonsiliasi p{line-height:1.5;margin:8px 0}#page-rekonsiliasi input,#page-rekonsiliasi select{max-width:100%;box-sizing:border-box;font:inherit}#page-rekonsiliasi td{font:inherit;letter-spacing:normal;text-align:left;vertical-align:top;white-space:normal;overflow-wrap:anywhere}#page-rekonsiliasi td.rp{white-space:nowrap;text-align:right;font-variant-numeric:tabular-nums}#page-rekonsiliasi th{white-space:normal}.rek-title,.rek-toolbar,.rek-row,.rek-section{display:flex;align-items:center;justify-content:space-between;gap:12px}.rek-title{flex-wrap:wrap}.rek-version,.rek-meta,#page-rekonsiliasi .rek-meta{font-size:12px;color:#64748b}.rek-toolbar{justify-content:flex-start;flex-wrap:wrap;margin:12px 0}.rek-toolbar label{font-size:12px;display:grid;gap:4px}.rek-toolbar input{min-height:38px}.rek-export{position:relative}.rek-export summary{cursor:pointer;padding:10px;border:1px solid #dbe3df;border-radius:8px}.rek-export>div{position:absolute;z-index:5;right:0;min-width:140px;background:white;box-shadow:0 3px 16px #0002;padding:8px;display:grid;gap:8px}.rek-summary{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}.rek-summary>div{border:1px solid #dce6e1;border-radius:10px;padding:14px;display:grid;gap:8px}.rek-summary span{color:#64748b;font-size:12px}.rek-summary strong{font-size:20px;white-space:nowrap;font-variant-numeric:tabular-nums}.rek-summary>div:last-child{background:#fff8e8}.rek-notice{background:#f2f6f4;padding:10px;border-radius:8px;font-size:12px}.rek-money{white-space:nowrap;font-variant-numeric:tabular-nums}.rek-badge{display:inline-block;border-radius:6px;padding:4px 7px;font-size:11px}.rek-badge.ok{background:#e7f5ed;color:#19613f}.rek-badge.wait{background:#fff3d6;color:#815800}.rek-note{margin-top:8px;font-size:12px;line-height:1.5}.rek-note summary{cursor:pointer;color:#396654;padding:5px 0}.rek-note p{overflow-wrap:anywhere}.rek-position,.rek-evidence{border:1px solid #dce6e1;border-radius:10px;padding:12px;margin:10px 0}.rek-position .rek-row+.rek-row{margin-top:8px}.rek-row>strong:first-child{min-width:0;overflow-wrap:anywhere}.rek-evidence .rek-row{align-items:flex-start}.rek-evidence h4{font-size:14px;margin:4px 0 10px;overflow-wrap:anywhere}.rek-evidence small{color:#64748b;font-size:12px}.rek-section{margin-top:22px}.rek-section h3{margin:0!important}.rek-tabs{display:flex;gap:6px;flex-wrap:wrap;margin:12px 0}.rek-tabs button{border:1px solid #dce6e1;padding:8px 10px;border-radius:8px;background:white;font:inherit;font-size:12px;cursor:pointer}.rek-tabs .selected{background:#1b6b4d;color:white;border-color:#1b6b4d}.rek-actions{display:flex;flex-wrap:wrap;gap:8px}.rek-actions select{width:100%;min-width:0;min-height:38px}.rek-empty{padding:16px;background:#f2f6f4;border-radius:8px;font-size:13px}.rek-mobile{display:none}.rek-form>summary{cursor:pointer;font-weight:600}.rek-form .card{box-shadow:none;margin:12px 0 0;padding:0!important}\n@media(max-width:760px){#page-rekonsiliasi .card{padding:13px;border-radius:10px}#page-rekonsiliasi h3{font-size:17px}.rek-summary{grid-template-columns:1fr;gap:0;border:1px solid #dce6e1;border-radius:10px;overflow:hidden}.rek-summary>div{display:flex;align-items:center;justify-content:space-between;gap:8px;border:0;border-radius:0;padding:12px;border-bottom:1px solid #eef1ef}.rek-summary strong{font-size:18px}.rek-desktop{display:none}.rek-mobile{display:block}.rek-position .rek-row{align-items:flex-start}.rek-position .rek-row>strong{font-size:13px}.rek-position .rek-money{font-size:14px}.rek-evidence .rek-row{flex-direction:column;gap:0}.rek-evidence .rek-money{font-size:16px;margin:0 0 10px}.rek-toolbar{gap:8px}.rek-toolbar .btn{padding:9px 12px}.rek-title h3{margin-bottom:0!important}}\n@media print{.page:not(.active),.no-print{display:none!important}.rek-mobile{display:none!important}.rek-desktop{display:block!important}#page-rekonsiliasi .card{box-shadow:none}.rek-evidence,.rek-position{break-inside:avoid}}";document.head.append(style);style.textContent+=".pl-account{border:1px solid #dde6e1;border-radius:8px;margin:8px 0;padding:10px}.pl-account>summary{cursor:pointer;display:flex;justify-content:space-between;align-items:flex-start;gap:12px;font-size:14px}.pl-account>summary span{min-width:0;overflow-wrap:anywhere}.pl-account>summary span:before{content:'▸ ';color:#1b6b4d}.pl-account[open]>summary span:before{content:'▾ '}.pl-account>summary small{display:block;font-size:11px;color:#64748b;margin-top:4px}.pl-account>summary strong{white-space:nowrap;font-variant-numeric:tabular-nums}.pl-account-group h4{font-size:14px;margin:18px 0 8px;color:#1b6b4d}.pl-hint{font-size:12px;color:#64748b;line-height:1.5}.pl-account .tbl-wrap{overflow-x:auto}.pl-account table{min-width:750px}.pl-account td{font-size:12px;vertical-align:top}.pl-account td:not(.rp){font-family:inherit;text-align:left;white-space:normal;letter-spacing:normal}.pl-account td.rp{white-space:nowrap;font-variant-numeric:tabular-nums}.pl-account th{white-space:normal}@media(max-width:760px){.pl-unit{padding:13px!important}.pl-account>summary{font-size:13px;gap:8px}.pl-account>summary strong{font-size:13px}}@media print{.pl-account{break-inside:avoid}.pl-account>summary span:before{content:''}}";
const page=document.createElement('div');page.id='page-rekonsiliasi';page.className='page';page.innerHTML=`<div class="card"><div class="rek-title"><h3>Rekonsiliasi Kas</h3><span class="rek-version">${version}</span></div><div class="rek-toolbar no-print"><label>Tanggal pemeriksaan<input id="recon-date" type="date" value="${today()}" onchange="FinanceAudit.load()"></label><button class="btn secondary" onclick="FinanceAudit.load()">Muat</button><details class="rek-export"><summary>Ekspor</summary><div><button class="btn secondary" onclick="FinanceAudit.export()">Excel</button><button class="btn secondary" onclick="window.print()">Cetak / PDF</button></div></details></div><p class="rek-meta" id="recon-book-date"></p></div><div class="card" id="recon-result"></div><details class="card rek-form no-print" id="recon-form"><summary>Tambah posisi uang / bukti pembayaran</summary>${formHtml()}</details>`;
style.textContent+=".pl-unit>.tbl-wrap>table{width:100%;min-width:0;table-layout:auto}.pl-unit>.tbl-wrap>table>tbody>tr>td{font-family:inherit;font-size:14px;letter-spacing:normal;vertical-align:top}.pl-unit>.tbl-wrap>table>tbody>tr>td:first-child{white-space:normal;overflow-wrap:anywhere;text-align:left}.pl-unit>.tbl-wrap>table>tbody>tr>td:last-child{white-space:nowrap;width:1%;font-variant-numeric:tabular-nums;letter-spacing:normal;text-align:right}.pl-account-name{padding-left:10px;line-height:1.45}.pl-code{color:#64748b;font-size:12px}.pl-source{padding-left:10px;margin-top:3px;font-size:11px}.pl-source>summary{cursor:pointer;color:#39715b;white-space:normal}.pl-source[open]{padding-left:0}.pl-source .tbl-wrap{overflow-x:auto;max-width:100%;display:block}.pl-source table{min-width:750px}.pl-source td:not(.rp){font-family:inherit;white-space:normal;letter-spacing:normal;text-align:left}.pl-source td.rp{white-space:nowrap}.pl-unit:has(.pl-source[open])>.tbl-wrap{overflow-x:auto}@media(max-width:760px){.pl-unit>.tbl-wrap>table>tbody>tr>td{font-size:13px;padding:10px 7px}.pl-account-name{padding-left:4px}.pl-code{display:block;font-size:11px}.pl-source{padding-left:4px}.pl-unit>.tbl-wrap>table>thead>tr>th{font-size:13px;padding:10px 7px}}";
style.textContent+="#page-labarugi{font-size:14px}#page-labarugi .card{padding:16px}#page-labarugi h3{font-size:18px;margin:0 0 12px}#page-labarugi p{line-height:1.5}#page-labarugi td.rp{font-family:inherit;letter-spacing:normal;white-space:nowrap;font-variant-numeric:tabular-nums}#page-labarugi td:not(.rp){font-family:inherit;letter-spacing:normal;white-space:normal}#page-labarugi [hidden]{display:none!important}#page-labarugi .tahun-bar{display:flex;justify-content:space-between;gap:10px;font-size:13px;margin-bottom:12px}#page-labarugi .tahun-bar label{display:flex;align-items:center;gap:8px}#page-labarugi .pl-exports{display:flex;gap:7px}#page-labarugi .tahun-bar .btn{font-size:12px;padding:8px 11px}.pl-context-top,.pl-period{display:flex;justify-content:space-between;align-items:center;gap:10px;flex-wrap:wrap}.pl-context-top small{font-size:10px;color:#64748b}.pl-period{font-size:12px;margin-top:10px}.pl-period label{display:flex;align-items:center;gap:7px;font-size:11px}.pl-period input{font:inherit;min-height:34px;max-width:160px;padding:5px;border:1px solid #dce6e1;border-radius:6px}.pl-context details{margin-top:8px}.pl-context summary{cursor:pointer;color:#49715e}.pl-mobile{display:none}.pl-recap .tbl td.rp{font-size:13px}.pl-recap .tbl th{white-space:normal}.pl-mobile td:last-child{width:1%}.pl-mobile th:last-child{text-align:right}.pl-unit>.tbl-wrap>table>tbody>tr.row-subtotal>td{font-weight:700}#page-labarugi .pl-unit .pl-hint{font-size:11px}.pl-unit .pl-source>summary{font-size:11px;padding:4px 0}\n@media(max-width:760px){#page-labarugi .card{padding:12px;border-radius:10px;margin-bottom:12px}#page-labarugi h3{font-size:17px;margin-bottom:10px}.pl-desktop{display:none}.pl-mobile{display:block}.pl-mobile table{width:100%;min-width:0;table-layout:auto}.pl-mobile th,.pl-mobile td{padding:10px 7px!important;font-size:13px!important}.pl-context-top{align-items:flex-start}.pl-context-top strong{font-size:14px}.pl-period{display:block}.pl-period label{margin-top:8px;justify-content:space-between}.pl-period input{font-size:13px}.pl-recap .pl-hint{font-size:11px;margin-bottom:0}.pl-unit>.tbl-wrap>table>thead>tr>th{font-size:12px}.pl-unit>.tbl-wrap>table>tbody>tr>td{font-size:12px;padding:9px 6px}.pl-unit .pl-account-name{font-size:12px}.pl-unit .pl-code{font-size:10px}.pl-unit .pl-source>summary{font-size:10px}.pl-unit>.tbl-wrap>table>tbody>tr>td:last-child{font-size:12px}.pl-context .pl-hint{font-size:11px}#page-labarugi .tahun-bar{gap:8px}#page-labarugi .tahun-bar select{font-size:12px;min-height:34px}.pl-source table td{font-size:11px!important}}\n@media print{.pl-desktop{display:block!important}.pl-mobile{display:none!important}}";
style.textContent+="#page-neraca{font-size:14px}#page-neraca .card{padding:16px;margin-bottom:14px}#page-neraca h3{font-size:18px;margin:0 0 12px}#page-neraca [hidden]{display:none!important}#page-neraca .tahun-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;font-size:13px;margin-bottom:12px}#page-neraca .tahun-bar label{display:flex;align-items:center;gap:8px}#page-neraca .bs-exports{display:flex;gap:7px}#page-neraca .tahun-bar .btn{font-size:12px;padding:8px 11px}.bs-heading,.bs-date{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.bs-heading small{font-size:10px;color:#64748b}.bs-date{margin-top:12px;font-size:12px}.bs-date input{font:inherit;min-height:34px;max-width:165px;box-sizing:border-box;padding:6px;border:1px solid #dce6e1;border-radius:6px}.bs-notes{font-size:12px;line-height:1.5;margin-top:10px;color:#64748b}.bs-notes summary{cursor:pointer;color:#39715b}.bs-notes p{margin:8px 0}.bs-row{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:12px;align-items:start;padding:7px 8px;border-bottom:1px solid #e8edea}.bs-label{min-width:0;overflow-wrap:anywhere;line-height:1.3}.bs-label small{display:inline;font-size:11px;color:#64748b;margin:0 3px 0 0;white-space:nowrap}.bs-amount{white-space:nowrap;font-family:inherit;font-size:14px;font-weight:600;letter-spacing:normal;font-variant-numeric:tabular-nums;line-height:1.45;text-align:right}.bs-group h4{font-size:13px;text-transform:uppercase;letter-spacing:.02em;color:#1b6b4d;margin:18px 8px 5px}.bs-group:first-of-type h4{margin-top:4px}.bs-subtotal{font-size:12px;background:#f5f7f6}.bs-subtotal .bs-amount{font-size:13px}.bs-total{background:#e8f4ee;color:#1b6249;font-weight:700;margin-top:6px;border-radius:5px}.bs-total .bs-amount{font-weight:700}.bs-difference{font-weight:700;margin-top:8px;border-radius:5px;border:1px solid #dce6e1}.bs-difference.is-balanced{color:#1b6249;background:#f2f8f4}.bs-difference.is-unbalanced{color:#9f3025;background:#fff1ee;border-color:#f4cbc5}.bs-status{font-size:12px;line-height:1.5;color:#64748b;margin:9px 0 0}\n@media(max-width:760px){#page-neraca .card{padding:12px;border-radius:10px;margin-bottom:12px}#page-neraca h3{font-size:17px;margin-bottom:10px}.bs-heading strong{font-size:14px}.bs-row{font-size:12px;padding:6px 6px;gap:8px}.bs-amount{font-size:13px}.bs-label small{font-size:10px}.bs-subtotal .bs-amount{font-size:12px}.bs-group h4{font-size:12px;margin:15px 6px 5px}.bs-date{font-size:12px}.bs-status,.bs-notes{font-size:11px}#page-neraca .tahun-bar{gap:8px}#page-neraca .tahun-bar select{font-size:12px;min-height:34px}}\n@media print{.bs-row{break-inside:avoid}.bs-section{box-shadow:none!important}.bs-context .bs-notes{display:none}.bs-check{break-inside:avoid}}";
style.textContent+='.cutoff-choices{display:flex;align-items:center;gap:7px;flex-wrap:wrap;margin:0 0 12px;font-size:12px;color:#64748b}.cutoff-choices button{font:inherit;padding:6px 11px;border:1px solid #dce6e1;border-radius:6px;background:white;color:#205e47;cursor:pointer}.cutoff-choices button.selected{background:#1b6b4d;color:white;border-color:#1b6b4d}';
style.textContent+='.bmt-method-note{font-size:12px;line-height:1.5}.bmt-method-note p{margin:7px 0 0}@media print{.bmt-method-note{display:block!important;font-size:10px;break-inside:avoid}}';
document.getElementById('page-kas').after(page);
if(!document.querySelector('[data-page="rekonsiliasi"]')){const nav=document.createElement('div');nav.className='nav-item';nav.innerHTML='<span class="nav-icon">✓</span>Rekonsiliasi Kas';nav.onclick=()=>showPage('rekonsiliasi',nav);document.querySelector('[onclick="showPage(\'kas\',this)"]').after(nav);}
PAGE_TITLES.rekonsiliasi={title:'Rekonsiliasi Kas',sub:'Saldo aktual dan bukti · '+version};
window.FinanceAudit={filter:v=>{evidenceFilter=v;renderRecon();},newEvidence:()=>{reset();document.getElementById("recon-kind").value="bukti";document.getElementById("recon-form").open=true;document.getElementById("recon-label").scrollIntoView({block:"center"});},ledger,equityMovement,equityRows,marginRealization,realizationRows,money,load:loadRecon,edit,reset,save,match:id=>link(id),unlink:id=>link(id,true),export:exportRecon,setCutoff:setReportCutoff,getCutoff:()=>cutoff,useDate:()=>{setReportCutoff(reconDate());renderRecon();},version};
PAGE_TITLES.neraca={title:'Neraca',sub:'Aset, kewajiban dan ekuitas · '+version};
PAGE_TITLES.labarugi={title:'Laba Rugi',sub:'Per usaha dan akun · '+version};
updateCutoffTitles();
const oldRenderRecon=renderRecon;renderRecon=function(){const sel=document.getElementById('recon-kas');if(sel){const v=sel.value;sel.innerHTML='<option value="">Semua kas</option>'+D.kas.map(k=>`<option value="${k.id}">${esc(k.nama)}</option>`).join('');sel.value=v;}oldRenderRecon();};

/* R22 - location tracking and non-ledger Qardh reconciliation. */
let lokasiRequest=0;
async function lokasiPanel(el,end,mode){
 if(!el)return;
 const req=++lokasiRequest;el.textContent='Memuat posisi kas…';
 try{
  const [snap,links,muts,qard,transfers,returns]=await Promise.all([
   financeFetchAll(sb.from('keuangan_rekonsiliasi').select('*').eq('jenis','aktual').eq('diarsipkan',false).lte('tanggal',end).order('tanggal',{ascending:false}).order('id',{ascending:false})),
   financeFetchAll(sb.from('ku_lokasi_mutasi').select('*').order('id')),
   financeFetchAll(sb.from('kas_mutasi').select('*').gte('tanggal','2026-11-29').lte('tanggal',end).order('id')),
   financeFetchAll(sb.from('ku_qardh_penyelesaian').select('*').lte('tanggal',end).order('id')),
   financeFetchAll(sb.from('ku_transfer_lokasi').select('*').lte('tanggal',end).order('created_at')),
   financeFetchAll(sb.from('ku_qardh_pengembalian').select('*').lte('tanggal',end).order('created_at'))
  ]);
  if(!el.isConnected)return;
  const latest=new Map();const inactiveKas=new Set((D.kas||[]).filter(k=>/TIDAK AKTIF|TIDAK DIGUNAKAN/i.test(k.keterangan||'')).map(k=>Number(k.id)));for(const a of snap){if(inactiveKas.has(Number(a.kas_id)))continue;if(!latest.has(a.label))latest.set(a.label,a);}
  const linked=new Map(links.map(l=>[Number(l.mutasi_id),l.lokasi]));
  const signed=m=>m.tipe==='masuk'?num(m.jumlah):m.tipe==='keluar'?-num(m.jumlah):0;
  const locMap={'Kas tunai bendahara':1,'BJBS':16,'BSI':17,'BCA':18,'Kas dipegang Setyo':19,'Kas dipegang Akbar':20};
  const physical=m=>!['kas_reklas','kas_koreksi'].includes(m.ref_type);
  const direct=(a,m)=>Number(m.kas_id)===Number(locMap[a.label]||a.kas_id)&&(Number(m.kas_id)!==1||(a.label==='Kas tunai bendahara'&&!linked.has(Number(m.id))&&['kas_umum','transfer_v2'].includes(m.ref_type)));
  const belongs=(a,m)=>physical(m)&&(linked.get(Number(m.id))===a.label||direct(a,m));
  const position=[...latest.values()].map(a=>{
   const after=muts.filter(m=>belongs(a,m)&&m.tanggal>a.tanggal);
   const same=muts.filter(m=>belongs(a,m)&&m.tanggal===a.tanggal);
   const tr=transfers.filter(t=>Number(t.kas_id)===Number(a.kas_id)&&(t.asal===a.label||t.tujuan===a.label)),back=returns.filter(t=>Number(t.kas_id)===Number(a.kas_id)&&t.lokasi===a.label);
   const trAfter=tr.filter(t=>t.tanggal>a.tanggal),backAfter=back.filter(t=>t.tanggal>a.tanggal);
   return {...a,estimate:a.jumlah===null?null:num(a.jumlah)+after.reduce((n,m)=>n+signed(m),0)+trAfter.reduce((n,t)=>n+(t.tujuan===a.label?num(t.jumlah):-num(t.jumlah)),0)+backAfter.reduce((n,t)=>n+num(t.jumlah),0),same:same.length+tr.filter(t=>t.tanggal===a.tanggal).length+back.filter(t=>t.tanggal===a.tanggal).length,changes:after.length+trAfter.length+backAfter.length};
  });
  const unlinked=muts.filter(m=>physical(m)&&Number(m.kas_id)===1&&!linked.has(Number(m.id))&&!['kas_umum','transfer_v2'].includes(m.ref_type));
  const akbar=position.find(a=>a.label==='Kas dipegang Akbar');
  const start=qard.filter(a=>a.jenis==='awal').reduce((n,a)=>n+num(a.jumlah),0),settled=qard.filter(a=>['penggantian','bukti'].includes(a.jenis)).reduce((n,a)=>n+num(a.jumlah),0)+returns.reduce((n,a)=>n+num(a.jumlah),0);
  const akbarHtml='<h3>Kas Akbar</h3><strong>'+ (akbar?.estimate==null?'Belum tersedia':money(akbar.estimate))+'</strong><p>Posisi dasar '+esc(akbar?.tanggal||'—')+'; perubahan teralokasi sesudah tanggal dasar diperhitungkan. Bukan tambahan kas atau modal BMT.</p>';
  const locOpts=position.filter(a=>Number(a.kas_id)===1&&a.tanggal<end&&a.estimate!==null).map(a=>'<option value="'+esc(a.label)+'">'+esc(a.label)+' · '+money(a.estimate)+'</option>').join('');
  const transferHtml='<h3>Transfer lokasi dalam Kas Utama</h3><p>Memindahkan posisi uang saja, bukan pendapatan/biaya dan tidak mengubah saldo buku.</p><div class="no-print"><label>Dari</label><select id="loc-tr-from"><option value="">Pilih asal</option>'+locOpts+'</select><label>Ke</label><select id="loc-tr-to"><option value="">Pilih tujuan</option>'+locOpts+'</select><label>Nominal</label><input id="loc-tr-amount" type="number" min="1"><label>Catatan</label><input id="loc-tr-note" type="text"><button class="btn primary sm" onclick="FinanceAudit.transferLocation(this)">Catat transfer</button></div><details><summary>Riwayat transfer</summary>'+tbl(['Tanggal','Asal','Tujuan','Nominal','Operator'],transfers.map(t=>[esc(t.tanggal),esc(t.asal),esc(t.tujuan),money(t.jumlah),esc(t.operator)]))+'</details>';
  const returnHtml='<h3>Penggantian uang aktual</h3><p>Hanya catat uang yang benar-benar sudah diterima. Kas buku sudah memuat selisih ini; tidak dibuat jurnal penerimaan baru.</p><div class="no-print"><label>Lokasi penerima</label><select id="qardh-back-loc"><option value="">Pilih lokasi</option>'+locOpts+'</select><label>Nominal diterima</label><input id="qardh-back-amount" type="number" min="1"><label>Catatan / bukti</label><input id="qardh-back-note" type="text"><button class="btn primary sm" onclick="FinanceAudit.returnQardh(this)">Catat penggantian</button></div>';
  const qHtml=qard.length?'<h3>Qardh Al Hasan · Penyelesaian selisih kas</h3>'+tbl(['Uraian','Nilai'],[['Penanggung jawab','Sukamto'],['Acuan selisih',money(start)],['Penyelesaian terverifikasi',money(settled)],['Sisa acuan',money(start-settled)],['Margin','0%'],['Tenor','Tidak ditentukan']])+'<p>Penelusuran transaksi oleh Pak Kamto masih berlangsung. Posting piutang dan form penggantian ditunda. Nilai acuan bukan piutang resmi.</p><details><summary>Riwayat penyelesaian</summary>'+tbl(['Tanggal','Jenis','Catatan','Nilai','Operator'],qard.map(a=>[esc(a.tanggal),esc(a.jenis),esc(a.catatan),money(a.jumlah),esc(a.operator)]).concat(returns.map(a=>[esc(a.tanggal),'Penggantian aktual',esc(a.lokasi+' · '+a.catatan),money(a.jumlah),esc(a.operator)])))+'</details>':'<p>Belum ada catatan Qardh pada cutoff ini.</p>';
  if(mode==='bmt'){el.innerHTML=akbarHtml+qHtml;return;}
  if(mode==='akbar'){el.innerHTML=akbarHtml;return;}
  if(mode==='transfer'){el.innerHTML='<p>Transfer lokasi sekarang menggunakan transfer antar akun di atas; jurnal dan mutasi kedua kas dibuat sekaligus.</p>';return;}
  if(mode==='qardh'){el.innerHTML=qHtml+(qard.length?'<div class="ku-form no-print"><label>Catatan perkembangan</label><textarea id="qardh-note" rows="3"></textarea><button class="btn primary" onclick="FinanceAudit.saveQardhNote(this)">Simpan catatan</button></div>':'');return;}
  const model=ledger(Number(end.slice(0,4)),end);
  const act=D.kas.filter(k=>!inactiveKas.has(Number(k.id)));
  const byId=new Map(position.map(a=>[Number(locMap[a.label]||a.kas_id),a]));
  const nrows=act.map(k=>{
   const id=Number(k.id),a=byId.get(id),book=model.balances.get(k.kode_coa)||0,actual=a?.estimate??null;
   const actions=([1,9,11,14,16,17,18,19,20].includes(id)?'<button class="btn blue sm" onclick="openModalMutasiKas('+id+')">Mutasi</button> ':'')+'<button class="btn secondary sm" onclick="bukaRiwayatKas('+id+')">Riwayat</button> '+(id!==1?'<button class="btn secondary sm" onclick="openModalKas('+id+')">Edit</button>':'');
   return {book,actual,row:[esc(k.kode_coa),esc(k.nama)+(a?'<div class="ku-muted">Dasar '+esc(a.tanggal)+(a.same?' · cek mutasi tanggal dasar':'')+'</div>':'<div class="ku-muted">Belum ada posisi aktual</div>'),money(book),actual===null?'—':money(actual),actual===null?'—':money(book-actual),actions]};
  });
  const btot=nrows.reduce((n,r)=>n+r.book,0),atot=nrows.reduce((n,r)=>n+(r.actual??0),0);
  el.innerHTML='<p>Per '+esc(end)+' · saldo buku dari jurnal posted. Aktual adalah estimasi dari konfirmasi terakhir dan mutasi tercatat; belum merupakan hitung fisik ulang.</p>'+tbl(['COA','Nama Kas','Saldo Buku','Aktual','Selisih','Aksi'],nrows.map(r=>r.row).concat([['TOTAL','Kas aktif',money(btot),money(atot),money(btot-atot),'']]))+
  '<p class="ku-muted">Total aktual hanya mencakup lokasi yang memiliki dasar konfirmasi. Selisih masih sementara apabila ada posisi belum dikonfirmasi. Mutasi kas gabungan belum teralokasi: '+unlinked.length+'.</p>'+
  (unlinked.length?'<details><summary>Mutasi Kas Utama belum teralokasi (perlu penelusuran)</summary>'+tbl(['Tanggal','Keterangan','Nominal'],unlinked.map(m=>[esc(m.tanggal),esc(m.keterangan),money(signed(m))]))+'</details>':'')+
  '<details><summary>Arsip kas nonaktif</summary>'+tbl(['COA','Nama','Saldo tabel'],D.kas.filter(k=>inactiveKas.has(Number(k.id))).map(k=>[esc(k.kode_coa),esc(k.nama),money(k.saldo)]))+'</details>';
 }catch(e){if(el.isConnected)el.textContent='Posisi kas belum dapat dimuat: '+e.message;}
}
function refreshLocationPanel(){
 const active=document.querySelector('.page.active')?.id;
 const modes={'page-kas':'kas','page-transfer-kas':'transfer','page-kas-akbar':'akbar','page-qardh':'qardh'};
 if(!modes[active])return;
 const el=document.getElementById(active==='page-kas'?'ku-location-panel':active+'-content');
 if(el)lokasiPanel(el,today(),modes[active]);
}
const prevSummaryLocation=renderKasSummaryKu;
renderKasSummaryKu=function(){prevSummaryLocation();refreshLocationPanel();};
const prevPLLocation=renderLabaRugi;
renderLabaRugi=function(){prevPLLocation();const host=document.getElementById('lr-content');if(!host)return;const el=document.createElement('div');el.className='card';el.id='ku-bmt-location-panel';host.append(el);const y=Number(document.getElementById('lr-tahun').value);lokasiPanel(el,selectedDate(y),'bmt');};
window.FinanceAudit.allocateLocation=async function(id,btn){
 const lokasi=document.getElementById('loc-'+id)?.value;if(!lokasi)return toast('Pilih lokasi',true);btn.disabled=true;
 try{const {error}=await sb.from('ku_lokasi_mutasi').insert({mutasi_id:id,lokasi,catatan:'Alokasi lokasi oleh '+CU.username});if(error)throw error;toast('Lokasi tercatat; jurnal tidak diubah');refreshLocationPanel();}catch(e){toast(e.message,true);}finally{btn.disabled=false;}
};
window.FinanceAudit.saveQardhNote=async function(btn){
 const note=document.getElementById('qardh-note')?.value.trim();if(!note)return toast('Isi catatan',true);btn.disabled=true;
 try{const {data:actor,error:ae}=await sb.rpc('ubnb_secure_session',{p_kind:'staff'});if(ae)throw ae;if(!actor?.username)throw Error('Sesi tidak tersedia');const {error}=await sb.from('ku_qardh_penyelesaian').insert({tanggal:today(),jenis:'catatan',jumlah:0,catatan:note,operator:actor.username});if(error)throw error;toast('Catatan tersimpan; tidak mengubah kas atau jurnal');refreshLocationPanel();}catch(e){toast(e.message,true);}finally{btn.disabled=false;}
};


const pendingLocOps={};
async function saveLocOperation(kind,btn){
 const get=id=>document.getElementById(id)?.value||'';
 const isReturn=kind==='return',amount=Number(get(isReturn?'qardh-back-amount':'loc-tr-amount')),note=get(isReturn?'qardh-back-note':'loc-tr-note').trim();
 const from=get('loc-tr-from'),to=get(isReturn?'qardh-back-loc':'loc-tr-to');
 if(!to||(!isReturn&&(!from||from===to))||!Number.isFinite(amount)||amount<=0||!note)return toast('Lengkapi lokasi, nominal dan catatan',true);
 const data={tanggal:today(),kas_id:1,jumlah:amount,catatan:note,...(isReturn?{lokasi:to}:{asal:from,tujuan:to})};
 const fingerprint=JSON.stringify(data);
 if(pendingLocOps[kind]&&pendingLocOps[kind].fingerprint!==fingerprint)return toast('Posting sebelumnya belum pasti; ulangi dengan data yang sama atau periksa riwayat.',true);
 const token=pendingLocOps[kind]?.token||crypto.randomUUID();
 btn.disabled=true;
 try{
 const {data:actor,error:ae}=await sb.rpc('ubnb_secure_session',{p_kind:'staff'});if(ae)throw ae;if(!actor?.username)throw Error('Sesi tidak tersedia');
 if(!pendingLocOps[kind]&&!confirm(isReturn?'Konfirmasi uang telah diterima secara aktual? Tidak ada jurnal penerimaan baru.':'Konfirmasi uang telah berpindah lokasi?'))return;
 pendingLocOps[kind]={fingerprint,token};
 const table=isReturn?'ku_qardh_pengembalian':'ku_transfer_lokasi';
 const {error}=await sb.from(table).insert({...data,token,operator:actor.username});
 if(error){
 if(error.code==='23505'){const {data:prior,error:pe}=await sb.from(table).select('*').eq('token',token).single();if(pe||!prior||prior.operator!==actor.username||Object.entries(data).some(([k,v])=>String(prior[k])!==String(v)))throw error;}
 else {if(error.code&&/^[0-9A-Z]{5}$/.test(error.code)&&!error.code.startsWith('PGRST'))delete pendingLocOps[kind];throw error;}
 }
 delete pendingLocOps[kind];toast('Tercatat; saldo buku dan laba tidak diubah');refreshLocationPanel();
 }catch(e){toast(e.message,true);}finally{btn.disabled=false;}
}
window.FinanceAudit.transferLocation=btn=>saveLocOperation('transfer',btn);
window.FinanceAudit.returnQardh=btn=>saveLocOperation('return',btn);


PAGE_TITLES.kas={title:'Posisi Kas',sub:'Saldo akun dan posisi uang aktual'};
const prevNavR24=showPage;
showPage=function(n,el){
 prevNavR24(n,el||document.querySelector('[data-page="'+n+'"]'));
 document.querySelectorAll('[data-page="'+n+'"]').forEach(x=>{x.classList.add('active');if(x.closest('details'))x.closest('details').open=true;});
 if(n==='cashflow-kas'){renderKasKu();renderKasMutasi();}
 if(['transfer-kas','kas-akbar','qardh'].includes(n))refreshLocationPanel();
};
const r24Refresh=refreshAll;
refreshAll=async function(){await r24Refresh();refreshLocationPanel();};
for(const [id,title,sub] of [['transfer-kas','Transfer Kas','Pemindahan dana antar lokasi dan akun'],['cashflow-kas','Cashflow Kas','Riwayat arus kas'],['kas-akbar','Kas Akbar','Posisi uang pembiayaan'],['qardh','Qardh Al Hasan','Penyelesaian selisih kas']])PAGE_TITLES[id]={title,sub};

})();
