"""Parametric, orthographic instrument. Render layers with Blender in a new, background process.
Coordinates in panel.json are shared with the accessible hit surface, in 1/1800ths of the case.
"""
import bpy, json, math, os, sys, random, argparse
from mathutils import Vector, Matrix
from math import sin, cos, tan, pi, radians, sqrt
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
G = json.loads((ROOT / 'model/panel.json').read_text())
cli = argparse.ArgumentParser()
cli.add_argument('--scale', type=float, default=1)
cli.add_argument('--samples', type=int, default=12)
cli.add_argument('--device', default='METAL')
cli.add_argument('--layers', default='body')
cli.add_argument('--out',default='.build/render')
cli.add_argument('--save', action='store_true')
cli.add_argument('--stills',default='',help='Optional comma-separated front,hero,detail,back when saving')
cli.add_argument('--look', default='AgX - Medium High Contrast')
args = cli.parse_args(sys.argv[sys.argv.index('--')+1:] if '--' in sys.argv else [])
out = ROOT / args.out
out.mkdir(parents=True, exist_ok=True)
rng = random.Random(1970)
W,H = G['width'],G['height']
spec=json.loads((ROOT/'dsp/params.json').read_text())
defaults={k:v[4] for k,v in spec.items()}
bpy.ops.wm.read_factory_settings(use_empty=True)
s = bpy.context.scene
s.render.engine = 'CYCLES'
s.render.film_transparent=True
s.cycles.samples=args.samples
s.cycles.use_denoising=True
s.cycles.use_adaptive_sampling=True
s.cycles.adaptive_threshold=.013
s.cycles.max_bounces=5
s.cycles.diffuse_bounces=2
s.cycles.glossy_bounces=3
s.cycles.transparent_max_bounces=4
s.cycles.sample_clamp_indirect=5
s.cycles.seed=2022
s.render.resolution_percentage=100
s.render.resolution_x=round(W*args.scale)
s.render.resolution_y=round(H*args.scale)
s.render.image_settings.file_format='PNG'
s.render.image_settings.color_mode='RGBA'
s.render.image_settings.color_depth='8'
s.render.image_settings.compression=10
s.view_settings.view_transform='AgX'
s.view_settings.look=args.look
s.view_settings.exposure=0
if args.device=='METAL':
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type='METAL'
    for d in prefs.get_devices_for_type('METAL'):
        d.use=(d.type=='METAL')
    s.cycles.device='GPU'
S=.01
def vec(x,y,z=0):return Vector((S*x,S*y,S*z))
def at(x,y,z=0):return vec(x-900,H/2-y,z)
def collection(name):
    c=bpy.data.collections.new(name)
    s.collection.children.link(c)
    return c
case=collection('01  •  Walnut cabinet')
face=collection('02  •  Control panel')
dials=collection('03  •  Bakelite dials')
switches=collection('04  •  Rockers')
keybed=collection('05  •  Keyboard')
leftHand=collection('06  •  Left hand controllers')
studio=collection('07  •  Softboxes')
silk=collection('08  •  Silkscreen')
def link(o,c):
    c.objects.link(o)
    return o

# Material nodes use scene-linear reflectances.
def color(h):
    if not isinstance(h,str):return (*h,1) if len(h)==3 else h
    v=[int(h[i:i+2],16)/255 for i in (0,2,4)]
    return tuple(x/12.92 if x<=.04045 else ((x+.055)/1.055)**2.4 for x in v)+(1,)
def shader(m):
    return next(n for n in m.node_tree.nodes if n.type=='BSDF_PRINCIPLED')
def node(m,t,x=-350,y=0):
    a=m.node_tree.nodes.new('ShaderNode'+t)
    a.location=(x,y)
    return a
def join(m,a,o,b,i):
    m.node_tree.links.new(a.outputs[o],b.inputs[i])
