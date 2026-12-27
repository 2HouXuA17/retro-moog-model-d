// Run after the DSP build. Exercise the AudioWorklet's sequencer without a browser.
import {strict as assert} from 'node:assert'
import {readFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const root=fileURLToPath(new URL('../',import.meta.url))
const wasm=readFileSync(root+'.build/808/drums.wasm')
const bundle=await build({
  stdin:{contents:"export * from './web/engine';export * from './web/presets'",resolveDir:root+'tr808',loader:'ts'},
  bundle:true,platform:'node',format:'esm',write:false
})
const {Engine,library,copyKit,parseKit}=await import('data:text/javascript;base64,'+Buffer.from(bundle.outputFiles[0].contents).toString('base64'))
const blank=()=>copyKit(library.find(k=>k.name==='Blank Tape'))
const play=(e,playing=true)=>e.message({type:'play',playing})
const peak=pcm=>pcm.reduce((p,x)=>Math.max(p,Math.abs(x)),0)
function fill(e,length,block=length) {
  const pcm=new Float32Array(length)
  for(let i=0;i<length;i+=block)e.fill(pcm.subarray(i,i+block))
  return pcm
}

// Independently schedule an explicit list of [sample,voice,strength] in the
// synthesizer, then compare every PCM sample to what the sequencer produced.
function match(pcm,rate,hits) {
  const d=new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports
  d.init(rate)
  let t=0
  function renderTo(frame){
    while(t<frame) {
      const n=Math.min(4096,frame-t)
      const expected=new Float32Array(d.memory.buffer,d.render(n),n)
      for(let i=0;i<n;i++)if(pcm[t+i]!==expected[i])assert.fail('PCM mismatch at frame '+(t+i))
      t+=n
    }
  }
  for(const [time,voice,strength] of hits) {
    renderTo(time)
    d.hit(voice,strength)
  }
  renderTo(pcm.length)
}

// A low tom switches to a low conga. B plays the rimshot. The snare lane
// stays muted in both banks, with accent on the first step of each pair.
for(const [rate,bpm,swing,mode] of [[48000,120,50,0],[48000,120,75,1],[44100,137,63,2]]) {
  const kit={...blank(),bpm,swing,mode,mute:2,variants:1}
  for(const [bank,lane] of [[0,2],[1,5]]){
    const lanes=kit.patterns[bank]
    lanes[1]=lanes[lane]=0xffff
    lanes[11]=0x5555
  }
  const pair=30*rate/bpm
  const duration=Math.round(32*pair)
  const hits=[]
  for(let i=0;i<32;i++){
    const bank=mode===2?Math.floor(i/8)%2:mode
    const voice=bank===0?11:5
    hits.push([Math.round(i*pair),voice,2],[Math.round((i+swing/100)*pair),voice,1])
  }
  for(const size of [128,duration]){
    const e=new Engine(rate,wasm,kit)
    play(e)
    const pcm=fill(e,duration,size)
    match(pcm,rate,hits)
    assert.equal(e.peak,peak(pcm))
    assert.equal(e.step,15)
    assert.equal(e.bank,mode===2?1:mode)
    assert.equal(e.next,64)
  }
}

// Check all five switches independently, including the two percussion pairs.
for(let i=0;i<5;i++){
  const k=blank()
  k.variants=1<<i
  for(let j=0;j<5;j++)k.patterns[0][2+j]=1<<j
  const e=new Engine(48000,wasm,k)
  play(e)
  match(fill(e,30000,257),48000,Array.from({length:5},(_,j)=>[6000*j,j===i?11+j:2+j,1]))
}

// A tempo edit halfway through step 1 preserves its unplayed half. Play/stop
// resets the transport only, power-off silences the ringing voice as well.
{
  const k=blank()
  k.patterns[0][0]=1
  k.patterns[0][1]=2
  const e=new Engine(48000,wasm,k)
  assert.equal(peak(fill(e,128)),0)
  e.message({type:'hit',voice:7,velocity:.8})
  assert(peak(fill(e,128))>.05)
  assert.equal(e.step,-1)
  e.message({type:'power',on:false})
  e.message({type:'power',on:true})
  play(e)
  const pcm=new Float32Array(12000)
  e.fill(pcm.subarray(0,3000))
  e.message({type:'kit',kit:{...k,bpm:60}})
  e.fill(pcm.subarray(3000))
  match(pcm,48000,[[0,0,1],[9000,1,1]])
  play(e,false)
  assert.equal(e.step,-1)
  assert(peak(fill(e,256))>.01)
  e.message({type:'power',on:false})
  assert.equal(e.peak,0)
  assert.equal(peak(fill(e,4096)),0)
  e.message({type:'power',on:true})
  play(e)
  assert(peak(fill(e,128))>.1)
  assert.equal(e.step,0)
}

for(const item of library){
  const kit=parseKit({...item,mode:2})
  const e=new Engine(48000,wasm,kit)
  play(e)
  const pcm=fill(e,Math.round(48000*480/kit.bpm))
  const level=peak(pcm)
  assert(level<.94,kit.name+' bounded signal')
  if(kit.name==='Blank Tape')assert.equal(level,0)
  else assert(level>.1,kit.name+' audible')
}
console.log('TR-808 engine passed · sample timing, swing, A/B, variants, mute, accents, tempo edits, playback and '+library.length+' kits')
