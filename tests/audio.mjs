// Exercises the exact WASM payload shipped in the standalone HTML.
import {test} from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {Voice,peak,amplitude,rms,frequency,ids,params,solo,noOsc} from './lab.mjs'
const fs=48000
const voice=(p={},rate=fs)=>new Voice(rate,{...solo,...p})
const db=x=>20*Math.log10(Math.max(x,1e-12))
const near=(x,target,tol,label='')=>assert.ok(Number.isFinite(x)&&Math.abs(x-target)<=tol,
  label+' measured '+x+', expected '+target+' ± '+tol)
const hz=(v,duration=.14)=>frequency(v.render(duration),v.fs)
const note=n=>440*2**((n-69)/12)
const tone=(hz,n,level=.06)=>Float32Array.from({length:n},(_,i)=>level*Math.cos(i*(2*Math.PI*hz/fs)))
const bank=JSON.parse(readFileSync('src/programs.json'))
const rates=[44100,48000,96000,192000]
const pedal=(v,down,s=0)=>v.x.send(3,0,+down,s)
const status=(v,k)=>v.status(100+ids.indexOf(k))
const plug=(v,on)=>v.x.send(7,0,+on,0)
const panic=v=>v.x.send(5,0,0,0)
const preview=(v,k)=>v.x.send(9,k,0,2)

