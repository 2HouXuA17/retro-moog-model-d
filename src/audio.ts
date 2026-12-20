import {ids,byId,event,native,plugin,defaults,type Patch,type Param,type Command,type Meter,type MidiPort} from './params'
import worklet from './worklet.js?raw'
import {makeProcessor} from './worklet.js'
const source=worklet+"\nregisterProcessor('model-d-voice', makeProcessor(AudioWorkletProcessor, sampleRate))"
import wasmData from '../.build/model.wasm?wasm'
const wasm=Uint8Array.from(atob(wasmData),c=>c.charCodeAt(0))
const host=(window as any).webkit?.messageHandlers?.modelD
export const post=(msg:object)=>{if(native)host.postMessage(msg)}

export function encodeWave(chunks:Float32Array[],rate:number){
  const frames=chunks.reduce((n,a)=>n+a.length,0)
  const bytes=frames*3
  const header=new ArrayBuffer(44)
  const v=new DataView(header)
  function str(p:number,s:string){for(let i=0;i<s.length;i++)v.setUint8(p+i,s.charCodeAt(i))}
  str(0,'RIFF');v.setUint32(4,36+bytes+(bytes&1),true);str(8,'WAVE');str(12,'fmt ')
  v.setUint32(16,16,true);v.setUint16(20,1,true);v.setUint16(22,1,true)
  v.setUint32(24,rate,true);v.setUint32(28,rate*3,true);v.setUint16(32,3,true)
  v.setUint16(34,24,true);str(36,'data');v.setUint32(40,bytes,true)
  const buffers:ArrayBuffer[]=[header]
  for(const c of chunks){
    let j=0
    const buf=new Uint8Array(c.length*3)
    for(const f of c){
      const s=Math.round(Math.max(-1,Math.min(.99999988,f))*8388607)
      buf[j++]=s;buf[j++]=s>>8;buf[j++]=s>>16
    }
    buffers.push(buf.buffer)
  }
  if(bytes&1)buffers.push(new ArrayBuffer(1))
  return new Blob(buffers,{type:'audio/wav'})
}
export function download(data:Blob,name:string){
  if(native){
    // Only patch JSON goes through this route. Native recordings never cross the JS bridge.
    data.text().then(text=>post({save:name,text}));return
  }
  const a=document.createElement('a')
  const url=URL.createObjectURL(data)
  a.href=url;a.download=name;a.style.display='none'
  document.body.appendChild(a);a.click();a.remove()
  setTimeout(()=>URL.revokeObjectURL(url),30000)
}
export class AudioBridge {
  patch={...defaults}
  context?:AudioContext
  node?:AudioNode
  port?:{postMessage:(data:any)=>void}
  pending?:Promise<void>
  queue:Command[]=[]
  stream?:MediaStream
  mic?:MediaStreamAudioSourceNode
  recording:Float32Array[]=[]
  attachments=new Set<MIDIInput>()
  midi?:MIDIAccess
  selected='*'
  meter:Meter={note:-1,peak:0,overload:0,rate:0}
  onStatus=(_state:Record<string,any>)=>{}
  onFinish=(_blob:Blob)=>{}
  onMessage=(_bytes:number[],_direct:boolean)=>{}
  onPorts=(_list:MidiPort[])=>{}
  onInput=(_active:boolean)=>{}
  onError=(_e:string)=>{}
  onMeter=(_meter:Meter)=>{}
  get ready(){return native?!!this.meter.rate:this.context?.state==='running'&&!!this.port}
  install(){
    ;(window as any).receiveModelD=(m:any)=>{
      if(m.rate)this.display(m)
      if(m.midi)this.onMessage(m.midi,true)
      if(m.ports)this.onPorts(m.ports)
      if('input' in m)this.onInput(!!m.input)
      if(m.error)this.onError(m.error)
      this.onStatus(m)
    }
    if(native)post({ready:true})
  }
  display=(data:Meter)=>{this.meter=data;this.onMeter(data)}
  async unlock(){
    if(native)return
    try{
      if(!this.context||this.context.state==='closed'){
        this.context=new AudioContext({latencyHint:'interactive'})
        this.pending=this.start(this.context)
      }
      if(this.context.state!=='running')void this.context.resume().catch(()=>this.onError('音频暂停，请点按琴键恢复'))
      await this.pending
    }catch(e){
      this.onError('音频启动失败，请检查音频设备或换用桌面应用')
      console.error(e)
      this.queue=[];this.pending=undefined;this.port=undefined
      const c=this.context;this.context=undefined;void c?.close().catch(()=>{})
    }
  }
  receive=({data}:{data:any})=>{
    if(data.pcm){
      this.recording.push(data.pcm)
      if(data.end){
        const parts=this.recording;this.recording=[]
        this.onFinish(encodeWave(parts,this.context!.sampleRate))
      }
    }else if(data.rate)this.display(data)
  }
  async start(ctx:AudioContext){
    const opts={wasm,patch:ids.map(id=>this.patch[id])}
    if(ctx.audioWorklet&&typeof AudioWorkletNode!=='undefined'){
      // A blob created by file: or a sandboxed document has an opaque
      // origin. A self-contained data module works there without file access.
      const opaque=location.protocol==='file:'||window.origin==='null'
      const url=opaque?'data:text/javascript;charset=utf-8,'+encodeURIComponent(source):
        URL.createObjectURL(new Blob([source],{type:'application/javascript'}))
      try{
        await ctx.audioWorklet.addModule(url)
        const node=new AudioWorkletNode(ctx,'model-d-voice',{numberOfInputs:1,channelCount:1,channelCountMode:'explicit',numberOfOutputs:1,outputChannelCount:[1],processorOptions:opts})
        this.node=node;this.port=node.port
        node.port.onmessage=this.receive
        node.onprocessorerror=()=>this.onError('音频引擎暂停，请重新打开')
      }catch(e){console.warn('AudioWorklet unavailable',e)}
      finally{if(!opaque)URL.revokeObjectURL(url)}
    }
    if(!this.node){
      const node=ctx.createScriptProcessor(512,1,1)
      const deliver=this.receive
      class LocalProcessor { port={postMessage:(data:any)=>deliver({data})} }
      const setup=(Processor:any)=>{const voice=new Processor({processorOptions:opts})
        this.port={postMessage:data=>voice.message(data)}
        node.onaudioprocess=(e)=>voice.process([[e.inputBuffer.getChannelData(0)]],[[e.outputBuffer.getChannelData(0)]])
      }
      setup(makeProcessor(LocalProcessor,ctx.sampleRate))
      this.node=node
    }
    if(this.queue.length){this.port!.postMessage({list:this.queue});this.queue=[]}
    this.node.connect(ctx.destination)
  }
  send(op:number,key=0,val=0,slot=0){
    const c:Command=[op,key,val,slot]
    if(op===event.set)this.patch[ids[key]]=val
    if(native)post({event:c})
    else if(this.port)this.port.postMessage(c)
    else if(this.pending)this.queue.push(c)
  }
  changed(next:Patch){
    const list:Command[]=[]
    for(const k of ids)if(this.patch[k]!==next[k])list.push([0,byId[k],next[k],0])
    this.patch={...next}
    if(native)post({list})
    else if(this.port)this.port.postMessage({list})
    else if(this.pending)this.queue.push(...list)
  }
  gesture(k:Param,begin:boolean){if(plugin)post({gesture:byId[k],begin})}
  async record(on:boolean){
    if(native){post({record:on});return}
    if(on){this.recording=[];await this.unlock()}
    this.port?.postMessage({record:on})
  }
  async setInput(on:boolean){
    if(plugin)return
    if(native){post({input:on});return}
    if(!on){
      this.mic?.disconnect();this.stream?.getTracks().forEach(t=>t.stop());this.stream=undefined;this.mic=undefined
      this.send(event.input,0,0);this.onInput(false);return
    }
    try{
      if(!navigator.mediaDevices?.getUserMedia)throw new Error('No media input')
      await this.unlock()
      if(!this.context||!this.node)throw new Error('Audio not ready')
      const stream=await navigator.mediaDevices.getUserMedia({audio:{echoCancellation:false,autoGainControl:false,noiseSuppression:false,channelCount:1}})
      this.stream=stream;this.mic=this.context!.createMediaStreamSource(stream)
      this.mic.connect(this.node!)
      for(const t of stream.getTracks())t.onended=()=>{if(this.stream===stream)void this.setInput(false)}
      this.send(event.input,0,1);this.onInput(true)
    }catch(e){
      this.stream?.getTracks().forEach(t=>t.stop());this.stream=undefined;this.mic=undefined
      this.onInput(false);this.onError('无法连接音频输入，请检查麦克风权限和输入设备')
    }
  }
  listMidi=()=>{
    if(!this.midi)return
    const list:MidiPort[]=[]
    this.attachments.forEach(i=>i.onmidimessage=null);this.attachments.clear()
    this.midi.inputs.forEach(i=>{
      if(i.state==='disconnected')return
      list.push({id:i.id,name:i.name||i.id})
      if(this.selected==='*'||this.selected===i.id){
        i.onmidimessage=e=>{if(e.data)this.onMessage(Array.from(e.data),false)}
        this.attachments.add(i)
      }
    })
    this.onPorts(list)
  }
  async connectMidi(device='*'){
    this.selected=device
    if(native){post({midiDevice:device});return}
    if(device==='-'){this.listMidi();return}
    if(!navigator.requestMIDIAccess){this.onError('此浏览器不支持 Web MIDI，可使用 Mac 版或 Chrome。');return}
    try{
      void this.unlock()
      if(!this.midi)this.midi=await navigator.requestMIDIAccess({sysex:false})
      this.midi.onstatechange=this.listMidi
      this.listMidi()
    }catch{this.onError('无法启用 MIDI，请检查浏览器的站点权限')}
  }
}
