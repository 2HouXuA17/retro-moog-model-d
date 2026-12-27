import {build} from 'esbuild'
import {execFileSync} from 'node:child_process'
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
process.chdir(fileURLToPath(new URL('..',import.meta.url)))
execFileSync('bash',['tr808/dsp/build.sh'],{stdio:'inherit'})
const asset=path=>readFileSync(path,'base64')
async function bundle(file,extra={}){
  const r=await build({entryPoints:['tr808/web/'+file],write:false,bundle:true,jsx:'automatic',minify:true,target:'safari16',charset:'utf8',
    loader:{'.webp':'dataurl','.ttf':'dataurl'},...extra})
  return r.outputFiles[0].text
}
const worklet=await bundle('worklet.ts')
const script=await bundle('App.tsx',{define:{WORKLET_808:JSON.stringify(worklet),WASM_808:JSON.stringify(asset('.build/808/drums.wasm')),'process.env.NODE_ENV':'"production"'}})
const style=await bundle('style.css')
const html=`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>TR-808 · Rhythm Composer</title><meta name="theme-color" content="#1b1b1c">
<link rel="icon" href="data:image/png;base64,${asset('tr808/assets/icon.png')}">
<style>${style}</style></head><body><div id="root"></div><script>${script.replace(/<\/script/gi,'<\\/script')}</script></body></html>`
mkdirSync('dist',{recursive:true})
writeFileSync('dist/TR-808.html',html)
console.log('dist/TR-808.html',Math.round(Buffer.byteLength(html)/1024),'KiB')