test('parameter index table, bounds, defaults and invalid events',()=>{
 const v=new Voice()
 for(const [i,id] of ids.entries()){
   const [,,lo,hi,start]=params[id]
   near(status(v,id),start,.00001,id)
   v.x.send(0,i,hi+11,0);near(status(v,id),hi,.00001)
   v.x.send(0,i,NaN,0);near(status(v,id),hi,.00001)
   v.x.send(0,i,lo-11,0);near(status(v,id),lo,.00001)
 }
 for(const src of [-1,0,1,2,3,4])for(const i of [-1,128,512]){
   v.x.send(0,i,1,src);v.x.send(1,i,.8,src);v.x.send(2,i,.8,src)
 }
 assert.equal(v.status(2),-1)
})
for(const rate of rates)test('pitch, A-440, external clock independent slow glide at '+rate+' Hz',()=>{
 const v=voice({},rate).on(69)
 v.render(.05)
 near(hz(v),440,.012)
 v.patch({glide:10,glideOn:1},true).off(69).on(81);v.render(.65)
 near(v.status(5),69+.65*1.2,.0001)
 v.patch({glide:5},true);v.render(.1);near(v.status(5),81,.001)
 v.off(81)
 const ref=voice({...noOsc,a440:1},rate)
 ref.render(.02);near(hz(ref),440,.002)
 ref.patch({power:0});ref.render(.3)
 assert.ok(peak(ref.render(.1))<1e-6)
 assert.equal(status(ref,'a440'),0)
})
test('VCO ranges, independent detuning, pitch bend and global tuning',()=>{
 for(let i=1;i<=5;i++){
   const v=voice({range1:i}).on();v.render(.05)
   near(hz(v),440*2**(i-3),.025)
 }
 const lo=voice({range1:0}).on(81);lo.render(.24)
 near(hz(lo,1.35),880/512,.006)
 for(const k of [2,3]){
   const v=voice({osc1:0,['osc'+k]:1,['range'+k]:3,['wave'+k]:0,['freq'+k]:7}).on()
   v.render(.12);near(hz(v),note(76),.01)
   v.patch({tune:1,bend:-1,transpose:2},true);v.render(.1)
   near(hz(v),note(72),.01)
 }
 const free=voice({...noOsc,osc3:1,osc3Ctrl:0,range3:3,freq3:0,wave3:0}).on()
 free.render(.1);near(hz(free),note(48),.02)
 free.off().on(55);free.render(.05);near(hz(free),note(48),.02)
})
test('harmonic fingerprints of all six waveforms and oscillator 3 reverse saw',()=>{
 const shape=(wave,third=false)=>{
   const v=voice({osc1:+!third,osc3:+third,range3:3,freq3:0,vol1:4,vol3:4,cutoff:5,wave1:wave,wave3:wave}).on()
   v.render(.1);return v.render(.1)
 }
 const power=(x,n)=>amplitude(x,n*440,fs)
 const spectra=Array.from({length:6},(_,i)=>{
   const a=shape(i)
   return [2,3,4,5].map(h=>power(a,h)/power(a,1))
 })
 assert.ok(spectra[0][0]<.02&&spectra[0][1]<.135)
 assert.ok(spectra[1][0]>.10&&spectra[1][0]<spectra[2][0])
 near(spectra[2][0],.5,.02)
 assert.ok(spectra[3][0]<.02&&spectra[3][1]>.29)
 assert.ok(spectra[4][1]<.04&&spectra[5][1]>.52)
 const saw=shape(2,true),rev=shape(1,true)
 assert.ok(rms(saw.map((s,i)=>s+rev[i]))<rms(saw)*.01)
})
test('monophonic low, high and last priorities with held-key fallback',()=>{
 for(const [policy,a,b] of [[0,43,61],[1,72,61],[2,61,43]]){
  const v=voice({priority:policy}).on(72).on(43).on(61)
  assert.equal(v.status(2),a);v.off(a);assert.equal(v.status(2),b)
  panic(v);assert.equal(v.status(2),-1)
 }
 const v=voice().on(55).on(82)
 v.patch({priority:1});assert.equal(v.status(2),82)
 v.patch({priority:0});assert.equal(v.status(2),55)
})
test('sustain, source isolation, all-notes-off and panic',()=>{
 const v=voice().on(63,1,0).on(63,1,1)
 pedal(v,true,1);v.off(63,1).off(63,0)
 assert.equal(v.status(2),63)
 v.on(55,1,0);assert.equal(v.status(2),55)
 v.x.send(6,0,0,0);assert.equal(v.status(2),63)
 pedal(v,false,1);assert.equal(v.status(2),-1)
 v.patch({bend:.5,a440:1}).on();v.render(.04);panic(v)
 assert.equal(status(v,'bend'),0);assert.equal(status(v,'a440'),0)
 v.render(.3);assert.ok(peak(v.render(.04))<1e-6)
})
test('first-block taps sound, with no artificial lengthening of MIDI/DAW notes',()=>{
 for(const src of [0,1,3]){
   const v=voice({decay:0}).on(69,1,src).off(69,src)
   const p=peak(v.render(.03));assert.ok(src===0?p>.05:p===0)
   v.render(.25);assert.ok(peak(v.render(.01))<1e-6)
 }
 const v=voice().on().off();panic(v)
 assert.equal(peak(v.render(.025)),0)
})
test('contour timing, legato and multi-trigger, switchable release',()=>{
 const v=voice({priority:2,fAttack:2,fDecay:2,fSustain:2,aAttack:1,aDecay:2,aSustain:7}).on()
 v.render(.1);near(v.status(3),1.2*(1-1/Math.sqrt(6)),.0002)
 v.render(.102);near(v.status(3),.965,.006)
 v.render(.2);near(v.status(3),.208,.002)
 near(v.status(4),.7*(.82+.18*.7),.002)
 v.on(74);v.render(.085);near(v.status(3),.2,.002)
 v.patch({multi:1}).on(76);v.render(.08);assert.ok(v.status(3)>.67)
 v.off(76).off(74).off(69);v.render(.04)
 assert.ok(v.status(4)>.23)
 v.patch({decay:0});v.render(.03);near(v.status(4),0,.0001)
})
test('velocity and pressure have independent, opt-in destinations',()=>{
 const gain=(velocity,vel)=>{
   const v=voice({velocity}).on(69,vel,1);v.render(.05);return rms(v.render(.12))
 }
 near(gain(0,.12),gain(0,1),.00001)
 assert.ok(gain(1,.12)<gain(1,1)*.15)
 const v=voice({cutoff:-.8,after:1}).on(81)
 v.render(.1);const dark=rms(v.render(.06))
 v.x.send(4,0,1,1);v.render(.1)
 assert.ok(rms(v.render(.06))>dark*8)
})
test('four-pole slope at low level and true external audio injection',()=>{
 const response=f=>{
   const v=voice({...noOsc,external:6,extOn:1,cutoff:0}).on()
   plug(v,true)
   const a=v.frames(12000,tone(f,12000)).slice(4800)
   return db(amplitude(a,f,fs))
 }
 const low=response(100),a=response(1600),b=response(3200),c=response(6400)
 assert.ok(low>-40&&low<-32)
 near(a-b,24,1.2);near(b-c,24,1)
 console.log('Filter slope '+(a-b).toFixed(2)+' / '+(b-c).toFixed(2)+' dB per octave')
 const muted=voice(noOsc).on();plug(muted,true)
 assert.ok(peak(muted.frames(12000,tone(440,12000)))<.00005)
})
test('self-oscillation and 0, 1/3, 2/3 and full keyboard tracking',()=>{
 for(let t=0;t<4;t++){
   const v=voice({...noOsc,emphasis:9.5,cutoff:0,track1:t&1,track2:t>>1}).on(48)
   v.render(.45)
   const a=hz(v);near(a,433.3,.15);assert.ok(rms(v.render(.1))>.01)
   v.off(48).on(60);v.render(.15);near(12*Math.log2(hz(v)/a),t*4,.003)
 }
 const stop=voice({...noOsc,emphasis:6,cutoff:0}).on(48)
 stop.render(.28);assert.ok(peak(stop.render(.2))<.00005)
})
test('normalled external feedback is post-master, monitor can bypass main mute',()=>{
 const v=voice({extOn:1,external:10,volume:8}).on()
 v.render(.1)
 assert.ok(v.status(1)>.69&&rms(v.render(.16))>.3)
 plug(v,true);v.render(.46);assert.ok(v.status(1)<.24&&rms(v.render(.16))<.25)
 plug(v,false);v.patch({main:0})
 v.render(.4);near(peak(v.render(.1)),0,1e-6)
 v.patch({monitor:1});v.render(.1);assert.ok(rms(v.render(.14))>.035)
 v.patch({phones:0});v.render(.4);near(peak(v.render(.1)),0,1e-6)
})
test('modulation sources, destination switches, oscillator 3 as a free LFO',()=>{
 const v=voice({mod:1,mix:0,sourceA:1,fSustain:10}).on()
 v.render(.1);near(hz(v,.08),440*2**1.94,.1)
 v.patch({oscMod:0,cutoff:-1});v.render(.12);const dark=rms(v.render(.08))
 v.patch({filterMod:1});v.render(.12);assert.ok(rms(v.render(.08))>dark*18)
 v.patch({cutoff:4,oscMod:1,mod:.7,mix:10,sourceB:1,lfoSquare:1,lfoRate:0},true)
 v.render(.07);const sq=hz(v,.08);near(Math.abs(Math.log2(sq/440)),.7*(.19+.81*.7)*1.94,.001)
 const l=voice({mod:.6,mix:0,osc3Ctrl:0,range3:0,freq3:0,wave3:3,osc3:0}).on()
 l.render(.03);const low=hz(l,.055);l.render(.195);const high=hz(l,.055)
 assert.ok(low<340&&high>600)
})
test('white and pink power varies less than half a decibel across sample rates',()=>{
 for(const pink of [0,1]){
   const levels=rates.map(rate=>{
     const n=voice({...noOsc,noiseOn:1,noise:10,pink},rate).on()
     return db(rms(n.render(.5)))
   })
   assert.ok(Math.max(...levels)-Math.min(...levels)<.5)
   const x=voice({...noOsc,noiseOn:1,noise:6,pink,cutoff:5}).on().render(.5)
   const band=f=>db(rms(Array.from({length:24},(_,i)=>amplitude(x,f+4*i,fs))))
   const diff=band(180)-band(2880)
   if(pink)assert.ok(diff>8&&diff<16);else near(diff,0,3)
 }
})
test('all factory phrases render meaningful finite audio and finish without stuck notes',()=>{
 const stats=[]
 for(const [i,[name,category,preset]] of bank.entries()){
   const v=new Voice(fs,preset)
   const phrase=i===22?5:({贝斯:1,主音:2,键盘:3,音效:4}[category]??1)
   preview(v,phrase)
   const a=v.render(5.15),p=peak(a),r=rms(a)
   assert.ok(Number.isFinite(r)&&r>.002&&p<.91,name+' peak '+p+' rms '+r)
   assert.equal(v.status(2),-1,name);assert.equal(v.status(8),0,name)
   stats.push([db(r),db(p)])
 }
 console.log(bank.length+' phrases, RMS '+Math.min(...stats.map(a=>a[0])).toFixed(1)+' to '+
   Math.max(...stats.map(a=>a[0])).toFixed(1)+' dBFS, max peak '+Math.max(...stats.map(a=>a[1])).toFixed(1)+' dBFS')
 const v=voice();preview(v,2);v.render(.2)
 v.on(78,1,1);assert.equal(v.status(8),0);assert.equal(v.status(2),78)
})
test('stability under extreme live parameter moves at four sample rates',()=>{
 let state=13373
 const random=()=>((state=Math.imul(1664525,state)+1013904223>>>0)/4294967296)
 for(const rate of rates){
   const v=new Voice(rate)
   for(let j=0;j<95;j++){
     const p=Object.fromEntries(ids.map(k=>{
       const [,,lo,hi]=params[k]
       return [k,lo+(hi-lo)*(random()<.5?random():Math.round(random()))]
     }))
     Object.assign(p,{power:1,volume:10,main:1,aSustain:10,emphasis:10,external:10,extOn:1})
     v.patch(p,j%5===0).on(j%2?127:0)
     const batch=v.frames(1024)
     const maximum=peak(batch)
     assert.ok(Number.isFinite(maximum)&&maximum<=.945)
     v.off(j%2?127:0)
   }
 }
})
