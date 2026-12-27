import {useState,useEffect,useRef,type ButtonHTMLAttributes} from 'react'
import {createRoot} from 'react-dom/client'
import {ArrowCounterClockwise,ArrowClockwise,ArrowsOut,ArrowsIn,CaretLeft,CaretRight,CaretDown,FloppyDisk,DownloadSimple,UploadSimple,X,Trash,Question,Keyboard,GridNine,SpeakerHigh,SpeakerSlash,Play,Stop,Check,Copy,Plugs} from '@phosphor-icons/react'
import {useStudio,studio as s,bounds} from './studio'
import {sounds,voice,codes,notes,params,library} from './presets'
import {Panel,Display,editNumber} from './Panel'
import {second,third} from './Silk'
import {plugin,native,post,bounce,saveFile} from './audio'

const pad=(n:number)=>String(n).padStart(2,'0')
const range=(n:number)=>Array.from({length:n},(_,i)=>i)
const part=()=>s.bank?'B':'A'
type ToolProps=ButtonHTMLAttributes<HTMLButtonElement>&{label:string}
function Tool({label,children,className='',...props}:ToolProps){
  return <button type="button" aria-label={label} title={label} className={'tool '+className} {...props}>{children}</button>
}
function Header(){
  return <header>
    <div className="line brand"><i className="mark">{range(4).map(i=><b key={i}/>)}</i><strong>TR-808</strong><div className="bar"/><span>鼓机合成器</span></div>
    <div className="line picker">
      <Tool label="上一套节奏" onClick={()=>s.choose(s.index-1)}><CaretLeft weight="bold"/></Tool>
      <Tool label="节奏库" className="preset" onClick={()=>s.open('library')}>
        <b>{s.index<0?'–':pad(s.index+1)}</b><span>{s.kit.name}{s.dirty&&<sup> •</sup>}</span><CaretDown weight="bold" size={14}/>
      </Tool>
      <Tool label="下一套节奏" onClick={()=>s.choose(s.index+1)}><CaretRight weight="bold"/></Tool>
    </div>
    <div className="line right">
      <Tool label="保存节奏" onClick={()=>s.open('save')}><FloppyDisk/><span>保存</span></Tool>
      <Tool label="导出" className="export" onClick={()=>s.open('export')}><DownloadSimple weight="bold"/><span>导出</span></Tool>
      <div className="bar"/>
      <Tool label="演奏指南" onClick={()=>s.open('help')}><Question size={21}/></Tool>
      <Tool label={s.full?'退出全屏':plugin?'放大面板':'全屏'} className="fullscreen" onClick={()=>s.fullscreen()}>{s.full?<ArrowsIn/>:<ArrowsOut/>}</Tool>
    </div>
  </header>
}
function Meter() {
  const ref=useRef<HTMLDivElement>(null)
  useEffect(()=>{
    let last=0
    s.meter=peak=>{
      const value=peak>0?Math.max(0,1+Math.log10(peak)/2.2):0
      last=Math.max(value,last-.06)
      ref.current!.style.transform='scaleX('+last+')'
    }
    return ()=>{s.meter=undefined}
  },[])
  return <div className="vu"><div ref={ref}/></div>
}
function Undo() {
  return <>
    <Tool label="撤销" onClick={()=>s.undo()} disabled={!s.history.length}><ArrowCounterClockwise/></Tool>
    <Tool label="重做" onClick={()=>s.undo(true)} disabled={!s.future.length}><ArrowClockwise/></Tool>
  </>
}
function Footer() {
  const muted=!!(s.kit.mute&(1<<s.row))
  return <footer>
    <div className="line">
      <Tool label="步进矩阵" className="grid-tool" onClick={()=>s.open('grid')}><GridNine weight="fill"/><span>步进矩阵</span></Tool>
      <div className="bar"/>
      <Undo/>
      <Tool label="显示电脑键位" aria-pressed={s.showKeys} className="showkeys" onClick={()=>{s.showKeys=!s.showKeys;s.update()}}><Keyboard size={21}/></Tool>
    </div>
    <div className="line center">
      <Tool label={s.playing?'停止节奏':'播放节奏'} className="play" aria-pressed={s.playing} onClick={()=>s.play()}>{s.playing?<Stop weight="fill"/>:<Play weight="fill"/>}</Tool>
      <b className="time">{part()} <em>{s.step<0?'––':pad(s.step+1)}</em> / 16</b>
      <div className="bar"/>
      <Tool className="selected" label={s.row===11?'当前选择重音':muted?'取消声部静音':'声部静音'} onClick={()=>s.mute(s.row)} disabled={s.row===11}>
        <b>{codes[s.sound]}</b>{s.title}{s.row!==11&&(muted?<SpeakerSlash color="#ff7958"/>:<SpeakerHigh/>)}
      </Tool>
    </div>
    <div className="line right">
      {plugin&&<Tool label="同步宿主" aria-pressed={s.sync} onClick={()=>post({type:'sync',sync:!s.sync})}><Plugs/>同步宿主</Tool>}
      <Tool label="MIDI 设置" onClick={()=>s.open('midi')}><i className={'pin'+(s.midiOn&&s.midiCount||plugin?' online':'')}/>MIDI</Tool>
      <div className="bar"/>
      <div className="line output"><span>OUT</span><Meter/></div>
    </div>
  </footer>
}
function Library() {
  const [removing,set]=useState('')
  const file=useRef<HTMLInputElement>(null)
  const item=(k:typeof s.kit,i:number)=>{
    const active=s.index===i
    return <div key={k.name} className={'line item'+(active?' active':'')}>
      <button className="line" onClick={()=>s.choose(i)}><b>{pad(i+1)}</b><strong>{k.name}</strong>{active&&<Check/>}<small>{k.bpm} BPM</small></button>
      {i>=library.length&&<Tool label="删除节奏" onClick={()=>{if(removing===k.name)s.remove(k.name);else set(k.name)}}>{removing===k.name?'确认':<Trash/>}</Tool>}
    </div>
  }
  return <>
    <div className="list">
      {s.custom.length>0&&<><h3>我的节奏</h3>{s.custom.map((k,i)=>item(k,library.length+i))}</>}
      <h3>内置节奏</h3>{library.map(item)}
    </div>
    <div className="line actions">
      <Tool label="导入 JSON" onClick={()=>native?post({type:'open'}):file.current?.click()}><UploadSimple/>导入 JSON</Tool>
      <input ref={file} hidden type="file" accept=".json,application/json" onChange={async e=>{
        const f=e.target.files?.[0]
        if(!f)return
        try{if(f.size<=100000)s.import(await f.text());else s.toast('请选择小于 100 KB 的文件')}catch{s.toast('读取文件失败')}
        if(file.current)file.current.value=''
      }}/>
      <button className="primary" onClick={()=>s.open('save')}>保存当前节奏</button>
    </div>
  </>
}
function Save() {
  const [name,set]=useState(()=>{
    const title=s.kit.name.slice(0,35)
    let n=2
    while(s.presets.some(k=>k.name===title+' · '+n))n++
    return title+' · '+n
  })
  const exists=s.presets.some(k=>k.name===name.trim())
  return <form onSubmit={e=>{e.preventDefault();s.save(name)}}>
    <label>节奏名称<input type="text" autoFocus maxLength={42} value={name} onChange={e=>set(e.target.value)} onFocus={e=>e.target.select()}/></label>
    <p>{exists?'已有同名节奏，换个名字即可保存。':'两段节奏、音色参数和静音设置将保存在本机。'}</p>
    <div className="line actions"><Tool label="取消" onClick={()=>s.open(null)}>取消</Tool><button className="primary" disabled={!name.trim()||exists}>保存副本</button></div>
  </form>
}
function Export(){
  const [bars,set]=useState(s.kit.mode===2?2:1)
  const [busy,working]=useState(false)
  const bpm=Math.min(999,Math.max(20,s.tempo))
  const blank=!(s.kit.mode===2?[0,1]:[s.kit.mode]).some(b=>s.kit.patterns[b].slice(0,11).some((bits,i)=>bits&&!(s.kit.mute&(1<<i))&&s.kit.params[i]))||s.kit.params[21]===0
  return <>
    <h3>WAV 循环 · {['A','B','A/B'][s.kit.mode]} · {bpm} BPM</h3>
    <p>48 kHz · 24 位 · 单声道，长度与小节对齐。</p>
    <div className="line lengths">{(s.kit.mode===2?[2,4,8,16]:[1,2,4,8]).map(i=>
      <button key={i} aria-pressed={bars===i} onClick={()=>set(i)}>{i} 小节</button>)}</div>
    {blank&&<p>当前循环没有可听声部，请先添加鼓点或打开音量。</p>}
    <div className="line actions">
      <Tool label="导出 JSON" onClick={()=>{void saveFile(new Blob([JSON.stringify(s.kit,null,2)],{type:'application/json'}),s.kit.name+'.json');s.open(null)}}><DownloadSimple/>导出 JSON</Tool>
      <button className="primary" disabled={busy||blank} onClick={()=>{
        working(true)
        setTimeout(()=>{
          try{
            const kit={...s.kit,bpm}
            void saveFile(bounce(kit,bars),kit.name+' - '+bpm+' BPM.wav')
            s.open(null)
          }catch{s.toast('导出失败，请尝试较短的循环');working(false)}
        },40)
      }}>{busy?'正在生成…':'导出 WAV'}</button>
    </div>
  </>
}
function NumberInput(){
  const id=s.numberId,[min,max]=bounds(id)
  return <form onSubmit={e=>{e.preventDefault();s.set(id,Number(new FormData(e.currentTarget).get('value')));s.open(null)}}>
    <label>{params[id]} · {min}–{max} {id===23?'BPM':'%'}
      <input type="number" min={min} max={max} step={id>=23?1:.1} name="value" required autoFocus onFocus={e=>e.target.select()} defaultValue={Number(s.value(id).toFixed(1))}/>
    </label>
    <div className="line actions"><Tool label="复位" onClick={()=>{s.set(id);s.open(null)}}>复位</Tool><button className="primary">确认</button></div>
  </form>
}
function Variation(){
  return <div className="line variation-group">{[0,2,1].map(mode=><button key={mode} aria-pressed={s.kit.mode===mode} onClick={()=>s.mode(mode)}>{['A','B','A/B'][mode]}</button>)}</div>
}
function Grid(){
  const [source,ask]=useState<number|null>(null)
  return <>
    <div className="line gridhead">
      <Variation/><Tool label="播放或停止" className="play" onClick={()=>s.play()}>{s.playing?<Stop weight="fill"/>:<Play weight="fill"/>}</Tool>
      <b>{part()} · {s.tempo} BPM</b>
      <div className="line right"><Undo/></div>
    </div>
    <div className="matrix-scroll"><div className="matrix">
      <div className="m-row"><span/>{range(16).map(i=><small key={i} className={s.step===i?'now':''}>{i+1}</small>)}</div>
      {[11,...range(11)].map(row=>{
        const id=voice(s.kit,row)
        return <div key={row} className="m-row">
          <div className="line"><button className="lane" aria-pressed={s.row===row} onClick={()=>s.select(row)}>{codes[id]} <span>{sounds[id]}</span></button>
            {row!==11&&<Tool label={sounds[id]+'静音'} aria-pressed={!!(s.kit.mute&(1<<row))} onClick={()=>s.mute(row)}>{s.kit.mute&(1<<row)?<SpeakerSlash/>:<SpeakerHigh/>}</Tool>}
          </div>
          {range(16).map(i=><button key={i} className={'cell group'+(i>>2)+(i===s.step?' now':'')} aria-label={sounds[id]+' '+(i+1)} aria-pressed={!!(s.kit.patterns[s.bank][row]&(1<<i))}
            onClick={()=>{s.row=row;s.toggle(row,i)}}/>)}
        </div>
      })}
    </div></div>
    <div className="line actions">
      <Tool label="复制段落" onClick={()=>{if(source===null)ask(s.bank);else{s.copyBank(source);ask(null)}}}><Copy/>{source!==null?'确认用 '+(source?'B':'A')+' 覆盖 '+(source?'A':'B'):'复制当前段到另一段'}</Tool>
      <button className="primary" onClick={()=>s.open(null)}>完成</button>
    </div>
  </>
}
function Midi(){
  return <>
    {plugin?<p>使用宿主的 MIDI 轨道触发鼓声。启用「同步宿主」后，鼓机跟随宿主的速度和播放位置。</p>:
      <div className="line actions"><span>{s.midiOn?'已连接 '+s.midiCount+' 个输入端口':'MIDI 输入已关闭'}</span>
        <button className="primary" onClick={()=>s.toggleMidi()}>{s.midiOn?'断开':'连接 MIDI'}</button></div>}
    <h3>音符映射</h3>
    <div className="midi-list">{notes.map((n,i)=><div key={i}><b>{n}</b> {sounds[i]}</div>)}</div>
    <p>CC 7 控制主音量，CC 16–26 控制各声部音量，CC 70–79 控制音色、衰减和调音。</p>
  </>
}
function Help(){
  return <>
    <h3>编写节奏</h3>
    <p>点 START / STOP 或按空格播放。点白色乐器键试听并选择声部，再点下方彩色键写入或取消鼓点。按住横划可连续编辑。</p>
    <p>选 ACCENT 给整步加重音。拨动中间的 5 个开关可切换康加鼓、响棒和沙锤。右键点乐器键可静音该声部。</p>
    <h3>段落与调音</h3>
    <p>A、B 各有 16 步，A/B 交替播放两段。按 B 打开步进矩阵，一次查看和编辑所有声部。连续点 TAP 可测定速度。</p>
    <p>上下拖动旋钮，按住 Shift 微调，双击复位，右键输入数值。节奏库里的 Blank Tape 是空白模板。</p>
    <h3>键盘演奏</h3>
    <p>依次按 A S D F G H J K L 及分号、单引号敲击 11 个声部。Shift 加重，M 静音，T 打拍。⌘ / Ctrl + Z 撤销。</p>
    <p className="fine">独立制作的虚拟模拟乐器 · TR-808 Study</p>
  </>
}
function Dialog(){
  const ref=useRef<HTMLDialogElement>(null)
  const popup=s.popup!
  useEffect(()=>{
    const el=ref.current!
    el.showModal()
    el.querySelector('input:not([type=file])')?.closest('label')?.querySelector('input')?.focus()
    return ()=>el.close()
  },[])
  const title={grid:'步进矩阵',save:'保存节奏',library:'节奏库',export:'导出节奏',clear:'清空鼓点',midi:'MIDI 设置',number:'旋钮数值',help:'演奏指南'}[popup]
  return <dialog ref={ref} aria-label={title} className={popup} onCancel={e=>{e.preventDefault();s.open(null)}} onClick={e=>{if(e.target===ref.current)s.open(null)}}>
    <div className="dialog-body">
      <div className="line dialog-head"><h2>{title}</h2><Tool className="right" label="关闭" onClick={()=>s.open(null)}><X/></Tool></div>
      {popup==='library'?<Library/>:popup==='save'?<Save/>:popup==='number'?<NumberInput/>:popup==='help'?<Help/>:popup==='midi'?<Midi/>:popup==='grid'?<Grid/>:popup==='export'?<Export/>:
        <><p>选择要清空的范围。清空后可撤销。</p><div className="line actions"><button className="secondary" onClick={()=>s.clear(false)}>仅{ s.title }</button><button className="primary" onClick={()=>s.clear(true)}>清空整个 {part()} 段</button></div></>}
      {s.info&&<span className="notice">{s.info}</span>}
    </div>
  </dialog>
}

