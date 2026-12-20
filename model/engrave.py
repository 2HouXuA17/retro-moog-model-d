"""Finish the editable studio model. Executed by instrument.py with --save."""
mask=bpy.data.images.load(str(ROOT/'assets/silkscreen.png'))
mask.name='Model D • Screen print  /  7200 × 3592'
mask.pack()
def ink(item,plane,x,y,w,h,lift):
    obj=bpy.data.objects[item]
    m=obj.data.materials[0].copy()
    m.name=item+'  /  powder coat with screen print'
    obj.data.materials[0]=m
    coord=node(m,'TexCoord',-1270,650)
    uv=node(m,'VectorMath',-1020,650)
    uv.operation='MULTIPLY_ADD'
    uv.inputs[1].default_value=(w/W,h/H,0)
    uv.inputs[2].default_value=((x-w*.5)/W,1-(y+h*.5-lift*sin(-plane.angle))/H,0)
    join(m,coord,'Generated',uv,0)
    image=node(m,'TexImage',-745,650)
    image.image=mask
    image.interpolation='Linear'
    join(m,uv,0,image,'Vector')
    p=shader(m)
    print_layer=node(m,'MixRGB',-355,640)
    print_layer.inputs[1].default_value=p.inputs['Base Color'].default_value
    print_layer.inputs[2].default_value=color('F4F0E7')
    join(m,image,'Alpha',print_layer,0)
    join(m,print_layer,0,p,'Base Color')
    metal=node(m,'Math',-350,450)
    metal.operation='MULTIPLY_ADD'
    val=p.inputs['Metallic'].default_value
    metal.inputs[1].default_value=-val
    metal.inputs[2].default_value=val
    join(m,image,'Alpha',metal,0)
    join(m,metal,0,p,'Metallic')
    obj['print_size']='4× master, packed'
ink('Faceplate',P,900,251,1682,409,0)
ink('Wheel panel',K,136,714,190,317,8)
ink('Name plate  /  enamel',B,1618,510,214,59,5.1)
shader(red).inputs['Emission Color'].default_value=color('FF1003')
falloff=node(red,'LayerWeight',-820,60)
glow=node(red,'MapRange',-540,40)
glow.inputs['From Min'].default_value=.1
glow.inputs['From Max'].default_value=.39
glow.inputs['To Min'].default_value=6
glow.inputs['To Max'].default_value=.14
join(red,falloff,'Facing',glow,'Value')
join(red,glow,'Result',shader(red),'Emission Strength')
# Continuous scalloped wheel surfaces with a machined finger depression.
for nm in ('bend','mod'):
    old=bpy.data.objects[nm+' | serrated wheel']
    old.hide_render=True
    old.hide_set(True)
    n=684
    detent=pi+(.17 if nm=='bend' else .68)
    spans=[(-10.5,1.2),(-10,.3)]+[(i*.5,0) for i in range(-19,20)]+[(10,.3),(10.5,1.2)]
    positions=[];polys=[]
    for row,(x,edge) in enumerate(spans):
        for index in range(n):
            a=index*2*pi/n
            dy=(a-detent)*111
            d=(dy*dy+x*x)**.5
            channel=(1.3,.84,.24,.0,.0,.12,.33,.85,1.3)[index%9]
            depth=0
            if d<14:
                channel=0
                depth=5.1*max(0,1-(d/7.6)**2)**1.15
            radius=111.5-channel-edge-depth
            positions.append((radius*cos(a),radius*sin(a),x))
            if row:
                left=(row-1)*n
                right=row*n
                j=(index+1)%n
                polys.append((left+index,left+j,right+j,right+index))
    polys.extend([tuple(reversed(range(n))),tuple(range(len(positions)-n,len(positions)))])
    o=obj(nm+' | finger wheel',positions,polys,wheels,leftHand,old.location,old.rotation_euler.to_matrix(),smooth=True)
    o.data.polygons[-1].use_smooth=o.data.polygons[-2].use_smooth=False

# Position indicators on the sloping paddles. Both states keep their index at
# the low end, in the colour appropriate for the switch body.
for name,(o,rot,T) in switchParts.items():
    on=bool(defaults[name])!=(name=='pink')
    rr=o.rotation_euler.to_matrix()@T.transposed()
    pos=o.location+rr@vec(18.75 if on else -18.75,0,5.78)
    material=white if G['rockers'][name][2]!='ivory' else shell
    disk(name+' | indicator',pos,rr,3.32,.52,material,silk,.24,36)