def mat(name,col,rough=.4,metal=0,coat=0,bump=0):
    m=bpy.data.materials.new(name)
    m.use_nodes=True
    p=shader(m)
    for k,v in {'Base Color':color(col),'Metallic':metal,'Roughness':rough,'Coat Weight':coat,'Coat Roughness':.24}.items():p.inputs[k].default_value=v
    m.diffuse_color=color(col)
    if bump:
        t=node(m,'TexCoord',-1000,120)
        n=node(m,'TexNoise',-740,120)
        n.inputs['Scale'].default_value=82
        n.inputs['Detail'].default_value=2
        join(m,t,'Object',n,'Vector')
        b=node(m,'Bump')
        b.inputs['Strength'].default_value=bump
        b.inputs['Distance'].default_value=.001
        join(m,n,'Fac',b,'Height')
        join(m,b,'Normal',p,'Normal')
    return m

def grain(name,seed,vertical=False,darker=1):
    m=mat(name,'8C4F2F',.454,0,.065)
    p=shader(m)
    tc=node(m,'TexCoord',-1520,200)
    def scaled(src,output,v,x,y):
        a=node(m,'VectorMath',x,y)
        a.operation='MULTIPLY'
        a.inputs[1].default_value=v
        join(m,src,output,a,0)
        return a
    def noise(src,k,detail=.8,rough=.5,x=-1150,y=0):
        n=node(m,'TexNoise',x,y); n.noise_dimensions='4D'
        for key,value in {'Scale':k,'Detail':detail,'W':seed,'Roughness':rough}.items():n.inputs[key].default_value=value
        join(m,src,0,n,'Vector')
        return n
    sc=scaled(tc,'Object',(.29,.13,3.7) if vertical else (.25,3.6,1.68),-1390,150)
    wave=noise(sc,.97,3,.43,-1150,360)
    warp=scaled(wave,'Color',(.83,.59,.76),-950,420)
    add=node(m,'VectorMath',-760,390);add.operation='ADD'
    join(m,warp,0,add,0);join(m,sc,0,add,1)
    stripes=scaled(add,0,(.57,.23,1.73) if vertical else (.32,1.53,1.42),-580,360)
    fine=noise(stripes,13,3,.57,-360,360)
    pores=noise(stripes,66,2,.53,-400,-270)
    grainLines=scaled(add,0,(.15,.12,4.1) if vertical else (.086,3.4,1),-700,-500)
    pores2=noise(grainLines,11,2,.5,-330,-490)
    streak=node(m,'ValToRGB',-120,-390)
    streak.color_ramp.elements[0].position=.263;streak.color_ramp.elements[0].color=color('35170E')
    streak.color_ramp.elements[1].position=.51
    join(m,pores2,0,streak,0)
    base=noise(add,2.76,3.5,.6,-530,110)
    mix=node(m,'MixRGB',-90,210);mix.inputs[0].default_value=.445
    join(m,fine,0,mix,1);join(m,base,0,mix,2)
    ramp=node(m,'ValToRGB',120,210)
    ramp.color_ramp.elements.remove(ramp.color_ramp.elements[1])
    for i,(k,c) in enumerate([(.19,'2B1004'),(.363,'471A08'),(.475,'6D3012'),(.554,'99512A'),(.665,'C58858'),(.83,'D79966')]):
        e=ramp.color_ramp.elements.new(k) if i else ramp.color_ramp.elements[0]
        e.position=k;e.color=tuple(x*darker for x in color(c)[:3])+(1,)
    join(m,mix,0,ramp,0)
    stipple=node(m,'MixRGB',395,220);stipple.blend_type='MULTIPLY';stipple.inputs[0].default_value=.67
    join(m,ramp,0,stipple,1);join(m,pores,0,stipple,2)
    veins=node(m,'MixRGB',456,-244);veins.blend_type='MULTIPLY';veins.inputs[0].default_value=.42
    join(m,stipple,0,veins,1);join(m,streak,0,veins,2)
    join(m,veins,0,p,'Base Color')
    b=node(m,'Bump',300,-60);b.inputs['Strength'].default_value=.32;b.inputs['Distance'].default_value=.0034
    join(m,pores,0,b,'Height');join(m,b,'Normal',p,'Normal')
    p.location=(670,240)
    next(n for n in m.node_tree.nodes if n.type=='OUTPUT_MATERIAL').location=(995,240)
    return m

