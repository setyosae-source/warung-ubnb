const assert = require('node:assert/strict');
const {jsPDF} = require('jspdf');
require('jspdf-autotable');
require('../raport-pdf-v2.js');
const base={start:'2026-11-01',end:'2026-11-28',group:'PW4',name:'UAT Tanpa Anak',sym:false,personal:true,parents:[{name:'UAT Tanpa Anak',events:[{id:1,date:'2026-11-20',name:'Sambung Kelompok',status:'H'},{id:2,date:'2026-11-21',name:'Musyawarah',status:'I'}]}],children:[]};
for(const snapshot of [base,{...base,parents:[{name:'UAT Tanpa Anak',events:[]}]}]){
 const pdf=UBNBRaportPDF.render(snapshot,jsPDF), content=pdf.output();
 assert(content.startsWith('%PDF-'),'Valid PDF produced');
 assert(content.includes('KETERTIBAN KEHADIRAN PRIBADI'),'Personal heading');
 assert(content.includes('Nama: UAT Tanpa Anak'),'Personal name instead of family name');
 assert(!content.includes('PERFORMA KEHADIRAN ANAK'),'No irrelevant child section');
 assert.equal(pdf.getNumberOfPages(),1,'Individual report fits on one page');
}
const family=UBNBRaportPDF.render({...base,personal:false,name:'UAT Family'},jsPDF).output();
assert(family.includes('PERFORMA KEHADIRAN ORANG TUA'),'Family heading retained');
assert(family.includes('PERFORMA KEHADIRAN ANAK'),'Family child heading retained');
console.log('PASS: real PDF rendering for published personal reports with/without events and family compatibility');