# Physical back, keyboard chassis and shock mounts. Positions below are in a
# level, performer-oriented coordinate system. The original camera remains.
def upright(x,y,z):return K.rot@vec(x-900,y,z)
rear=collection('09  •  Chassis and I/O')
def stock(label,x,y,z,w,d,h,material,radius=2):
    return box(label,upright(x,y,z),w,d,h,material,rear,radius,K.rot)
stock('Baseboard',900,-18,-132,1727,966,26,flange,4)
stock('Keyboard tray',900,-294,-110,1722,399,48,rubber)
stock('Front rail',900,-505,-100,1725,17,83,upper,4)
stock('Rear enclosure',900,216,-75,1726,491,92,flange,3)
stock('Rear cross member',900,453,-80,1724,29,108,upper,3)
stock('Rear fascia',900,453,43,1723,22,139,flange,2.2)
for cx in [384,900,1416]:
    for j in range(18):
        x=cx+(j-8.5)*19
        stock('Recessed vent',x,463.95,42,10.4,1.7,61,rubber,1.17)
        stock('Vent edge',x+3.8,465.1,42,1.04,.85,57,bolt,.35)
stock('Hinge support',900,-49,-91,1720,70,131,flange,2)
slab('Tilt chassis',P,900,235,1724,458,21,-57,flange,rear,3)
R=K.rot@Matrix.Rotation(pi,3,'X')
for x in [96,1704]:
    for y in [392,-432]:
        turn('Rubber foot',upright(x,y,-144),R,[(32,0),(32,5),(29,16),(27,18),(12,18),(11,15)],rubber,rear)
        disk('Foot washer',upright(x,y,-158),R,10,1.8,bolt,rear,.65)
for x in [356,1444]:
    stock('Panel support bracket',x,256,26,22,28,128,bolt,3)
for x in range(184,1623,84):
    for y in [390,-415]:
        disk('Base fastener',upright(x,y,-145),R,5.3,1.7,bolt,rear,.66,32)
for x in [85,466,898,1328,1700]:
    for y in [24,434]:
        disk('Cover screw',P.pt(x,y,-78),P.rot@Matrix.Rotation(pi,3,'X'),6.5,2,bolt,rear,.69,36)

# Angled rear patch panel. The back connectors are physical mesh details of the
# visual model, not claims about additional software audio or CV interfaces.
jrot=P.rot@Matrix.Rotation(-pi/2,3,'X')
def jackpos(x,y=0,z=0):return P.pt(x,2,-42)+jrot@vec(0,y,z)
def engraved(x,y,txt,size=9,z=2.28):
    path=bpy.data.curves.new(txt+'  /  legend',type='FONT')
    path.font=font
    path.body=txt
    path.align_x='CENTER';path.align_y='CENTER'
    path.size=size*S;path.space_character=1.12
    path.resolution_u=4
    label=link(bpy.data.objects.new(txt,path),silk)
    label.location=jackpos(x,y,z)
    label.rotation_euler=jrot.to_euler()
    path.materials.append(white)
font=bpy.data.fonts.load(str(ROOT/'assets/fonts/Outfit-Bold.ttf'))
font.pack()
box('Top I/O',jackpos(900,0,-2),1726,77,8,panel,rear,1.8,jrot)
def socket(x,label):
    pos=jackpos(x,6,2)
    disk('Isolation ring',pos,jrot,20.4,2,rubber,rear,.95)
    disk('Hex nut',jackpos(x,6,4),jrot,19.6,5,chrome,rear,.82,6)
    turn('TRS | '+label,jackpos(x,6,8),jrot,[(15.5,0),(15.9,1),(15.8,5.6),(14.4,6.8),(10.2,6.9),(9.4,6),(9.2,1.3)],shine,rear)
    disk('Sleeve | '+label,jackpos(x,6,9.3),jrot,9.7,1,rubber,rear,.3)
    engraved(x,-23,label,8.7)
for i,label in enumerate(['IN','THRU','OUT']):
    x=132+94*i
    pos=jackpos(x,4,2)
    disk('MIDI '+label,pos,jrot,26,5,shell,rear,1.5)
    disk('Shield',jackpos(x,4,7),jrot,22,1.8,shine,rear,.53)
    disk('DIN insert',jackpos(x,4,8.45),jrot,18.3,1.6,plastic,rear,.64)
    for k in range(5):
        a=k*pi/4
        disk('DIN contact',jackpos(x+11.65*cos(a),4-11.65*sin(a),10),jrot,2.8,.42,bolt,rear,.18,32)
        disk('DIN ferrule',jackpos(x+11.65*cos(a),4-11.65*sin(a),10.4),jrot,1.84,.23,rubber,rear,.08,28)
    engraved(x,-29,'MIDI '+label,9.3)
