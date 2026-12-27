import {useRef,useState,useEffect,type PointerEvent} from 'react'
import {plugin,post} from './audio'
import {studio as s,bounds} from './studio'
import {labels,voice,params,keys,sounds,clamp} from './presets'
import {Silk,position as pos,xDrum,xKey,rows,second,third} from './Silk'
import deck from '../assets/deck.webp'

const digits=[63,6,91,79,102,109,125,7,127,111]
const coords=[[0,-16,0],[9,-8,90],[9,8,90],[0,16,0],[-9,8,90],[-9,-8,90],[0,0,0]]
export function Display(){
  return <svg viewBox="-53 -23 106 46" className="led-display" aria-hidden="true">
    {String(s.tempo).slice(-3).padStart(3).split('').map((c,i)=><g key={i} transform={`translate(${31*i-31} 0) skewX(-4)`}>
      {coords.map(([x,y,r],j)=><path key={j} className={s.power&&c!==' '&&(digits[+c]&(1<<j))?'glow':''}
        d="M-8 0L-6 -2H6L8 0L6 2H-6Z" transform={`translate(${x} ${y}) rotate(${r})`}/>)}
    </g>)}
  </svg>
}
export const displayValue=(id:number)=>id===23?s.tempo+' BPM':s.value(id).toFixed(id===24?0:1)+'%'
export function editNumber(id:number){s.numberId=id;s.open('number')}

function Knob({id,x,y,d}:{id:number,x:number,y:number,d:number}) {
  const [min,max]=bounds(id),span=max-min,large=d>=80
  const drag=useRef<{y:number,value:number,moved:boolean}|null>(null)
  const [active,show]=useState(false)
  const val=s.value(id),angle=(clamp((val-min)/span)-.5)*(id===23?273:280)
  const disabled=s.sync&&id===23
  function down(e:PointerEvent<HTMLButtonElement>) {
    if(e.button!==0||disabled||drag.current)return
    e.currentTarget.setPointerCapture(e.pointerId)
    drag.current={y:e.clientY,value:val,moved:false};show(true)
    if(plugin&&id<23)post({type:'gesture',id,begin:true})
  }
  function move(e:PointerEvent<HTMLButtonElement>) {
    const p=drag.current
    if(!p||!e.currentTarget.hasPointerCapture(e.pointerId))return
    const dy=p.y-e.clientY
    if(!dy)return
    if(!p.moved){s.checkpoint();p.moved=true}
    p.value=clamp(p.value+dy*span/(e.shiftKey?1200:id===23?240:154),min,max)
    p.y=e.clientY
    s.set(id,p.value,false)
  }
  function release(){
    if(drag.current&&plugin&&id<23)post({type:'gesture',id,begin:false})
    drag.current=null;show(false)
  }
  const el=useRef<HTMLButtonElement>(null)
  useEffect(()=>{
    const knob=el.current!
    let timer=0
    const wheel=(e:WheelEvent)=>{
      if(e.ctrlKey||!e.deltaY||s.sync&&id===23)return
      e.preventDefault()
      s.set(id,s.value(id)-Math.sign(e.deltaY)*(e.shiftKey&&id<23?.1:1),!timer)
      show(true);clearTimeout(timer);timer=window.setTimeout(()=>{timer=0;show(false)},750)
    }
    knob.addEventListener('wheel',wheel,{passive:false})
    return ()=>{knob.removeEventListener('wheel',wheel);clearTimeout(timer)}
  },[id])
  return <button ref={el} role="slider" aria-label={params[id]} data-param={id} aria-valuemin={min} aria-valuemax={max} aria-valuenow={Number(val.toFixed(1))} aria-valuetext={displayValue(id)}
    title={params[id]+' · '+displayValue(id)} disabled={disabled}
    className={'knob'+(large?' large':'')+(active?' adjusting':'')} style={pos(x,y,d+12)}
    onPointerDown={down} onPointerMove={move} onLostPointerCapture={release}
    onDoubleClick={()=>s.set(id)} onContextMenu={e=>{e.preventDefault();editNumber(id)}}
    onKeyDown={e=>{
      let v=val
      if(['ArrowUp','ArrowRight'].includes(e.key))v+=e.shiftKey?5:1
      else if(['ArrowDown','ArrowLeft'].includes(e.key))v-=e.shiftKey?5:1
      else if(e.key==='Home')v=min
      else if(e.key==='End')v=max
      else if(e.key==='Enter'){editNumber(id);return}
      else return
      e.preventDefault();s.set(id,v)
    }}>
    <div className="dial" style={{width:d*100/(d+12)+'%',transform:`rotate(${angle}deg)`}}><i/></div>
    {active&&<output>{displayValue(id)}</output>}
  </button>
}

