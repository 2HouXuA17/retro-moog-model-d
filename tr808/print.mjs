import {chromium} from 'playwright'
import {readFileSync} from 'node:fs'
import {build} from 'esbuild'
const js=await build({stdin:{contents:`import {Silk} from './tr808/web/Silk';import {createRoot} from 'react-dom/client';createRoot(document.querySelector('div')).render(<Silk/>)`,loader:'tsx',resolveDir:process.cwd()},bundle:true,write:false,minify:true,jsx:'automatic'})
const fonts=['Outfit','InstrumentSans'].map(f=>'@font-face{font-family:'+(f==='Outfit'?f:'Instrument')+';font-weight:700;src:url(data:font/ttf;base64,'+readFileSync('assets/fonts/'+f+'-Bold.ttf','base64')+')}').join('')
const b=await chromium.launch()
try{
 const page=await b.newPage({viewport:{width:1800,height:930},deviceScaleFactor:2})
 await page.setContent('<style>'+fonts+'body{margin:0}svg{display:block}</style><div></div>')
 await page.addScriptTag({content:js.outputFiles[0].text})
 await page.locator('svg').waitFor()
 await page.evaluate(()=>document.fonts.ready)
 await page.screenshot({path:'tr808/model/print.png',omitBackground:true})
 await page.evaluate(()=>document.body.style.background='#272727')
 await page.screenshot({path:'.build/808/silk.png',scale:'css'})
}finally{await b.close()}
