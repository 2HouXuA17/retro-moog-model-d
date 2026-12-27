"""Build the TR-808 study in a fresh Blender 5 background process.

From repository root, after building tr808/model/print.png:
  blender -b --factory-startup --python-exit-code 1 -P tr808/model/instrument.py -- --save --render hero
Face coordinates are shared with the web editor, 1800 × 930 from upper left.
"""
import argparse
import json
import random
import sys
from math import sin, cos, pi, radians
from pathlib import Path

import bpy
from mathutils import Vector, Matrix

HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[1]
TEMP = ROOT / '.build/808/model'
TEMP.mkdir(parents=True, exist_ok=True)
cli = argparse.ArgumentParser()
cli.add_argument('--save', action='store_true')
cli.add_argument('--render', default='', help='Comma-separated hero,top,detail,rear,base')
cli.add_argument('--width', default=2560, type=int)
cli.add_argument('--samples', default=64, type=int)
cli.add_argument('--cpu', action='store_true')
args = cli.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
bpy.ops.wm.read_factory_settings(use_empty=True)
prefs = bpy.context.preferences
prefs.filepaths.save_version=0
s = bpy.context.scene
s.name='TR-808   /   Rhythm Composer'
s.render.engine='CYCLES'
s.render.image_settings.file_format='PNG'
s.render.image_settings.color_mode='RGB'
s.render.image_settings.color_depth='8'
s.render.resolution_percentage=100
s.cycles.samples=args.samples
s.cycles.use_denoising=True
s.cycles.use_adaptive_sampling=True
s.cycles.adaptive_threshold=.009
s.cycles.max_bounces=5
s.cycles.diffuse_bounces=2
s.cycles.glossy_bounces=3
s.cycles.sample_clamp_indirect=5
s.cycles.seed=808
s.view_settings.view_transform='AgX'
s.view_settings.look='AgX - Medium High Contrast'
s.view_settings.exposure=0
s.cycles.filter_width=1.10
if not args.cpu and sys.platform=='darwin':
    pref=prefs.addons['cycles'].preferences
    pref.compute_device_type='METAL'
    for d in pref.get_devices_for_type('METAL'):
        d.use=d.type=='METAL'
        if d.use: s.cycles.device='GPU'
W,H=1800,930
S=.01
s.unit_settings.system='METRIC'
s.unit_settings.scale_length=.508/(W*S)
s.unit_settings.length_unit='MILLIMETERS'
rng=random.Random(808)
defaults=json.loads((HERE.parent/'dsp/defaults.json').read_text())

def collection(name):
    c=bpy.data.collections.new(name)
    s.collection.children.link(c)
    return c

housing=collection('01   /   Chassis')
controls=collection('02   /   Rotary controls')
switches=collection('03   /   Sliders and switches')
channels=collection('04   /   Voice keys')
steps=collection('05   /   Rhythm keys')
transport=collection('06   /   Transport')
rear=collection('07   /   Rear panel')
studio=collection('08   /   Studio')
cameras=collection('09   /   Cameras')

# Geometry is defined in drawing units. Every piece has an unscaled local axis.
def v(x,y,z): return Vector((x*S,y*S,z*S))
def rot(a,axis='Z'): return Matrix.Rotation(radians(a),3,axis)
I=Matrix.Identity(3)
P=rot(6,'X')
def top(x,y,z=0): return v(0,0,192)+P@v(x-W/2,H/2-y,z)
def add(name,data,group,at,rotation=I,parent=None):
    o=bpy.data.objects.new(name,data)
    group.objects.link(o)
    if parent: o.parent=parent
    o.location=at
    o.rotation_euler=rotation.to_euler()
    return o
def pivot(name,group,at,r=I,parent=None):
    o=add(name,None,group,at,r,parent)
    o.empty_display_type='PLAIN_AXES'
    o.empty_display_size=.20
    return o
root=pivot('TR-808   /   instrument',housing,v(0,0,0))
root['model']='Original virtual instrument study · independent of Roland'
root['controls']='Rotate dial groups around local Z. Each key and indicator is parented to a key assembly.'
face=pivot('Deck · 6°',housing,v(0,0,192),P,root)
def xy(x,y,z=0): return v(x-W/2,H/2-y,z)