walnut=grain('Walnut  /  hand rubbed',12.57)
upper=grain('Walnut  /  crown',2.53,False,.84)
cheeks=[grain('Walnut  /  %s cheek'%side,w,True) for side,w in [('left',16.5),('right',9.1)]]
panel=mat('Charcoal  /  powder coat','1C1C1E',.57,.42,0,.52)
flange=mat('Graphite  /  folded steel','17171A',.39,.39,0,.12)
rubber=mat('Shadow black','09090A',.76)
plastic=mat('Dial  /  molded phenolic','0C0C0D',.247,.1,.1,.09)
lip=mat('Dial skirt  /  satin','181718',.36,.04,.08,.08)
rim=mat('Black anodized rim','141415',.235,.57)
cap=mat('Dial  /  spun aluminium','BCBCBC',.354,.97)
shine=mat('Machined edge','D2D0C9',.25,.9)
chrome=mat('Chrome','959594',.2,.96)
bolt=mat('Gunmetal','575654',.28,.86)
ivory=mat('White keys  /  acrylic','F6F4EB',.235,0,.24)
black=mat('Black keys  /  ebony','0B0B0D',.246,.14,.125)
wheels=mat('Wheel  /  ivory ABS','E0DCCB',.39,0,.075)
shell=mat('Wheel well','111114',.32,.2)
felt=mat('Felt  /  oxblood','582219',.85)
white=mat('Silkscreen  /  warm white','E3E1D7',.64)
badge=mat('Nameplate  /  black brass','141314',.37,.5)
switchMat={k:mat('Rocker  /  '+k,c,.328,.045,.095,.063) for k,c in {'orange':'F15A0A','blue':'007AB3','ivory':'D7D2C3','black':'17171A'}.items()}
red=mat('Power lamp','94140A',.21,.13,.44)
unlit=mat('Overload jewel','510909',.27,.3,.21)
pin=mat('Brass bushing','B68B4A',.28,.86)
# Use radial tangents so the machining highlights remain fixed while the pointer moves.
aniso=shader(cap)
aniso.inputs['Anisotropic'].default_value=.88
aniso.inputs['Anisotropic Rotation'].default_value=.25
tangent=node(cap,'Tangent')
tangent.direction_type='RADIAL';tangent.axis='Z'
join(cap,tangent,'Tangent',aniso,'Tangent')

class Plane:
    def __init__(self,y,z,angle):
        self.y=y;self.z=z
        self.angle=-radians(angle);self.c=cos(self.angle)
        self.rot=Matrix.Rotation(self.angle,3,'X')
    def pt(self,x,y,d=0):
        return at(x,y,self.z+(self.y-y)*tan(self.angle)) + self.rot@vec(0,0,d)
    def center(self,x,y,d=0):return self.pt(x,y+d*sin(-self.angle),d)

P=Plane(469,0,10)
B=Plane(469,0,33)
K=Plane(556,24,36)
F=Plane(0,0,0)
def obj(name,verts,faces,m,c,pos,rot=None,bv=0,smooth=False,segments=4):
    me=bpy.data.meshes.new(name)
    me.from_pydata([vec(*v) for v in verts],[],faces)
    me.update()
    o=link(bpy.data.objects.new(name,me),c)
    o.location=pos
    if rot is not None:o.rotation_euler=rot.to_euler()
    me.materials.append(m)
    if smooth:
        for poly in me.polygons:poly.use_smooth=True
    if bv:
        mod=o.modifiers.new('Radiused edge','BEVEL')
        mod.width=bv*S;mod.segments=segments;mod.limit_method='ANGLE';mod.harden_normals=True
        n=o.modifiers.new('Weighted highlights','WEIGHTED_NORMAL')
        n.keep_sharp=True
    return o
def box(name,pos,w,h,d,m,c=case,bv=0,rot=None):
    a,b,t=w/2,h/2,d/2
    vertices=[(-a,-b,-t),(a,-b,-t),(a,b,-t),(-a,b,-t),(-a,-b,t),(a,-b,t),(a,b,t),(-a,b,t)]
    faces=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    return obj(name,vertices,faces,m,c,pos,rot,bv)
def slab(name,p,x,y,w,h,d,z,m,c=case,b=0):
    return box(name,p.pt(x,y,z-d/2),w,h/p.c,d,m,c,b,p.rot)
