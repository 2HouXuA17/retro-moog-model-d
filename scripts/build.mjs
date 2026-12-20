import {readFileSync,writeFileSync,mkdirSync,readdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
import {build} from 'esbuild'
import {compile} from 'tailwindcss'
import {createServer} from 'node:http'
import './parameters.mjs'
const read=p=>readFileSync(p,'utf8')
const b64=p=>readFileSync(p).toString('base64')
const packagePage=async ()=>{
  execFileSync('bash',['scripts/wasm.sh'],{stdio:'inherit'})
  const images={}
  for(const f of readdirSync('assets/parts')){
    if(f.endsWith('.webp'))images[f.slice(0,-5)]='data:image/webp;base64,'+b64('assets/parts/'+f)
  }
  const tailwind=await compile('@tailwind utilities;')
  const utilities=tailwind.build(['flex','items-center','justify-end','justify-center'])
  const [style,script]=await Promise.all([
    build({stdin:{contents:utilities+'\n'+read('src/style.css'),resolveDir:'src',loader:'css'},bundle:true,write:false,minify:true,loader:{'.ttf':'dataurl'}}),
    build({entryPoints:['src/App.tsx'],bundle:true,minify:true,write:false,target:'safari16',jsx:'automatic',charset:'utf8',define:{'process.env.NODE_ENV':'"production"'},plugins:[
      {name:'local-assets',setup(b){
        b.onResolve({filter:/\?(wasm|raw)$/},a=>({path:a.path.endsWith('?raw')?'src/worklet.js':'.build/model.wasm',namespace:'inline'}))
        b.onLoad({filter:/.*/,namespace:'inline'},a=>({loader:'text',contents:a.path.endsWith('.js')?read(a.path):b64(a.path)}))
      }}
    ]})
  ])
  const data=JSON.stringify(images)
  const code=script.outputFiles[0].text.replace(/<\/script/gi,'<\\/script')
  const html=`<!doctype html><html lang="zh-CN"><head><meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
<title>Minimoog Model D</title>
<meta name="theme-color" content="#191a1b">
<link rel="icon" href="data:image/webp;base64,${b64('assets/parts/wave12.webp')}">
<style>${style.outputFiles[0].text}</style></head>
<body><div id="root"></div><script>const IMAGES=${data};${code}</script></body></html>`
  mkdirSync('dist',{recursive:true})
  writeFileSync('dist/Model D.html',html)
  writeFileSync('index.html',html)
  console.log('Self-contained Model D · '+(Buffer.byteLength(html)/1048576).toFixed(2)+' MiB')
}
await packagePage()
if(process.argv.includes('--serve')){
 const port=Number(process.env.PORT)||5173
 createServer((req,res)=>{
   if(!['/','/index.html','/Model%20D.html'].includes(req.url.split('?')[0])){res.writeHead(404);res.end();return}
   res.writeHead(200,{'content-type':'text/html; charset=UTF-8','cache-control':'no-store'})
   res.end(readFileSync('index.html'))
 }).listen(port,'127.0.0.1',()=>console.log('http://127.0.0.1:'+port))
}
