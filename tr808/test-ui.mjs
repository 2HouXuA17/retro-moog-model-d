// Exercise the shipped, offline file. Audio is measured upstream of a muted gain.
import {chromium,webkit} from 'playwright'
import {strict as assert} from 'node:assert'
import {readFileSync,mkdirSync} from 'node:fs'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'

const url=pathToFileURL(resolve('dist/TR-808.html')).href
const dir='.build/808/ui'
mkdirSync(dir,{recursive:true})
async function exercise(type){
  const browser=await type.launch()
  const name=type.name()
  const errors=[]
  const p=await browser.newPage({viewport:{width:1440,height:900},acceptDownloads:true})
  p.setDefaultTimeout(6000)
  p.on('pageerror',e=>errors.push(e.message))
  p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('Network request '+r.url())})
  await p.addInitScript(()=>{
    const connect=AudioNode.prototype.connect
    AudioNode.prototype.connect=function(...args){
      if(args[0]===this.context.destination){
        const analyser=this.context.createAnalyser(),mute=this.context.createGain()
        mute.gain.value=0
        connect.call(mute,this.context.destination)
        analyser.connect(mute)
        window.renderer=this.constructor.name
        const data=new Float32Array(analyser.fftSize)
        window.samplePeak=()=>{analyser.getFloatTimeDomainData(data);return Math.max(...data)}
        return connect.call(this,analyser)
      }
      return connect.apply(this,args)
    }
    const input={state:'connected'}
    window.sendMidi=(...data)=>input.onmidimessage?.({data})
    Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>({inputs:new Map([['test',input]])})})
  })
  const button=name=>p.getByRole('button',{name,exact:true})
  const read=id=>p.locator('[data-param="'+id+'"]').getAttribute('aria-valuenow').then(Number)
  const active=el=>el.getAttribute('aria-pressed').then(v=>v==='true')
  const step=i=>p.locator('[data-step="'+i+'"]')
  const keyboard=p.keyboard
  const modal=p.locator('dialog')
  const escape=async()=>{await keyboard.press('Escape');await modal.waitFor({state:'hidden'})}
  const download=async(label)=>{
    await button('导出').click()
    const [d]=await Promise.all([p.waitForEvent('download'),button(label).click()])
    return readFileSync(await d.path())
  }
  try{
    await p.goto(url)
    await p.locator('.deck').waitFor()
    await p.evaluate(async()=>{await document.fonts.ready;await document.querySelector('.deck').decode()})
    assert.equal(await p.locator('[data-param]').count(),25)
    assert.equal(await p.locator('[data-step]').count(),16)
    assert.equal(await p.locator('[data-drum]').count(),12)
    assert.deepEqual(await p.evaluate(()=>[...document.querySelectorAll('.panel button')].filter(b=>{
      const r=b.getBoundingClientRect()
      return document.elementFromPoint(r.x+r.width/2,r.y+r.height/2)?.closest('button')!==b
    }).map(b=>b.outerHTML.slice(0,80))),[])
    await p.screenshot({path:dir+'/'+name+'.png'})
    await button('播放').click()
    await p.waitForFunction(()=>window.samplePeak?.()>.05&&!!document.querySelector('.step.current'))
    console.log(name,'live output from',await p.evaluate(()=>window.renderer))
    const at=await p.locator('.step.current').getAttribute('data-step')
    await p.waitForFunction(at=>document.querySelector('.step.current')?.dataset.step!==at,at)
    await keyboard.press('Space')
    await button('播放').waitFor()
    await button('军鼓').click()
    assert.equal(await active(button('军鼓')),true)
    assert.equal(await active(step(1)),false)
    await step(1).click()
    assert.equal(await active(step(1)),true)
    await button('撤销').click()
    assert.equal(await active(step(1)),false)
    await button('重做').click()
    assert.equal(await active(step(1)),true)
    await button('军鼓').click({button:'right'})
    assert.equal(await button('军鼓').innerText(),'MUTE')
    await keyboard.press('m')
    await p.getByRole('switch').first().click()
    assert.ok(await active(button('低康加鼓')))
    await keyboard.press('g')
    assert.ok(await active(button('高嗵鼓')))
    await keyboard.press('b')
    assert.equal(await modal.locator('.cell').count(),192)
    await modal.locator('.cell').first().click()
    await modal.locator('.variation-group button').last().click()
    assert.ok(await active(modal.locator('.variation-group button').last()))
    await escape()
    await button('清空').click()
    await button('清空整个 B 段').click()
    await button('底鼓').click()
    assert.equal(await p.locator('.step[aria-pressed=true]').count(),0)
    const from=await step(0).boundingBox(),to=await step(5).boundingBox()
    await p.mouse.move(from.x+from.width/2,from.y+from.height/2)
    await p.mouse.down()
    await p.mouse.move(to.x+to.width/2,to.y+to.height/2,{steps:30})
    await p.mouse.up()
    assert.equal(await p.locator('.step[aria-pressed=true]').count(),6)
    await button('循环 A 段').click()
    const bd=p.locator('[data-param="12"]')
    const d=await bd.boundingBox()
    await p.mouse.move(d.x+d.width/2,d.y+d.height/2)
    await p.mouse.down()
    await p.mouse.move(d.x+d.width/2,d.y+d.height/2-36,{steps:4})
    await p.mouse.up()
    assert.ok(await read(12)>60)
    await bd.dblclick()
    assert.equal(await read(12),48)
    await button('输入速度').click()
    await modal.locator('input').fill('120')
    await button('确认').click()
    assert.equal(await read(23),120)
    await button('MIDI 设置').click()
    await button('连接 MIDI').click()
    await p.waitForFunction(()=>document.body.innerText.includes('已连接 1 个输入端口'))
    await escape()
    await p.evaluate(()=>{window.sendMidi(144,36,127);window.sendMidi(176,7,90)})
    assert.equal(await read(21),70.9)
    await button('电源').click()
    assert.ok(!await active(button('电源')))
    await button('电源').click()
    await button('保存节奏').click()
    await modal.locator('input').fill('My Test')
    await button('保存副本').click()
    await p.reload()
    await p.locator('.preset').waitFor()
    assert.ok((await button('节奏库').innerText()).includes('My Test'))
    const json=await download('导出 JSON')
    assert.equal(JSON.parse(json).name,'My Test')
    await button('下一套节奏').click()
    await button('节奏库').click()
    await modal.locator('input[type=file]').setInputFiles({name:'test.json',mimeType:'application/json',buffer:json})
    await modal.waitFor({state:'hidden'})
    assert.equal(await read(23),120)
    await button('交替循环 A B 段').click()
    const wave=await download('导出 WAV')
    assert.equal(wave.toString('ascii',0,4),'RIFF')
    assert.equal(wave.readUInt16LE(34),24)
    assert.equal(wave.readUInt32LE(24),48000)
    assert.equal(wave.readUInt32LE(40),48000*4*3)
    let peak=0
    for(let i=44;i<wave.length;i+=3)peak=Math.max(peak,Math.abs(wave.readIntLE(i,3))/8388608)
    assert.ok(peak>.15&&peak<.95)
    console.log(name,'WAV 48k/24bit, two bars, peak',peak.toFixed(3))
    await p.setViewportSize({width:390,height:844})
    await p.locator('.compact').waitFor()
    await p.locator('.pads button').nth(3).click()
    await p.locator('.mini-steps button').first().click()
    await p.locator('.mini-play').click()
    await p.waitForFunction(()=>document.querySelector('.mini-steps .now'))
    await p.locator('.mini-play').click()
    assert.ok(await p.evaluate(()=>document.querySelector('.stage').scrollWidth<=innerWidth))
    assert.deepEqual(errors,[])
    console.log(name,'offline UI, editing, MIDI and persistence passed')
  }finally{
    if(errors.length)console.error(errors)
    await browser.close()
  }
}
for(const type of [chromium,webkit])await exercise(type)
