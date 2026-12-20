import React,{memo,useRef,useEffect} from 'react'
import {Print,polar,rot} from './Engraving'
import {inst,useStudio} from './studio'
import {keys,letters,info,format,clamp,panel,keyRoot,defaults,noteName,type Param} from './params'
import regions from '../assets/regions.json'

const box=(x:number,y:number,w:number,h:number):React.CSSProperties=>({
  left:x/18+'%',top:y/8.98+'%',width:w/18+'%',height:h/8.98+'%'
})
const at=(x:number,y:number,w:number,h=w)=>box(x-w/2,y-h/2,w,h)
const Part=memo(function Part({id}:{id:string}){
  const [x,y,w,h]=(regions as Record<string,number[]>)[id]
  return <img alt="" draggable="false" src={IMAGES[id]} className="part" style={box(x,y,w,h)}/>
})
const dials=Object.keys(panel.knobs) as Param[]
const switches=Object.keys(panel.rockers) as Param[]
const selectors=Object.keys(panel.selectors) as Param[]
const pitchWheels=['bend','mod'] as Param[]
const field=(k:Param)=>info[k].zh+' · '+info[k].title
const point=(k:Param)=>{
  const r=(panel.rockers as Record<string,(string|number)[]>)[k]
  if(r)return {x:+r[0],y:+r[1],v:r[3]==='v',r:0}
  const [x,y,size]=({...panel.knobs,...panel.selectors,...panel.wheels} as Record<string,number[]>)[k]
  return {x,y,r:size??32,v:false}
}
function numeric(k:Param){inst.target=k;inst.open('value')}
function enter(k:Param,el:HTMLElement){
  if(inst.learn)return
  inst.hint(k,el)
}
const release=(k:Param)=>{if(k==='bend')inst.set(k,0,false)}
const debugKeys=new Set(['ArrowUp','ArrowRight','ArrowDown','ArrowLeft','Home','End','Enter','Space'])
function adjustment(e:React.KeyboardEvent,k:Param){
  if(!debugKeys.has(e.code))return
  e.preventDefault();e.stopPropagation()
  const {hi,lo,discrete}=info[k]
  if(e.code==='Enter')return numeric(k)
  if(e.code==='Space')return inst.set(k,k==='lfoRate'?defaults[k]:inst.program.patch[k])
  const step=discrete?1:(hi-lo)/(e.shiftKey?1000:100)
  inst.set(k,e.code==='End'?hi:e.code==='Home'?lo:inst.patch[k]+(['ArrowRight','ArrowUp'].includes(e.code)?step:-step))
  enter(k,e.currentTarget as HTMLElement)
}
type Drag={id:number;x:number;y:number;raw:number;moved:boolean;startX:number;startY:number}
const Dial=memo(function Dial({id:k,value,learning}:{id:Param,value:number,learning:boolean}){
  const {x,y,r}=point(k),m=info[k]
  const ref=useRef<Drag|null>(null)
  const wheel=pitchWheels.includes(k)
  const select=selectors.includes(k)
  const pct=(value-m.lo)/(m.hi-m.lo)
  const onPointerDown=(e:React.PointerEvent<HTMLButtonElement>)=>{
    if(e.button!==0||ref.current||inst.learnTarget(k))return
    e.currentTarget.setPointerCapture(e.pointerId)
    e.preventDefault()
    inst.audio.gesture(k,true)
    ref.current={id:e.pointerId,startX:e.clientX,startY:e.clientY,x:e.clientX,y:e.clientY,raw:value,moved:false}
    enter(k,e.currentTarget)
  }
  const onPointerMove=(e:React.PointerEvent<HTMLButtonElement>)=>{
    const d=ref.current
    if(!d||e.pointerId!==d.id)return
    if(!d.moved&&Math.hypot(e.clientX-d.startX,e.clientY-d.startY)<2.5)return
    d.moved=true
    const distance=(d.y-e.clientY)+(wheel?0:(e.clientX-d.x)*.52)
    const travel=wheel?Math.max(80,e.currentTarget.getBoundingClientRect().height*.81):select?136:180
    d.raw=clamp(d.raw+distance*(m.hi-m.lo)/travel*(e.shiftKey?.12:1),m.lo,m.hi)
    d.y=e.clientY;d.x=e.clientX
    inst.set(k,d.raw,false)
    enter(k,e.currentTarget)
  }
  const end=(e:React.PointerEvent<HTMLButtonElement>)=>{
    const d=ref.current
    if(!d||d.id!==e.pointerId)return
    ref.current=null
    if(e.type==='pointerup'&&!d.moved){
      if(select){
        const rc=e.currentTarget.getBoundingClientRect()
        const dx=(e.clientX-rc.left)/rc.width-.5,dy=(e.clientY-rc.top)/rc.height-.5
        const a=Math.atan2(dx,-dy)*180/Math.PI
        const step=Math.hypot(dx,dy)>.33&&Math.abs(a)<104?clamp(Math.round((a+90)/36),0,5):(value+(e.shiftKey?5:1))%6
        inst.set(k,step,false)
      }else if(k==='lfoRate'){
        inst.set('lfoSquare',1-inst.patch.lfoSquare)
        inst.toast('LFO · '+format('lfoSquare',inst.patch.lfoSquare),1300)
      }else if(k==='mod'){
        const rc=e.currentTarget.getBoundingClientRect()
        inst.set(k,1-(e.clientY-rc.top)/rc.height,false)
      }
    }
    release(k)
    inst.audio.gesture(k,false)
    if(e.pointerType==='touch'||!e.currentTarget.matches(':hover'))inst.hint(null)
    else enter(k,e.currentTarget)
  }
  const style=wheel?at(x,y,57,161):at(x,y,select?104:r*2+27,select?103:r*2+25)
  const angle=rot(k,pct)
  const capY=y-(k==='lfoRate'?4:4.4*r/29)
  return <>
    {select&&value>0&&<Part id={k+value}/>}
    {!select&&!wheel&&<svg viewBox="-41 -41 82 82" style={at(x,y,82)} aria-hidden="true" className="part dial-marker">
      <g transform={`translate(0 ${capY-y}) scale(${r/29} ${(k==='lfoRate'?.82:.983)*r/29})`}>
        <circle r="18.25" fill="url(#spunmetal)" stroke="rgba(255,255,255,.28)" strokeWidth=".55"/>
        <g transform={`rotate(${angle})`}><path d="M-2.3 -29L-1.85 -20.1H1.85L2.3 -29Z" fill="#f6f3e9" stroke="#191815" strokeWidth=".42"/></g>
      </g>
    </svg>}
    {wheel&&<div className="wheel-shadow" style={at(x,747,23,122)}>
      <div className="wheel-detent" style={{top:8+(1-pct)*84+'%'}}><i/></div>
    </div>}
    <button type="button" role="slider" aria-label={field(k)} aria-valuemin={m.lo} aria-valuemax={m.hi} aria-valuenow={value}
      aria-valuetext={format(k,value,inst.patch)} data-param={k} style={style}
      className={'control dial'+(learning?' learn':'')+(wheel?' wheel':'')}
      onPointerDown={onPointerDown} onPointerMove={onPointerMove} onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}
      onPointerEnter={e=>{if(e.pointerType==='mouse')enter(k,e.currentTarget)}}
      onPointerLeave={()=>{if(!ref.current)inst.hint(null)}} onBlur={()=>{release(k);inst.hint(null)}}
      onFocus={e=>{if(e.currentTarget.matches(':focus-visible'))enter(k,e.currentTarget)}}
      onKeyDown={e=>adjustment(e,k)} onKeyUp={e=>{if(k==='bend'&&debugKeys.has(e.code))release(k)}}
      onDoubleClick={e=>{if(!wheel&&!inst.learn){inst.set(k,defaults[k]);enter(k,e.currentTarget)}}}
      onContextMenu={e=>{e.preventDefault();numeric(k)}}/>
  </>
})
const Rocker=memo(function Rocker({id:k,on,learning}:{id:Param,on:boolean,learning:boolean}){
  const {x,y,v}=point(k)
  const dir=k==='pink'?!on:on
  const isWhite=['pink','a440','glideOn','decay'].includes(k)
  return <>
    {on&&<Part id={k}/>}
    <div style={at(x,y,v?24:56,v?56:24)} className={'rocker-tint '+(v?'vertical ':'')+(dir?'right ':'')+(isWhite?'white':'')}>
      <i/>
    </div>
    <button type="button" role="switch" aria-label={field(k)} aria-checked={on} style={at(x,y,v?51:82,v?81:45)} data-param={k}
      className={'control rocker'+(learning?' learn':'')}
      onPointerEnter={e=>{if(e.pointerType==='mouse')enter(k,e.currentTarget)}} onPointerLeave={()=>inst.hint(null)}
      onFocus={e=>{if(e.currentTarget.matches(':focus-visible'))enter(k,e.currentTarget)}} onBlur={()=>inst.hint(null)}
      onClick={e=>{if(inst.learnTarget(k))return;inst.set(k,on?0:1);if(e.currentTarget.matches(':hover'))enter(k,e.currentTarget)}}
      onContextMenu={e=>{e.preventDefault();numeric(k)}}/>
  </>
})
const Keybed=memo(function Keybed({active,root,labels}:{active:Set<number>,root:number,labels:boolean}){
  const pointers=useRef(new Set<number>())
  const play=(e:React.PointerEvent<HTMLElement>)=>{
    const el=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-note]')
    if(el){
      const note=Number(el.dataset.note)
      const rc=el.getBoundingClientRect()
      const vel=e.pointerType==='pen'&&e.pressure>0?e.pressure:clamp(.58+.42*(e.clientY-rc.top)/rc.height,.48,1)
      inst.note('touch'+e.pointerId,note,vel)
    }
  }
  const end=(e:React.PointerEvent<HTMLElement>)=>{
    if(pointers.current.delete(e.pointerId))inst.release('touch'+e.pointerId)
  }
  return <div className="keybed" role="group" aria-label="44 键键盘"
    onPointerDown={e=>{
      if(e.button!==0)return
      e.preventDefault();pointers.current.add(e.pointerId)
      e.currentTarget.setPointerCapture(e.pointerId);play(e)
    }} onPointerMove={e=>{if(pointers.current.has(e.pointerId))play(e)}}
    onPointerUp={end} onPointerCancel={end} onLostPointerCapture={end}>
    {keys.map(({midi,accidental,left,w})=>{
      const label=labels&&letters[midi-root]
      const playing=active.has(midi)
      return <React.Fragment key={midi}>
        {playing&&<Part id={'k'+midi}/>}
        <button aria-label={noteName(midi)+(label?' · '+label:'')} tabIndex={midi===60?0:-1} aria-pressed={playing} type="button" data-note={midi}
          className={'key '+(accidental?'black':'natural')+(playing?' down':'')}
          onKeyDown={e=>{
            if(e.code==='Enter'&&!e.repeat){e.preventDefault();inst.note('enter',midi)}
            if(['ArrowRight','ArrowLeft'].includes(e.code)){e.preventDefault();document.querySelector<HTMLElement>('[data-note="'+(midi+(e.code==='ArrowLeft'?-1:1))+'"]')?.focus()}
          }}
          onKeyUp={e=>{if(e.code==='Enter')inst.release('enter')}} onBlur={()=>inst.release('enter')}
          onClick={e=>{if(e.detail===0&&e.nativeEvent.isTrusted===false){inst.note('accessible',midi);setTimeout(()=>inst.release('accessible'),250)}}}
          style={box(left,562,w,accidental?184:312)}>
          {label&&<span>{label}</span>}{playing&&<i/>}
        </button>
      </React.Fragment>
    })}
  </div>
})
export type Region='all'|'panel'|'wheels'|'keyboard'
const lowerControls:Param[]=['bend','mod','lfoRate','glideOn','decay']
export function Instrument({region='all'}:{region?:Region}){
  const upper=region==='panel'||region==='all'
  const lower=region==='wheels'||region==='all'
  const keyboard=region==='keyboard'||region==='all'
  const visible=(k:Param)=>lowerControls.includes(k)?lower:upper
  const state=useStudio()
  const patch=state.patch
  const ref=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    const node=ref.current!
    let last=0
    const scroll=(e:WheelEvent)=>{
      const el=(e.target as HTMLElement).closest<HTMLElement>('[data-param]')
      if(!el||e.ctrlKey||Math.abs(e.deltaX)>Math.abs(e.deltaY)||!e.deltaY)return
      const k=el.dataset.param as Param
      if(!k||switches.includes(k)||k==='bend')return
      e.preventDefault()
      const m=info[k]
      if(m.discrete&&e.timeStamp-last<105)return
      last=e.timeStamp
      const step=m.discrete?1:(m.hi-m.lo)*(e.shiftKey?.0008:.008)*Math.min(2,Math.max(.1,Math.abs(e.deltaY)/16))
      inst.set(k,inst.patch[k]-Math.sign(e.deltaY)*step)
      enter(k,el)
    }
    node.addEventListener('wheel',scroll,{passive:false})
    return ()=>node.removeEventListener('wheel',scroll)
  },[])
  return <div className="instrument" aria-label="Minimoog Model D" ref={ref} onContextMenu={e=>e.preventDefault()}>
    <Part id="cabinet"/>
    {upper&&<><div className="panel-grain" style={box(60,49,1680,405)}/>
    <svg width="0" height="0" className="part" aria-hidden="true"><defs>
      <pattern id="spunmetal" x="-20" y="-20" width="40" height="40" patternUnits="userSpaceOnUse">
        {Array.from({length:21},(_,i)=><circle key={i} cx="20" cy="20" r={i*.86} fill="none" stroke="rgba(255,253,245,.14)" strokeWidth=".38"/>)}
      </pattern>
    </defs></svg></>}
    {[...selectors,...dials,...pitchWheels].filter(visible).map(k=><Dial key={k} id={k} value={patch[k]} learning={state.learn===k}/>)}
    {switches.filter(visible).map(k=><Rocker key={k} id={k} on={!!patch[k]} learning={state.learn===k}/>)}
    {region!=='keyboard'&&<Print wheelsOnly={region==='wheels'}/>}
    {upper&&<><div id="overload" className="lamp overload" style={at(1022,189,19)}/>
    <div id="pilot" className={'lamp pilot'+(patch.power?' lit':'')} style={at(1710,275,19)}/>
    <button data-param="monitor" className={'control socket'+(patch.monitor?' monitor':'')} aria-pressed={!!patch.monitor} aria-label="监听通路 · Phones"
      onPointerEnter={e=>enter('monitor',e.currentTarget)} onPointerLeave={()=>inst.hint(null)}
      onClick={e=>{if(inst.learnTarget('monitor'))return;state.set('monitor',1-patch.monitor);state.toast(patch.monitor?'监听主输出':'监听耳机通路 · 使用 PHONES 音量旋钮');enter('monitor',e.currentTarget)}} style={at(1623,356,57)}/></>}
    {lower&&<button className="control lfo-shape" data-param="lfoSquare" style={at(86,671,45,17)} aria-pressed={!!patch.lfoSquare}
      onPointerEnter={e=>enter('lfoSquare',e.currentTarget)} onPointerLeave={()=>inst.hint(null)}
      aria-label="低频振荡器波形" onClick={()=>{if(!inst.learnTarget('lfoSquare'))state.set('lfoSquare',1-patch.lfoSquare)}}>
      <svg viewBox="0 0 44 14" width="100%" height="100%" fill="none" stroke="currentColor" strokeWidth="1.75">
        <path opacity={patch.lfoSquare?.42:1} d="M3 11L7 3L11 11L15 3L19 11"/>
        <path opacity={patch.lfoSquare?1:.42} d="M25 11V3H32V11H39V3H42"/>
      </svg>
    </button>}
    {keyboard&&<Keybed active={state.activeNotes} root={keyRoot(state.octave)} labels={state.showKeys}/>} 
  </div>
}
