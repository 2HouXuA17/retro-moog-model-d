// Encode the layers produced by model/instrument.py. Everything shares the same
// orthographic coordinates. No runtime network or graphics context is required.
import {readFileSync,writeFileSync,mkdirSync} from 'node:fs'
import {execFileSync} from 'node:child_process'
const panel=JSON.parse(readFileSync('model/panel.json'))
const dir='assets/parts'
mkdirSync(dir,{recursive:true})
const regions={}
function layer(key,source,rect,quality=92){
  const [x,y,w,h]=rect.map(Math.round)
  const name=key+'.webp'
  execFileSync('cwebp',['-quiet','-mt','-q',quality,'-m','5','-sharp_yuv','-crop',x*2,y*2,w*2,h*2,'.build/master/'+source+'.png','-o',dir+'/'+name].map(String))
  regions[key]=[x,y,w,h]
}
layer('cabinet','body',[0,0,panel.width,panel.height],96)
for(const [key,[x,y,,v]] of Object.entries(panel.rockers)){
   const [w,h]=v?[44,86]:[82,46]
   layer(key,'index1',[x-w/2,y-h/2,w,h],97)
}
for(const [key,[x,y]] of Object.entries(panel.selectors)){
   for(let i=1;i<=5;i++)layer(key+i,'index'+i,[x-45,y-48,90,94],96)
}
const p=panel.keyboard
let w=0
for(let i=p.firstNote;i<p.firstNote+p.count;i++){
  const shift={1:-4.55,3:4.55,6:-6.5,8:0,10:6.5}[i%12]
  const x=p.x+w*p.whiteWidth
  if(shift!=null)layer('k'+i,'ebony',[x+shift-24,560,48,202],94)
  else {
    layer('k'+i,'natural'+w%2,[x,562,Math.round(x+p.whiteWidth)-Math.round(x),318],93)
    w++
  }
}
writeFileSync('assets/regions.json',JSON.stringify(regions,null,1))
