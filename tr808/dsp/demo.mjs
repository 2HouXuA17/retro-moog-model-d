// Render the instrument directly. No samples, outboard effects or mastering chain.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {fileURLToPath} from 'node:url'
import {build} from 'esbuild'

const root=fileURLToPath(new URL('../../',import.meta.url))
execFileSync('bash',['tr808/dsp/build.sh'],{cwd:root,stdio:'inherit'})
const wasm=readFileSync(root+'.build/808/drums.wasm')
const synth=new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports
const source=await build({absWorkingDir:root,entryPoints:['tr808/web/presets.ts'],bundle:true,write:false,format:'esm'})
const {library,codes,voice}=await import('data:text/javascript;base64,'+Buffer.from(source.outputFiles[0].contents).toString('base64'))
const kit=library.find(k=>k.name==='Neon Break')
const rate=48000
synth.init(rate)

// Read the two opening bars directly from the factory pattern.
const [a,b]=kit.patterns.map(pattern=>{
  const lanes={}
  pattern.forEach((bits,row)=>{
    const key=codes[voice(kit,row)]
    lanes[key]=''
    for(let i=0;i<16;i++) if(bits&(1<<i)) lanes[key]+=i.toString(16)
  })
  return lanes
})

// Each bar has 16 swung steps. Lowercase hex digits mark hits. Extra strokes
// are [position, instrument, velocity], with fractional positions for rolls.
const latin={2:.57,3:.46,4:.47,5:.47,6:.44,7:.33,12:.35,13:.67,16:.42,17:.64}
const halfTime={10:.49,11:.30,12:.82,13:.19,14:.42,20:.71}
const score=[
  {lanes:a},
  {lanes:b},

  // A little call and response around the backbeat.
  {lanes:{BD:'0368ae',SD:'4c',LC:'3a',MC:'6f',HC:'29d',MA:'02468ace',CL:'7b',CH:'048c',AC:'08c'},knobs:latin},
  {lanes:{BD:'03689e',SD:'4c',LC:'3b',MC:'69',HC:'2a',MA:'02468ac',CB:'7e',OH:'6',CH:'048c',AC:'048c'},
   knobs:{...latin,15:.61,16:.63,17:.72},extra:[[13,'HC',.86],[13.5,'MC',.76],[14,'LC',1.32]]},

  // Half-time break. Longer bass, dry snare, then the hi-hats double up.
  {lanes:{BD:'05ae',SD:'8',CP:'8',CY:'0',OH:'6',CH:'02348acf',RS:'4b',AC:'08'},
   knobs:halfTime,extra:[[4.5,'CH',.54],[11.5,'RS',.37]]},
  {lanes:{BD:'0369e',SD:'8',CP:'8',OH:'3b',CH:'0245689ace',RS:'4d',AC:'08'},
   knobs:{...halfTime,12:.68,14:.79},extra:[[5.5,'CH',.5],[7,'CH',.62],[7.5,'CH',.79],[14.5,'CH',.58],[15,'CH',.7],[15.5,'CH',.93]]},

  // Bring the backbeat forward, build a snare roll and leave a breath.
  {lanes:{BD:'048c',SD:'4c',CP:'4c',CB:'3b',OH:'26ae',CH:'014589cd',LT:'7f',AC:'08'},
   knobs:{7:.30,11:.85,12:.29,13:.72,14:.58,20:.31}},
  {lanes:{BD:'048',SD:'4',CP:'4',OH:'26',CH:'03478',HT:'3',MT:'6',LT:'8',AC:'08'},
   knobs:{12:.27,13:.82,14:.81},extra:Array.from({length:12},(_,i)=>[8+i*.5,'SD',.24+i*.089])},

  // Return to the hook, then a descending tom cadence.
  {lanes:{...a,CY:'0'},knobs:{18:.69,19:.32}},
  {lanes:{BD:'0368c',SD:'4b',CP:'4',CH:'024578',OH:'6',HT:'8a',MT:'9c',LT:'de',AC:'048ce'},
   knobs:{11:.77,12:.32,15:.20,16:.44,17:.79},extra:[[10.5,'HT',.55],[11.5,'MT',.68],[13.5,'LT',.52]]},
  {lanes:{BD:'0',CY:'0',AC:'0'},knobs:{11:.74,12:.90,18:.33,19:.49}}
]

// Round absolute event times once to prevent accumulated sample drift.
const frame=step=>{
  const base=Math.floor(step/2)*2
  const x=step-base
  const split=2*kit.swing/100
  return Math.round((base+Math.min(x,1)*split+Math.max(0,x-1)*(2-split))*rate*15/kit.bpm)
}
const samples=new Float32Array(frame((score.length-1)*16)+rate*3.2)
let cursor=0
function renderTo(end){
  while(cursor<end){
    const block=Math.min(4096,end-cursor)
    samples.set(new Float32Array(synth.memory.buffer,synth.render(block),block),cursor)
    cursor+=block
  }
}
score.forEach(({lanes,knobs={},extra=[]},bar)=>{
  renderTo(frame(bar*16))
  kit.params.forEach((v,i)=>synth.set(i,knobs[i]??v))
  const hits=[...extra]
  for(const [key,steps] of Object.entries(lanes)){
    if(key==='AC')continue
    for(const step of steps) hits.push([parseInt(step,16),key,lanes.AC.includes(step)?2:1])
  }
  hits.sort(([a],[b])=>a-b)
  for(const [step,key,velocity] of hits){
    renderTo(frame(bar*16+step))
    synth.hit(codes.indexOf(key),velocity)
  }
})
renderTo(samples.length)

// Smooth the very end of the cymbal tail and encode mono signed PCM24.
const bytes=samples.length*3
const wav=Buffer.alloc(44+bytes)
wav.write('RIFF')
wav.writeUInt32LE(36+bytes,4)
wav.write('WAVEfmt ',8)
wav.writeUInt32LE(16,16)
wav.writeUInt16LE(1,20)
wav.writeUInt16LE(1,22)
wav.writeUInt32LE(rate,24)
wav.writeUInt32LE(rate*3,28)
wav.writeUInt16LE(3,32)
wav.writeUInt16LE(24,34)
wav.write('data',36)
wav.writeUInt32LE(bytes,40)
let peak=0,energy=0
samples.forEach((x,i)=>{
  x*=.9 // Leave headroom for inter-sample peaks when resampled for playback.
  const remaining=(samples.length-1-i)/rate
  if(remaining<.35) x*=.5-.5*Math.cos(Math.PI*remaining/.35)
  if(!Number.isFinite(x)||Math.abs(x)>=1) throw Error('Invalid sample at '+i)
  peak=Math.max(peak,Math.abs(x))
  energy+=x*x
  wav.writeIntLE(Math.round(x*8388607),44+3*i,3)
})
mkdirSync(root+'dist',{recursive:true})
writeFileSync(root+'dist/TR-808 - Demo.wav',wav)
console.log('TR-808 · '+(samples.length/rate).toFixed(2)+' s · 48 kHz / 24 bit · '+(20*Math.log10(peak)).toFixed(1)+' dBFS peak · '+(10*Math.log10(energy/samples.length)).toFixed(1)+' dBFS RMS')