def mesh(name,verts,faces,mat,group,pos,rotation=I,parent=root,bevel=0,smooth=False):
    me=bpy.data.meshes.new(name)
    me.from_pydata([v(*p) for p in verts],[],faces)
    me.update()
    me.materials.append(mat)
    o=add(name,me,group,pos,rotation,parent)
    if smooth:
        for f in me.polygons:f.use_smooth=True
        me.polygons[-1].use_smooth=me.polygons[-2].use_smooth=False
    if bevel:
        m=o.modifiers.new('Edge radius','BEVEL')
        m.width=S*bevel
        m.segments=5
        m.limit_method='ANGLE'
        m.harden_normals=True
        normals=o.modifiers.new('Weighted highlights','WEIGHTED_NORMAL')
        normals.keep_sharp=True
    return o

def loft(name,sections,material,group,pos,rotation=I,parent=root,bevel=0,smooth=True):
    n=len(sections[0])
    verts=[]; faces=[]
    for i,row in enumerate(sections):
        verts.extend(row)
        if i:
            k=n*(i-1)
            for j in range(n):
                a,b=k+j,k+(j+1)%n
                faces.append((a,b,b+n,a+n))
    count=len(verts)
    faces.extend([tuple(reversed(range(n))),tuple(range(count-n,count))])
    return mesh(name,verts,faces,material,group,pos,rotation,parent,bevel,smooth)

def prism(name,outline,d,material,group,pos,rotation=I,parent=root,b=0):
    return loft(name,[[(x,y,z) for x,y in outline] for z in (-d/2,d/2)],
                material,group,pos,rotation,parent,b,False)
def box(name,w,h,d,material,group,pos,rotation=I,parent=root,b=0):
    a,e=w/2,h/2
    return prism(name,[(-a,-e),(a,-e),(a,e),(-a,e)],d,material,group,pos,rotation,parent,b)
def spin(name,profile,material,group,pos,rotation=I,parent=root,n=80,teeth=None):
    rows=[]
    for r,z,*mult in profile:
        ring=[]
        for i in range(n):
            a=i*2*pi/n
            radius=r+(mult[0]*teeth[i%len(teeth)] if mult else 0)
            ring.append((cos(a)*radius,sin(a)*radius,z))
        rows.append(ring)
    return loft(name,rows,material,group,pos,rotation,parent,smooth=(n>8))
def disc(name,r,d,material,group,pos,rotation=I,parent=root,b=.35,n=72):
    a=min(b,d*.45)
    return spin(name,[(r-a,0),(r,.9*a),(r,d-a),(r-a,d)],material,group,pos,rotation,parent,n)
def round_rect(w,h,r,z):
    corners=[]
    for k,(x,y) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
        for j in range(7):
            angle=(k+j/6)*pi/2
            corners.append(((w*.5-r)*x+cos(angle)*r,(h*.5-r)*y+sin(angle)*r,z))
    return corners

def color(hexstr):
    a=[int(hexstr[i:i+2],16)/255 for i in range(0,6,2)]
    return tuple((x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4) for x in a)+(1,)
def shader(m): return next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
def node(m,t,x,y):
    o=m.node_tree.nodes.new('ShaderNode'+t)
    o.location=(x,y)
    return o
def join(m,a,o,b,i): m.node_tree.links.new(a.outputs[o],b.inputs[i])
def mat(name,c,rough=.42,metal=0,coat=0,grain=0,gscale=140):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    bs=shader(m)
    m.diffuse_color=color(c)
    for k,value in {'Base Color':color(c),'Roughness':rough,'Metallic':metal,'Coat Weight':coat,'Coat Roughness':.20}.items():
        bs.inputs[k].default_value=value
    if grain:
        tc=node(m,'TexCoord',-1350,-60)
        tex=node(m,'TexNoise',-1070,-60)
        tex.inputs['Scale'].default_value=gscale
        tex.inputs['Detail'].default_value=2.4
        join(m,tc,'Object',tex,'Vector')
        bump=node(m,'Bump',-500,0)
        bump.inputs['Strength'].default_value=grain
        bump.inputs['Distance'].default_value=.0014
        join(m,tex,'Fac',bump,'Height')
        join(m,bump,'Normal',bs,'Normal')
        vary=node(m,'MapRange',-770,-180)
        vary.inputs['To Min'].default_value=rough-.08
        vary.inputs['To Max'].default_value=rough+.08
        join(m,tex,'Fac',vary,0)
        join(m,vary,0,bs,'Roughness')
    return m

