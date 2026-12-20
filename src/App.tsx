import React,{useState,useEffect,useRef} from 'react'
import {CaretLeft,CaretRight,CaretDown,ArrowCounterClockwise,ArrowsIn,ArrowsOut,Star,FloppyDisk,Record,Play,Stop,SlidersHorizontal,Keyboard,Minus,Plus,Question,SpeakerHigh,SpeakerSlash,Headphones,X,Check,MagnifyingGlass,Trash,UploadSimple,DownloadSimple,WarningCircle,Plugs,Waveform,ArrowLeft,ArrowRight,Faders,Lightning} from '@phosphor-icons/react'
import {createRoot} from 'react-dom/client'
import {Wordmark} from './Engraving'
import {Stage} from './Stage'
import {inst,useStudio,keyboard} from './studio'
import {post} from './audio'
import {ids,info,defaults,clamp,format,rangeNames,waveNames,plugin,native,semitones,noteName,store,byId,type Meter,type Param} from './params'

const clock=(sec:number)=>String(Math.floor(sec/60)).padStart(2,'0')+':'+String(sec%60).padStart(2,'0')
type ButtonProps=React.ButtonHTMLAttributes<HTMLButtonElement>&{label:string;children:React.ReactNode}
function Tool({label,className='',children,...args}:ButtonProps){
  return <button type="button" className={'tool '+className} title={label} aria-label={label} {...args}>{children}</button>
}
function Header(){
  const s=useStudio()
  const fav=s.stars.includes(s.program.id)
  return <header className="topbar">
    <div className="brand flex items-center"><div className="logo"><Wordmark/></div><i className="divider"/>
      <div className="brandtext">MINIMOOG <b>MODEL D</b></div>
    </div>
    <div className="patch-slot flex items-center">
      <Tool label="上一个音色  −" className="step" onClick={()=>s.choose(s.index-1)}><CaretLeft weight="bold" size={15}/></Tool>
      <div className="selection flex items-center">
        <button className="choose" aria-label={'音色库 · '+s.program.name} aria-expanded={s.popup==='library'} onClick={()=>s.open(s.popup==='library'?null:'library')}>
          <span className="number">{String(s.index+1).padStart(2,'0')}</span>
          <span className="name">{s.program.name}{s.dirty&&<sup>•</sup>}</span>
          <CaretDown size={13} weight="bold"/>
        </button>
        <Tool label={fav?'取消收藏':'收藏音色'} aria-pressed={fav} className="favorite" onClick={()=>s.star(s.program.id)}><Star size={17} weight={fav?'fill':'regular'}/></Tool>
      </div>
      <Tool label="下一个音色  +" className="step" onClick={()=>s.choose(s.index+1)}><CaretRight size={15} weight="bold"/></Tool>
      <Tool label="保存音色" className="save" onClick={()=>s.open('save')}><FloppyDisk size={19}/></Tool>
    </div>
    <nav className="tools flex items-center justify-end">
      <Tool label={s.demo?'停止试听':'试听音色'} className={'preview unlock'+(s.demo?' selected':'')} aria-pressed={s.demo} onClick={()=>s.toggleDemo()}>
        {s.demo?<Stop weight="fill" size={14}/>:<Play weight="fill" size={14}/>}<span>{s.demo?'停止':'试听'}</span>
      </Tool>
      {!plugin&&<Tool label={s.recordStart?'结束录音':'录制 WAV'} className={'record unlock'+(s.recordStart?' recording':'')} onClick={()=>s.record()} disabled={s.recordBusy}>
        {s.recordStart?<><Stop weight="fill" size={15}/><b>{clock(s.recordTime)}</b></>:<><i/><span>录音</span></>}
      </Tool>}
      <i className="divider"/>
      <Tool label="演奏设置" onClick={()=>s.open('settings')}><SlidersHorizontal size={20}/></Tool>
      <Tool label={plugin?'缩放面板':s.full?'退出全屏':'全屏'} className="fullscreen" onClick={()=>s.fullscreen()}>{s.full||s.zoom?<ArrowsIn size={19}/>:<ArrowsOut size={19}/>}</Tool>
    </nav>
  </header>
}
function Scope(){
  const ref=useRef<HTMLCanvasElement>(null)
  useEffect(()=>{
    const c=ref.current!,ctx=c.getContext('2d')!
    const meter=document.getElementById('vu-fill')!
    function draw(m:Meter){
      let gain=m.peak>1e-4?clamp((20*Math.log10(m.peak)+52)/52,0,1):0
      meter.style.transform='scaleX('+gain+')'
      document.getElementById('overload')?.classList.toggle('lit',m.overload>.69)
      ctx.clearRect(0,0,c.width,c.height)
      const a=m.scope
      if(!a||!a.length)return
      let j0=0
      for(let i=1;i<a.length/2;i++)if(a[i-1]<=0&&a[i]>0){j0=i;break}
      const h=c.height*.5
      ctx.strokeStyle=m.peak>.00005?'#f6a45b':'#7c6043'
      ctx.lineWidth=2.7;ctx.lineCap='round';ctx.lineJoin='round';ctx.beginPath()
      const scale=h*.86/Math.max(.13,m.peak)
      const n=Math.floor(a.length/2)
      for(let i=0;i<n;i++){
        const x=i*c.width/(n-1),y=h-clamp(a[j0+i]*scale,-h,h)
        if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y)
      }
      ctx.stroke()
    }
    inst.scope=draw;draw(inst.meter)
    return ()=>{inst.scope=undefined}
  },[])
  return <canvas ref={ref} width={360} height={58} aria-label="实时输出波形"/>
}
function Footer(){
 const s=useStudio()
 const m=s.meter
 const muted=!s.patch.power||(!s.patch.monitor&&!s.patch.main)||!(s.patch.monitor?s.patch.phones:s.patch.volume)
 const audioText=muted?'已静音':s.ready?Math.round(m.rate/100)/10+' kHz':'音频就绪'
 return <footer className="bottom">
  <div className="bottom-left flex items-center">
    <Tool label="显示电脑键位" className="keys-toggle" aria-pressed={s.showKeys} onClick={()=>s.toggleKeys()}><Keyboard size={21}/><span>键位</span></Tool>
    <i className="divider"/>
    <div className="octave flex items-center"><span>八度</span>
      <Tool label="低八度  Z" disabled={s.octave<=-2} onClick={()=>s.octaveBy(-1)}><Minus size={13} weight="bold"/></Tool>
      <b>{semitones(s.octave)}</b>
      <Tool label="高八度  X" disabled={s.octave>=3} onClick={()=>s.octaveBy(1)}><Plus size={13} weight="bold"/></Tool>
    </div>
    <i className="divider"/>
    <Tool label="延音踏板  Space" aria-pressed={s.hold} className="hold" onClick={()=>s.toggleHold()}><span>延音</span><i/></Tool>
  </div>
  <div className="bottom-center flex items-center justify-center">
    {s.learn?<button type="button" className="learning" onClick={()=>{s.learn=null;s.notify()}}>{s.learn==='select'?'点选要映射的旋钮或开关':'转动 MIDI 控制器 · '+info[s.learn].zh}<X size={12}/></button>:
    <><span className="note-name">{noteName(s.playing)}</span><Scope/><span className="mode">MONO</span></>}
  </div>
  <div className="bottom-right flex items-center justify-end">
    <Tool label={plugin?'宿主 MIDI':'连接 MIDI 键盘'} className="midi" onClick={()=>s.open('midi')}><i className={s.led||plugin?'connected':''}/>MIDI</Tool>
    <i className="divider"/>
    <Tool label="音频设置" className="audio-status unlock" onClick={()=>s.open('settings')}>{muted?<SpeakerSlash size={17}/>:s.patch.monitor?<Headphones size={17}/>:<SpeakerHigh size={17}/>}
       <span>{audioText}</span><div id="vu"><div id="vu-fill"/></div></Tool>
    <i className="divider"/>
    <Tool label="演奏指南" onClick={()=>s.open('help')}><Question size={19}/></Tool>
  </div>
 </footer>
}
function Library(){
 const s=useStudio()
 const [filter,setFilter]=useState('全部'),[q,setQ]=useState(''),[removing,remove]=useState('')
 const file=useRef<HTMLInputElement>(null)
 const cats=['全部','收藏','贝斯','主音','键盘','音效','基础','我的音色']
 const results=s.programs.filter(p=>(filter==='全部'||filter===p.category||filter==='收藏'&&s.stars.includes(p.id))&&
    (p.name+' '+p.category).toLowerCase().includes(q.trim().toLowerCase()))
 useEffect(()=>{document.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'})},[])
 return <>
  <div className="search"><MagnifyingGlass size={17}/><input value={q} onChange={e=>setQ(e.target.value)} placeholder="搜索音色" aria-label="搜索音色" spellCheck={false}/></div>
  <div className="tags">{cats.map(c=><button key={c} aria-pressed={c===filter} onClick={()=>setFilter(c)}>{c}</button>)}</div>
  <div className="patch-list">
   {results.map(p=>{
     const i=s.programs.indexOf(p),star=s.stars.includes(p.id)
     return <div className="list-item" key={p.id} aria-current={i===s.index}>
       <button type="button" className="item-name" onClick={()=>{s.choose(i);s.open(null)}}>
         <b>{String(i+1).padStart(2,'0')}</b><strong>{p.name}</strong><small>{p.category}</small>
       </button>
       <Tool label={'试听 '+p.name} onClick={()=>{if(i!==s.index)s.choose(i);else if(s.demo){s.toggleDemo();return}void s.startDemo()}}>{i===s.index&&s.demo?<Stop size={13} weight="fill"/>:<Play size={13} weight="fill"/>}</Tool>
       <Tool label={(star?'取消收藏 ':'收藏 ')+p.name} aria-pressed={star} onClick={()=>s.star(p.id)}><Star size={16} weight={star?'fill':'regular'}/></Tool>
       {p.custom&&<Tool label={'删除 '+p.name} className={removing===p.id?'danger':''} onClick={()=>{if(removing===p.id){s.remove(p.id);remove('')}else remove(p.id)}}>
         {removing===p.id?'确认':<Trash size={15}/>}</Tool>}
     </div>
   })}
   {!results.length&&<p className="empty">{q?'没有找到匹配的音色':filter==='收藏'?'点亮音色旁的星标即可收藏':'保存或导入音色后会显示在这里'}</p>}
  </div>
  <div className="dialog-foot">
    <Tool label="导入音色" onClick={()=>native?post({import:true}):file.current?.click()}><UploadSimple size={16}/>导入音色</Tool>
    <input hidden type="file" ref={file} accept=".json,application/json" onChange={async e=>{const f=e.target.files?.[0];if(f){if(f.size<100000)s.import(await f.text());else s.toast('请选择小于 100 KB 的音色文件')}if(file.current)file.current.value=''}}/>
    <button className="primary" onClick={()=>s.open('save')}>保存当前音色</button>
  </div>
 </>
}
function Save(){
 const s=useStudio()
 const [name,setName]=useState(s.program.name+' · 2')
 return <form onSubmit={e=>{e.preventDefault();s.save(name)}}>
  <label className="stacked">音色名称<input autoFocus maxLength={42} onFocus={e=>e.target.select()} value={name} onChange={e=>setName(e.target.value)}/></label>
  <p className="sub">保存在本机的「我的音色」。导出 JSON 文件可以跨版本载入。</p>
  <div className="dialog-foot">
    <Tool label="导出音色文件" onClick={()=>s.export(name)}><DownloadSimple size={16}/>导出 JSON</Tool>
    <button type="submit" disabled={!name.trim()} className="primary">保存副本</button>
  </div>
 </form>
}
function Setting({label,children}:{label:string,children:React.ReactNode}){
 return <div className="setting"><label>{label}</label><div>{children}</div></div>
}
function Toggle({on,label,tap,disabled}:{on:boolean;label:string;tap:()=>void;disabled?:boolean}){
 return <button className="toggle" disabled={disabled} type="button" role="switch" aria-label={label} aria-checked={on} onClick={tap}><i/></button>
}
function ControlField({id:k}:{id:Param}){
 const m=info[k],p=inst.patch,v=p[k]
 if(m.options.length||m.unit==='range'||m.unit==='wave'||m.unit==='bool'){
   const opts=m.unit==='range'?rangeNames:m.unit==='wave'?waveNames.map((x,i)=>i===1&&k==='wave3'?'反向锯齿波':x):m.options.length?m.options:['关','开']
   return <div className="seg">{opts.map((name,i)=><button key={name} type="button" aria-pressed={v===i} onClick={()=>inst.set(k,i)}>{name}</button>)}</div>
 }
 return <div className="fader">
  <input aria-label={m.zh} type="range" min={m.lo} max={m.hi} step={m.discrete?1:.001} value={v} onChange={e=>inst.set(k,+e.target.value)}/>
  <output>{format(k,v,p)}</output>
 </div>
}
function Settings(){
 const s=useStudio(),p=s.patch
 return <div className="panels">
    <h3>键盘与弯音轮</h3>
    {(['priority','multi','transpose','bendRange'] as Param[]).map(k=><Setting key={k} label={info[k].zh}><ControlField id={k}/></Setting>)}
    <h3>响应与音色</h3>
    {(['velocity','after','drift'] as Param[]).map(k=><Setting key={k} label={info[k].zh}><ControlField id={k}/></Setting>)}
    <h3>音频</h3>
    <Setting label="监听通路"><ControlField id="monitor"/></Setting>
    <Setting label="外部音频输入">{plugin?<span>{s.input?'宿主侧链已连接':'宿主侧链未连接'}</span>:<Toggle on={s.input} disabled={s.inputPending} tap={()=>s.toggleInput()} label="连接外部音频输入"/>}</Setting>
    <p className="sub">{s.input?'输入信号通过 External Input 进入混音器。建议戴耳机，先调低输入音量再按键。':plugin?'在宿主中连接侧链。断开时 External Input 会回送主输出。':'未连接时 External Input 回送主输出。连接系统默认输入前请戴上耳机，避免麦克风啸叫。'}</p>
    <div className="dialog-foot">
      <Tool label="停止全部声音" onClick={()=>s.panic()}><WarningCircle size={16}/>紧急停音</Tool>
      <Tool label="恢复当前音色" onClick={()=>{s.choose(s.index);s.toast('已恢复当前音色')}}><ArrowCounterClockwise size={16}/>恢复音色</Tool>
    </div>
  </div>
}
function Midi(){
 const s=useStudio()
 return plugin?<div className="panels">
   <p className="sub">在宿主 MIDI 轨道中选择输入。插件接收音符、弯音、调制轮、延音和触后信息。</p>
   <Setting label="力度 → 响度"><ControlField id="velocity"/></Setting>
   <Setting label="触后 → 截止频率"><ControlField id="after"/></Setting>
   <p className="sub">使用宿主的插件参数列表录制旋钮自动化，或通过宿主的 MIDI 映射控制参数。</p>
 </div>:<div className="panels">
    <h3>MIDI 输入</h3>
    {!s.midiConnected&&!native?<button className="primary" onClick={()=>s.useMidi('*')}>启用 Web MIDI</button>:
    <Setting label="输入设备">
      <select aria-label="MIDI 输入设备" value={s.midiChoice} onChange={e=>s.useMidi(e.target.value)}>
       <option value="-">关闭</option><option value="*">全部设备</option>
       {s.ports.map(p=><option key={p.id} value={p.id}>{p.name}</option>)}
      </select>
    </Setting>}
    <Setting label="通道"><select aria-label="MIDI 通道" value={s.channel} onChange={e=>s.setChannel(Number(e.target.value))}>
      {Array.from({length:17},(_,i)=><option key={i} value={i}>{i?'通道 '+i:'所有通道'}</option>)}
    </select></Setting>
    {s.midiConnected&&<p className="sub">{s.ports.length?'可用设备 · '+s.ports.map(p=>p.name).join('，'):'暂未检测到输入设备，连接 MIDI 键盘后会自动刷新。'}</p>}
    <h3>控制器映射</h3>
    <p className="sub">开始学习后，点选面板控件，再转动硬件旋钮。CC 1、33、64 保留给调制轮和延音踏板。</p>
    <div className="cc-list">{Object.entries(s.cc).map(([n,k])=><span key={n}>CC {n} · {info[k]?.zh}</span>)}</div>
    <div className="dialog-foot">
     <Tool label="还原 CC 映射" onClick={()=>{s.resetCC();s.toast('已还原默认 CC 映射')}}><ArrowCounterClockwise size={15}/>还原映射</Tool>
     <button className="primary" onClick={()=>{s.open(null);s.learn='select';s.notify()}}>开始学习</button>
    </div>
  </div>
}
function Help(){
 return <div className="panels guide">
   <h3>演奏</h3>
   <p>点击琴键，或按电脑键盘的 <kbd>A</kbd> 至 <kbd>K</kbd> 演奏一个八度。黑键对应 <kbd>W</kbd> <kbd>E</kbd> <kbd>T</kbd> <kbd>Y</kbd> <kbd>U</kbd>。用 <kbd>Z</kbd> 和 <kbd>X</kbd> 切换八度，按住空格延音。</p>
   <p>单声部模式下，同一时刻只有一个音高。默认低音优先，连奏时松开所有琴键才重新触发包络。演奏设置中可以更改这两项。</p>
   <p className="compact-guide">竖屏时，点按上方分区名切换面板，使用琴键上方的箭头移动可演奏区域。按下琴键的下端可获得较高力度。</p>
   <h3>调音</h3>
   <p>上下拖动旋钮，按住 Shift 微调，也可以滚轮调节。双击回到默认值，右键精确输入。点按音域、波形旋钮或周围刻度选档。点按 LFO RATE 切换三角波与方波。</p>
   <p>左侧小轮控制弯音，松手回中。右侧调制轮配合橙色调制开关使用。点击 PHONES 插孔切换主输出和耳机监听，两条通路共用当前音频设备。</p>
   <h3>快捷操作</h3>
   <p><kbd>−</kbd> <kbd>+</kbd> 切换音色，<kbd>Esc</kbd> 关闭浮窗。演奏时可用 <kbd>`</kbd> 随时停音。{plugin?'录音、外部音频输入和自动化由宿主管理。':'试听短句由合成器实时演奏。开始录音后再次点击停止，可保存 24 位单声道 WAV。'}</p>
   <p className="fineprint">Model D · 1.0　独立开发的虚拟模拟乐器，参照 2022 年版 Minimoog Model D。非 Moog Music 官方产品。</p>
 </div>
}
function Value(){
  const s=useStudio(),k=s.target,m=info[k],v=s.patch[k]
  const [text,change]=useState(String(v))
  const valid=text.trim()!==''&&Number.isFinite(+text)&&+text<=m.hi&&+text>=m.lo
  useEffect(()=>{change(String(v))},[v])
  return <form onSubmit={e=>{e.preventDefault();if(valid){s.set(k,+text);s.open(null)}}}>
    <p className="sub">{m.title}　·　{format(k,v,s.patch)}</p>
    <ControlField id={k}/>
    {!m.discrete&&<label className="stacked">面板读数　{m.lo} 至 {m.hi}
      <input autoFocus type="number" min={m.lo} max={m.hi} step="any" value={text} onFocus={e=>e.target.select()} onChange={e=>change(e.target.value)}/>
    </label>}
    <div className="dialog-foot"><Tool label="恢复默认值" onClick={()=>{s.set(k,defaults[k]);change(String(defaults[k]))}}><ArrowCounterClockwise size={16}/>复位</Tool><button type="submit" className="primary" disabled={!valid}>完成</button></div>
  </form>
}
function Take(){
 const s=useStudio()
 const [url,setUrl]=useState('')
 useEffect(()=>{if(!s.take)return;const u=URL.createObjectURL(s.take);setUrl(u);return()=>URL.revokeObjectURL(u)},[s.take])
 return <div>
   <p className="sub">WAV · 24 bit · {s.meter.rate/1000} kHz · 单声道</p>
   {url&&<audio controls src={url}/>}
   {s.takePath&&<p className="sub path">录音已保存到 {s.takePath}</p>}
   <div className="dialog-foot"><button type="button" className="link" onClick={()=>s.open(null)}>返回</button><button className="primary" onClick={()=>s.saveTake()}>{native?'另存为…':'下载 WAV'}</button></div>
 </div>
}
function Dialog(){
  const s=useStudio()
  const k=s.popup
  const dialog=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    if(!k)return
    const el=dialog.current!
    el.showModal()
    return ()=>{el.close()}
  },[k])
  if(!k)return null
  const title={library:'音色库',save:'保存音色',settings:'演奏设置',midi:'MIDI',help:'演奏指南',value:info[s.target].zh,record:'录音完成'}[k]
  const Body={library:Library,save:Save,settings:Settings,midi:Midi,help:Help,value:Value,record:Take}[k]
  return <dialog ref={dialog} className={'dialog '+k} aria-label={title} onCancel={e=>{e.preventDefault();s.open(null)}} onClick={e=>{if(e.target===e.currentTarget)s.open(null)}}>
    <div className="dialog-content">
      <div className="dialog-title"><h2>{title}</h2><Tool label="关闭" onClick={()=>s.open(null)}><X size={18}/></Tool></div>
      <Body/>
      <div className="message" role="status" hidden={!s.message}>{s.message}</div>
    </div>
  </dialog>
}
function App(){
 const s=useStudio()
 return <main className={'studio'+(s.zoom?' zoom':'')+(plugin?' plugin':'')}>
    <Header/>
    <Stage/>
    <Footer/>
    <Dialog/>
    <div className="hint" role="tooltip" id="hint" hidden><span/><b/></div>
    <div className="message" aria-live="polite" hidden={!!s.popup||!s.message}>{s.message}</div>
  </main>
}
keyboard()
createRoot(document.getElementById('root')!).render(<App/>)
