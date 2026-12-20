import React,{useLayoutEffect,useState,useRef} from 'react'
import {CaretLeft,CaretRight} from '@phosphor-icons/react'
import {Instrument,type Region} from './Instrument'
import {inst,useStudio} from './studio'
import {keys,clamp,noteName,panel} from './params'

// The two windows show the exact same components and rendered layers as the
// desktop view. A finger held on the keybed survives a change of panel.
const sections:[string,number][]=[['控制',0],['振荡器',480],['混音',877],['滤波与包络',1265],['输出',1800]]
const natural=keys.filter(t=>!t.accidental)
const {whiteWidth, x:wheelEnd}=panel.keyboard
const topEnd=475
const bedStart=544
const bedHeight=898-bedStart
function Board({width,region,x=0,y=0}:{width:number;region:Region;x?:number;y?:number}){
  return <div className="board" style={{width,left:-x*width/1800,top:-y*width/1800}}>
    <Instrument region={region}/>
  </div>
}
function Compact({w,h}:{w:number;h:number}){
  const s=useStudio()
  const [which,setWhich]=useState(1)
  const [offset,slide]=useState(4)
  const top=useRef<HTMLDivElement>(null)
  const width=w-16
  const available=h-85
  const upper=Math.min(570,width*topEnd/448,available*.655)
  const upperWidth=upper*1800/topEnd
  const lower=Math.min(available-upper,230)
  const count=clamp(Math.round(Math.max((width-105)/34,
    (width*bedHeight/lower-wheelEnd)/whiteWidth)),6,natural.length)
  const lowerWidth=width*1800/(wheelEnd+whiteWidth*count)
  const visibleHeight=lowerWidth*bedHeight/1800
  const first=clamp(offset,0,natural.length-count)
  function select(i:number,smooth=true){
    if(!top.current)return
    inst.hint(null)
    const x=sections[i][1]*upperWidth/1800-width/2
    top.current.scrollTo({left:Math.max(0,x),behavior:smooth&&!window.matchMedia('(prefers-reduced-motion:reduce)').matches?'smooth':'instant'})
    setWhich(i)
  }
  useLayoutEffect(()=>{select(which,false)},[w,h])
  function moved(){
    const el=top.current!
    const center=(el.scrollLeft+width/2)*1800/upperWidth
    const near=sections.map(x=>Math.abs(x[1]-center))
    const idx=el.scrollLeft<10?0:el.scrollLeft+width>=upperWidth-10?4:near.indexOf(Math.min(...near))
    setWhich(idx)
    inst.hint(null)
  }
  const step=count>=7?7:count-1
  const back=()=>slide(Math.max(0,first-step))
  const next=()=>slide(Math.min(natural.length-count,first+step))
  return <div className="compact" style={{width}}>
    <nav className="sections-tab" aria-label="面板分区">
      {sections.map(([name],i)=><button key={name} aria-pressed={which===i} onClick={()=>select(i)}>{name}</button>)}
    </nav>
    <div className="upper-slice" ref={top} onScroll={moved} style={{height:upper}}>
      <Board width={upperWidth} region="panel"/>
    </div>
    <div className="key-move">
      <button className="tool" aria-label="向左移动键盘" disabled={!first} onClick={back}><CaretLeft weight="bold" size={15}/></button>
      <span>{noteName(natural[first].midi)} – {noteName(natural[first+count-1].midi)}</span>
      <button className="tool" aria-label="向右移动键盘" disabled={first+count===natural.length} onClick={next}><CaretRight weight="bold" size={15}/></button>
      <button className="tool hold" aria-label="延音" aria-pressed={s.hold} onClick={()=>s.toggleHold()}>延音<i/></button>
    </div>
    <div className="bed-slice" style={{height:visibleHeight}}>
      <div className="clip" style={{width:lowerWidth*wheelEnd/1800}}>
        <Board width={lowerWidth} region="wheels" y={bedStart}/>
      </div>
      <div className="clip">
        <Board width={lowerWidth} region="keyboard" x={wheelEnd+first*whiteWidth} y={bedStart}/>
      </div>
    </div>
  </div>
}
export function Stage(){
 const stage=useRef<HTMLDivElement>(null)
 const [size,setSize]=useState({w:0,h:0})
 useLayoutEffect(()=>{
   const el=stage.current!
   const measure=()=>{
     const w=el.clientWidth,h=el.clientHeight
     setSize(last=>last.w===w&&last.h===h?last:{w,h})
   }
   measure()
   const obs=new ResizeObserver(measure)
   obs.observe(el)
   window.addEventListener('resize',measure)
   return ()=>{obs.disconnect();window.removeEventListener('resize',measure)}
 },[])
 const narrow=size.w>0&&size.w<=870&&size.h>=size.w*.83&&size.h>360
 useLayoutEffect(()=>{inst.hint(null);return ()=>inst.releaseHands()},[narrow])
 return <div className={'stage'+(narrow?' split':'')} ref={stage}>
   {narrow?<Compact {...size}/>:<div className="board"><Instrument/></div>}
 </div>
}