paint=mat('Enamel · charcoal','28292B',.55,.28,.025,.29,114)
base=mat('Chassis · powder coated','161719',.49,.3,.015,.27)
cheek=mat('End caps · black textured ABS','18181A',.40,.01,.08,.32,84)
shadow=mat('Recess · flocking','060506',.83)
rubber=mat('Rubber · EPDM','0E0E0F',.61,0,0,.22)
body=mat('Knob · black ABS','111113',.30,.02,.125,.08)
rim=mat('Knob skirt · satin','1E1D1E',.34,.02,.04,.12)
index=mat('Marker · carbon','080709',.43)
ink=mat('Legend · charcoal','1B1919',.48,.04)
ivory=mat('ABS · bone','ECE7D6',.30,0,.15,.1)
silver=mat('ABS · warm silver','C4C1B5',.31,.11,.1,.11)
orange=mat('Dial · mandarin','FF6510',.31,.015,.15,.11)
switch=mat('Slider · graphite','343435',.32,.035,.08,.09)
bolt=mat('Fasteners · gunmetal','555456',.29,.82,0,.14)
chrome=mat('Connectors · nickel','B9B9B5',.235,.96)
polished=mat('Connectors · chrome','DFDCD8',.18,.92)
porcelain=mat('Text · off white','EEEAE0',.55)
lens=mat('LED · off','620C07',.24,.03,.6)
live=mat('LED · illuminated','E82D06',.24,.025,.50)
lit=shader(live)
lit.inputs['Emission Color'].default_value=color('FF2105')
angle=node(live,'LayerWeight',-920,150)
falloff=node(live,'MapRange',-580,130)
falloff.inputs['From Min'].default_value=.05
falloff.inputs['From Max'].default_value=.5
falloff.inputs['To Min'].default_value=10
falloff.inputs['To Max'].default_value=.35
join(live,angle,'Facing',falloff,'Value')
join(live,falloff,0,lit,'Emission Strength')
digit=mat('Display · red phosphor','EF260C',.27,.03,.14)
shader(digit).inputs['Emission Color'].default_value=color('FF2306')
shader(digit).inputs['Emission Strength'].default_value=3.9
smoke=mat('Display · smoked acrylic','21090D',.27,.06,.17)
off=mat('Display · unlit','401714',.3,.03,.09)
keys=[mat('Keys · '+name,c,.31,.01,.145,.12) for name,c in (
    ('vermilion','FB240D'),('tangerine','FF6109'),('saffron','FFC400'),('ivory','F0EBD9'))]
font=bpy.data.fonts.load(str(ROOT/'assets/fonts/InstrumentSans-Bold.ttf'))
font.pack()
def label(text,group,parent,pos,sz,material=ink,spacing=1,maxw=None):
    c=bpy.data.curves.new(text,'FONT')
    c.font=font
    c.body=text
    c.align_x='CENTER';c.align_y='CENTER'
    c.size=S*sz
    c.space_character=spacing
    c.resolution_u=5
    c.offset=.18*S
    c.materials.append(material)
    o=add(text,c,group,pos,I,parent)
    if maxw:
        bpy.context.view_layer.update()
        if o.dimensions.x>maxw*S:c.size*=maxw*S/o.dimensions.x
    return o

