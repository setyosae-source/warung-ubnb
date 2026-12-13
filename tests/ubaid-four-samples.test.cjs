const fs=require('node:fs'),vm=require('node:vm'),assert=require('node:assert/strict');
const path=require('node:path'),{stripTypeScriptTypes}=require('node:module');
const root=path.resolve(__dirname,'..');
const app=fs.readFileSync(path.join(root,'ubaid-terminal-local/app.js'),'utf8');
const context={Uint8Array,Float32Array,DataView,atob};vm.createContext(context);
vm.runInContext(app.match(/function unpack\(items\)\{[^\n]+/)[0]+'\n'+app.match(/function robustScore\(ds\)\{[^\n]+/)[0],context);
const template=n=>Buffer.from(new Float32Array(n*128).fill(.1).buffer).toString('base64');
for(const count of [3,4])assert.equal(context.unpack([{template:template(count)}])[0].formats.length,count);
assert.throws(()=>context.unpack([{template:template(2)}]));
for(const distances of [[.3,.4,.5],[.4,.45,.79],[.6,.7,.8]]){
 const sorted=[...distances].sort((a,b)=>a-b),mean=distances.reduce((a,b)=>a+b,0)/3;
 const expected=mean<=.5?mean:sorted[0]<=.43&&sorted[1]<=.47&&sorted[2]<=.8?sorted[1]:mean;
 assert.equal(context.robustScore(distances),expected);
}
assert.equal(context.robustScore([.7,.4,.45,.5]),(.4+.45+.5)/3);
const matcher=stripTypeScriptTypes(fs.readFileSync(path.join(root,'supabase/functions/ubaid-face-match-pilot/index.ts'),'utf8'));
vm.runInContext(matcher.split('Deno.serve')[0],context);
assert.equal(context.vectors(template(3)).length,3);
assert.equal(context.vectors(template(4)).length,4);
assert.equal(context.vectors(template(1),1).length,1);
assert.throws(()=>context.vectors(template(2)));
let handler,calls=[];
const edge={Response,Uint8Array,DataView,atob,crypto,fetch:async(url,opts)=>{calls.push(JSON.parse(opts.body));return {ok:true,json:async()=>({ok:true,status:'approved'})}},Deno:{serve:f=>handler=f,env:{get:()=> 'test'}}};
vm.createContext(edge);vm.runInContext(stripTypeScriptTypes(fs.readFileSync(path.join(root,'supabase/functions/ubaid-face-enrollment/index.ts'),'utf8')),edge);
async function submit(count,bad=false){
 const vector=new Float32Array(count*128).fill(.1);if(bad)vector[0]=NaN;calls=[];
 return handler(new Request('https://ubnb.pw/test',{method:'POST',headers:{origin:'https://ubnb.pw','Content-Type':'application/json'},body:JSON.stringify({action:'submit',token:'a'.repeat(64),data:{consent:'pilot-adult-v1',model:'face-api-0.22.2-128-f32le',template:Buffer.from(vector.buffer).toString('base64')}})}));
}
(async()=>{
 for(const count of [3,4]){assert.equal((await submit(count)).status,200);assert.equal(calls[0].p_action,'submit');}
 assert.equal((await submit(2)).status,400);assert.equal((await submit(4,true)).status,400);
 const html=fs.readFileSync(path.join(root,'ubaid-face-enroll.html'),'utf8');const script=html.match(/<script>\n([\s\S]*?)<\/script>/)[1];new vm.Script(script);
 const encoder=script.match(/function encodeSamples\(values\)\{[^\n]+/)[0];
 const ctx={Uint8Array,DataView,btoa};vm.createContext(ctx);vm.runInContext(encoder,ctx);
 const values=[.1,.2,.3,.4].map(x=>new Float32Array(128).fill(x)),encoded=Buffer.from(ctx.encodeSamples(values),'base64');
 assert.equal(encoded.length,2048);for(const [i,x] of [.1,.3,.4,.2].entries())assert(Math.abs(encoded.readFloatLE(i*512)-x)<1e-6);
 assert.throws(()=>ctx.encodeSamples(values.slice(0,3)));
 console.log('PASS: legacy/new decoding and matching, canonical smile storage, edge validation, enrollment syntax.');
})().catch(error=>{console.error(error);process.exitCode=1});
