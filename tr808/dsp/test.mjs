import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'

const cwd = fileURLToPath(new URL('../../',import.meta.url))
execFileSync('bash',['tr808/dsp/build.sh'],{cwd,stdio:'inherit'})
const load = path => readFileSync(cwd+path)
const defaults = JSON.parse(load('tr808/dsp/defaults.json'))
assert.equal(defaults.length,23)
const mod = new WebAssembly.Module(load('.build/808/drums.wasm'))
assert.deepEqual(WebAssembly.Module.imports(mod),[])
const d = new WebAssembly.Instance(mod).exports
const names = 'BD SD LT MT HT RS CP CB CY OH CH LC MC HC CL MA'.split(' ')

const rms = a => Math.sqrt(a.reduce((sum,x)=>sum+x*x,0)/a.length)
const peak = a => a.reduce((max,x)=>Math.max(max,Math.abs(x)),0)
function render(n,block=4096) {
  const out=new Float32Array(n)
  for (let i=0;i<n;i+=block) {
    const k = Math.min(n-i,block)
    out.set(new Float32Array(d.memory.buffer,d.render(k),k),i)
  }
  return out
}
function play(voice,params={},n=4800,velocity=1,rate=48000) {
  d.init(rate)
  for(const [k,v] of Object.entries(params)) d.set(+k,v)
  d.hit(voice,velocity)
  return render(n)
}

for(let i=0;i<names.length;i++) {
  const name=names[i], level=i<11?i:i-9
  const normal=play(i), accented=play(i,{},4800,2)
  assert(peak(normal)>.12 && peak(normal)<.66,name+' level')
  assert(rms(normal)>.02,name+' audible')
  assert(rms(accented)>rms(normal)*1.15,name+' accent')
  assert.deepEqual(play(i,{22:0},4800,2),normal)
  assert.deepEqual(play(i,defaults),normal,name+' default sync')
  assert.equal(peak(play(i,{[level]:0})),0,name+' shared level mute')
  assert.equal(peak(play(i,{21:0})),0,name+' master mute')
  assert.equal(peak(play(i,{},4800,0)),0)
  assert(Math.abs(rms(play(i,{},4800,.5))/rms(normal)-.5)<.001,name+' velocity')
  d.reset()
  d.hit(i,.5)
  assert.deepEqual(render(4800,127),play(i,{},4800,.5),name+' block invariance')
  // All the usual DAW sample rates should give consistent energy over 100 ms.
  for(const rate of [44100,88200,96000,192000]) {
    const ratio=rms(play(i,{},rate/10,1,rate))/rms(normal)
    assert(ratio>.78 && ratio<1.25,name+' '+rate+' Hz level ratio '+ratio)
  }
}

// Late kick pitch via interpolated zero crossings, away from the attack pulse.
const kick=play(0,{},14400)
const cycles=[]
for(let k=2800;k<kick.length;k++) {
  if (kick[k]>0 && kick[k-1]<=0) cycles.push(k-kick[k]/(kick[k]-kick[k-1]))
}
const hz=48000*(cycles.length-1)/(cycles.at(-1)-cycles[0])
assert(hz>53 && hz<58,'kick Hz '+hz)
for(const [id,voice,ms] of [[12,0,230],[19,8,760],[20,9,275]]) {
  const tail=value=>rms(play(voice,{[id]:value},48*ms).slice(-1800))
  assert(tail(1)>tail(0)*2 && tail(1)>.005,'decay '+names[voice])
}
for (const [id,voice] of [[11,0],[13,1],[14,1],[15,2],[16,3],[17,4],[18,8]]) {
  const lo=play(voice,{[id]:0}),hi=play(voice,{[id]:1})
  assert(rms(lo.map((x,i)=>x-hi[i]))>.015,'tone or tuning '+names[voice])
}
play(9,{10:0},4800)
d.hit(10,1)
assert(peak(render(2400).slice(-1200))<.0001,'closed hat chokes open hat')
d.reset()
d.hit(10,1)
assert.equal(peak(render(6000)),0,'reset retains controls')

for(const rate of [8000,44100,48000,192000,NaN]) {
  d.init(rate)
  d.set(21,NaN)
  d.hit(-1,2)
  d.hit(16,2)
  d.hit(1,Infinity)
  assert.equal(peak(render(4096)),0)
  for(let i=0;i<23;i++) d.set(i,9)
  render(2048)
  for(let block=0;block<65;block++) {
    for(let v=0;v<16;v++) d.hit(v,2)
    assert(peak(render(401))<.94,'finite, protected output '+rate)
  }
}
assert.equal(d.render(4097),0)
assert.equal(d.render(-1),0)
console.log('TR-808 DSP passed · 16 voices · kick '+hz.toFixed(1)+' Hz · dynamics, tuning, decay, choke, mix, rates, reset')
