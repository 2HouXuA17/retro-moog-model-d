import React from 'react'
import {panel,rangeNames} from './params'

// Spatially stable printing, independent from the moving hardware and meter repaint.
export function Wordmark({line=false}:{line?:boolean}){
  return <svg viewBox="0 0 178 57" fill="none" aria-label="moog" role="img">
    <g stroke="currentColor" strokeWidth={line?5.5:8} strokeLinejoin="round">
      <path d="M5 41V5L6 13C9 3 29-1 34.5 15C42-2 64 2 64 18V41M34.5 15V41"/>
      <circle cx="83" cy="23" r="16.5"/><circle cx="119.5" cy="23" r="16.5"/>
      <circle cx="156" cy="23" r="16.5"/>
      <path d="M172.5 5V38Q172.5 52 157 52H131"/>
    </g>
    <g fill="currentColor"><path d="M74 24V15L92 9V18ZM74 36V27L92 21V30Z"/><path d="M81.8 4h2.4v36h-2.4z"/></g>
  </svg>
}
const tau=Math.PI/180
export const polar=(a:number,r:number)=>[Math.sin(tau*a)*r,-Math.cos(tau*a)*r]
export const rot=(k:string,f:number)=>{
  const stop=k.startsWith('freq')?118:k==='tune'?120:150
  // Make space for the units printed to the lower right of the attack dial.
  if(k.endsWith('Attack')&&f>.78)return 84+(f-.78)*36/.22
  return (2*f-1)*stop
}
const waveGlyphs=['M-8 5L-4-5L0 5L4-5L8 5','M-8 5L-2-5L-2 1L0 5L6-5L6 1L8 5','M-8 5L-1-5V5L6-5V5','M-8 5V-5H-1V5H6V-5','M-8 5V-5H-3V5H7V-5','M-8 5V-5H-5V5H7V-5','M-8-5L-1 5V-5L6 5V-5']
const dialTicks=Array.from({length:11},(_,i)=>i)
function Scale({name,center:[x,y,r]}:{name:string;center:number[]}){
  const tune=name==='tune', cutoff=name==='cutoff',freq=name.startsWith('freq')
  const time=name.includes('Attack')||name.includes('Decay')
  const lfo=name==='lfoRate'
  const labels=(freq?Array.from({length:15},(_,i)=>i):dialTicks)
  const rs=r*(lfo?1.15:1.16)
  return <g transform={`translate(${x} ${y})`}>
    {labels.map(n=>{
      const mark=tune?({1:0,3:2.5,7:7.5,9:10} as Record<number,number>)[n]??n:
        time&&n===7?(name.includes('Decay')?7.5:7.85):
        time&&n===9?(name.includes('Decay')?8.5:10):n
      if(tune&&n%2===0||time&&[8,10].includes(n))return null
      const a=rot(name,mark/(labels.length-1))
      const [x1,y1]=polar(a,rs)
      const [x2,y2]=polar(a,rs+(freq?4.4:n===5?8:6.3))
      const [dx,dy]=polar(a,rs+(lfo?10.4:freq?10.5:time?12:12.5))
      const even=n%2===0
      const label=time?({1:'10',2:'200',4:'600',6:'1',7:'5',9:'10'} as Record<number,string>)[n]:
        tune?({1:'−2',3:'−1',5:'0',7:'1',9:'2'} as Record<number,string>)[n]:
        cutoff?(even?'':String(n-5).replace('-','−')):
        freq?(even?String(n-7).replace('-','−'):''):(even?n:'')
      return <g key={n}>
        <line x1={x1} y1={y1} x2={x2} y2={y2} stroke="currentColor" strokeWidth={freq?1.55:1.9}/>
        <text x={dx} y={dy+3.65} fontSize={time?10.7:freq?11.4:11.7}>{label}</text>
      </g>
    })}
    {time&&<g fontSize="9.35" letterSpacing=".27"><text x="-36" y="42">M–SEC.</text><text x="35" y="42">SEC.</text></g>}
  </g>
}
function Choices({name,center:[x,y]}:{name:string;center:number[]}){
  return <g transform={`translate(${x} ${y})`}>{rangeNames.map((label,i)=>{
    const a=-90+i*36
    const [dx,dy]=polar(a,name.startsWith('range')?47:45.8)
    const [u,v]=polar(a,35)
    const [u2,v2]=polar(a,39.3)
    const glyph=name==='wave3'&&i===1?6:i
    return <g key={i}>
      {name.startsWith('range')?<><line x1={u} y1={v} x2={u2} y2={v2} stroke="currentColor" strokeWidth="1.9"/><text x={dx} y={dy+2} fontSize="11.4">{label}</text></>:
      <path d={waveGlyphs[glyph]} transform={`translate(${dx} ${dy-3})`} stroke="currentColor" strokeWidth="2" strokeLinejoin="miter" fill="none"/>}
    </g>
  })}</g>
}