def screws(group,parent,pos,r=6.7,rotation=I):
    disc('Countersink',r*1.25,1.05,shadow,group,pos,rotation,parent,n=48)
    spin('Cross head screw',[(r,.8),(r,1.6),(.88*r,2.35),(.6*r,2.88),(.3*r,3.14)],bolt,group,pos,rotation,parent,48)
    angle=rng.uniform(0,90)
    for i in range(2):
        box('Cross slot',r*.23,r*1.26,.48,shadow,group,pos+rotation@v(0,0,3.10),rotation@rot(angle+90*i),parent,.15)

# Wedge case, folded returns, rubber mounts and black injection-molded end caps.
side=Matrix(((0,0,1),(1,0,0),(0,1,0)))
bound=H/2*cos(radians(6))
front=192-H/2*sin(radians(6))
back=192+H/2*sin(radians(6))
shell=[(-bound+3,28),(bound-3,28),(bound-3,back-5),(-bound+3,front-5)]
prism('Folded chassis',shell,1695,base,housing,v(0,0,0),side,b=5)
box('Base plate',1695,904,10,base,housing,v(0,0,24),b=3)
for q in (-1,1):
    outline=[(-bound-2,45),(-bound+15,22),(bound-19,22),(bound+2,44),(bound+2,back-8),
             (bound-8,back+8),(-bound+10,front+8),(-bound-2,front-5)]
    prism('ABS cheek '+('L' if q<0 else 'R'),outline,52,cheek,housing,v(q*874,0,0),side,b=7)
    box('End cap reveal',5,923,12,shadow,housing,v(q*847,0,-4),I,face,1.3)
    for y in (-358,358):
        screws(housing,root,v(q*900,y,83),8,rot(q*90,'Y'))
    for y in (-360,360):
        pt=v(q*773,y,19)
        spin('Shock mount',[(38,0),(38,4),(33,17),(30,19),(12,19),(11,16)],rubber,housing,pt,rot(180,'X'))
        screws(housing,root,pt-v(0,0,15),7,rot(180,'X'))
box('Front return',1691,7,113,paint,housing,v(0,-bound,front-58),b=3)
box('Cover seam',1690,2,3,shadow,housing,v(0,-bound-3,front-90),b=.8)
deck=box('Screen printed steel',1690,930,10,paint,housing,v(0,0,-5),I,face,3.5)
for x in (70,900,1730):
    for y in (21 if x==900 else 29,892): screws(housing,face,xy(x,y))

# Packed screen print uses object-space generated coordinates over the flat deck.
print_file=HERE/'print.png'
if print_file.exists():
    screen=paint.copy()
    screen.name='Faceplate · packed screen print'
    deck.data.materials[0]=screen
    im=bpy.data.images.load(str(print_file))
    im.name='TR-808 · panel legends'
    im.pack()
    coords=node(screen,'TexCoord',-1540,920)
    transform=node(screen,'VectorMath',-1290,920)
    transform.operation='MULTIPLY_ADD'
    transform.inputs[1].default_value=(1690/1800,1,0)
    transform.inputs[2].default_value=(55/1800,0,0)
    img=node(screen,'TexImage',-1030,920)
    img.image=im
    join(screen,coords,'Generated',transform,0)
    join(screen,transform,0,img,0)
    bs=shader(screen)
    tint=node(screen,'Mix',-550,920)
    tint.data_type='RGBA'
    next(k for k in tint.inputs if k.identifier=='A_Color').default_value=color('28292B')
    join(screen,img,'Alpha',tint,0)
    join(screen,img,'Color',tint,7)
    join(screen,tint,2,bs,'Base Color')
    metal=node(screen,'MapRange',-550,540)
    metal.inputs['To Min'].default_value=.28
    metal.inputs['To Max'].default_value=.03
    join(screen,img,'Alpha',metal,0)
    join(screen,metal,0,bs,'Metallic')
elif args.save:
    raise FileNotFoundError('Generate print.png before saving the final project')

def led(name,group,parent,pos,r,on):
    disc(name+' · grommet',r*1.21,r*.24,shadow,group,pos,I,parent,n=48)
    return spin(name+' · ruby lens',[(r,.1*r),(r,.25*r),(.92*r,.46*r),
        (.74*r,.63*r),(.5*r,.75*r),(.26*r,.81*r),(.08*r,.835*r)],
        live if on else lens,group,pos,I,parent,n=48)

