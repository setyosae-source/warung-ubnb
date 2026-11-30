/* Raport resmi UBNB - renderer v2, consumes validated published snapshot. */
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
 const doc=new JsPDF({orientation:'portrait',unit:'mm',format:'a4'});
 if(typeof doc.autoTable!=='function')throw Error('Pustaka tabel PDF belum tersedia');
 const W=210,M=10;let y=12;
 function space(n){if(y+n>275){doc.addPage();y=12;}}
 function text(t,size=10,bold=false){const lines=doc.splitTextToSize(String(t||''),W-2*M);space(lines.length*size*.42+2);doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.text(lines,M,y);y+=lines.length*size*.42+2;}
 function table(opts){doc.autoTable({startY:y,margin:{top:12,bottom:12,left:M,right:M},theme:'grid',styles:{fontSize:9,cellPadding:1.2,lineColor:[145,145,145],lineWidth:.15,textColor:[20,20,20],overflow:'linebreak'},headStyles:{fillColor:[255,255,255],textColor:[20,20,20],fontStyle:'bold'},...opts});y=doc.lastAutoTable.finalY+5;}
 doc.setFontSize(15);doc.setFont('helvetica','bold');doc.text('REKAP KEHADIRAN',W/2,y,{align:'center'});y+=6;doc.setFontSize(10);doc.text('PPG DESA PERWIRA',W/2,y,{align:'center'});y+=6;
 text('Periode: '+fmt(start)+' - '+fmt(end));if(!sym)text((snapshot.personal?'Nama: ':'Keluarga: ')+name+' | Kelompok: '+group);
 if(!sym){text(snapshot.personal?'KETERTIBAN KEHADIRAN PRIBADI':'A. PERFORMA KEHADIRAN ORANG TUA',11,true);
 const parents=(snapshot.parents||[]).map(p=>({...p,events:(p.events||[]).filter(e=>e.date>=start&&e.date<=end)}));
 const eventKey=e=>String(e.id??(e.date+'|'+e.name));
 const all=[...new Map(parents.flatMap(p=>p.events.map(e=>[eventKey(e),e]))).values()].sort((a,b)=>a.date.localeCompare(b.date)||String(a.id??a.name).localeCompare(String(b.id??b.name),undefined,{numeric:true}));
 const short=e=>String(e.shortName||e.name||'Acara').replace(/Penyampaian HASDA Bulan .*/i,'HASDA').replace(/Sambung/gi,'Samb.').replace(/Kelompok/gi,'Klp.').replace(/Musyawarah/gi,'Musy.').replace(/Penerobosan/gi,'Trob.');
 const maxCols=7;
 const chunks=all.length?Array.from({length:Math.ceil(all.length/maxCols)},(_,i)=>all.slice(i*maxCols,(i+1)*maxCols)):[[]];
 for(let idx=0;idx<chunks.length;idx++){
 const events=chunks[idx],last=idx===chunks.length-1,recapHeaders=last?['H','I','S','TK','%']:[];
 const widths=last?[8,8,8,9,14]:[],nameWidth=40,eventWidth=14.5; const tableWidth=nameWidth+events.length*eventWidth+widths.reduce((x,y)=>x+y,0);
 const heads=[['Tgl',...events.map(e=>fmt(e.date).slice(0,5)),...recapHeaders.map(x=>({content:x,rowSpan:3,styles:{valign:'middle',halign:'center',fillColor:[238,238,238]}}))],['Hari',...events.map(e=>days[day(e.date)].slice(0,3))],['Acara',...events.map(short)]];
 const body=parents.map(p=>{const map=new Map(p.events.map(e=>[eventKey(e),status(e.status)])),c=counts(p.events.map(e=>status(e.status)));return [p.name,...events.map(e=>{const v=map.get(eventKey(e));return v==='T'?'TK':v||'';}),...(last?[c.H,c.I,c.S,c.T,c.pct]:[])];});
 if(chunks.length>1)text('Bagian '+(idx+1)+'/'+chunks.length+(last?' — rekap seluruh periode':''),8);
 space(30);
 table({head:heads,body,tableWidth,showHead:'everyPage',styles:{fontSize:8,cellPadding:.9,halign:'center',valign:'middle',lineWidth:.15,lineColor:[145,145,145],textColor:[20,20,20],overflow:'linebreak'},columnStyles:Object.fromEntries([[0,{cellWidth:nameWidth,halign:'left'}],...events.map((e,i)=>[i+1,{cellWidth:eventWidth}]),...widths.map((w,i)=>[events.length+1+i,{cellWidth:w}])]),didParseCell(h){const c=h.column.index;if(c===0)h.cell.styles.halign='left';if(h.section==='head'&&c>0&&c<=events.length&&[0,6].includes(day(events[c-1].date)))h.cell.styles.fillColor=[225,229,235];if(h.section==='body'){if(c>events.length){h.cell.styles.fillColor=[240,240,240];h.cell.styles.fontStyle='bold';}else if(c>0){const v=h.cell.raw==='TK'?'T':h.cell.raw;if(colors[v])h.cell.styles.fillColor=colors[v];}}}});
 }
 }
 if(!snapshot.personal){if(!sym)y+=8;
 space(22);text((sym?'':'B. ')+'PERFORMA KEHADIRAN ANAK',11,true);}
 const cardX=M,cardW=W-2*M,pad=3,labelWidth=18;
 const dayWidth=(cardW-2*pad-labelWidth)/14;
 const groups=[...new Set(ds.map(d=>d.slice(0,7)))].flatMap(m=>{const days=ds.filter(d=>d.startsWith(m));return Array.from({length:Math.ceil(days.length/14)},(_,i)=>({m,dd:days.slice(i*14,(i+1)*14)}));});
 for(const child of snapshot.children||[]){
 const attendance=child.attendance||{},c=counts(ds.filter(d=>Object.hasOwn(attendance,d)).map(d=>status(attendance[d])));
 const notes=(child.notes||[]).map(n=>(n.date?fmt(n.date)+' - ':'')+(n.text||n));
 const heading=String(child.name||'')+' - '+String(child.className||'');
 doc.setFont('helvetica','bold');doc.setFontSize(10);const headingLines=doc.splitTextToSize(heading,cardW-2*pad);
 doc.setFont('helvetica','normal');doc.setFontSize(9);const noteLines=notes.flatMap(n=>doc.splitTextToSize(n,cardW-2*pad));
 const estimated=pad*2+headingLines.length*4.4+9+groups.length*26+(noteLines.length?8+noteLines.length*4:0)+5;
 if(estimated<=260&&y+estimated>275){doc.addPage();y=12;}else space(32);
 let top=y,cardPage=doc.internal.getCurrentPageInfo().pageNumber;y+=pad+4;
 function closeCard(bottom){doc.setDrawColor(180,190,184);doc.setLineWidth(.2);doc.roundedRect(cardX,top,cardW,Math.max(8,bottom-top),1.5,1.5,'S');}
 function nextCardPage(){closeCard(Math.min(y+pad,279));doc.addPage();cardPage=doc.internal.getCurrentPageInfo().pageNumber;top=12;y=top+pad+4;doc.setFont('helvetica','bold');doc.setFontSize(9);doc.text(heading+' (lanjutan)',cardX+pad,y,{maxWidth:cardW-2*pad});y+=6;}
 function need(n){if(y+n+pad>275)nextCardPage();}
 function cardText(lines,size=10,bold=false){for(const line of lines){need(size*.42+1);doc.setFont('helvetica',bold?'bold':'normal');doc.setFontSize(size);doc.text(String(line),cardX+pad,y);y+=size*.42+1;}}
 cardText(headingLines,10,true);
 cardText(['Wajib: '+c.n+'     H: '+c.H+'     I: '+c.I+'     S: '+c.S+'     T: '+c.T+'     Kehadiran: '+c.pct],10,true);y+=2;
 for(const {m,dd} of groups){
 need(26);cardText([month(m)+' | '+dd[0].slice(8)+'–'+dd[dd.length-1].slice(8)],10,true);
 doc.autoTable({startY:y,margin:{top:12,bottom:12,left:cardX+pad,right:cardX+pad},tableWidth:labelWidth+dd.length*dayWidth,theme:'grid',head:[['Tgl',...dd.map(d=>d.slice(8))],['Hari',...dd.map(d=>days[day(d)][0])]],body:[['KBM',...dd.map(d=>Object.hasOwn(attendance,d)?status(attendance[d]):'')]],styles:{fontSize:9,cellPadding:.8,halign:'center',lineWidth:.15,lineColor:[145,145,145],textColor:[20,20,20],overflow:'linebreak'},headStyles:{fillColor:[255,255,255],textColor:[20,20,20],fontStyle:'bold'},columnStyles:Object.fromEntries([[0,{cellWidth:labelWidth,halign:'left'}],...dd.map((d,i)=>[i+1,{cellWidth:dayWidth}])]),pageBreak:'avoid',didParseCell(h){if(h.column.index===0)return;const d=dd[h.column.index-1];if(h.section==='head'&&[0,6].includes(day(d)))h.cell.styles.fillColor=[225,229,235];if(h.section==='body'&&colors[h.cell.raw])h.cell.styles.fillColor=colors[h.cell.raw];}});
 y=doc.lastAutoTable.finalY+4;
 }
 if(Array.isArray(child.teachers)){
 need(12);cardText(['GURU PENGAJAR'],10,true);
 const total=Number(child.teachingSessions)||0;
 for(const t of child.teachers){const n=Number(t.sessions)||0;cardText(doc.splitTextToSize(String(t.name)+' : '+n+' kali'+(total?' ('+(100*n/total).toLocaleString('id-ID',{maximumFractionDigits:1})+'%)':''),cardW-2*pad),9);}
 if(child.unknownTeacherSessions)cardText(['Guru tidak tercatat: '+child.unknownTeacherSessions+' sesi'],9);
 cardText(['Total sesi dihadiri: '+total],9,true);
 }else{cardText(['Data guru belum tersedia pada penerbitan ini.'],9);}
 need(12);cardText(['MATERI PEMBELAJARAN'],10,true);
 if(Array.isArray(child.materials)&&child.materials.length){
 const grouped=new Map();for(const m of child.materials){const key=JSON.stringify([m.kind||'Kelas',String(m.text||'').trim(),m.teacher||'']);if(!grouped.has(key))grouped.set(key,{...m,dates:new Set()});if(m.date)grouped.get(key).dates.add(m.date);}for(const m of grouped.values()){const label=(m.kind||'Kelas')+(m.teacher?' | '+m.teacher:'');need(17);doc.setFontSize(9);cardText(doc.splitTextToSize(label,cardW-2*pad),9,true);doc.setFontSize(10);cardText(doc.splitTextToSize(String(m.text||''),cardW-2*pad),10);if(m.dates.size){doc.setFontSize(9);cardText(doc.splitTextToSize([...m.dates].sort().map(fmt).join(', '),cardW-2*pad),9);}}
 }else{cardText(['Belum ada materi tercatat.'],9);}
 if(noteLines.length){need(12);cardText(['Catatan khusus guru'],11,true);cardText(notes.flatMap(n=>{doc.setFontSize(10);return doc.splitTextToSize(n,cardW-2*pad);}),10);}
 closeCard(y+pad);y+=pad+7;
 }
 text('H = Hadir | I = Izin | S = Sakit | T / TK = Tanpa keterangan | Kosong = tidak ada kewajiban',8);
 const pages=doc.getNumberOfPages();for(let i=1;i<=pages;i++){doc.setPage(i);doc.setFontSize(8);doc.setFont('helvetica','normal');doc.text(i+' / '+pages,200,291,{align:'right'});}return doc;
}
function renderGroup(snapshot,JsPDF=root.jspdf?.jsPDF){
 if(!JsPDF)throw Error('Pustaka PDF belum tersedia');
 const ds=dates(snapshot.start,snapshot.end),doc=new JsPDF({orientation:'landscape',unit:'mm',format:'a4'}),M=10,W=297;
 const order=['Bapak-bapak','Ibu-ibu','Cabe Rawit Tahap A','Cabe Rawit Tahap B','Cabe Rawit Tahap C','Pra Remaja','Remaja','Remaja & Dewasa','Usia Nikah','Belum dikategorikan'];
 let first=true,y=12,prevGroup='',prevType='';
 function page(group,type){if(!first)doc.addPage();first=false;y=12;doc.setFont('helvetica','bold');doc.setFontSize(15);doc.text('REKAP KEHADIRAN',W/2,y,{align:'center'});y+=6;doc.setFontSize(10);doc.text('PPG DESA PERWIRA | '+group,W/2,y,{align:'center'});y+=6;doc.setFont('helvetica','normal');doc.text('Periode '+fmt(snapshot.start)+' - '+fmt(snapshot.end),M,y);y+=7;doc.setFont('helvetica','bold');doc.text(type.toUpperCase(),M,y);y+=5;}
 function ensure(group,type,n){if(y+n>190)page(group,type+' (lanjutan)');}
 function heading(t){doc.setFont('helvetica','bold');doc.setFontSize(10);doc.text(t,M,y);y+=5;}
 function matrix(rows,cols,labels,group,type,last,adult){
 const widths=[9,9,9,10,15],nameW=49,available=W-2*M-nameW-widths.reduce((a,b)=>a+b,0),cw=adult?available/Math.max(12,cols.length):available/31;
 const headers=[['Nama / Tgl',...cols.map(c=>adult?fmt(c.date).slice(0,5):c.slice(8)),...['H','I','S','TK','%'].map(t=>({content:t,rowSpan:adult?3:2,styles:{valign:'middle',fillColor:[238,238,238]}}))],['Hari',...cols.map(c=>adult?days[day(c.date)]:days[day(c)][0])]];
 if(adult)headers.push(['Acara',...labels]);
 const body=rows.map(r=>{const m=adult?new Map((r.events||[]).map(e=>[String(e.id??(e.date+'|'+e.name)),status(e.status)])):new Map(Object.entries(r.attendance||{}).map(([d,v])=>[d,status(v)]));const c=counts([...m.values()]);return [r.name,...cols.map(k=>{const v=m.get(adult?String(k.id??(k.date+'|'+k.name)):k);return v==='T'?'TK':v||'';}),...(last?[c.H,c.I,c.S,c.T,c.pct]:['','','','',''])];});
 doc.autoTable({startY:y,margin:{top:15,bottom:14,left:M,right:M},theme:'grid',tableWidth:nameW+cols.length*cw+widths.reduce((a,b)=>a+b,0),head:headers,body,showHead:'everyPage',styles:{fontSize:adult?8:7,cellPadding:.65,lineWidth:.15,lineColor:[145,145,145],textColor:[20,20,20],halign:'center',valign:'middle',overflow:'linebreak'},headStyles:{fillColor:[255,255,255],textColor:[20,20,20],fontStyle:'bold'},columnStyles:Object.fromEntries([[0,{cellWidth:nameW,halign:'left'}],...cols.map((c,i)=>[i+1,{cellWidth:cw}]),...widths.map((w,i)=>[cols.length+1+i,{cellWidth:w}])]),didParseCell(h){const i=h.column.index;if(i===0)h.cell.styles.halign='left';if(h.section==='body'){if(i>cols.length){h.cell.styles.fillColor=[240,240,240];h.cell.styles.fontStyle='bold';}else if(i>0){const v=h.cell.raw==='TK'?'T':h.cell.raw;if(colors[v])h.cell.styles.fillColor=colors[v];}}else if(i>0&&i<=cols.length&&[0,6].includes(day(adult?cols[i-1].date:cols[i-1])))h.cell.styles.fillColor=[225,229,235];},willDrawPage(h){if(h.pageNumber>1){doc.setFontSize(9);doc.setFont('helvetica','bold');doc.text(group+' | '+type+' | '+fmt(snapshot.start)+' - '+fmt(snapshot.end),M,9);}}});y=doc.lastAutoTable.finalY+6;
 }
 const sections=[...(snapshot.sections||[])].sort((a,b)=>a.group.localeCompare(b.group)||order.indexOf(a.category)-order.indexOf(b.category));
 for(const sec of sections){const adult=sec.category==='Bapak-bapak'||sec.category==='Ibu-ibu',type=adult?sec.category:'Generus';if(first||sec.group!==prevGroup||type!==prevType)page(sec.group,type);prevGroup=sec.group;prevType=type;const rows=sec.members||[];
 if(adult){const ev=[...new Map(rows.flatMap(r=>(r.events||[]).map(e=>[String(e.id??(e.date+'|'+e.name)),e]))).values()].sort((a,b)=>a.date.localeCompare(b.date)||String(a.id).localeCompare(String(b.id)));const chunks=ev.length?Array.from({length:Math.ceil(ev.length/12)},(_,i)=>ev.slice(i*12,(i+1)*12)):[[]];chunks.forEach((cs,i)=>{ensure(sec.group,type,30);heading(sec.category+' ('+rows.length+' jamaah)'+(chunks.length>1?' | Bagian '+(i+1)+'/'+chunks.length:''));matrix(rows,cs,cs.map(e=>e.shortName||e.name),sec.group,type,i===chunks.length-1,true);});}
 else {const months=[...new Set(ds.map(d=>d.slice(0,7)))];months.forEach((m,i)=>{ensure(sec.group,type,30);heading(sec.category+' ('+rows.length+' jamaah) | '+month(m));matrix(rows,ds.filter(d=>d.startsWith(m)),[],sec.group,type,i===months.length-1,false);});}
 }
 if(first)page(snapshot.scope,'Tidak ada data');
 for(let i=1,n=doc.getNumberOfPages();i<=n;i++){doc.setPage(i);doc.setFontSize(8);doc.setFont('helvetica','normal');doc.text('H: Hadir | I: Izin | S: Sakit | TK: Tanpa Keterangan | kosong: tidak wajib',M,204);doc.text(i+' / '+n,287,204,{align:'right'});}return doc;
}
root.UBNBRaportPDF=Object.freeze({render,renderGroup,counts,status,dates});
})(globalThis);
