import {Engine,type Command} from './engine'
import {type Kit,library} from './presets'

declare const WORKLET_808:string, WASM_808:string
export const plugin=!!(window as any).TR808Plugin
export const standalone=!!(window as any).TR808App
export const native=plugin||standalone
export const post=(message:object)=>{if(native)(window as any).webkit.messageHandlers.drums.postMessage(message)}
const wasm=Uint8Array.from(atob(WASM_808),c=>c.charCodeAt(0))
export type Meter={step:number,bank:number,peak:number,playing:boolean,bpm:number}

export class Audio {
  ctx?:AudioContext
  kit=library[0]
  queue:Command[]=[]
  send?:(event:Command)=>void
  meter=(_:Meter)=>{}
  error=(_:string)=>{}
  unlock() {
    if(native)return
    if(!this.ctx) {
      try {
        const ctx=this.ctx=new AudioContext({latencyHint:'interactive'})
        this.start(ctx).catch(()=>{void ctx.close();this.ctx=undefined;this.queue=[];this.error('无法启动音频，请检查输出设备')})
      }catch{this.error('此环境不支持网页音频')}
    }
    if(this.ctx&&this.ctx.state!=='running')void this.ctx.resume().catch(()=>this.error('请点按鼓键恢复声音'))
  }
  async start(ctx:AudioContext) {
    let output:AudioNode|undefined
    if(ctx.audioWorklet&&typeof AudioWorkletNode!=='undefined') {
      const opaque=location.protocol==='file:'||window.origin==='null'
      const url=opaque?'data:text/javascript;charset=utf-8,'+encodeURIComponent(WORKLET_808):URL.createObjectURL(new Blob([WORKLET_808],{type:'application/javascript'}))
      try {
        await ctx.audioWorklet.addModule(url)
        const node=new AudioWorkletNode(ctx,'rhythm-808',{numberOfInputs:0,numberOfOutputs:1,outputChannelCount:[1],processorOptions:{wasm,kit:this.kit}})
        node.port.onmessage=e=>this.meter(e.data)
        node.onprocessorerror=()=>this.error('音频引擎已停止，请重新打开')
        this.send=m=>node.port.postMessage(m)
        output=node
      } catch(e){console.warn('Using local audio thread',e)}
      finally{if(!opaque)URL.revokeObjectURL(url)}
    }
    if(!output) {
      const e=new Engine(ctx.sampleRate,wasm,this.kit)
      const node=ctx.createScriptProcessor(512,0,1)
      node.onaudioprocess=b=>{
        e.fill(b.outputBuffer.getChannelData(0))
        this.meter({step:e.step,bank:e.bank,peak:e.peak,playing:e.playing,bpm:e.kit.bpm})
        e.peak=0
      }
      this.send=m=>e.message(m)
      output=node
    }
    for(const m of this.queue)this.send!(m)
    this.queue=[]
    output.connect(ctx.destination)
  }
  dispatch(event:Command) {
    if(event.type==='kit')this.kit=event.kit
    if(native){post(event);return}
    if(event.type==='hit'||event.type==='play'&&event.playing)this.unlock()
    if(this.send)this.send(event)
    else if(this.ctx)this.queue.push(event)
  }
}

export function bounce(kit:Kit,bars:number) {
  const rate=48000, e=new Engine(rate,wasm,kit)
  const frames=Math.round(rate*240*bars/kit.bpm),size=frames*3
  const data=new Uint8Array(44+size+(size&1)), view=new DataView(data.buffer)
  const str=(p:number,s:string)=>Array.from(s).forEach((c,i)=>data[p+i]=c.charCodeAt(0))
  str(0,'RIFF');view.setUint32(4,data.length-8,true);str(8,'WAVEfmt ')
  view.setUint32(16,16,true);view.setUint16(20,1,true);view.setUint16(22,1,true)
  view.setUint32(24,rate,true);view.setUint32(28,rate*3,true);view.setUint16(32,3,true)
  view.setUint16(34,24,true);str(36,'data');view.setUint32(40,size,true)
  // Pre-roll a complete cycle to include ringing hits across the downbeat.
  e.message({type:'play',playing:true})
  const samples=new Float32Array(frames)
  e.fill(samples)
  e.message({type:'play',playing:true})
  e.fill(samples)
  let p=44
  for(const f of samples) {
    const v=Math.round(Math.max(-1,Math.min(1,f))*8388607)
    data[p++]=v;data[p++]=v>>8;data[p++]=v>>16
  }
  return new Blob([data],{type:'audio/wav'})
}

export async function saveFile(blob:Blob,name:string) {
  name=name.replace(/[\\/:*?"<>|]/g,'-')
  if(native) {
    const reader=new FileReader()
    reader.onload=()=>post({type:'save',name,base64:String(reader.result).split(',')[1]})
    reader.readAsDataURL(blob)
  } else {
    const a=document.createElement('a')
    a.href=URL.createObjectURL(blob);a.download=name
    document.body.appendChild(a);a.click();a.remove()
    setTimeout(()=>URL.revokeObjectURL(a.href),30000)
  }
}
