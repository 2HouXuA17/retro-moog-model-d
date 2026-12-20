import spec from '../dsp/params.json'
import panel from '../model/panel.json'
import programs from './programs.json'
export { panel }
export type Param=keyof typeof spec
export type Patch=Record<Param,number>
export type Program={ id:string; name:string; category:string; patch:Patch; custom?:boolean }
export const ids=Object.keys(spec) as Param[]
export const byId=Object.fromEntries(ids.map((k,i)=>[k,i])) as Record<Param,number>
export const info=Object.fromEntries(ids.map((id)=>{
  const [title,zh,lo,hi,initial,unit,...options]=spec[id] as [string,string,number,number,number,string,...string[]]
  return [id,{id,title,zh,lo,hi,initial,unit,options,discrete:['choice','bool','range','wave','steps'].includes(unit)}]
})) as {[K in Param]:{id:K;title:string;zh:string;lo:number;hi:number;initial:number;unit:string;options:string[];discrete:boolean}}
export const defaults=Object.fromEntries(ids.map(k=>[k,info[k].initial])) as Patch
export const clamp=(v:number,a:number,b:number)=>Math.min(b,Math.max(a,v))
export function safe(k:Param,v:number){
  const {lo,hi,initial,discrete}=info[k]
  if(!Number.isFinite(v))return initial
  return clamp(discrete?Math.round(v):Math.round(v*10000)/10000,lo,hi)
}
export function cleanPatch(raw:Partial<Patch>):Patch{
  return Object.fromEntries(ids.map(k=>[k,safe(k,raw?.[k]??defaults[k])])) as Patch
}
export const factory:Program[]=programs.map(([name,category,values],i)=>({
  id:'factory-'+(i+1),name:String(name),category:String(category),patch:cleanPatch(values as Partial<Patch>)
}))
export const performance:Param[]=['bend','volume','phones','monitor','main','power','a440','multi','priority','velocity','after','bendRange','transpose','drift']
export const rangeNames=['LO','32′','16′','8′','4′','2′']
export const waveNames=['三角波','三角锯齿波','锯齿波','方波','宽脉冲','窄脉冲']
export const noteName=(n:number)=>n<0?'—':['C','C♯','D','D♯','E','F','F♯','G','G♯','A','A♯','B'][n%12]+(Math.floor(n/12)-1)
export const semitones=(v:number)=>v>0?'+'+v:String(v).replace('-','−')
export const blackShift:Record<number,number>={1:-4.55,3:4.55,6:-6.5,8:0,10:6.5}
export const keys=(()=>{
  const {x,firstNote,count,whiteWidth,blackWidth}=panel.keyboard
  let whites=0
  return Array.from({length:count},(_,i)=>{
    const midi=firstNote+i
    const accidental=midi%12 in blackShift
    const left=x+whites*whiteWidth+(accidental?blackShift[midi%12]-blackWidth/2:0)
    if(!accidental)whites++
    return {midi,accidental,left,w:accidental?blackWidth:whiteWidth}
  })
})()
export const mapping=['KeyA','KeyW','KeyS','KeyE','KeyD','KeyF','KeyT','KeyG','KeyY','KeyH','KeyU','KeyJ','KeyK','KeyO','KeyL','KeyP','Semicolon','Quote','BracketRight','Backslash']
export const letters=['A','W','S','E','D','F','T','G','Y','H','U','J','K','O','L','P',';',"' ",']','\\']
export const keyRoot=(octave:number)=>48+octave*12
export const timeText=(ms:number)=>ms>=1000?(ms/1000).toFixed(ms>=10000?1:2)+' s':(ms<10?ms.toFixed(1):Math.round(ms))+' ms'
export function envMs(v:number,d:boolean){
  const t=[0,1,2,4,6,7.5,8.5,10]
  const q=d?[4,10,200,600,1000,5000,10000,35000]:[1,10,200,600,1000,4000,7500,10000]
  let i=0;while(i<6&&v>t[i+1])i++
  return q[i]*Math.pow(q[i+1]/q[i],(v-t[i])/(t[i+1]-t[i]))
}
export function format(k:Param,v:number,p?:Patch) {
  const m=info[k]
  switch(m.unit){
    case 'range':return rangeNames[v]
    case 'wave':return k==='wave3'&&v===1?'反向锯齿波':waveNames[v]
    case 'choice':case 'bool':return m.options[v]??(v?'开':'关')
    case 'glide':return timeText(10**(v*.4))+' / 八度'
    case 'attack': case 'decay':return timeText(envMs(v,m.unit==='decay'))
    case 'rate':return (.05*4000**(v/10)).toFixed(2)+' Hz'
    case 'cutoff':{
      const hz=10*2000**((v+5)/10)
      return hz>=1000?(hz/1000).toFixed(2)+' kHz':Math.round(hz*10)/10+' Hz'
    }
    case 'mix':return Math.round(100-v*10)+' ∶ '+Math.round(v*10)
    case 'oct':return (v*.4).toFixed(2)+' oct'
    case 'st': {
      if(k==='freq3'&&p&&!p.osc3Ctrl) {
        const hz=[2,32.703,65.406,130.813,261.626,523.251][p.range3]*2**(.55*v)
        return (hz<100?hz.toFixed(2):Math.round(hz))+' Hz'
      }
      return semitones(Math.round(v*1000)/10)+' ct'
    }
    case 'bend':return semitones(Math.round(v*(p?.bendRange??7)*100)/100)+' st'
    case 'steps':return semitones(v)+' st'
    case 'percent':return Math.round(v*100)+'%'
    default:return v.toFixed(2)
  }
}
export type Meter={peak:number;overload:number;note:number;rate:number;scope?:Float32Array;demo?:boolean}
export const event={set:0,on:1,off:2,pedal:3,pressure:4,panic:5,clear:6,input:7,gate:8,demo:9}
export type Command=[number,number,number,number]
export type MidiPort={id:string;name:string}
export const native=Boolean((window as any).webkit?.messageHandlers?.modelD)
export const plugin=native&&Boolean((window as any).modelDPlugin)
export const store={
  get<T>(key:string,fallback:T):T{
    try{const a=localStorage.getItem('model-d.1.'+key);return a?JSON.parse(a):fallback}
    catch{return fallback}
  },
  set(key:string,data:unknown){
    try{localStorage.setItem('model-d.1.'+key,JSON.stringify(data));return true}catch{return false}
  }
}
