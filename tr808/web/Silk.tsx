import {memo} from 'react'

const milk='#f3eddd', flame='#ff7036', ink='#252626', gold='#ffc94a'
const range=(n:number)=>Array.from({length:n},(_,i)=>i)
const stroke=(x:number,y:number,x1:number,y1:number,width=2,color=milk)=>
  <path d={`M${x} ${y} L${x1} ${y1}`} stroke={color} strokeWidth={width}/>
export const xDrum=(row:number)=>462.5+109*((row+1)%12)
export const xKey=(i:number)=>391+85*i
export const rows=[11,...range(11)]
export const second=[11,13,15,16,17,-1,-1,-1,18,20,-1,-1]
export const third=[12,14,-1,-1,-1,-1,-1,-1,19,-1,-1,-1]
export const legend=['TONE','TONE','TUNING','TUNING','TUNING','','','','TONE','DECAY']
export const altNames=['LO CONGA','MID CONGA','HI CONGA','CLAVES','MARACAS']
export const position=(x:number,y:number,w:number,h=w)=>({left:(x-w/2)/18+'%',top:(y-h/2)/9.3+'%',width:w/18+'%',height:h/9.3+'%'})

function Scale({x,y,r,large=false}:{x:number,y:number,r:number,large?:boolean}) {
  return <g transform={`translate(${x} ${y})`}>
    {range(21).map(i=>{
      const deg=(i-10)*14
      const a=deg*Math.PI/180
      const major=i%2===0
      const l=major?r+11:r+6
      return <g key={i}>
        <path d={`M0 ${-r} V${-l}`} transform={`rotate(${deg})`} stroke={milk} strokeWidth={major?2.25:1.5} opacity={major?1:.72}/>
        {(i===0||i===20||large&&i%4===0)&&<text x={Math.sin(a)*(r+19)} y={-Math.cos(a)*(r+18)+5} fontSize="14">{i/2}</text>}
      </g>
    })}
  </g>
}

export function Logo() {
  return <g fill={milk}>
    <path d="M0 0H62Q78 0 78 14T62 28H24Q24 33 30 33H78V40H30Q15 40 15 21H62Q70 21 70 14T62 7H8V40H0Z"/>
    <path d="M11 10H62Q68 10 67 14T62 18H14Q12 32 23 40H11Z"/>
    <text textAnchor="start" x="83" y="39.5" style={{fontFamily:'Outfit',fontSize:57,letterSpacing:-2.2}} textLength="211" lengthAdjust="spacingAndGlyphs">Roland</text>
  </g>
}

function Channel({row}:{row:number}) {
  return <g transform={`translate(${xDrum(row)} 0)`}>
    {stroke(-54.5,104,-54.5,532,1.7)}
    <text y="133">{row===11?'ACCENT':'LEVEL'}</text>
    <Scale x={0} y={187} r={33.5}/>
    {second[row]>=0&&<>
      <text y="249">{legend[row]}</text>
      <Scale x={0} y={303} r={33}/>
    </>}
    {third[row]>=0&&<>
      <text y="365">{row===1?'SNAPPY':'DECAY'}</text>
      <Scale x={0} y={419} r={33}/>
    </>}
    {row>=2&&row<=6&&<>
      <rect x="-49" y="357" width="98" height="26" rx="2" fill={milk}/>
      <text fill={ink} y="375.5" fontSize="15.2">{altNames[row-2]}</text>
      <path d="M-5 391L0 386L5 391ZM-5 448L0 453L5 448Z"/>
    </>}
    {row===11&&<g fill={gold} transform="translate(0 394)">
      {range(3).map(i=><path key={i} d={`M-21 ${i*16}L0 ${i*16-9}L21 ${i*16}V${i*16+5}L0 ${i*16-4}L-21 ${i*16+5}Z`}/>)}
    </g>}
  </g>
}

export const Silk=memo(function Silk(){
  return <svg className="silk" viewBox="0 0 1800 930" fill={milk} fontFamily="Instrument" fontWeight={700} fontSize="18" textAnchor="middle" aria-hidden="true">
   <text x="146" y="33" fontSize="15" letterSpacing="1.4">POWER</text>
   <g transform="translate(285 40)"><Logo/></g>
   <g fill={flame} textAnchor="end">
    <text x="1396" y="80" fontSize="56" letterSpacing="-1.7" textLength="515" lengthAdjust="spacingAndGlyphs">Rhythm Composer</text>
    <text x="1716" y="80" fontSize="68" letterSpacing="-1.3" textLength="287" lengthAdjust="spacingAndGlyphs">TR-808</text>
   </g>
   {stroke(84,103,1716,103,6,flame)}
   {stroke(84,541,1716,541,6,flame)}
   {stroke(1716,104,1716,532,1.7)}
   {rows.map(row=><Channel key={row} row={row}/>)}
   <text x="127" y="153" fontSize="19">TEMPO</text><text x="347" y="153" fontSize="18">BPM</text>
   <g transform="translate(241 257)">
     {range(43).map(i=>{
       const a=(i-21)*6.5,t=a*Math.PI/180,n=i%4===0||i===42
       if(Math.abs(a)<44)return null
       return <g key={i}>
        <path transform={`rotate(${a})`} d={`M0 -80V-${n?94:88}`} stroke={milk} strokeWidth={n?3:1.7}/>
        {n&&i!==40&&<text x={Math.sin(t)*110} y={-Math.cos(t)*107+5} fontSize="16">{i*5+40}</text>}
       </g>
     })}
   </g>

   <text x="161" y="384" fontSize="18">SWING</text>
   <text x="321" y="384" fontSize="18">MASTER VOL</text>
   <Scale x={161} y={455} r={46} large/><Scale x={321} y={455} r={46} large/>
   {stroke(240,395,240,519,1.6)}
   <text x="201" y="576" fontSize="17.5" letterSpacing=".9">BASIC VARIATION</text>
   {stroke(84,653,316,653,2)}{stroke(84,827,316,827,2)}
   <text x="200" y="687" fontSize="18" letterSpacing="1.7">RHYTHM</text>
   <g transform="translate(347 561)">
     {range(4).map(i=><g key={i} transform={`translate(${i*340} 0)`}>
       <rect x="2" y="0" width="334" height="41" rx="3"/>
       {range(4).map(j=><g key={j} fill={ink} transform={`translate(${44+j*85} 0)`}>
         <ellipse cx="-3" cy="29" rx="7.7" ry="4.8" transform="rotate(-20 -3 29)"/>
         <path d="M2 29V7H4.5V28Z"/>
       </g>)}
       <path fill={ink} d="M46 6H303.5V10H46ZM46 13H303.5V17H46Z"/>
       <rect x="2" y="45" width="334" height="35" rx="2" fill="none" stroke={milk} strokeWidth="2"/>
       {range(4).map(j=><text key={j} x={44+j*85} y={69} fontSize="19">{[i+1,'e','&','a'][j]}</text>)}
     </g>)}
   </g>
   {range(16).map(i=><text key={i} x={xKey(i)} y={683} fontSize="27">{i+1}</text>)}
   {range(4).map(i=><g key={i} transform={`translate(${347+340*i} 844)`}>
    <path fill="none" d="M3 -8V4H109M230 4H336V-8" stroke={milk} strokeWidth="2.5"/>
    <text x="169.5" y="10.5" fontSize="17" letterSpacing="2.5">BEAT {i+1}</text>
   </g>)}
   {stroke(84,892,855,892,4,flame)}
   {stroke(945,892,1716,892,4,flame)}
  </svg>
})