def turn(name,pos,rot,profile,m,c=dials,n=96,teeth=None,smooth=True,phase=0):
    vertices=[];faces=[]
    for i, (radius,z,*config) in enumerate(profile):
        for j in range(n):
            a=(j+phase)*2*pi/n
            r=radius
            if teeth and config:r+=teeth[j%len(teeth)]*config[0]
            vertices.append((r*cos(a),r*sin(a),z))
        if i:
            a=n*(i-1)
            faces.extend((a+j,a+(j+1)%n,a+n+(j+1)%n,a+n+j) for j in range(n))
    l=n*(len(profile)-1)
    faces.extend((tuple(reversed(range(n))),tuple(range(l,l+n))))
    o=obj(name,vertices,faces,m,c,pos,rot,smooth=smooth)
    o.data.polygons[-1].use_smooth=o.data.polygons[-2].use_smooth=False
    return o
def disk(name,pos,rot,r,t,m,c=dials,b=.5,n=96):
    return turn(name,pos,rot,[(r-b,0),(r,b),(r,t-b),(r-b,t)],m,c,n)
def poly3(name,pos,rot,shape,d,m,c,b=0):
    n=len(shape)
    vertices=[(x,y,-d/2) for x,y in shape]+[(x,y,d/2) for x,y in shape]
    faces=[tuple(reversed(range(n))),tuple(range(n,n*2))]+[(i,(i+1)%n,n+(i+1)%n,n+i) for i in range(n)]
    return obj(name,vertices,faces,m,c,pos,rot,b,segments=5)
def plus(x,y,plane=P,c=face,r=6,z=0):
    a=rng.uniform(0,pi/2)
    pos=plane.pt(x,y,z)
    disk('Countersink',pos,plane.rot,r+1.3,1,rubber,c)
    turn('Phillips head',pos,plane.rot,[(r,.4),(r-.25,1.1),(r-.8,1.8),(r*.7,2.23),(r*.41,2.46)],bolt,c,40)
    for i in range(2):
        box('Cross slot',plane.pt(x,y,z+2.43),1.45,r*1.35,.35,rubber,c,.15,plane.rot@Matrix.Rotation(a+i*pi/2,3,'Z'))

# The cabinet comprises two solid cheeks, a rear rail, and a lower solid apron.
slab('Chassis',P,900,239,1730,440,55,-5,flange,b=4)
slab('Upper cross rail',P,900,13,1738,25,36,3,upper,b=4)
slab('Top lip',P,900,37,1734,24,8,1,flange,b=1.6)
slab('Faceplate',P,900,251,1682,409,8,0,panel,face,1.1)
slab('Lower chassis return',P,900,462,1728,13,17,0,flange,b=1.5)
for x in [49,1751]:
    slab('Metal end cap',P,x,249,21,439,20,2.4,flange,b=2)
for x in [98,463,899,1338,1702]:
    plus(x,36,r=5.8,z=1)
slab('Hinge',B,900,472,1736,13,28,-5,rubber,b=2)
slab('Horizontal hardwood',B,900,511,1736,80,37,0,walnut,b=5.5)
slab('Bed',K,900,710,1750,342,37,-35,flange,b=4)
slab('Key well',K,900,707,1740,352,39,-27,rubber,b=3)
slab('Felt strip',K,988,554,1540,11,13,3,felt,b=1)
slab('Front molding',K,900,880,1738,18,24,-10,upper,b=4)
slab('End molding',K,900,896,1730,5,12,-14,flange,b=1.2)
for i,x in enumerate([21,1779]):
    # X extrusion of a continuous shaped side profile in the camera's Y,Z plane.
    profile=[(448,-71),(448,-182),(-400,-182),(-448,239),(-448,264),(-424,273),
             (-115,58),(-95,54),(-30,10),(-8,9)]
    if args.save:
        # Extend the project model to the underside of the horizontal base.
        def yz(y,z):
            v=K.rot@Vector((0,y,z))
            return (v.y,v.z)
        profile[2:3]=[yz(468,-145),yz(-505,-145)]
    rot=Matrix(((0,0,1),(1,0,0),(0,1,0)))
    poly3('Solid walnut cheek',at(x,H/2,0),rot,profile,40,cheeks[i],case,5)