def dial(name,x,y,d,angle,cap,large=False):
    # Separate shafts and moving parts. All visible flutes are modeled.
    p=xy(x,y)
    q=d/59
    h=q**.19 if large else q**.59
    def profile(points):
        return [(r*q,z*h,*[e*q for e in more]) for r,z,*more in points]
    disc(name+' · washer',28*q,5.5*h,rubber,controls,p,I,face,b=1)
    knob=pivot(name,controls,p,rot(angle),face)
    knob['angle_range']='-140° … +140°'
    spin('Skirt',profile([(26,2),(28,3),(29,4),(29.4,6),(29.25,8.2),(28.9,9),(26,10)]),
         rim,controls,v(0,0,0),I,knob)
    spin('Knurled barrel',profile([(26.6,8.4,.4),(26.6,9.4,1),(25.6,31,1),(25.3,32.8,.93),
        (24.6,34,.4),(24,34.3,.0),(22.4,34.3,.0)]),body,controls,v(0,0,0),I,knob,
        360 if large else 192,[0,.17,1.26,1.67,1.64,.85])
    spin('Upper bead',profile([(23.4,33.8),(23.35,34.3),(22.8,34.9),(21.6,35.02),(20,34.5)]),
        rim,controls,v(0,0,0),I,knob)
    if large:
        spin('Knob face',profile([(21.8,34.4),(21.5,34.9),(21,35.16),(20.4,35.16),(19.95,34.8),
            (19.5,34.8),(19.1,35),(18.6,35.25),(.25,35.35)]),body,controls,v(0,0,0),I,knob)
        box('Ivory index',2.75*q,14.5*q,.61*h,ivory,controls,v(0,16.1*q,35.43*h),I,knob,.29*h)
        box('Index lip',2.75*q,3.42*q,.46*h,ivory,controls,v(0,24.42*q,34.23*h),rot(-24,'X'),knob,.19*h)
    else:
        spin('Insert',profile([(20.4,34.4),(20.18,35.04),(19.42,35.9),(18.3,36.3),
            (17,36.38),(16,36.41),(.3,36.58)]),cap,controls,v(0,0,0),I,knob)
        box('Black index',3.1*q,17.9*q,.65*h,index,controls,v(0,9.9*q,36.55*h),I,knob,.29*h)

def slider(x,y,name):
    well=pivot(name,switches,xy(x,y),I,face)
    box('Track',27,50,3,shadow,switches,v(0,0,.65),I,well,1.4)
    box('Guide',19,47,2,rim,switches,v(0,0,1.65),I,well,.92)
    box('Slot',7.8,45,2,shadow,switches,v(0,0,1.86),I,well,.92)
    handle=pivot('Slider',switches,v(0,-11,0),I,well)
    box('Stem',8,12,6,bolt,switches,v(0,0,4.5),I,handle,.93)
    box('Plastic grip',33,19,11,switch,switches,v(0,0,9.7),I,handle,2)
    for j in (-1,0,1):
        box('Rib',29,2.3,2.3,rim,switches,v(0,j*5,15.25),I,handle,1)

def key(name,x,y,w,h,depth,material,group,legend='',sz=17,textmat=ink):
    # Successive rectangular sections give a slightly tapered body and a rounded shoulder.
    p=xy(x,y)
    corners=4.8 if depth>13 else 3.4
    box('Key well · '+name,w+5,h+5,5,shadow,group,p,I,face,2.4)
    obj=pivot(name,group,p,I,face)
    sections=[round_rect(w-1,h-1,corners,.4),round_rect(w,h,corners,2.5),
              round_rect(w-1.65,h-1.65,corners,depth-3.25),round_rect(w-2.2,h-2.2,corners,depth-1.7),
              round_rect(w-3.2,h-3.2,corners-.6,depth-.7),round_rect(w-4.9,h-4.9,corners-1.2,depth-.2),
              round_rect(w-6.1,h-6.1,corners-1.6,depth)]
    loft(name+' · keycap',sections,material,group,v(0,0,0),I,obj)
    if legend: label(legend,group,obj,v(0,.15,depth+.055),sz,textmat,maxw=w-10)
    return obj