export const Print=React.memo(function Print({wheelsOnly=false}:{wheelsOnly?:boolean}){
 return <svg viewBox="0 0 1800 898" className="face-print" aria-hidden="true">
  <g display={wheelsOnly?"none":undefined} stroke="currentColor" strokeWidth="1.65" fill="none" opacity=".89">
    <path d="M60 48H1740V455H60ZM290 48V149M290 211V455M664 48V455M1097 48V95M1097 159V166M1097 268V455M1471 48V455M1677 48V455M1097 298H1187M1421 298H1471"/>
    <path d="M773 136H794 M773 246H794 M773 356H794 M866 191H884 M866 301H884"/>
  </g>
  <g className="engraving">
    {Object.entries(panel.knobs).filter(([k])=>!wheelsOnly||k==='lfoRate').map(([k,p])=><Scale key={k} name={k} center={p}/>)}
    {!wheelsOnly&&Object.entries(panel.selectors).map(([k,p])=><Choices key={k} name={k} center={p}/>)}
    <g display={wheelsOnly?"none":undefined} fontSize="12.2" letterSpacing=".65">
      <text x="169" y="130">TUNE</text>
      <text x="114" y="240">GLIDE</text><text x="225" y="240">MODULATION MIX</text>
      <text x="290" y="155.5">OSCILLATOR</text><text x="290" y="170">MODULATION</text>
      <text x="384" y="73">RANGE</text><text x="606" y="73">WAVEFORM</text>
      <text x="495" y="73">OSCILLATOR–1</text><text x="495" y="87" fontSize="10.6">FREQUENCY</text>
      <text x="495" y="179">OSCILLATOR–2</text><text x="495" y="291">OSCILLATOR–3</text>
      <text x="717" y="73">VOLUME</text>
      <text x="940" y="116">EXTERNAL</text><text x="940" y="130.5">INPUT VOLUME</text>
      <text x="940" y="248">NOISE VOLUME</text><text x="1022" y="158" fontSize="11">OVERLOAD</text>
      <text x="1193" y="73" fontSize="11.3" letterSpacing=".35">CUTOFF FREQUENCY</text>
      <text x="1304" y="61" fontSize="12.3" letterSpacing="1.9">FILTER</text><text x="1304" y="75.5">EMPHASIS</text>
      <text x="1415" y="61.5" fontSize="11.2">AMOUNT</text><text x="1415" y="75.5" fontSize="11.7">OF CONTOUR</text>
      {[193,319].map(y=><g key={y} fontSize="11.7">
        <text x="1193" y={y}>ATTACK TIME</text><text x="1304" y={y}>DECAY TIME</text><text x="1415" y={y}>SUSTAIN LEVEL</text>
      </g>)}
      <text x="1304" y="302" fontSize="13" letterSpacing="1.65">LOUDNESS CONTOUR</text>
      <text x="1527" y="73">VOLUME</text>
      <text x="1623" y="73" fontSize="11.3">MAIN OUTPUT</text>
      <text x="1527" y="221" fontSize="13">A–440</text>
      <text x="1527" y="295">VOLUME</text><text x="1623" y="295">PHONES</text>
      <text x="1710" y="304">POWER</text>
    </g>
    <g display={wheelsOnly?"none":undefined} fontSize="10.35" letterSpacing=".47">
      <text x="314" y="303" fontSize="9.8">OSC. 3</text><text x="314" y="315" fontSize="9.35">CTRL</text>
      
      <text x="84" y="407">OSC. 3</text><text x="146" y="407">FILTER EG</text>
      <text x="198" y="407">NOISE</text><text x="252" y="407">LFO</text>
      <text x="1022" y="258" fontSize="11">WHITE</text><text x="1022" y="348" fontSize="11">PINK</text>
      <text x="1097" y="99.5">FILTER</text><text x="1097" y="114">MODULATION</text>
      <text x="1097" y="215">KEYBOARD</text><text x="1097" y="227">CONTROL</text>
      <text x="1052" y="195" fontSize="12">1</text><text x="1052" y="250" fontSize="12">2</text>
      {[[312,219],[852,164],[852,219],[852,274],[852,329],[852,384],[1119,161],[1119,177],[1119,274],[1645,164],[1549,274],[1710,317]].map(([x,y],i)=><text x={x} y={y} key={i} fontSize="10.25">ON</text>)}
    </g>
    <g fontSize="12.2" letterSpacing="1">
      <text x="86" y="574" fontSize="11.5">LFO RATE</text>
      <text x="177" y="572">GLIDE</text><text x="177" y="627">DECAY</text>
      <text x="202" y="613" fontSize="9.5">ON</text><text x="202" y="670" fontSize="9.5">ON</text>
      <text x="94" y="842" fontSize="13.6">PITCH</text><text x="179" y="842" fontSize="13.6">MOD.</text>
    </g>
  </g>
  <g display={wheelsOnly?"none":undefined} className="sections" fontSize="25.5" letterSpacing="1.45">
    <text x="175" y="441">CONTROLLERS</text><text x="477" y="441" letterSpacing="2.45">OSCILLATOR BANK</text>
    <text x="881" y="441" letterSpacing="2.5">MIXER</text><text x="1284" y="441" letterSpacing="2.2">MODIFIERS</text>
    <text x="1574" y="441">OUTPUT</text>
  </g>
  <g display={wheelsOnly?"none":undefined} transform="translate(1521,490)" color="#e4ddd0">
    <svg x="0" y="0" width="113" height="37" viewBox="0 0 178 57"><Wordmark line/></svg>
    <path d="M123 0V34" stroke="currentColor" opacity=".6"/>
    <g fill="currentColor" textAnchor="start" fontFamily="Outfit">
      <text x="131" y="13.5" fontWeight="700" fontSize="13.8" letterSpacing="-.38">minimoog</text>
      <text x="132" y="29" fontSize="11.8" letterSpacing="2">MODEL D</text>
    </g>
  </g>
 </svg>
})