# Selector skirts, moving batons, serrated knobs. The indexing stripe is a separate part.
marks=[]
def dial(name,x,y,r,onLeft=False):
    plane=K if onLeft else P
    q=r/29
    a=plane.rot
    lift=8 if onLeft else 0
    if onLeft:y+=13
    base=plane.pt(x,y,lift)
    def pos(z):return base+a@vec(0,0,z*q)
    def shape(ps):return [tuple([v*q for v in row]) for row in ps]
    turn(name+' | bearing',base,a,shape([(27,-.2),(29,1),(29,3),(28,4)]),rubber)
    turn(name+' | skirt',base,a,shape([(28,2.2),(30,2.6),(31,3.55),(31,5.3),(30.5,6.2),(25.6,8.5),(25.6,10.7)]),lip)
    turn(name+' | grip',base,a,shape([(25.8,7,1),(26,9,1),(25.5,21,1),(25,23,1),(24.1,24.15,1),
                                (22.3,24.9,.45),(20.7,25,0)]),plastic,dials,216,[0,.17,.65,1.2,1.2,.52])
    turn(name+' | bead',base,a,shape([(20.8,24.4),(20.55,25.2),(20.1,25.6),(19.7,25.73),(19.3,25.4),(19.15,24.9)]),rim)
    disk(name+' | chamfer',pos(24.89),a,18.96*q,1.02*q,shine,dials,.43*q)
    disk(name+' | anodized insert',pos(25.57),a,18.42*q,.55*q,cap,dials,.24*q)
    marks.append((name,pos(24.58),a,r))
for name,(x,y,r) in G['knobs'].items():dial(name,x,y,r,name=='lfoRate')
selectors=[]
for i,(name,(x,y)) in enumerate(G['selectors'].items()):
    base=P.pt(x,y)
    rot=P.rot
    turn(name+' | shoulder',base,rot,[(29,.3),(31,1.3),(32.2,3),(32.2,7),(31,9),(29,10.4),(19.5,12.6),(17,15)],plastic)
    turn(name+' | ring',base,rot,[(31.5,3),(32.55,3.57),(32.55,4),(32,4.3)],rim)
    baton=[(-4,36),(-14,12),(-15,3),(-14,-7),(-18,-23),(-17,-27),(-8,-28),(8,-28),(17,-27),(18,-23),(14,-7),(15,3),(14,12),(4,36)]
    o=poly3(name+' | selector',P.pt(x,y,18),rot,baton,17,plastic,dials,2.1)
    stripe=poly3(name+' | index',P.pt(x,y,26.68),rot,[(-1.7,35),(-2,14),(2,14),(1.7,35)],.43,white,dials,.16)
    selectors.append((o,stripe,i))
    turn(name+' | cap surround',base,rot,[(14.8,23),(16,24),(16.2,26),(15.9,27.5),(15.1,28),(14,28.2)],rim)
    disk(name+' | polished edge',P.pt(x,y,27.5),rot,14.3,1.1,shine,dials,.47)
    disk(name+' | metal centre',P.pt(x,y,28.4),rot,13.7,.48,cap,dials,.18)

switchParts={}
for name,(x,y,kind,*v) in G['rockers'].items():
    plane=K if name in ('decay','glideOn') else P
    depth=8 if plane==K else 0
    if plane==K:y+=13
    base=plane.pt(x,y,depth)
    rot=plane.rot@Matrix.Rotation(pi/2 if v else 0,3,'Z')
    height=27 if plane==P else 31
    box(name+' | flange',base,68,height+5,6,rubber,switches,2,rot)
    box(name+' | bakelite bezel',plane.pt(x,y,2+depth),65,height+3,6,rim,switches,1.6,rot)
    box(name+' | well',plane.pt(x,y,5+depth),61.7,height,.7,rubber,switches,.33,rot)
    # Slanted, concave rocker, bevels on both ends catch the studio cards.
    cuts=[(-29.4,-7.5),(29.4,-7.5),(29.4,5),(28.3,5.96),(7,5.47),(5.55,5.95),(-5.55,5.95),(-7,5.47),(-28.3,5.96),(-29.4,5)]
    T=Matrix.Rotation(pi/2,3,'X')
    o=poly3(name+' | paddle',plane.pt(x,y,7.2+depth),rot@T,cuts,height-2.6,switchMat[kind],switches,1.28)
    switchParts[name]=(o,rot,T)

