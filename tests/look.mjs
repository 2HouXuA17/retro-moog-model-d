import {chromium,webkit} from 'playwright'
import {pathToFileURL} from 'node:url'
import {resolve} from 'node:path'
import {mkdirSync} from 'node:fs'
mkdirSync('output/playwright',{recursive:true})
const [w='1440',h='900',kind='chromium',mode='',url]=process.argv.slice(2)
const browser=await (kind==='webkit'?webkit:chromium).launch()
try{
 const page=await browser.newPage({viewport:{width:+w,height:+h}})
 page.on('pageerror',e=>console.log(e))
 page.on('console',e=>{if(e.type()!=='debug')console.log(e.text().slice(0,200))})
 await page.goto(url||pathToFileURL(resolve('index.html')).href)
 await page.evaluate(()=>document.fonts.ready)
 if(mode==='play')await page.keyboard.down('a')
 if(['演奏设置','MIDI','音色库','演奏指南','保存音色'].includes(mode))await page.getByRole('button',{name:new RegExp(mode)}).first().click()
 await page.waitForTimeout(350)
 if(['控制','振荡器','混音','滤波与包络','输出'].includes(mode)){await page.getByRole('button',{name:mode,exact:true}).click();await page.waitForTimeout(730)}
 if(mode==='audit'){
   const collisions=await page.evaluate(()=>{
     const nodes=[...document.querySelectorAll('.face-print text')].map(t=>{
        const b=t.getBoundingClientRect()
        return {id:t.textContent,x:b.left,y:b.top,r:b.right,b:b.bottom}
     })
     const a=[]
     nodes.forEach((n,i)=>nodes.slice(i+1).forEach(m=>{
       if(n.r>m.x&&n.x<m.r&&n.b>m.y+1&&n.y+1<m.b)a.push(n.id+' × '+m.id+' ('+Math.round(n.x)+','+Math.round(n.y)+') '+Math.round(Math.min(n.b,m.b)-Math.max(n.y,m.y))+'px')
     }))
     return a
   })
   console.log(collisions.join(' | '))
 }
 const pos=await page.locator('.board').first().boundingBox({timeout:3000})
 console.log(JSON.stringify(pos))
 await page.screenshot({path:'output/playwright/'+kind+w+mode+'.png'})
}finally{await browser.close()}
