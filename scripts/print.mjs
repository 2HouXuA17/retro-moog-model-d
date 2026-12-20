// Render the exact SVG silk and bundled fonts used by the keyboard into a
// single linear opacity mask. Blender packs it in the editable .blend file.
import {chromium} from 'playwright'
import {resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
const chromiumInstance=await chromium.launch()
try{
 const page=await chromiumInstance.newPage({viewport:{width:1800,height:898},deviceScaleFactor:4})
 await page.goto(pathToFileURL(resolve('index.html')).href)
 await page.locator('.face-print').waitFor()
 await page.evaluate(async()=>{
   const svg=document.querySelector('.face-print')
   const icon=document.querySelector('.lfo-shape svg')
   for(const [key,value] of Object.entries({x:63.5,y:662.5,width:45,height:17}))icon.setAttribute(key,value)
   svg.appendChild(icon)
   document.body.replaceChildren(svg)
   document.documentElement.style.background='transparent'
   await document.fonts.ready
 })
 await page.screenshot({omitBackground:true,path:'assets/silkscreen.png'})
 console.log('Silkscreen 7200 × 3592')
}finally{await chromiumInstance.close()}
