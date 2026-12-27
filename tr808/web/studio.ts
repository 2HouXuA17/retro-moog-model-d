import {useSyncExternalStore} from 'react'
import defaults from '../dsp/defaults.json'
import {Audio,post,plugin,standalone,native,type Meter} from './audio'
import {library,voice,sounds,keys,midiMap,clamp,copyKit,parseKit,type Kit} from './presets'

type Dialog='library'|'save'|'grid'|'help'|'export'|'number'|'clear'|'midi'|null
const get=(key:string)=>{try{return JSON.parse(localStorage.getItem('rc808.'+key)??'null')}catch{return null}}
const store=(key:string,x:unknown)=>{try{localStorage.setItem('rc808.'+key,JSON.stringify(x));return true}catch{return false}}
const max=(id:number)=>id===23?250:id===24?75:100
const min=(id:number)=>id===23?40:id===24?50:0
export const bounds=(id:number)=>[min(id),max(id)]
const defaultValue=(id:number)=>id===23?120:id===24?50:100*defaults[id]

class Studio {
  kit=copyKit(library[0])
  audio=new Audio()
  custom:Kit[]=[]
  history:Kit[]=[]
  future:Kit[]=[]
  row=0
  bank=0
  step=-1
  playing=false
  sync=false
  hostTempo=0
  full=false
  power=true
  showKeys=false
  popup:Dialog=null
  numberId=0
  info=''
  toastTimer=0
  taps:number[]=[]
  flash:number[]=[]
  midi?:MIDIAccess
  midiOn=false
  midiCount=0
  version=0
  listeners=new Set<()=>void>()
  meter?: (peak:number)=>void
  subscribe=(f:()=>void)=>{this.listeners.add(f);return ()=>{this.listeners.delete(f)}}
  snapshot=()=>this.version
  update=()=>{this.version++;this.listeners.forEach(f=>f())}
  constructor(){
    try{this.custom=get('library').map(parseKit)}catch{}
    if(!plugin)try{this.kit=parseKit(get('current'))}catch{}
    this.bank=+(this.kit.mode===1)
    this.audio.kit=this.kit
    this.audio.error=message=>{this.playing=false;this.step=-1;this.toast(message)}
    this.audio.meter=this.onMeter
  }
  get presets(){return [...library,...this.custom]}
  get index(){return this.presets.findIndex(k=>k.name===this.kit.name)}
  get dirty(){
    const saved=this.presets[this.index],k=this.kit
    return !saved||saved.bpm!==k.bpm||saved.swing!==k.swing||saved.mode!==k.mode||saved.variants!==k.variants||saved.mute!==k.mute||
      k.params.some((v,i)=>Math.abs(v-saved.params[i])>.00001)||k.patterns.some((p,b)=>p.some((v,i)=>v!==saved.patterns[b][i]))
  }
  get sound(){return voice(this.kit,this.row)}
  get title(){return sounds[this.sound]}
  get tempo(){return this.sync&&this.hostTempo?this.hostTempo:this.kit.bpm}
  toast(message:string) {
    this.info=message
    clearTimeout(this.toastTimer)
    this.toastTimer=window.setTimeout(()=>{this.info='';this.update()},2200)
    this.update()
  }
  open(dialog:Dialog){this.popup=dialog;this.update()}
  checkpoint() {
    this.history.push(copyKit(this.kit))
    if(this.history.length>100)this.history.shift()
    this.future=[]
  }
  commit() {
    if(!plugin)store('current',this.kit)
    this.audio.dispatch({type:'kit',kit:this.kit})
    this.update()
  }
  load(k:Kit) {
    this.kit=copyKit(k)
    this.bank=+(k.mode===1)
    this.commit()
  }
  undo(redo=false) {
    const k=(redo?this.future:this.history).pop()
    if(!k)return
    ;(redo?this.history:this.future).push(copyKit(this.kit))
    this.load(k)
  }
  choose(index:number) {
    this.checkpoint()
    const all=this.presets
    this.popup=null
    this.load(all[(index+all.length)%all.length])
  }
  save(name:string) {
    name=name.trim()
    if(!name||this.presets.some(k=>k.name===name))return
    const kit={...copyKit(this.kit),name}
    const next=[kit,...this.custom]
    if(!store('library',next)){this.toast('本机存储不可用，请导出 JSON 文件');return}
    this.custom=next
    this.popup=null
    this.load(kit)
    this.toast('节奏已保存')
  }
  remove(name:string) {
    const next=this.custom.filter(k=>k.name!==name)
    if(store('library',next))this.custom=next
    this.update()
  }
  import(text:string) {
    try{
      const kit=parseKit(JSON.parse(text))
      this.checkpoint();this.popup=null;this.load(kit)
      this.toast('已载入 '+kit.name)
    }catch{this.toast('无法读取，请选择 TR-808 节奏 JSON 文件')}
  }
  value(id:number) {return id===23?this.tempo:id===24?this.kit.swing:this.kit.params[id]*100}
  set(id:number,v=defaultValue(id),record=true) {
    if(id===23&&this.sync){this.toast('速度由宿主控制');return}
    if(!Number.isFinite(v))return
    if(record)this.checkpoint()
    v=clamp(v,min(id),max(id))
    if(id===23)this.kit.bpm=Math.round(v)
    else if(id===24)this.kit.swing=Math.round(v)
    else this.kit.params[id]=Math.round(v*10)/1000
    this.commit()
  }
  tap() {
    const t=performance.now()
    if(!this.taps.length||t-this.taps.at(-1)!>1700)this.taps=[]
    if(t-this.taps.at(-1)!<140)return
    this.taps.push(t)
    if(this.taps.length>6)this.taps.shift()
    if(this.taps.length>1)this.set(23,60000*(this.taps.length-1)/(t-this.taps[0]))
    else this.toast('跟着节拍继续点按 TAP')
  }
  variant(row:number) {
    this.checkpoint()
    this.kit.variants^=1<<(row-2)
    this.commit()
    this.select(row)
  }
  select(row:number,preview=true,velocity=1) {
    this.row=row
    if(preview&&this.power)this.hit(row===11?0:this.sound,row===11?2:velocity)
    this.update()
  }
  mute(row:number) {
    if(row===11)return
    this.checkpoint();this.kit.mute^=1<<row;this.commit()
  }
  toggle(row:number,step:number,record=true,bank=this.bank) {
    if(record)this.checkpoint()
    const p=this.kit.patterns[bank]
    p[row]^=1<<step
    if(!this.playing&&this.power&&p[row]&(1<<step))this.hit(row===11?0:voice(this.kit,row),p[11]&(1<<step)?2:1)
    this.commit()
  }
  clear(all:boolean){
    this.checkpoint()
    if(all)this.kit.patterns[this.bank].fill(0)
    else this.kit.patterns[this.bank][this.row]=0
    this.popup=null;this.commit()
  }
  copyBank(source:number) {
    this.checkpoint()
    this.kit.patterns[1-source]=[...this.kit.patterns[source]]
    this.commit()
    this.toast('已复制到 '+(source?'A':'B')+' 段')
  }
  mode(mode:number) {
    if(this.kit.mode===mode)return
    this.checkpoint()
    this.kit.mode=mode
    if(mode!==2||!this.playing)this.bank=+(mode===1)
    this.commit()
  }
  togglePower() {
    this.power=!this.power
    if(!this.power){this.playing=false;this.step=-1;this.audio.dispatch({type:'play',playing:false})}
    this.audio.dispatch({type:'power',on:this.power})
    this.update()
  }
  play() {
    if(this.sync){this.toast('已同步，请用宿主控制播放');return}
    if(!this.power)this.togglePower()
    this.playing=!this.playing
    this.step=-1
    this.bank=+(this.kit.mode===1)
    this.audio.dispatch({type:'play',playing:this.playing})
    this.update()
  }
  hit(id:number,velocity:number) {
    if(!this.power)return
    this.audio.dispatch({type:'hit',voice:id,velocity})
    this.light(id)
  }
  light(id:number) {
    const row=id>10?id-9:id
    const pad=document.querySelector<HTMLElement>('[data-drum="'+row+'"]')
    if(!pad)return
    pad.classList.add('strike')
    clearTimeout(this.flash[row])
    this.flash[row]=window.setTimeout(()=>pad.classList.remove('strike'),95)
  }
  onMeter=(m:Meter)=>{
    this.meter?.(this.power?m.peak:0)
    if(!this.power)return
    const active=native?m.playing:this.playing
    const step=active?m.step:-1, tempo=this.sync?m.bpm:0
    const bank=this.kit.mode===2&&active?m.bank:+(this.kit.mode===1)
    if(this.step===step&&this.bank===bank&&this.playing===active&&this.hostTempo===tempo)return
    this.playing=active;this.step=step;this.bank=bank;this.hostTempo=tempo
    if(step>=0)this.kit.patterns[bank].slice(0,11).forEach((p,i)=>{
      if((p&(1<<step))&&!(this.kit.mute&(1<<i)))this.light(i)
    })
    this.update()
  }
  async toggleMidi() {
    this.audio.unlock()
    if(standalone){this.midiOn=!this.midiOn;post({type:'midi',enabled:this.midiOn});this.update();return}
    if(!navigator.requestMIDIAccess){this.toast('此浏览器不支持 MIDI，请使用 Chrome 或 Mac 应用');return}
    try{
      this.midi??=await navigator.requestMIDIAccess()
      this.midiOn=!this.midiOn
      const connect=()=>{
        this.midiCount=0
        this.midi!.inputs.forEach(input=>{
          if(input.state==='connected')this.midiCount++
          input.onmidimessage=!this.midiOn?null:e=>{
            if(!e.data)return
            const [status,n,v]=e.data
            const id=midiMap.get(n)
            if((status&240)===144&&v>0&&id!==undefined)this.hit(id,v/127)
            if((status&240)===176){
              const p=n===7?21:n>=16&&n<=26?n-16:n>=70&&n<=79?n-59:-1
              if(p>=0)this.set(p,100*v/127,false)
            }
          }
        })
        this.update()
      }
      this.midi.onstatechange=connect;connect()
    }catch{this.toast('无法连接，请检查 MIDI 访问权限')}
  }
  fullscreen(){
    if(standalone){post({type:'fullscreen'});return}
    if(!document.fullscreenEnabled||plugin){this.full=!this.full;this.update();return}
    if(document.fullscreenElement)void document.exitFullscreen()
    else void document.documentElement.requestFullscreen().catch(()=>this.toast('无法全屏显示'))
  }
  install() {
    ;(window as any).fromHost=(m:any)=>{
      switch(m.type) {
        case 'init':
          this.sync=m.sync;this.playing=m.playing;this.power=m.power??true
          if(m.kit){
            this.kit=parseKit(m.kit);this.bank=+(this.kit.mode===1)
          } else this.commit()
          break
        case 'param':this.kit.params[m.id]=m.value;break
        case 'meter':this.onMeter(m);return
        case 'file':this.import(m.text);return
        case 'error':this.toast(m.message);return
        case 'midi':this.midiCount=m.count;break
        case 'midiHit':this.light(m.voice);return
        case 'fullscreen':this.full=m.full;break
      }
      this.update()
    }
    post({type:'ready'})
    document.addEventListener('fullscreenchange',()=>{this.full=!!document.fullscreenElement;this.update()})
    window.addEventListener('keydown',e=>{
      if(e.target instanceof HTMLInputElement||e.target instanceof HTMLSelectElement)return
      if(this.popup&&e.code==='Escape'){e.preventDefault();this.open(null);return}
      if(this.popup&&this.popup!=='grid')return
      if(e.metaKey||e.ctrlKey){
        if(e.code==='KeyZ'){e.preventDefault();this.undo(e.shiftKey)}
        return
      }
      if(e.altKey||e.repeat)return
      if(e.code==='Space'){e.preventDefault();this.play();return}
      if(e.code==='Escape'&&!this.popup&&this.full){this.fullscreen();return}
      const i=e.code==='Semicolon'?9:e.code==='Quote'?10:keys.indexOf(e.key.toUpperCase())
      if(i>=0){e.preventDefault();this.select(i,true,e.shiftKey?2:1)}
      else if(e.code==='KeyM')this.mute(this.row)
      else if(e.code==='KeyT')this.tap()
      else if(e.code==='KeyB')this.open(this.popup?null:'grid')
    })
  }
}
export const studio=new Studio()
export function useStudio(){useSyncExternalStore(studio.subscribe,studio.snapshot);return studio}