function Compact(){
  const ids=[s.row===11?22:s.row,second[s.row],third[s.row],24,21].filter(i=>i>=0)
  return <section className="compact">
    <div className="line mini-brand"><div className="mark">{range(4).map(i=><b key={i}/>)}</div>TR-808 <small>Rhythm Composer</small></div>
    <div className="line compact-head">
      <button className="mini-play" onClick={()=>s.play()}>{s.playing?<Stop weight="fill"/>:<Play weight="fill"/>} {s.playing?'停止':'播放'}</button>
      <button className="mini-speed" onClick={()=>editNumber(23)}><Display/></button>
      <button className="mini-tap" onClick={()=>s.tap()}>TAP</button><Variation/>
    </div>
    <div className="pads">{[11,...range(11)].map(i=><button key={i} aria-pressed={i===s.row} onPointerDown={e=>{if(e.button===0)s.select(i)}} onClick={e=>{if(!e.detail)s.select(i)}}>
      {codes[voice(s.kit,i)]}<span>{sounds[voice(s.kit,i)]}</span>
    </button>)}</div>
    <div className="line caption">{s.title} · {part()} 段
      {s.row>=2&&s.row<=6&&<button onClick={()=>s.variant(s.row)}>切换音色</button>}
      {s.row!==11&&<button onClick={()=>s.mute(s.row)}>{s.kit.mute&(1<<s.row)?'恢复':'静音'}</button>}
      <button className="right" onClick={()=>s.open('clear')}>清空</button>
    </div>
    <div className="mini-steps">{range(16).map(i=>
      <button key={i} className={'group'+(i>>2)+(s.step===i?' now':'')} aria-pressed={!!(s.kit.patterns[s.bank][s.row]&(1<<i))} onClick={()=>s.toggle(s.row,i)}>{i+1}</button>
    )}</div>
    <div className="sliders">
      {ids.map(i=><label key={i}>{params[i]}<input type="range" min={bounds(i)[0]} max={bounds(i)[1]} value={s.value(i)} onPointerDown={()=>s.checkpoint()} onChange={e=>s.set(i,+e.target.value,false)}/><output>{Math.round(s.value(i))}%</output></label>)}
    </div>
  </section>
}
function App() {
  useStudio()
  useEffect(()=>{s.install()},[])
  return <main className={s.full?'expanded':''}>
    <Header/>
    <div className="stage">
      <Panel/>
      <Compact/>
      {!s.popup&&s.info&&<span className="notice" role="status">{s.info}</span>}
    </div>
    <Footer/>
    {s.popup&&<Dialog key={s.popup}/>}
  </main>
}
createRoot(document.getElementById('root')!).render(<App/>)