names=['ACCENT','BASS DRUM','SNARE','LOW TOM','MID TOM','HI TOM',
       'RIM SHOT','HAND CLAP','COW BELL','CYMBAL','OPEN HAT','CLSD HAT']
def val(idx): return 140-280*defaults[idx]
for i,name in enumerate(names):
    x=462.5+109*i
    dial(name+' · LEVEL',x,187,59,val(22 if not i else i-1),orange)
    if i in (1,2,3,4,5,9,10):
        idx={1:11,2:13,3:15,4:16,5:17,9:18,10:20}[i]
        title='TUNING' if i in (3,4,5) else 'DECAY' if i==10 else 'TONE'
        dial(name+' · '+title,x,303,57,val(idx),ivory)
    if i in (1,2,9):
        idx={1:12,2:14,9:19}[i]
        dial(name+' · '+('SNAPPY' if i==2 else 'DECAY'),x,419,57,val(idx),ivory)
    if 3<=i<=7: slider(x,419,name+' · VOICE')
    key(name,x,508,103,42,9,orange if i==1 else ivory,channels,name,19)
dial('TEMPO',241,257,145,37,None,True)
dial('SWING',161,455,82,140-280*.16,None,True)
dial('MASTER VOLUME',321,455,82,val(21),None,True)
# Optical tempo display with seven-segment masks, one mesh per segment.
display=pivot('Tempo · 112 BPM',controls,xy(241,147),I,face)
box('Display bezel',122,58,9,body,controls,v(0,0,1),I,display,4.2)
box('Black gasket',118,54,5,index,controls,v(0,0,4.3),I,display,2.42)
box('Display window',112,49,2,smoke,controls,v(0,0,6.05),I,display,.9)
segments=[(0,16,0),(9,8,90),(9,-8,90),(0,-16,0),(-9,-8,90),(-9,8,90),(0,0,0)]
for k,numeral in enumerate([1,1,2]):
    for j,(a,b,theta) in enumerate(segments):
        on=j in ({1,2} if numeral==1 else {0,1,3,4,6})
        length=7.35 if theta else 8.44
        shape=[(-length,0),(-length+2,-1.9),(length-2,-1.9),(length,0),(length-2,1.9),(-length+2,1.9)]
        prism('Display · segment',shape,.35,digit if on else off,controls,v((k-1)*31+a,b,7.21),rot(theta),display,.1)

power=pivot('POWER',switches,xy(145,61),I,face)
box('Cutout',80,38,6,shadow,switches,v(0,0,.5),I,power,2.7)
box('Frame',78,35.7,7,body,switches,v(0,0,2),I,power,2.5)
box('Rocker well',72,31,4,shadow,switches,v(0,0,4),I,power,1.6)
actuator=pivot('Switch',switches,v(0,0,9.6),rot(10,'Y'),power)
box('Rocker',68,28.5,14,switch,switches,v(0,0,0),I,actuator,2.4)
for i in range(-4,5):
    box('Rib',2.2,24.5,2.3,body,switches,v(i*6.5,0,7),I,actuator,1.02)