function Channel({row}:{row:number}) {
  const x=xDrum(row),v=voice(s.kit,row), muted=!!(s.kit.mute&(1<<row))
  const label=labels[v]
  return <>
    <Knob x={x} y={187} d={59} id={row===11?22:row}/>
    {second[row]>=0&&<Knob x={x} y={303} d={57} id={second[row]}/>}
    {third[row]>=0&&<Knob x={x} y={419} d={57} id={third[row]}/>}
    {row>=2&&row<=6&&<button role="switch" title={sounds[row]+' / '+sounds[row+9]} aria-label={'切换'+sounds[row]+'和'+sounds[row+9]} aria-checked={v!==row} onClick={()=>s.variant(row)} style={pos(x,413,86,110)} className="switch"><i/></button>}
    <button className={'rect drum'+(muted?' muted':'')} style={pos(x,508,101,40)} data-drum={row}
      title={sounds[v]+(row!==11?' · '+keys[row]+' · 右键静音':' · 调整整步力度')} aria-label={sounds[v]}
      aria-pressed={row===s.row}
      onContextMenu={e=>{e.preventDefault();s.mute(row)}}
      onPointerDown={e=>{if(e.button===0){if(e.altKey)s.mute(row);else s.select(row,true,e.shiftKey?2:1)}}}
      onClick={e=>{if(e.detail===0)s.select(row)}}>
        {muted?<span>MUTE</span>:label}
        {s.showKeys&&row!==11&&<kbd>{keys[row]}</kbd>}
    </button>
  </>
}

function Steps() {
  const paint=useRef<{row:number,bank:number,id:number,on:boolean}|null>(null)
  function start(e:PointerEvent<HTMLButtonElement>,step:number) {
    if(e.button!==0)return
    e.currentTarget.setPointerCapture(e.pointerId)
    const {row,bank}=s
    s.toggle(row,step)
    paint.current={row,bank,id:e.pointerId,on:!!(s.kit.patterns[bank][row]&(1<<step))}
  }
  function move(e:PointerEvent<HTMLButtonElement>){
    const p=paint.current
    if(!p||p.id!==e.pointerId)return
    const step=document.elementFromPoint(e.clientX,e.clientY)?.closest<HTMLElement>('[data-step]')?.dataset.step
    if(step!==undefined&&!!(s.kit.patterns[p.bank][p.row]&(1<<+step))!==p.on)s.toggle(p.row,+step,false,p.bank)
  }
  return <>{Array.from({length:16},(_,i)=>{
    const on=!!(s.kit.patterns[s.bank][s.row]&(1<<i))
    return <button key={i} style={pos(xKey(i),760,69,118)} data-step={i} aria-label={s.title+' 第 '+(i+1)+' 步'} aria-pressed={on}
      className={'step'+(s.step===i?' current':'')} onPointerDown={e=>start(e,i)} onPointerMove={move} onLostPointerCapture={()=>paint.current=null}
      onClick={e=>{if(e.detail===0)s.toggle(s.row,i)}}>
        <i className={'lamp'+(s.power&&on?' on':'')}/>
    </button>
  })}</>
}

export function Panel() {
  return <div className={'panel'+(s.power?'':' off')}>
    <img className="deck" alt="" src={deck} draggable={false}/>
    <Silk/>
    <button aria-label="电源" aria-pressed={s.power} className="power" style={pos(145,61,78,36)} onClick={()=>s.togglePower()}/>
    <i className={'lamp pilot'+(s.power?' on':'')} style={pos(206,61,15)}/>
    <button className="tempo" aria-label="输入速度" style={pos(241,147,106,46)} onClick={()=>editNumber(23)} disabled={s.sync}><Display/></button>
    <Knob x={241} y={257} d={145} id={23}/>
    <Knob x={161} y={455} d={82} id={24}/>
    <Knob x={321} y={455} d={82} id={21}/>
    {rows.map(i=><Channel key={i} row={i}/>)}
    {[0,2,1].map((m,i)=><button className="rect variation" style={pos(132+i*69,610,59,38)} key={m} aria-label={['循环 A 段','循环 B 段','交替循环 A B 段'][m]}
      aria-pressed={s.kit.mode===m} onClick={()=>s.mode(m)}>{['A','B','A/B'][m]}</button>)}
    <button className="rect transport" data-play style={pos(200,760,174,106)} aria-label={s.playing?'停止':'播放'} aria-pressed={s.playing} title="播放 / 停止 · 空格" onClick={()=>s.play()}>START / STOP</button>
    <button className="rect tap" style={pos(132,859,82,36)} onClick={()=>s.tap()} title="连续点按设置速度 · T" disabled={s.sync}>TAP</button>
    <button className="rect clear" style={pos(270,859,82,36)} onClick={()=>s.open('clear')} aria-label="清空">CLEAR</button>
    <Steps/>
  </div>
}
