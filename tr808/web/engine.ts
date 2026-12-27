import {type Kit,voice} from './presets'

interface Synth {
  init(rate:number):void
  render(frames:number):number
  set(p:number,v:number):void
  reset():void
  hit(v:number,strength:number):void
  memory:WebAssembly.Memory
}

export type Command={type:'hit',voice:number,velocity:number}|{type:'kit',kit:Kit}|{type:'play',playing:boolean}|{type:'power',on:boolean}

// The live worklet and the offline bounce share a fractional step clock.
// Render in blocks split at note edges, never scheduling events from the UI.
export class Engine {
  synth:Synth
  samples:Float32Array
  phase=0
  next=0
  step=-1
  bank=0
  peak=0
  playing=false
  constructor(public rate:number,wasm:Uint8Array<ArrayBuffer>,public kit:Kit) {
    this.synth=new WebAssembly.Instance(new WebAssembly.Module(wasm)).exports as unknown as Synth
    this.synth.init(rate)
    this.samples=new Float32Array(this.synth.memory.buffer,this.synth.render(0),4096)
    this.message({type:'kit',kit})
    this.synth.reset()
  }
  message(m:Command) {
    switch(m.type) {
      case 'hit': this.synth.hit(m.voice,m.velocity);break
      case 'kit':
        this.kit=m.kit
        m.kit.params.forEach((v,i)=>this.synth.set(i,v))
        if(!this.playing)this.bank=+(m.kit.mode===1)
        break
      case 'play':
        this.playing=m.playing
        this.phase=this.next=0
        this.step=-1
        this.bank=+(this.kit.mode===1)
        break
      case 'power':
        if(!m.on){this.message({type:'play',playing:false});this.synth.reset();this.peak=0}
    }
  }
  trigger() {
    const k=this.kit
    this.bank=k.mode===2?(this.next>>4)&1:k.mode
    this.step=this.next++&15
    const notes=k.patterns[this.bank],bit=1<<this.step
    const velocity=(notes[11]&bit)?2:1
    for(let i=0;i<11;i++) if(!(k.mute&(1<<i))&&(notes[i]&bit)) this.synth.hit(voice(k,i),velocity)
  }
  fill(out:Float32Array) {
    const inc=this.kit.bpm/(15*this.rate)
    let i=0
    while(i<out.length) {
      let n=Math.min(4096,out.length-i)
      if(this.playing) {
        const edge=this.next+((this.next&1)?this.kit.swing/50-1:0)
        const until=Math.round((edge-this.phase)/inc)
        if(until<=0){this.trigger();continue}
        n=Math.min(n,until)
        this.phase+=inc*n
      }
      this.synth.render(n)
      for(let j=0;j<n;j++) {
        const v=this.samples[j]
        out[i++]=v
        this.peak=Math.max(this.peak,Math.abs(v))
      }
    }
  }
}
