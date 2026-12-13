const fs=require('fs'),path=require('path');
const faceapi=require('face-api.js'),canvas=require('@napi-rs/canvas');
function Canvas(w=1,h=1){return canvas.createCanvas(w,h)}
Object.defineProperty(Canvas,Symbol.hasInstance,{value:o=>o instanceof canvas.CanvasElement});
faceapi.env.monkeyPatch({Canvas,Image:canvas.Image,ImageData:canvas.ImageData});
const root=__dirname;
function decode(s){const b=Buffer.from(s,'base64');return Array.from({length:b.length/512},(_,j)=>Array.from({length:128},(_,i)=>b.readFloatLE((j*128+i)*4)))}
function dist(a,b){return Math.sqrt(a.reduce((sum,v,i)=>sum+(v-b[i])**2,0))}
function score(ds){const s=[...ds].sort((a,b)=>a-b).slice(0,3),m=s.reduce((a,b)=>a+b,0)/3;return m<=.5?m:s[0]<=.43&&s[1]<=.47&&s[2]<=.8?s[1]:m}
function quality(image,box){const c=canvas.createCanvas(96,96),ctx=c.getContext('2d');ctx.drawImage(image,box.x,box.y,box.width,box.height,0,0,96,96);const rgba=ctx.getImageData(0,0,96,96).data,g=new Float32Array(9216);let light=0;for(let i=0;i<g.length;i++){const n=i*4;g[i]=.299*rgba[n]+.587*rgba[n+1]+.114*rgba[n+2];light+=g[i]}light/=g.length;let sum=0,sq=0,n=0;for(let y=1;y<95;y++)for(let x=1;x<95;x++){const i=y*96+x,v=4*g[i]-g[i-1]-g[i+1]-g[i-96]-g[i+96];sum+=v;sq+=v*v;n++}const sharp=sq/n-(sum/n)**2;return {light,sharp,ok:light>=45&&light<=225&&sharp>=8}}
(async()=>{
 const people=JSON.parse(fs.readFileSync(path.join(root,'candidates.json'),'utf8')).map(p=>({...p,formats:decode(p.template)}));
 await Promise.all([faceapi.nets.tinyFaceDetector.loadFromDisk(path.join(root,'models')),faceapi.nets.faceLandmark68TinyNet.loadFromDisk(path.join(root,'models')),faceapi.nets.faceRecognitionNet.loadFromDisk(path.join(root,'models'))]);
 const results=[];
 for(const p of people){
  let row={did:p.did,nama:p.nama,revision:p.revision};
  try{
   const image=await canvas.loadImage(path.join(root,'photos',p.did+'.jpg'));
   let faces=[];for(const size of [320,224,416,608]){faces=await faceapi.detectAllFaces(image,new faceapi.TinyFaceDetectorOptions({inputSize:size,scoreThreshold:.5})).withFaceLandmarks(true).withFaceDescriptors();if(faces.length)break;}row.faceCount=faces.length;
   if(faces.length!==1)row.reason='Jumlah wajah bukan satu';
   else if(faces[0].detection.box.width<80)row.reason='Wajah terlalu kecil';
   else {
    const f=faces[0],v=Array.from(f.descriptor),q=quality(image,f.detection.box);
    const ownDistances=p.formats.map(t=>dist(v,t)).sort((a,b)=>a-b),ownScore=score(ownDistances);
    const otherScore=Math.min(...people.filter(o=>o.did!==p.did).map(o=>score(o.formats.map(t=>dist(v,t)))));
    Object.assign(row,{quality:q,ownScore,ownDistances,otherScore,margin:otherScore-ownScore});
    if(!p.foto_url.includes('/jamaah/ubaid-'))row.reason='Foto lama bukan hasil pengambilan UBAID';else if(!q.ok)row.reason='Kualitas foto belum memenuhi';
    else if(ownDistances[1]>.5||ownScore>.5||otherScore-ownScore<.07)row.reason='Kecocokan pemilik belum cukup pasti';
    else {row.accepted=true;const b=Buffer.alloc(512);v.forEach((x,i)=>b.writeFloatLE(x,i*4));row.smile=b.toString('base64');}
   }
  }catch(e){row.reason='Pemrosesan foto gagal: '+e.message}
  results.push(row);fs.writeFileSync(path.join(root,'backfill-results.json'),JSON.stringify(results));
  console.log(results.length+'/'+people.length+': '+(row.accepted?'eligible':row.reason));
 }
 console.log('Ready for upgrade: '+results.filter(x=>x.accepted).length+'/'+results.length);
})().catch(e=>{console.error(e.stack);process.exitCode=1});
