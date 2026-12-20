import {readFileSync,writeFileSync} from 'node:fs'
export const params=JSON.parse(readFileSync('dsp/params.json'))
export const ids=Object.keys(params)
export const log=(k,v)=>console.log(k,typeof v==='number'?v.toFixed(5):v)
const mod=new WebAssembly.Module(readFileSync('.build/model.wasm'))
export class Voice {
 constructor(rate=48000, patch={}) {
   this.fs=rate;this.x=new WebAssembly.Instance(mod).exports;this.x.init(rate)
   this.out=new Float32Array(this.x.memory.buffer,this.x.buffer(),4096)
   this.in=new Float32Array(this.x.memory.buffer,this.x.input(),4096)
   this.patch(patch,true)
 }
 patch(p,snap=false){for(const [k,val] of Object.entries(p)){
    const i=ids.indexOf(k);if(i<0)throw new Error('Unknown param '+k)
    this.x.send(0,i,val,0)
  } if(snap)this.x.snap();return this}
 on(n=69,v=1,s=0){this.x.send(1,n,v,s);return this}
 off(n=69,s=0){this.x.send(2,n,0,s);return this}
 status(i){return this.x.status(i)}
 render(s,src=null){return this.frames(Math.round(s*this.fs),src)}
 frames(n,src=null){
   const a=new Float32Array(n)
   for(let j=0;j<n;j+=4096){
     const len=Math.min(n-j,4096)
     if(src)this.in.set(src.subarray(j,j+len))
     this.x.render(len,+!!src)
     a.set(this.out.subarray(0,len),j)
   }
   return a
 }
}
export const rms=x=>Math.sqrt(x.reduce((s,a)=>s+a*a,0)/x.length)
export const peak=x=>x.reduce((s,a)=>Math.max(s,Math.abs(a)),0)
export function frequency(x,rate){
 let first=-1,last=-1,count=0
 for(let i=1;i<x.length;i++)if(x[i]>0&&x[i-1]<=0){
  last=i-x[i]/(x[i]-x[i-1]);if(first<0)first=last
  count++
 }
 return count<2?0:rate*(count-1)/(last-first)
}
export function amplitude(x,hz,rate){
 let c=0,s=0
 for(let i=0;i<x.length;i++){
   const p=6.283185307*hz*i/rate, a=x[i]*(1-Math.cos(6.283185307*i/x.length))
   c+=a*Math.cos(p);s+=a*Math.sin(p)
 }
 return Math.hypot(c,s)*2/x.length
}
export const solo={osc1:1,osc2:0,osc3:0,emphasis:0,contour:0,drift:0,cutoff:4,range1:3,wave1:0,aAttack:0,aSustain:10,track1:0,track2:0}
export const noOsc={...solo,osc1:0}
export function writeWave(path,samples,fs=48000){
 const buf=Buffer.alloc(44+samples.length*3)
 buf.write('RIFF');buf.writeUInt32LE(buf.length-8,4);buf.write('WAVEfmt ',8)
 buf.writeUInt32LE(16,16);buf.writeUInt16LE(1,20);buf.writeUInt16LE(1,22)
 buf.writeUInt32LE(fs,24);buf.writeUInt32LE(fs*3,28);buf.writeUInt16LE(3,32);buf.writeUInt16LE(24,34)
 buf.write('data',36);buf.writeUInt32LE(buf.length-44,40)
 samples.forEach((v,i)=>buf.writeIntLE(Math.round(Math.min(.9999999,Math.max(-1,v))*8388607),44+i*3,3))
 writeFileSync(path,buf)
}
