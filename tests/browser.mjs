import {chromium,webkit} from 'playwright'
import {strict as assert} from 'node:assert'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {mkdirSync,readFileSync} from 'node:fs'
import {peak,rms} from './lab.mjs'

const dest='.build/ui'
mkdirSync(dest,{recursive:true})
const file=pathToFileURL(resolve('dist/Model D.html')).href
async function open(browser,type,size={width:1440,height:900}){
 const p=await browser.newPage({viewport:size,acceptDownloads:true,hasTouch:size.width<820})
 p.setDefaultTimeout(4500)
 const errors=[]
 p.on('pageerror',e=>errors.push(e.message))
 p.on('request',r=>{if(/^https?:/.test(r.url()))errors.push('External request '+r.url())})
 // Keep the entire sound graph live, but attenuate its destination to zero.
 // No hardware permissions, external MIDI or system volume changes are needed.
 await p.addInitScript(()=>{
   const connect=AudioNode.prototype.connect
   AudioNode.prototype.connect=function(...args){
     if(args[0]===this.context.destination){
       const mute=this.context.createGain()
       mute.gain.value=0
       connect.call(mute,this.context.destination)
       window.audioRenderer=this.constructor.name
       return connect.call(this,mute,...args.slice(1))
     }
     return connect.apply(this,args)
   }
   const keyboard={id:'mock',name:'Test keyboard',state:'connected',onmidimessage:null}
   const access={inputs:new Map([['mock',keyboard]])}
   window.midi=(...data)=>keyboard.onmidimessage?.({data:new Uint8Array(data)})
   Object.defineProperty(navigator,'requestMIDIAccess',{value:async()=>access})
 })
 await p.goto(file)
 await p.locator('.key').first().waitFor()
 await p.evaluate(()=>document.fonts.ready)
 const button=(name)=>p.getByRole('button',{name,exact:true})
 const param=k=>p.locator('[data-param="'+k+'"]')
 const read=k=>param(k).getAttribute('aria-valuenow').then(Number)
 const check=async(k,v=true)=>assert.equal(await param(k).getAttribute('aria-checked'),String(v),k)
 const note=async s=>p.waitForFunction(s=>document.querySelector('.note-name')?.textContent===s,s)
 const escape=async()=>{await p.keyboard.press('Escape');await p.locator('dialog').waitFor({state:'hidden'})}
 return {p,button,param,read,check,note,escape,errors}
}
function checkWav(buf){
 assert.equal(buf.toString('ascii',0,4),'RIFF')
 assert.equal(buf.toString('ascii',8,12),'WAVE')
 assert.equal(buf.readUInt16LE(20),1)
 assert.equal(buf.readUInt16LE(22),1)
 assert.equal(buf.readUInt16LE(34),24)
 const frames=buf.readUInt32LE(40)/3,sr=buf.readUInt32LE(24)
 assert.ok(Number.isInteger(frames)&&frames>sr*.2)
 assert.equal(buf.length,8+buf.readUInt32LE(4))
 const samples=Float32Array.from({length:frames},(_,i)=>buf.readIntLE(44+i*3,3)/8388608)
 assert.ok(rms(samples)>.001&&peak(samples)<.95,'recorded PCM is audible, clean and not clipped')
 return [frames,sr,rms(samples).toFixed(4)]
}
async function exercise(browser,type){
 const {p,button,param,read,check,note,escape,errors}=await open(browser,type)
 const step=s=>console.log(type+' · '+s)
 const keyboard=p.keyboard
 const key=n=>p.locator('[data-note="'+n+'"]')
 const wait=ms=>p.waitForTimeout(ms)
 const toggle=async k=>{await param(k).click()}
 const midi=(...bytes)=>p.evaluate(a=>window.midi(...a),bytes)
 try{
   step('geometry, labels, offline assets')
   assert.equal(await p.locator('[data-note]').count(),44)
   assert.equal(await p.locator('button.black').count(),18)
   assert.equal(await p.locator('[data-param]').count(),50)
   const missing=await p.evaluate(async()=>{
     const a=[...document.images];await Promise.allSettled(a.map(i=>i.decode()))
     return a.filter(i=>!i.naturalWidth).map(i=>i.alt)
   })
   assert.deepEqual(missing,[])
   const hit=await p.evaluate(()=>[...document.querySelectorAll('[data-param],[data-note]')].filter(el=>{
     const {left,top,width,height}=el.getBoundingClientRect()
     return document.elementFromPoint(left+width/2,top+height*(el.classList.contains('natural')?.84:.5))?.closest('button')!==el
   }).map(el=>el.dataset.param||el.dataset.note))
   assert.deepEqual(hit,[])
   step('first gesture, glide across keys, sustain pedal, typing, panic and blur')
   await key(60).click()
   await p.waitForFunction(()=>parseFloat(document.querySelector('#vu-fill')?.style.transform.split('(')[1])>.15)
   await p.waitForFunction(()=>document.querySelector('.audio-status')?.textContent.includes('kHz'))
   step('audio via '+await p.evaluate(()=>window.audioRenderer))
   const start=await key(53).boundingBox(),end=await key(60).boundingBox()
   await p.mouse.move(start.x+start.width*.5,start.y+start.height*.8)
   await p.mouse.down();await note('F3')
   await p.mouse.move(end.x+end.width*.5,end.y+end.height*.8,{steps:12})
   await note('C4');await p.mouse.up();await note('—')
   await keyboard.down('a');await note('C3')
   await keyboard.down('f');await wait(75);await note('C3')
   await keyboard.up('a');await note('F3')
   await keyboard.down('Space');await keyboard.up('f');await wait(90);await note('F3')
   await keyboard.up('Space');await note('—')
   await keyboard.press('x');await keyboard.down('a');await note('C4')
   await p.evaluate(()=>window.dispatchEvent(new Event('blur')));await note('—')
   await keyboard.up('a');await keyboard.press('z')
   await toggle('a440');await check('a440')
   await p.evaluate(()=>window.dispatchEvent(new Event('model-d-panic')))
   await check('a440',false)
   await toggle('power');await check('power',false)
   await keyboard.down('a');await wait(80);await note('—')
   await keyboard.up('a');await toggle('power')
   step('rotary, selector, rocker, pitch wheel, reset and exact entry')
   const drag=async(k,y)=>{
     const box=await param(k).boundingBox(),x=box.x+box.width/2,t=box.y+box.height/2
     await p.mouse.move(x,t);await p.mouse.down()
     await p.mouse.move(x,t-y,{steps:7})
     const during=await read(k)
     await p.mouse.up()
     return during
   }
   const base=await read('cutoff')
   assert.ok(await drag('cutoff',42)>base+2)
   await param('cutoff').dblclick();assert.equal(await read('cutoff'),base)
   await keyboard.down('Shift');const slow=await drag('cutoff',42);await keyboard.up('Shift')
   assert.ok(slow>base+.12&&slow<base+.5)
   await param('cutoff').click({button:'right'})
   await p.locator('.dialog input[type=number]').fill('-2.25')
   await button('完成').click();assert.equal(await read('cutoff'),-2.25)
   await toggle('range1');assert.equal(await read('range1'),3)
   await toggle('osc1');await check('osc1',false);await toggle('osc1')
   await toggle('lfoRate');assert.equal(await param('lfoSquare').getAttribute('aria-pressed'),'true')
   assert.ok(await drag('bend',23)>.1);assert.equal(await read('bend'),0)
   step('save, persistence, JSON roundtrip, library, recall')
   await button('保存音色').click()
   await p.locator('.dialog.save input').fill('琥珀 37')
   const exported=p.waitForEvent('download')
   await button('导出音色文件').click()
   const d=await exported
   const patchFile=dest+'/'+type+'-patch.json';await d.saveAs(patchFile)
   const patch=JSON.parse(readFileSync(patchFile))
   assert.equal(patch.name,'琥珀 37');assert.equal(patch.patch.cutoff,-2.25)
   await button('保存副本').click()
   await button('收藏音色').click()
   await wait(275);await p.reload();await p.locator('.choose').waitFor()
   assert.equal(await p.locator('.name').innerText(),'琥珀 37')
   assert.equal(await read('cutoff'),-2.25)
   await p.locator('.choose').click();await button('收藏').click()
   assert.equal(await p.locator('.list-item').count(),1)
   await button('全部').click()
   await p.getByPlaceholder('搜索音色').fill('velvet')
   await p.locator('.list-item .item-name').first().click()
   assert.equal(await p.locator('.name').innerText(),'Velvet Lead')
   await p.locator('.choose').click()
   await p.locator('input[type=file]').setInputFiles(patchFile)
   await p.locator('dialog').waitFor({state:'hidden'})
   assert.equal(await read('cutoff'),-2.25)
   await p.locator('.choose').click()
   await p.locator('.item-name').first().click()
   assert.equal(await p.locator('.name').innerText(),'Classic Bass')
   step('MIDI mock input, CC, channel filter, pedal, MIDI learn')
   await button('连接 MIDI 键盘').click();await button('启用 Web MIDI').click()
   await p.getByLabel('MIDI 通道',{exact:true}).selectOption('2')
   await escape()
   await midi(0x90,69,127);await wait(80);await note('—')
   await midi(0x91,69,127);await note('A4')
   await midi(0xb1,64,127);await midi(0x81,69,0);await wait(80);await note('A4')
   await midi(0xb1,64,0);await note('—')
   await midi(0xb1,74,127);assert.equal(await read('cutoff'),5)
   await midi(0xe1,0,96);assert.equal(await read('bend'),.5)
   await midi(0xe1,0,64);assert.equal(await read('bend'),0)
   await button('连接 MIDI 键盘').click();await button('开始学习').click()
   await param('emphasis').click();await midi(0xb1,22,22);await midi(0xb1,22,127)
   assert.equal(await read('emphasis'),10)
   await button('演奏设置').click();await button('恢复当前音色').click();await escape()
   assert.equal(await read('cutoff'),base)
   step('24-bit recording and local download')
   await button('录制 WAV').click()
   await button('试听音色').click()
   await p.waitForFunction(()=>document.querySelector('.note-name').textContent!=='—')
   await wait(460)
   await button('结束录音').click()
   await p.locator('dialog.record audio').waitFor()
   await p.screenshot({path:dest+'/'+type+'-take.png'})
   const event=p.waitForEvent('download')
   await button('下载 WAV').click()
   const audio=await event
   await audio.saveAs(dest+'/'+type+'-test.wav')
   step('frames, rate, RMS '+checkWav(readFileSync(dest+'/'+type+'-test.wav')))
   await button('返回').click()
   if(await button('停止试听').isVisible())await button('停止试听').click()
   await note('—')
   assert.deepEqual(errors,[])
   step('passed')
 }catch(error){
   console.error('Page errors',errors)
   await p.screenshot({path:dest+'/'+type+'-failure.png'})
   throw error
 }finally{await p.close()}
}
async function compact(browser,type){
 const {p,button,note,errors}=await open(browser,type,{width:390,height:844})
 try{
   const center=async(locator,y=.5)=>{
     const b=await locator.boundingBox()
     return {x:b.x+b.width*.5,y:b.y+b.height*y}
   }
   const xy=async n=>center(p.locator('[data-note="'+n+'"]'),.82)
   const visible=async id=>p.locator('[data-param="'+id+'"]').evaluate(el=>{
     const box=el.getBoundingClientRect()
     return document.elementFromPoint(box.x+box.width/2,box.y+box.height/2)?.closest('button')===el
   })
   assert.equal(await p.locator('[data-param]').count(),50)
   assert.equal(await p.locator('[data-note]').count(),44)
   await p.waitForTimeout(100)
   assert.ok(await visible('wave3')&&await visible('freq2')&&await visible('bend'))
   if(type==='chromium'){
     const session=await p.context().newCDPSession(p)
     const dispatch=(type,touchPoints)=>session.send('Input.dispatchTouchEvent',{type,touchPoints})
     const a={...await xy(48),id:1}
     const b={...await xy(52),id:2}
     const c={...await center(button('滤波与包络')),id:3}
     await dispatch('touchStart',[a]);await note('C3')
     await dispatch('touchStart',[a,b]);await note('C3')
     await dispatch('touchEnd',[a]);await note('E3')
     await dispatch('touchStart',[b,c]);await dispatch('touchEnd',[c])
     await p.waitForTimeout(580)
     await note('E3')
     assert.ok(await visible('cutoff'),'Can switch sections with a second finger')
     const cutoff=p.locator('[data-param=cutoff]')
     const d={...await center(cutoff),id:4}
     await dispatch('touchStart',[b,d])
     await dispatch('touchMove',[b,{...d,y:d.y-38}])
     await dispatch('touchEnd',[{...d,y:d.y-38}])
     await p.waitForFunction(()=>+document.querySelector('[data-param=cutoff]').getAttribute('aria-valuenow')>-.5)
     await note('E3')
     const rocker=p.locator('[data-param=track1]')
     const e={...await center(rocker),id:5}
     await dispatch('touchStart',[b,e]);await dispatch('touchEnd',[e])
     assert.equal(await rocker.getAttribute('aria-checked'),'false')
     await note('E3')
     await dispatch('touchEnd',[]);await note('—')
   }else{
     await p.locator('[data-note="48"]').tap()
     await p.waitForFunction(()=>parseFloat(document.querySelector('#vu-fill').style.transform.split('(')[1])>.08)
   }
   await button('滤波与包络').tap();await p.waitForTimeout(700)
   assert.ok(await visible('contour')&&await visible('cutoff'))
   await p.screenshot({path:dest+'/'+type+'-phone.png'})
   await button('向右移动键盘').tap()
   await p.waitForFunction(()=>/^C4/.test(document.querySelector('.key-move span').textContent))
   await button('向左移动键盘').tap()
   for(const [w,h] of [[320,568],[360,740],[375,667],[430,932],[768,1024],[844,390],[1366,768],[1920,1080]]){
     await p.setViewportSize({width:w,height:h});await p.waitForFunction(portrait=>!!document.querySelector('.split')===portrait,h>w);await p.waitForTimeout(185)
     const clipped=await p.evaluate(()=>[...document.querySelectorAll('header button,footer button,.sections-tab button,.key-move .tool')].filter(el=>{
        const b=el.getBoundingClientRect()
        return b.width&&(b.left<-.25||b.right>innerWidth+.25||b.bottom>innerHeight+.25)
     }).map(el=>el.ariaLabel||el.innerText))
     assert.deepEqual(clipped,[],type+' '+w+'x'+h+' clipped '+clipped.join(' '))
   }
   assert.deepEqual(errors,[])
   console.log(type+' · touch, panel selection, responsive geometry passed')
 }catch(e){
   await p.screenshot({path:dest+'/'+type+'-touch-error.png'})
   throw e
 }finally{await p.close()}
}
for(const name of process.argv.length>2?process.argv.slice(2):['chromium','webkit']){
 const browser=await ({chromium,webkit}[name]).launch()
 try{await compact(browser,name);if(!process.env.TOUCH_ONLY)await exercise(browser,name)}finally{await browser.close()}
}