led('Pilot light',switches,face,xy(206,61),7.5,True)
for i in range(16):
    o=key('Step %02d'%(i+1),391+85*i,760,70,119,21,keys[i//4],steps)
    led('Step %02d'%(i+1),steps,o,v(0,32,21),6.5,i+1 in (1,4,7,9,11,15))
for x,txt in [(132,'A'),(201,'A/B'),(270,'B')]:
    key('Variation '+txt,x,610,61,40,10,orange if x==132 else ivory,transport,txt,23)
start=key('Transport',200,760,176,108,18,silver,transport,'START / STOP',26)
for i in (-4,-3,-2,-1,1,2,3,4):
    box('Grip line',151,.92,.63,switch,transport,v(0,(18 if i>0 else -18)+i*5,18.11),I,start,.25)
key('Tap tempo',132,859,84,38,11,ivory,transport,'TAP',20)
key('Clear track',270,859,84,38,11,keys[0],transport,'CLEAR',20,porcelain)

# Rear panel. Coordinates below are local to the rear elevation, looking at its jacks.
R=Matrix(((-1,0,0),(0,0,1),(0,1,0)))
io=pivot('Rear elevation',rear,v(0,bound,131),R,root)
box('Rear steel',1691,214,10,paint,rear,v(0,0,-5),I,io,3.5)
for x in (-814,0,814):
    for y in (-86,86):screws(rear,io,v(x,y,0))
def rear_text(txt,x,y,size=15):
    label(txt,rear,io,v(x,y,.05),size,porcelain,1.09)
def jack(name,x):
    disc('Insulator',26.3,2.7,rubber,rear,v(x,7,.05),I,io,1)
    disc('Nickel washer',24.4,2.5,chrome,rear,v(x,7,2.3),I,io,.8)
    disc('Hex collar',23.6,7,polished,rear,v(x,7,4.6),I,io,.8,6)
    spin('Socket · '+name,[(16,8),(16.5,9),(16.5,15),(15.6,16.7),(14.6,17),
         (12.3,17),(11.2,16.3),(10.6,14),(10.6,10)],chrome,rear,v(x,7,0),I,io)
    disc('Jack interior',10.7,.6,shadow,rear,v(x,7,11.3),I,io)
    rear_text(name,x,-35,14)
x=-774
for title,ports in [('MASTER OUT',['HI','LO']), ('MULTI OUT',['CH','OH','CY','CB','CP','RS','HT','MT','LT','SD','BD']),
                    ('TRIGGER OUT',['CB','CP','AC']),('PEDAL SW',['START/STOP','FILL-IN'])]:
    mid=x+37*(len(ports)-1)
    rear_text(title,mid,64,16)
    for j,port in enumerate(ports):
        jack(port,x)
        x+=74
    box('Separator',1.25,141,.28,porcelain,rear,v(x-21,12,0),I,io)
    x+=32
rear_text('SYNC',693,64,16)
disc('DIN mounting cup',35,6,body,rear,v(667,7,0),I,io,2)
disc('Shield',30,3.5,chrome,rear,v(667,7,5),I,io,.9)
disc('DIN socket',24,.9,rubber,rear,v(667,7,8),I,io)
for j in range(5):
    a=j*pi/4
    pos=v(667+16*cos(a),7-16*sin(a),8.8)
    disc('DIN surround',3.9,.7,bolt,rear,pos,I,io,.25,28)
    disc('DIN cavity',2.7,.35,shadow,rear,pos+v(0,0,.6),I,io,.1,28)
box('Mode slot',22,48,3,shadow,rear,v(739,8,0),I,io,1)
box('Mode switch',17,18,16,switch,rear,v(739,17,7),I,io,1.5)
rear_text('IN',776,20,12);rear_text('OUT',776,-6,12)
rear_text('TR-808      /      RHYTHM COMPOSER',0,-61,13)

# Studio. Large soft sources supply the diffuse gradients. Narrow cards catch the bevels.
floor_mat=mat('Studio · graphite sweep','303238',.65,.01,0,.09,63)
floor=box('Sweep',30000,30000,8,floor_mat,studio,v(0,0,-4),parent=None)
s.world=bpy.data.worlds.new('Ambient')
s.world.use_nodes=True
world=next(n for n in s.world.node_tree.nodes if n.type=='BACKGROUND')
world.inputs['Color'].default_value=(.29,.32,.37,1)
world.inputs['Strength'].default_value=.33
def light(name,at,aim,size,power,tint=(1,1,1),diffuse=True,glossy=True):
    data=bpy.data.lights.new(name,'AREA')
    data.shape='RECTANGLE'
    data.size,data.size_y=size
    data.energy=power
    data.color=tint
    o=add(name,data,studio,at)
    o.rotation_euler=(Vector(aim)-Vector(at)).to_track_quat('-Z','Y').to_euler()
    o.visible_diffuse=diffuse
    o.visible_glossy=glossy
    return o
light('Softbox · key',(-9,2.7,14),(-1,0,1.8),(7.4,6.7),2550,(1,.95,.89),glossy=False)
light('Softbox · fill',(6,-6,11),(1,-2,1.8),(10,5.5),940,(.86,.93,1),glossy=False)
light('Rake · rear right',(10,7,6),(4,2,2),(3,10),500,(.73,.85,1))
light('Rim · back',(-2,8,5),(-1,2,1),(17,.75),790,(.87,.93,1),diffuse=False)
light('Rim · left',(-12,-1,8),(-4,1,2),(2.3,8),820,(1,.98,.94),diffuse=False)
light('Crown',(2,7,16),(0,0,1),(13,2.2),880,(1,.965,.90),diffuse=False)
light('Silhouette · front rail',(1,-10,2.8),(0,-4,1),(16,.57),190,(1,.91,.82))
light('Contacts · rear',(-4,11,4),(0,4,1),(6,1.6),310,(.86,.91,1))
def photo(name,pos,aim,lens):
    cam=add(name,bpy.data.cameras.new(name),cameras,pos)
    cam.rotation_euler=(Vector(aim)-Vector(pos)).to_track_quat('-Z','Y').to_euler()
    cam.data.lens=lens
    cam.data.clip_end=500
    return cam
hero=photo('01 · Rhythm Composer',(-7,-21.5,29),(-.28,-.65,1.4),55)
detail=photo('02 · Drum voices',(5.8,-3.5,6.7),(1.6,1,1.98),49)
back_view=photo('03 · Connections',(4.9,24,7),(0,1.45,1.35),44)
ortho=add('04 · Top',bpy.data.cameras.new('Orthographic'),cameras,top(900,465,4000),P)
ortho.data.type='ORTHO'
ortho.data.ortho_scale=W*S
views={'hero':hero,'detail':detail,'rear':back_view,'top':ortho,'base':ortho}
# A clean orthographic plate for the software UI. Every moving mark is drawn live.
dynamic=[ob for ob in s.objects if ob.type=='FONT' or ob.name.startswith(
    ('Black index','Ivory index','Index lip','Display · segment'))
    or (ob.parent and ob.parent.name.startswith('Slider'))]
swaps=[(ob,ob.active_material,lens) for ob in s.objects if ob.active_material==live]
swaps += [(ob,orange,ivory) for group in (channels,transport) for ob in group.objects if ob.active_material==orange]
swaps += [(deck,deck.active_material,paint)]
def set_view(name):
    flat=name in ('top','base')
    clean=name=='base'
    rear.hide_render=flat
    for ob in dynamic:ob.hide_render=clean
    for ob,full,neutral in swaps:ob.active_material=neutral if clean else full
    floor.hide_render=flat
    s.camera=views[name]
    s.render.resolution_x=args.width
    s.render.resolution_y=round(args.width*(H/W if flat else 9/16 if name=='rear' else 2/3))
    s.render.film_transparent=flat
    s.render.image_settings.color_mode='RGBA' if flat else 'RGB'

set_view('hero')
s.render.filepath='//previews/TR-808 hero.png'
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            a=area.spaces.active
            a.overlay.show_overlays=False
            a.region_3d.view_perspective='CAMERA'
            a.region_3d.view_camera_zoom=8
            a.clip_end=500
            a.shading.type='SOLID'
            a.shading.light='STUDIO'
            a.shading.color_type='MATERIAL'
            a.shading.show_cavity=True
            a.shading.cavity_type='WORLD'
print('Built',len(s.objects),'objects and',len(bpy.data.materials),'materials.',flush=True)
if args.save:
    (ROOT/'dist/previews').mkdir(parents=True,exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'dist/TR-808.blend'),compress=True)
for name in filter(None,args.render.split(',')):
    set_view(name)
    dest=ROOT/'dist/previews'/('TR-808 '+name+'.png') if args.save and name!='base' else TEMP/(name+'.png')
    s.render.filepath=str(dest)
    bpy.ops.render.render(write_still=True)
