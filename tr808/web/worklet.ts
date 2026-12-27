import {Engine} from './engine'
import type {Kit} from './presets'
declare const sampleRate:number
declare class AudioWorkletProcessor {port:MessagePort}
declare function registerProcessor(name:string,processor:typeof AudioWorkletProcessor | Function):void

class RhythmProcessor extends AudioWorkletProcessor {
  engine:Engine
  elapsed=0
  constructor({processorOptions:o}:{processorOptions:{wasm:Uint8Array<ArrayBuffer>,kit:Kit}}) {
    super()
    this.engine=new Engine(sampleRate,o.wasm,o.kit)
    this.port.onmessage=e=>this.engine.message(e.data)
  }
  process(_:Float32Array[][],outputs:Float32Array[][]) {
    const e=this.engine, out=outputs[0][0], step=e.step
    e.fill(out)
    this.elapsed+=out.length
    if(step!==e.step||this.elapsed>=sampleRate/40) {
      this.port.postMessage({type:'meter',step:e.step,bank:e.bank,peak:e.peak,playing:e.playing,bpm:e.kit.bpm})
      this.elapsed=0
      e.peak=0
    }
    return true
  }
}
registerProcessor('rhythm-808',RhythmProcessor)
