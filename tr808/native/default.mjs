// Follow the web instrument's first preset even in a headless plugin instance.
import { build } from 'esbuild'
import { writeFileSync } from 'node:fs'
const result=await build({entryPoints:['tr808/web/presets.ts'],bundle:true,format:'esm',write:false})
const {library,midiMap}=await import('data:text/javascript;base64,'+Buffer.from(result.outputFiles[0].contents).toString('base64'))
const notes=Array.from({length:128},(_,i)=>midiMap.get(i)??-1)
writeFileSync(process.argv[2] || '.build/808/native/default.hpp',`
constexpr char firstKit[] = ${JSON.stringify(JSON.stringify(library[0]))};
constexpr int midiVoice[128] = {${notes.join(',')}};
`)