for index,label in enumerate(['PRESSURE','PITCH','V-TRIG','VELOCITY']):
    socket(467+index*81,label)
for x,label in [(839,'LOW'),(912,'HIGH'),(1015,'EXT. SIGNAL')]:
    socket(x,label)
for index,label in enumerate(['LOUDNESS','FILTER','OSCILLATOR','MOD. SRC','EXT. V-TRIG']):
    socket(1152+index*88,label)
disk('Power | bezel',jackpos(1650,4,2),jrot,26,4,rubber,rear)
disk('Power | socket',jackpos(1650,4,6),jrot,22.6,5,chrome,rear)
disk('Power | collar',jackpos(1650,4,11),jrot,18.6,3,shell,rear)
for angle in [0,1.4,2.8,4.2]:
    disk('Power | pin',jackpos(1650+9*sin(angle),4+9*cos(angle),14),jrot,2.1,5,shine,rear)
engraved(1650,-29,'POWER',9.1)
for x in [66,395,773,1081,1572,1734]:
    disk('Panel stud',jackpos(x,3,2),jrot,5.25,2.5,chrome,rear,.9,40)
    box('Stud slot',jackpos(x,3,4.43),7,1,.37,rubber,rear,.16,jrot)


# Editable free-standing instrument, with a level keyboard and shared origin.
rig=link(bpy.data.objects.new('MODEL D  /  instrument',None),case)
rig.empty_display_type='PLAIN_AXES';rig.empty_display_size=.42
rig['description']='Independent study of the 2022 Model D. Classic Bass settings.'
rig['number_of_keys']=44
for ob in list(s.objects):
    if ob!=rig:ob.parent=rig
rig.rotation_euler=K.rot.transposed().to_euler()
rig.location.z=1.63
s.unit_settings.system='METRIC'
s.unit_settings.scale_length=.727/18
s.render.film_transparent=True
s.view_settings.exposure=0
ceiling=bpy.data.objects.get('Ceiling softbox')
ceiling.location.z=11.8
ceiling.rotation_euler=(Vector((0,0,0))-ceiling.location).to_track_quat('-Z','Y').to_euler()
light('Rear separator',(6,9,5),(0,2.75,1.5),360,10,2,(1,.936,.865))
cam.data.ortho_scale=21.55
cam.location.y=-.35
def photo(label,pos,aim,lens):
    obj=link(bpy.data.objects.new(label,bpy.data.cameras.new(label)),studio)
    obj.location=pos
    obj.rotation_euler=(Vector(aim)-Vector(pos)).to_track_quat('-Z','Y').to_euler()
    obj.data.lens=lens
    obj.data.clip_end=250
    obj.data.dof.use_dof=False
    return obj
hero=photo('Product • audience left',(-8.1,-18.7,20.7),(0,-.78,1.42),39.5)
detail=photo('Detail • ladder and mix',(4.7,-5.2,7.02),(3.4,1.45,2.31),43)
backcam=photo('Service • rear',(8,18.3,10.2),(0,.82,1.08),32.5)
floorMat=mat('Studio graphite','25272C',.64,.02,0,.04)
floor=box('Infinite graphite sweep',vec(0,0,-6),31000,31000,12,floorMat,studio,0)
floor.hide_render=True
floor.hide_set(True)
s.camera=cam
s.render.resolution_x=3600;s.render.resolution_y=1920
for screen in bpy.data.screens:
    for area in screen.areas:
        if area.type=='VIEW_3D':
            space=area.spaces.active
            space.overlay.show_overlays=False
            space.region_3d.view_perspective='CAMERA'
            space.region_3d.view_camera_zoom=7
            space.clip_end=250
            space.shading.type='SOLID'
            space.shading.light='STUDIO'
            space.shading.color_type='MATERIAL'
            space.shading.show_cavity=True
            space.shading.cavity_type='WORLD'
def render_still(still):
    view={'front':cam,'hero':hero,'detail':detail,'back':backcam}[still]
    s.camera=view
    floor.hide_render=still=='front'
    s.render.film_transparent=still=='front'
    s.cycles.samples=args.samples
    s.render.resolution_x=round(W*args.scale)
    s.render.resolution_y=round((960 if still=='front' else 1125)*args.scale)
    s.render.filepath=str(out/(still+'.png'))
    bpy.ops.render.render(write_still=True)