for j,(x,y) in enumerate([G['jack'],G['overload'],G['lamp']]):
    a=P.rot
    nm=['Headphones','Overdrive','Pilot light'][j]
    disk(nm+' | gasket',P.pt(x,y,0),a,[23,18,14][j],3,rubber,face,1)
    if j<2:
        disk(nm+' | hex nut',P.pt(x,y,2),a,[21.5,17.7][j],5,chrome,face,1,6)
        turn(nm+' | bushing',P.pt(x,y,4),a,[(15,0),(15.9,1),(15,4),(14.7,5.3),(14.1,5.6),(13,6),(11.2,5),(10.5,3.7),(10,3)],shine,face)
    if j==0:
        disk('Socket',P.pt(x,y,7.15),a,11.5,1.5,rubber,face)
        turn('Sleeve',P.pt(x,y,8),a,[(10.4,0),(10.4,.6),(9.9,.9),(9.3,.95),(8.7,.2)],bolt,face)
        disk('TRS aperture',P.pt(x,y,8.95),a,8.7,.5,shell,face,.15)
    else:
        disk(nm+' | lens seal',P.pt(x,y,7 if j==1 else 1.6),a,11.9,3,rim,face,.9)
        turn(nm+' | ruby lens',P.pt(x,y,9 if j==1 else 4),a,[(10,0),(10.4,2),(9.7,3.7),(8.1,5.4),(6.2,6.7),(3.4,7.43),(.2,7.8)],unlit if j==1 else red,face)
slab('Name plate  /  bright edge',B,1618,511,217,62,5.8,4.5,shine,b=3)
slab('Name plate  /  enamel',B,1618,510,214,59,4,5.1,badge,b=2)
slab('Wheel panel',K,136,714,190,317,20,8,panel,leftHand,3)
for x,y in [(55,678),(146,678),(58,814),(146,814),(57,855),(215,855)]:
    plus(x,y,K,leftHand,5.1,8)
for name,(x,y) in G['wheels'].items():
    box(name+' | slot',K.pt(x,y+6,7.8),32,192,6,shell,leftHand,2,K.rot)
    box(name+' | wheel well',K.pt(x,y+6,9.2),27,188,5,rubber,leftHand,1.4,K.rot)
    # The wheel rotates around X, with a ridged circumference.
    turn(name+' | serrated wheel',K.pt(x,y+5,-73),K.rot@Matrix.Rotation(pi/2,3,'Y'),[(110,-10.5,.18),(111,-9.5,1),(111,9.5,1),(110,10.5,.18)],wheels,leftHand,304,[0,.12,1.7,1.84])

key=G['keyboard']
kw=key['whiteWidth']
kn=key['x']
blackpos=[]
whitekeys=[];blackkeys=[]
for m in range(key['firstNote'],key['firstNote']+key['count']):
    n=m%12
    if n in [1,3,6,8,10]:
        dx={1:-4.55,3:4.55,6:-6.5,8:0,10:6.5}[n]
        blackpos.append((m,kn+dx))
    else:
        x=kn+kw/2
        o=slab('Key %d  /  natural'%m,K,x,701,kw-1.87,321,32,0,ivory,keybed,2.65)
        whitekeys.append((m,o))
        kn+=kw
for m,x in blackpos:
    rot=K.rot
    a=key['blackWidth']/2
    # Tapered, rounded nose and convex front bevel on the accidental keys.
    shape=[(-a,-125,-1),(a,-125,-1),(a,88,-1),(-a,88,-1),
           (-a+1.35,-116,24),(a-1.35,-116,24),(a-1.35,88,24),(-a+1.35,88,24)]
    sides=[(3,2,1,0),(4,5,6,7),(0,1,5,4),(1,2,6,5),(2,3,7,6),(3,0,4,7)]
    o=obj('Key %d  /  accidental'%m,shape,sides,black,keybed,K.pt(x,646,0),rot,2.6,segments=6)
    blackkeys.append((m,o))

