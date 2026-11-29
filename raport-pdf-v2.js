/* Raport resmi UBNB - renderer v1, consumes validated published snapshot. */
(function(root){
'use strict';
const colors={H:[183,225,161],I:[255,241,155],S:[255,197,140],T:[248,181,194]};
const days=['Minggu','Senin','Selasa','Rabu','Kamis','Jumat','Sabtu'];
const date=s=>new Date(s+'T12:00:00Z');
const day=s=>date(s).getUTCDay();
const fmt=s=>date(s).toLocaleDateString('id-ID',{timeZone:'UTC',day:'2-digit',month:'2-digit',year:'numeric'});
const month=s=>date(s+'-01').toLocaleDateString('id-ID',{timeZone:'UTC',month:'long',year:'numeric'});
const status=s=>{const v=String(s||'').toLowerCase().trim();return ({h:'H',hadir:'H',terlambat:'H',i:'I',izin:'I',ijin:'I',s:'S',sakit:'S',t:'T',tk:'T',tidak_hadir:'T',alpha:'T',alpa:'T'})[v]||'T';};
const counts=a=>{const c={H:0,I:0,S:0,T:0};a.forEach(v=>{if(v in c)c[v]++;});const n=Object.values(c).reduce((a,b)=>a+b,0);return {...c,n,pct:n?(100*c.H/n).toLocaleString('id-ID',{maximumFractionDigits:1})+'%':'—'};};
function dates(start,end){if(!/^\d{4}-\d{2}-\d{2}$/.test(start)||!/^\d{4}-\d{2}-\d{2}$/.test(end)||start>end)throw Error('Periode tidak valid');const out=[];for(let d=date(start);d<=date(end);d.setUTCDate(d.getUTCDate()+1)){if(out.length>=366)throw Error('Periode maksimal 366 hari');out.push(d.toISOString().slice(0,10));}return out;}
function render(snapshot,JsPDF=root.jspdf?.jsPDF){
 if(!JsPDF)throw Error('Pustaka PDF belum tersedia');
 const {start,end,group,name,sym}=snapshot, ds=dates(start,end);
 const doc=new JsPDF({orientation:'landscape',unit:'mm',format:'a4'});
 if(typeof doc.autoTable!=='function')throw Error('Pustaka tabel PDF belum tersedia');
 const W=297,M=10;let y=12;
 function space(n){if(y+n>192){doc.addPage();y=12;}}
 function text(t,size=10,bold=false){const lines=doc.splitTextToSize(String(t||''),W-2*M);space(lines.length*size*.42+2);doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.text(lines,M,y);y+=lines.length*size*.42+2;}
 function table(opts){doc.autoTable({startY:y,margin:{top:12,bottom:12,left:M,right:M},theme:'grid',styles:{fontSize:9,cellPadding:1.2,lineColor:[145,145,145],lineWidth:.15,textColor:[20,20,20],overflow:'linebreak'},headStyles:{fillColor:[255,255,255],textColor:[20,20,20],fontStyle:'bold'},...opts});y=doc.lastAutoTable.finalY+5;}
 doc.setFontSize(15);doc.setFont('helvetica','bold');doc.text(sym?'RAPORT KBM':'RAPORT KETERTIBAN KELUARGA',W/2,y,{align:'center'});y+=6;doc.setFontSize(10);doc.text('PPG DESA PERWIRA',W/2,y,{align:'center'});y+=6;
 text('Periode: '+fmt(start)+' - '+fmt(end));if(!sym)text('Keluarga: '+name+' | Kelompok: '+group);
 if(!sym){text('A. PERFORMA KEHADIRAN ORANG TUA',11,true);
 for(const p of snapshot.parents||[]){space(23);text(p.name,10,true);const events=(p.events||[]).filter(e=>e.date>=start&&e.date<=end).sort((a,b)=>a.date.localeCompare(b.date));const c=counts(events.map(e=>status(e.status)));table({head:[['Hari','Tgl','Acara','H','I','S','TK','%']],body:events.map(e=>[days[day(e.date)],fmt(e.date),e.shortName||e.name,...['H','I','S','T'].map(v=>status(e.status)===v?'1':''),'']),foot:[['Total','',c.n+' acara',c.H,c.I,c.S,c.T,c.pct]],footStyles:{fillColor:[240,240,240],textColor:[20,20,20]},columnStyles:{0:{cellWidth:25},1:{cellWidth:29},2:{cellWidth:143},3:{cellWidth:16,halign:'center'},4:{cellWidth:16,halign:'center'},5:{cellWidth:16,halign:'center'},6:{cellWidth:16,halign:'center'},7:{cellWidth:16,halign:'center'}}});}}
 text((sym?'':'B. ')+'PERFORMA KEHADIRAN ANAK',11,true);
 for(const child of snapshot.children||[]){space(32);text(child.name+' - '+child.className,10,true);const attendance=child.attendance||{};for(const m of [...new Set(ds.map(d=>d.slice(0,7)))]){const dd=ds.filter(d=>d.startsWith(m));space(28);text(month(m),9,true);const width=(W-2*M-18)/dd.length;table({head:[['Tgl',...dd.map(d=>d.slice(8))],['Hari',...dd.map(d=>days[day(d)][0])]],body:[['KBM',...dd.map(d=>Object.hasOwn(attendance,d)?status(attendance[d]):'')]],styles:{fontSize:8,cellPadding:.8,halign:'center',lineWidth:.15,lineColor:[145,145,145],textColor:[20,20,20]},columnStyles:Object.fromEntries([[0,{cellWidth:18,halign:'left'}],...dd.map((d,i)=>[i+1,{cellWidth:width}])]),didParseCell(h){if(h.column.index===0)return;const d=dd[h.column.index-1];if(h.section==='head'&&[0,6].includes(day(d)))h.cell.styles.fillColor=[225,229,235];if(h.section==='body'&&colors[h.cell.raw])h.cell.styles.fillColor=colors[h.cell.raw];}});}
 const c=counts(ds.filter(d=>Object.hasOwn(attendance,d)).map(d=>status(attendance[d])));text('Wajib: '+c.n+'    H: '+c.H+'    I: '+c.I+'    S: '+c.S+'    T: '+c.T+'    Kehadiran: '+c.pct,10,true);}
 text('H = Hadir | I = Izin | S = Sakit | T / TK = Tanpa keterangan | Kosong = tidak ada kelas wajib',8);
 const noted=(snapshot.children||[]).filter(c=>(c.notes||[]).length);if(noted.length){text((sym?'':'C. ')+'CATATAN ANAK',11,true);for(const c of noted){text(c.name,10,true);for(const n of c.notes)text((n.date?fmt(n.date)+' - ':'')+(n.text||n),9);}}
 const pages=doc.getNumberOfPages();for(let i=1;i<=pages;i++){doc.setPage(i);doc.setFontSize(8);doc.setFont('helvetica','normal');doc.text(i+' / '+pages,287,204,{align:'right'});}return doc;
}
root.UBNBRaportPDF=Object.freeze({render,counts,status,dates});
})(globalThis);
