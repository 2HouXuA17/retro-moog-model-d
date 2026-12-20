// The same class is also usable as a ScriptProcessor fallback on older WebKit.
export function makeProcessor(Base, sampleRate){
 return class ModelDProcessor extends Base {
  constructor({processorOptions:opts}) {
    super()
    this.x=new WebAssembly.Instance(new WebAssembly.Module(opts.wasm)).exports
    this.x.init(sampleRate)
    this.out=new Float32Array(this.x.memory.buffer,this.x.buffer(),4096)
    this.in=new Float32Array(this.x.memory.buffer,this.x.input(),4096)
    this.recording=false;this.samples=0;this.tick=0
    this.scope=new Float32Array(384);this.head=0
    opts.patch.forEach((v,k)=>this.x.send(0,k,v,0))
    this.x.snap()
    this.port.onmessage=e=>this.message(e.data)
  }
  message(data) {
    if(data.record!=null){
      if(data.record) {
        this.recording=true
        this.capture=new Float32Array(8192)
        this.samples=0
      } else if(this.recording) {
        this.flush(true);this.recording=false
      }
    } else if(data.list) {
      for(const c of data.list)this.x.send(...c)
    } else {
      this.x.send(...data)
    }
  }
  flush(end){
    const pcm=this.samples===8192?this.capture:this.capture.slice(0,this.samples)
    this.port.postMessage({pcm,end},[pcm.buffer])
    if(!end)this.capture=new Float32Array(8192)
    this.samples=0
  }
  process(inputs,outputs) {
    const output=outputs[0][0],input=inputs[0]?.[0]
    const count=output.length
    if(input)this.in.set(input)
    this.x.render(count,input?1:0)
    output.set(this.out.subarray(0,count))
    if(this.recording) {
      for(let i=0;i<count;i++){
        this.capture[this.samples++]=this.out[i]
        if(this.samples===8192)this.flush(false)
      }
    }
    for(let i=0;i<count;i+=2){
      this.scope[this.head]=this.out[i]
      this.head=(this.head+1)%384
    }
    this.tick+=count
    if(this.tick>=sampleRate/30) {
      this.tick=0
      const x=this.x
      const scope=new Float32Array(384)
      for(let i=0;i<384;i++)scope[i]=this.scope[(this.head+i)%384]
      this.port.postMessage({peak:x.status(0),overload:x.status(1),note:x.status(2),demo:!!x.status(8),rate:sampleRate,scope},[scope.buffer])
    }
    return true
  }
}
}
