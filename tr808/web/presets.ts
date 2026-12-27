import defaults from '../dsp/defaults.json'

export interface Kit {
  name:string
  params:number[]
  bpm:number
  swing:number
  patterns:number[][]
  mode:number
  variants:number
  mute:number
}

export const labels = ['BASS DRUM','SNARE','LOW TOM','MID TOM','HI TOM','RIM SHOT','HAND CLAP','COW BELL','CYMBAL','OPEN HAT','CLSD HAT','LO CONGA','MID CONGA','HI CONGA','CLAVES','MARACAS','ACCENT']
export const codes = ['BD','SD','LT','MT','HT','RS','CP','CB','CY','OH','CH','LC','MC','HC','CL','MA','AC']
export const sounds = ['底鼓','军鼓','低嗵鼓','中嗵鼓','高嗵鼓','边击','拍手','牛铃','镲片','开镲','闭镲','低康加鼓','中康加鼓','高康加鼓','响棒','沙锤','重音']
export const notes=[36,38,41,45,50,37,39,56,49,46,42,64,63,62,75,70]
export const keys='ASDFGHJKL;\''
export const midiMap = new Map([...notes.map((n,i)=>[n,i] as [number,number]), ...([[35,0],[40,1],[43,2],[47,3],[48,4],[44,10],[51,8]] as [number,number][])])
export const params=[...sounds.slice(0,11).map(v=>v+'音量'),'底鼓音色','底鼓衰减','军鼓音色','响弦强度','低鼓调音','中鼓调音','高鼓调音','镲片音色','镲片衰减','开镲衰减','主音量','重音强度','速度','摇摆']
export const voice=(k:Kit,row:number)=>row===11?16:row>=2&&row<=6&&(k.variants&(1<<(row-2)))?row+9:row
export const clamp=(v:number,a=0,b=1)=>Math.min(b,Math.max(a,v))
export const copyKit=(k:Kit):Kit=>({...k,params:[...k.params],patterns:k.patterns.map(p=>[...p])})

// A pattern uses one hexadecimal digit per hit. Zero is the first sixteenth.
type Lanes=Partial<Record<'bd'|'sd'|'lt'|'mt'|'ht'|'rs'|'cp'|'cb'|'cy'|'oh'|'ch'|'ac',string>>
const mask=(s='')=>Array.from(s).reduce((bits,c)=>bits|1<<parseInt(c,16),0)
function preset(name:string,bpm:number,swing:number,a:Lanes,b:Lanes,changes:Record<number,number>={},variants=0):Kit {
  const pattern=(p:Lanes)=>codes.slice(0,11).concat('AC').map(c=>mask(p[c.toLowerCase() as keyof Lanes]))
  return {name,bpm,swing,params:defaults.map((v,i)=>changes[i]??v),patterns:[pattern(a),pattern({...a,...b})],mode:0,mute:0,variants}
}

export const library=[
  preset('Neon Break',112,54,
    {bd:'0368ae',sd:'4c',cp:'c',ch:'024579acdf',oh:'6e',rs:'b',ac:'048c'},
    {bd:'03689e',sd:'4bcf',ht:'d',mt:'e',lt:'f',cp:'4c',oh:'6',ch:'01245789acf'}),
  preset('Motor City',126,50,
    {bd:'048c',sd:'4c',cp:'4c',oh:'26ae',ch:'03478bcf',rs:'79',lt:'3b',ac:'08'},
    {bd:'048cf',lt:'37b',ht:'9d',mt:'ae',ch:'03478bcdef',oh:'26a',cy:'0'},{12:.35,20:.29}),
  preset('Low Orbit',78,57,
    {bd:'059e',sd:'8',cp:'8',ch:'02456789acef',oh:'3b',rs:'d',ac:'08'},
    {bd:'057ad',ch:'0245678abcdef',rs:'6c',cp:'8f',oh:'3'},{11:.32,12:.88,14:.8,20:.63,10:.48}),
  preset('Boogie Down',99,60,
    {bd:'027a',sd:'4c',cp:'4c',ch:'02468ace',oh:'bf',cb:'6e',ac:'04ac'},
    {bd:'0278af',sd:'4ace',ch:'024689ac',oh:'bf',cb:'6',mt:'de',lt:'f'},{7:.31,14:.68}),
  preset('Conga Club',118,56,
    {bd:'048c',sd:'c',lt:'36be',mt:'58d',ht:'29a',rs:'036ac',cp:'2468ace',ch:'048c',ac:'08'},
    {bd:'048ac',mt:'58cd',ht:'19af',lt:'36b',cb:'27b',cp:'02468acde'},{2:.61,3:.6,4:.53,6:.44},31),
  preset('After Hours',92,55,
    {bd:'039a',sd:'4c',rs:'27d',oh:'6e',ch:'01458acd',ac:'08c'},
    {bd:'0358b',sd:'4cf',ch:'014589ace',oh:'6',cp:'c',cy:'0'},{12:.7,13:.25,14:.32,19:.8}),
  preset('Acid Steps',134,51,
    {bd:'048c',cp:'4c',lt:'36b',ht:'7f',oh:'26ae',ch:'014589cd',cb:'5d',ac:'08a'},
    {bd:'048c',sd:'4567cdef',ht:'39',mt:'6a',lt:'7b',cb:'',oh:'26a'},{12:.29,20:.26,7:.3,1:.55}),
  preset('Miami Heat',138,52,
    {bd:'0368b',sd:'4c',cp:'48c',cb:'29e',ch:'024689acde',oh:'7f',ac:'038c'},
    {bd:'0369be',sd:'4acd',cp:'4cf',ch:'0245789acd',ht:'c',mt:'d',lt:'e',oh:'6f'},{12:.65,7:.38}),
  preset('Blank Tape',120,50,{},{}),
]

export function parseKit(value:unknown):Kit {
  const k=value as Kit
  const inRange=(x:number,max:number,min=0)=>Number.isInteger(x)&&x>=min&&x<=max
  if(!k||typeof k.name!=='string'||!k.name.trim()||k.name.length>64||
    !inRange(k.bpm,250,40)||!inRange(k.swing,75,50)||!inRange(k.mode,2)||!inRange(k.mute,2047)||!inRange(k.variants,31)||
    !Array.isArray(k.params)||k.params.length!==23||!k.params.every(x=>Number.isFinite(x)&&x>=0&&x<=1)||
    !Array.isArray(k.patterns)||k.patterns.length!==2||!k.patterns.every(p=>Array.isArray(p)&&p.length===12&&p.every(n=>inRange(n,65535))))throw Error('节奏文件格式有误')
  const {name,bpm,swing,mode,mute,variants,params,patterns}=k
  return {name,bpm,swing,mode,mute,variants,params,patterns}
}