s.world=bpy.data.worlds.new('Studio grey')
s.world.use_nodes=True
world=next(n for n in s.world.node_tree.nodes if n.type=='BACKGROUND')
world.inputs['Color'].default_value=(.295,.30,.32,1)
world.inputs['Strength'].default_value=.51
def light(name,position,target,power,width,height,tint):
    data=bpy.data.lights.new(name,'AREA')
    data.shape='RECTANGLE';data.energy=power;data.color=tint
    data.size=width;data.size_y=height
    o=link(bpy.data.objects.new(name,data),studio)
    o.location=position
    o.rotation_euler=(Vector(target)-Vector(position)).to_track_quat('-Z','Y').to_euler()
light('Broad key',(-9.8,11.15,13.4),(0,0,0),2520,8.6,5.38,(1,.961,.903))
light('Edge stripe',(13,3.1,7),(0,0,0),1210,3,12,(.91,.953,1))
light('Horizon',(0,8,1.6),(0,0,0),480,19,1.5,(1,.945,.865))
light('Ceiling softbox',(0,-11.8,8),(0,-1,0),614,13,3.1,(.98,.98,1))
light('Camera left',(-11,-4.7,3),(0,0,0),472,2,5.6,(.92,.945,1))
light('Key glints',(0,8.3,-.76),(0,-3,1),225,25,.68,(.96,.98,1))
cam=link(bpy.data.objects.new('Orthographic instrument',bpy.data.cameras.new('Studio camera')),studio)
cam.location=(0,0,42)
cam.data.type='ORTHO';cam.data.ortho_scale=18
s.camera=cam
s.render.use_persistent_data=True
def setpose(layer):
    on=layer in ('switch','index1','played')
    for m,o in blackkeys+whitekeys:
        if not o.get('rest'):
            o['rest']=list(o.location)
        is_black=m%12 in (1,3,6,8,10)
        move = layer=='ebony' if is_black else layer==('natural'+str([n for n,_ in whitekeys].index(m)%2))
        drop=(12 if is_black else 20) if move else 0
        dist=235 if is_black else 391
        o.location=Vector(o['rest'])+K.rot@vec(0,0,-drop/2)
        o.rotation_euler=(K.rot@Matrix.Rotation(math.atan(drop/dist),3,'X')).to_euler()
    for name,(o,rot,T) in switchParts.items():
        st=bool(defaults[name]) if layer=='played' else on
        if name=='pink':st=not st
        o.rotation_euler=(rot@Matrix.Rotation(radians(13 if st else -13),3,'Y')@T).to_euler()
    for idx,(o,stripe,i) in enumerate(selectors):
        a=(int(defaults[list(G['selectors'])[i]]) if layer=='played' else (int(layer[-1]) if layer.startswith('index') else 0))
        for el in [o,stripe]:
            el.rotation_euler=(P.rot@Matrix.Rotation(radians(90-36*a),3,'Z')).to_euler()
def render(layer):
    setpose(layer)
    s.render.filepath=str(out/(layer+'.png'))
    bpy.ops.render.render(write_still=True)
for layer in args.layers.split(','):
    if layer:render(layer)
if args.save:
    setpose('played')
    s.render.use_persistent_data=False
    s.render.filepath='//Model D.png'
    s.render.resolution_x=3600;s.render.resolution_y=1796
    s.cycles.samples=72
    s.render.use_border=False
    s.render.use_crop_to_border=False
    for i,(name,origin,rot,r) in enumerate(marks):
        lo,hi,value=spec[name][2:5]
        frac=(value-lo)/(hi-lo)
        limit=118 if name.startswith('freq') else (120 if name=='tune' else 150)
        angle=(1-2*frac)*limit
        a=rot@Matrix.Rotation(radians(angle),3,'Z')
        q=r/29
        box(name+' | marker',origin+a@vec(0,22.85*q,.32*q),3.48*q,6.42*q,.73*q,white,silk,.24*q,a@Matrix.Rotation(-.146,3,'X'))
    exec((ROOT/'model/engrave.py').read_text())
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(ROOT/'model/Model D.blend'),compress=True)
    for still in args.stills.split(','):
        if still:render_still(still)
