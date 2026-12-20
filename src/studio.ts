import {useSyncExternalStore} from 'react'
import {
  type Param,type Patch,type Program, type MidiPort, type Meter, ids, byId, info, factory, performance as globals,
  native,plugin,defaults,safe,cleanPatch,clamp,mapping,keyRoot,store,event,noteName,format
} from './params'
import {AudioBridge,post,download} from './audio'

export type Popup='library'|'save'|'settings'|'help'|'midi'|'record'|'value'|null
type Selection={source:string;note:number}
const CC:Record<number,Param>={1:'mod',5:'glide',7:'volume',65:'glideOn',71:'emphasis',72:'aDecay',73:'aAttack',74:'cutoff',75:'fDecay',76:'lfoRate',77:'contour',79:'aSustain'}
const allPatches=()=>{
  const saved=store.get<Program[]>('presets',[])
  return [...factory,...(Array.isArray(saved)?saved:[]).filter(p=>p.custom&&p.name&&p.patch).map(p=>({...p,patch:cleanPatch(p.patch)}))]
}
class Studio {
  audio=new AudioBridge()
  revision=0
  listeners=new Set<()=>void>()
  subscribe=(f:()=>void)=>{this.listeners.add(f);return ()=>{this.listeners.delete(f)}}
  snapshot=()=>this.revision
  notify=()=>{this.revision++;this.listeners.forEach(f=>f())}
  programs=allPatches()
  index=0
  patch={...defaults}
  get program(){return this.programs[this.index]}
  get dirty(){return ids.some(k=>!globals.includes(k)&&this.patch[k]!==this.program.patch[k])}
  stars=store.get<string[]>('stars',[])
  recent=store.get<string[]>('recent',[])
  popup:Popup=null
  target:Param='cutoff'
  message=''
  private to=0
  private saveSoon=0
  octave=clamp(store.get('octave',0),-2,3)
  showKeys=store.get('mapping',true)
  hold=false
  demo=false
  playing=-1
  ready=false
  active=new Map<string,number>()
  midiDown=new Set<number>()
  learn:Param|'select'|null=null
  cc={...CC,...store.get<Record<number,Param>>('cc',{})}
  channel=0
  ports:MidiPort[]=[]
  midiChoice=native?'*':'-'
  midiConnected=false
  input=false
  inputPending=false
  recordStart=0
  recordTime=0
  take?:Blob
  takePath=''
  zoom=false
  full=false
  recordBusy=false
  scope?: (m:Meter)=>void
  get meter(){return this.audio.meter}
  get activeNotes(){return new Set([...this.active.values(),...this.midiDown,...(this.playing<0?[]:[this.playing])])}
  get led(){return this.ports.some(p=>this.midiChoice==='*'||p.id===this.midiChoice)}
  constructor(){
    if(!plugin){
      const last=store.get<{id:string,p:Patch}|null>('last',null)
      if(last?.p){
        this.index=Math.max(0,this.programs.findIndex(p=>p.id===last.id))
        this.patch={...cleanPatch(last.p),power:1,bend:0,a440:0}
      }
    }
    this.audio.patch={...this.patch}
    this.audio.onMeter=(m)=>{
      this.scope?.(m)
      if(m.demo===this.demo&&this.playing===m.note&&this.ready===this.audio.ready)return
      this.playing=m.note;this.ready=!!this.audio.ready;this.demo=!!m.demo;this.notify()
    }
    this.audio.onStatus=m=>{
      if(m.init&&native&&!plugin){post({list:ids.map((k,i)=>[0,i,this.patch[k],0]),snap:true})}
      if(plugin&&typeof m.program==='number')this.index=clamp(m.program,0,this.programs.length-1)
      if(m.params){
        const q={...this.patch}
        for(const [idx,v] of m.params as [number,number][]){const k=ids[idx];if(k)q[k]=safe(k,v)}
        this.patch=q;this.audio.patch={...q};this.notify()
      }
      if(m.saved){this.toast('文件已保存')}
      if(m.take){
        this.recordBusy=false;this.takePath=m.take;this.open('record')
      }
      if(m.fileName)this.import(m.text)
      if(m.full!=null){this.full=!!m.full;this.notify()}
      if(m.recordEnded){this.recordBusy=false;this.recordStart=0;this.notify()}
    }
    this.audio.onInput=on=>{
      this.input=on
      const requested=this.inputPending;this.inputPending=false
      if(on&&requested&&!plugin){this.set('extOn',1);this.toast('已接入外部音频，按住琴键让声音通过')}
      this.notify()
    }
    this.audio.onError=s=>{this.inputPending=false;this.recordBusy=false;this.toast(s)}
    this.audio.onMessage=(data,direct)=>this.midi(data,direct)
    this.audio.onPorts=list=>{
      if(this.ports.some(p=>!list.some(t=>t.id===p.id)))this.releaseMidi()
      this.midiConnected=true;this.ports=list;this.notify()
    }
    this.audio.onFinish=blob=>{
      this.take=blob;this.recordBusy=false;this.open('record')
    }
    this.audio.install()
    setInterval(()=>{
      if(this.recordStart){
        const t=Math.floor((Date.now()-this.recordStart)/1000)
        if(t!==this.recordTime){this.recordTime=t;this.notify()}
        if(!native&&t>=600)this.record()
      }
    },250)
    window.addEventListener('beforeunload',()=>this.persist())
  }
  persist=()=>{
    if(!plugin)store.set('last',{id:this.program.id,p:this.patch})
  }
  changed(){
    clearTimeout(this.saveSoon);this.saveSoon=window.setTimeout(this.persist,220)
    this.notify()
  }
  toast(s:string,ms=2500){
    clearTimeout(this.to);this.message=s;this.notify()
    this.to=window.setTimeout(()=>{this.message='';this.notify()},ms)
  }
  open(p:Popup){
    this.popup=p
    if(p==='midi'&&native&&!plugin)post({listMidi:true})
    if(p){this.hint(null);this.message=''}
    this.notify()
  }
  hint(k:Param|null,node?:HTMLElement){
    const el=document.getElementById('hint')
    if(!el)return
    if(!k||!node||this.popup){el.hidden=true;return}
    const rect=node.getBoundingClientRect()
    el.hidden=false
    el.querySelector('span')!.textContent=info[k].zh
    el.querySelector('b')!.textContent=format(k,this.patch[k],this.patch)
    const x=clamp(rect.left+rect.width/2,el.offsetWidth/2+7,window.innerWidth-el.offsetWidth/2-7)
    const y=rect.top>65?rect.top-el.offsetHeight-10:rect.bottom+12
    el.style.transform='translate3d('+Math.round(x-el.offsetWidth/2)+'px,'+Math.round(y)+'px,0)'
  }
  star(id:string){
    this.stars=this.stars.includes(id)?this.stars.filter(i=>i!==id):[...this.stars,id]
    store.set('stars',this.stars);this.notify()
  }
  choose(i:number){
    const n=this.programs.length
    this.index=(i%n+n)%n
    const p=this.program
    const next={...p.patch}
    for(const k of globals)next[k]=this.patch[k]
    next.a440=0;next.bend=0
    this.patch=next
    if(plugin)post({program:this.index})
    this.audio.changed(next)
    if(this.demo)this.startDemo()
    this.recent=[p.id,...this.recent.filter(s=>s!==p.id)].slice(0,12)
    store.set('recent',this.recent)
    this.changed()
  }
  save(name:string,patch=this.patch){
    name=name.trim().slice(0,42);if(!name)return
    const p={name,category:'我的音色',id:'custom-'+Date.now(),custom:true,patch:{...cleanPatch(patch),a440:0,bend:0,power:1}}
    const a=[...this.programs,p]
    if(!store.set('presets',a.filter(t=>t.custom))){
      this.toast('本地存储不可用，可导出音色文件保存');return
    }
    this.programs=a;this.choose(a.length-1);this.open(null);this.toast('已保存「'+p.name+'」')
  }
  remove(id:string){
    if(!this.programs.find(p=>p.id===id)?.custom)return
    const current=this.program.id
    const a=this.programs.filter(p=>p.id!==id)
    if(!store.set('presets',a.filter(t=>t.custom))){this.toast('本地存储不可用');return}
    this.programs=a
    if(current===id)this.choose(0)
    else this.index=a.findIndex(p=>p.id===current)
    if(this.stars.includes(id))this.star(id)
    this.notify()
  }
  export(entry?:string){
    const name=entry?.trim().slice(0,42)||this.program.name
    const json=JSON.stringify({instrument:'Model D',version:1,name,patch:{...this.patch,power:1,a440:0,bend:0}},null,2)
    download(new Blob([json],{type:'application/json'}),name.replace(/[^a-z\d\u3400-\u9fff -]/gi,'_')+'.json')
  }
  import(raw:string){
    try{
      const data=JSON.parse(raw)
      if(data.instrument!=='Model D'||data.version!==1||!data.patch||!ids.every(k=>Number.isFinite(data.patch[k])))throw Error()
      this.save((typeof data.name==='string'?data.name.trim():'')||'导入的音色',data.patch)
    }catch{this.toast('无法读取音色，请选择本应用导出的 JSON 文件')}
  }
  set(k:Param,v:number,beginEnd=true,direct=false){
    v=safe(k,v)
    if(v===this.patch[k])return
    if(k==='power'&&!v)this.panic(true)
    if(k==='power'&&v||k==='a440'&&v)void this.audio.unlock()
    this.patch={...this.patch,[k]:v}
    if(!direct){
      if(beginEnd)this.audio.gesture(k,true)
      this.audio.send(0,byId[k],v)
      if(beginEnd)this.audio.gesture(k,false)
    }else this.audio.patch[k]=v
    this.changed()
  }
  learnTarget(k:Param){
    if(!this.learn)return false
    this.learn=k;this.hint(null);this.notify();return true
  }
  note(source:string,n:number,vel=.84){
    if(!this.patch.power){this.toast('电源已关闭，请打开右侧 POWER');return}
    if(this.active.get(source)===n)return
    void this.audio.unlock()
    const old=this.active.get(source)
    this.active.set(source,n)
    this.audio.send(event.on,n,vel)
    if(old!=null&&![...this.active.values()].includes(old))this.audio.send(event.off,old)
    this.notify()
  }
  release(source:string){
    const n=this.active.get(source);if(n==null)return
    this.active.delete(source)
    if(![...this.active.values()].includes(n))this.audio.send(event.off,n)
    this.notify()
  }
  toggleHold(v=!this.hold){
    this.hold=v;this.audio.send(event.pedal,0,+this.hold);this.notify()
  }
  releaseHands(){
    this.active.clear();this.audio.send(event.clear,0,0,0)
    this.hold=false
    if(this.patch.bend)this.set('bend',0)
    this.notify()
  }
  releaseMidi(){
    this.midiDown.clear()
    this.audio.send(event.clear,0,0,1)
    this.audio.send(event.pressure,0,0,1)
    this.set('bend',0)
    this.notify()
  }
  panic(quiet=false){
    this.active.clear();this.midiDown.clear();this.learn=null
    this.hold=false;this.demo=false;this.playing=-1
    this.set('a440',0);this.set('bend',0)
    this.audio.send(event.panic)
    if(!quiet)this.toast('已停止全部音符',1200)
    this.notify()
  }
  octaveBy(delta:number){
    this.releaseHands();this.octave=clamp(this.octave+delta,-2,3)
    store.set('octave',this.octave);this.notify()
  }
  toggleKeys(){
    this.showKeys=!this.showKeys;store.set('mapping',this.showKeys);this.notify()
  }
  async startDemo(){
    if(!this.patch.power)this.set('power',1)
    void this.audio.unlock()
    this.set('a440',0)
    const a=this.active.size>0||this.hold
    if(a)this.releaseHands()
    const mode=this.index===22?5:({贝斯:1,主音:2,键盘:3,音效:4} as Record<string,number>)[this.program.category]??1
    this.demo=true
    this.audio.send(event.demo,mode)
    this.notify()
  }
  toggleDemo(){
    if(this.demo){this.demo=false;this.audio.send(event.demo,0);this.notify()}
    else void this.startDemo()
  }
  async record(){
    if(plugin||this.recordBusy)return
    if(this.recordStart){
      this.recordBusy=true;this.recordStart=0
      await this.audio.record(false)
    }else{
      this.recordTime=0;this.recordBusy=true;this.notify()
      await this.audio.record(true)
      this.recordBusy=false
      if(native||this.audio.port)this.recordStart=Date.now()
    }
    this.notify()
  }
  saveTake(){
    if(native){post({saveTake:true});return}
    if(!this.take)return
    download(this.take,'Model D '+this.program.name.replace(/[\/:*?"<>|]/g,'')+' '+new Date().toISOString().slice(0,19).replaceAll(':','-')+'.wav')
  }
  toggleInput(){
    if(plugin||this.inputPending)return
    this.inputPending=true;this.notify();void this.audio.setInput(!this.input)
  }
  async useMidi(id:string){
    this.releaseMidi()
    this.midiChoice=id;this.notify()
    await this.audio.connectMidi(id)
  }
  midi(data:number[],direct:boolean){
    const [b,n,v=0]=data
    const op=b>>4,ch=(b&15)+1
    if(this.channel&&this.channel!==ch)return
    if(!direct&&!this.audio.ready)void this.audio.unlock()
    if(op===9&&v>0&&this.patch.power){
      this.midiDown.add(n);if(!direct)this.audio.send(event.on,n,v/127,1)
    }else if(op===8||op===9){
      this.midiDown.delete(n);if(!direct)this.audio.send(event.off,n,0,1)
    }else if(op===14){
      this.set('bend',((n|(v<<7))-8192)/8192,true,direct)
    }else if(op===13||op===10){
      if(!direct)this.audio.send(event.pressure,0,(op===13?n:v)/127,1)
    }else if(op===12&&n<this.programs.length)this.choose(n)
    else if(op===11){
      if(n===120||n===123){this.releaseMidi();if(n===120)this.panic(true)}
      else if(n===64){if(!direct)this.audio.send(event.pedal,0,v>=64?1:0,1)}
      else if(n===121){this.releaseMidi();this.set('mod',0)}
      else if(n===33){this.set('mod',(Math.floor(Math.round(this.patch.mod*16383)/128)*128+v)/16383,true,direct)}
      else if(this.learn&&this.learn!=='select'&&n!==1&&n<=119){
        this.cc[n]=this.learn;store.set('cc',this.cc)
        this.toast('CC '+n+' → '+info[this.learn].zh);this.learn=null
      }else if(this.cc[n]){
        const k=this.cc[n],m=info[k]
        if(m)this.set(k,m.lo+(m.hi-m.lo)*v/127,true,direct&&n===1)
      }
    }
    this.notify()
  }
  resetCC(){this.cc={...CC};store.set('cc',this.cc);this.notify()}
  setChannel(ch:number){
    this.releaseMidi();this.channel=ch;if(native)post({channel:ch});this.notify()
  }
  async fullscreen(){
    try{
      if(plugin){this.zoom=!this.zoom;this.notify();return}
      if(native){post({fullscreen:true});return}
      if(document.fullscreenElement)await document.exitFullscreen()
      else await document.documentElement.requestFullscreen()
    }catch{this.zoom=!this.zoom;this.notify()}
  }
}
export const inst=new Studio()
export const useStudio=()=>{useSyncExternalStore(inst.subscribe,inst.snapshot);return inst}
export function keyboard(){
  let spaceHeld=false
  window.addEventListener('model-d-panic',()=>inst.panic())
  let usingTab=false
  window.addEventListener('pointerdown',()=>{usingTab=false},true)
  const down=(e:KeyboardEvent)=>{
    if(e.isComposing&&e.code==='Unidentified')return
    const el=e.target instanceof Element?e.target:document.body
    if(e.code==='Tab')usingTab=true
    if(e.code==='Escape'){
      if(inst.popup)inst.open(null)
      else if(inst.learn){inst.learn=null;inst.notify()}
      else if(inst.zoom){inst.zoom=false;inst.notify()}
      else inst.panic()
      return
    }
    if(el.closest('input,textarea,select,[contenteditable="true"]')||e.altKey||e.metaKey||e.ctrlKey)return
    if(e.code==='Backquote'){e.preventDefault();if(!e.repeat)inst.panic();return}
    if(inst.popup&&['save','value','help','record'].includes(inst.popup))return
    if(e.code==='Space'&&usingTab&&el.closest('button')&&el.matches(':focus-visible'))return
    const idx=mapping.indexOf(e.code)
    if(idx!==-1){e.preventDefault();if(!e.repeat)inst.note(e.code,keyRoot(inst.octave)+idx);return}
    if(e.repeat)return
    switch(e.code){
      case 'KeyZ':inst.octaveBy(-1);break
      case 'KeyX':inst.octaveBy(1);break
      case 'Space':spaceHeld=true;inst.toggleHold(true);break
      case 'Minus':inst.choose(inst.index-1);break
      case 'Equal':inst.choose(inst.index+1);break
      default:return
    }
    e.preventDefault()
  }
  const up=(e:KeyboardEvent)=>{
    inst.release(e.code)
    if(e.code==='Space'&&spaceHeld){spaceHeld=false;if(inst.hold)inst.toggleHold(false)}
  }
  window.addEventListener('keydown',down)
  window.addEventListener('keyup',up)
  window.addEventListener('blur',()=>inst.releaseHands())
  document.addEventListener('visibilitychange',()=>{if(document.hidden)inst.releaseHands()})
  document.addEventListener('fullscreenchange',()=>{inst.full=!!document.fullscreenElement;inst.notify()})
  // Secondary touches do not reliably produce a compatibility click while
  // the first finger plays a note. Dials and keys already track pointer IDs.
  const touchButtons='.sections-tab button,.key-move button,.control.rocker,.control.socket,.control.lfo-shape,.bottom .hold'
  const taps=new Map<number,HTMLButtonElement>()
  const synthetic=new WeakMap<HTMLButtonElement,number>()
  window.addEventListener('pointerdown',e=>{
    if(!(e.target instanceof Element))return
    if(e.target.closest('.instrument, .unlock'))void inst.audio.unlock()
    const b=e.target.closest<HTMLButtonElement>(touchButtons)
    if(e.isPrimary||e.pointerType!=='touch'){if(b)synthetic.delete(b);return}
    if(b&&!b.disabled){e.preventDefault();taps.set(e.pointerId,b)}
  },{capture:true,passive:false})
  window.addEventListener('pointerup',e=>{
    const b=taps.get(e.pointerId)
    if(!b)return
    taps.delete(e.pointerId)
    if(document.elementFromPoint(e.clientX,e.clientY)?.closest('button')===b){
      synthetic.set(b,performance.now());b.click()
    }
    inst.hint(null)
  },true)
  window.addEventListener('pointercancel',e=>taps.delete(e.pointerId),true)
  window.addEventListener('click',e=>{
    if(!e.isTrusted||!e.detail||!(e.target instanceof Element))return
    const b=e.target.closest<HTMLButtonElement>(touchButtons)
    if(b&&performance.now()-(synthetic.get(b)??-1000)<400)e.stopImmediatePropagation()
  },true)
}
