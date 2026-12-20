import {writeFileSync,readFileSync} from 'node:fs'
const defs = JSON.parse(readFileSync('dsp/params.json'))
const keys = Object.keys(defs)
const quote = JSON.stringify
const info = keys.map(key=>{
  const [name,cn,lo,hi,init,unit,...choices]=defs[key]
  const steps=['choice','bool','range','wave','steps'].includes(unit)?hi-lo:0
  return '    {'+[key,name,cn].map(x=>quote(x)).join(', ')+', '+[lo,hi,init].map(n=>Number(n).toFixed(6)+'f').join(', ')+', '+steps+'},'
})
writeFileSync('dsp/params.h',`// Generated from dsp/params.json. Indices are saved in the host state. Append only.
#pragma once
namespace modeld {
namespace p {
enum Index : int {
    ${keys.join(', ')}, Count
};
struct Info {const char *key,*title,*zh; float low,high,initial; int divisions;};
constexpr Info info[Count]={
${info.join('\n')}
};
} // namespace p
} // namespace modeld
`)
// Windowed odd-symmetric-phase halfband taps. Non-central even lags vanish.
function half(n){
  let sum=0
  const h=[]
  for(let x=1;x<=n;x+=2){
    let win=.42+.5*Math.cos(Math.PI*x/(n+1))+.08*Math.cos(2*Math.PI*x/(n+1))
    let v=Math.sin(Math.PI*x/2)/(Math.PI*x)*win
    h.push(v);sum+=v
  }
  return '{ '+h.map(x=>(x/sum*.25).toFixed(12)+'f').join(', ')+' }'
}
writeFileSync('dsp/halfband.h',`#pragma once
namespace modeld {
constexpr float lowPassA[]=${half(11)};
constexpr float lowPassB[]=${half(31)};
}
`)
