"""Perst-only shader variant."""
import bpy,sys,hashlib
from pathlib import Path
D=bpy.data
mask,dst=[Path(v).resolve() for v in sys.argv[sys.argv.index('--')+1:]]
assert not dst.exists()
im=D.images.load(str(mask),check_existing=False)
assert tuple(im.size)==(3936,2304)
im.colorspace_settings.name='Non-Color'
im.name='Perst Satin / Recess contact'
im.pack()
im.filepath='//PerstSatin/Contact.png'
print('Contact SHA256',hashlib.sha256(im.packed_file.data).hexdigest())
# Node construction helpers from Fittings.
def put(n,k,v):
    p=n.inputs[k]
    if hasattr(v,'is_output'):tree.links.new(v,p)
    else:p.default_value=v
def node(kind,label='',*args,**kw):
    n=tree.nodes.new('ShaderNode'+kind)
    n.label=label
    for k,v in kw.items():setattr(n,k,v)
    for i,v in enumerate(args):put(n,i,v)
    return n
def calc(fn,*a,tag='',sat=False):return node('Math',tag,*a,operation=fn,use_clamp=sat).outputs[0]
def add(a,b):return calc('ADD',a,b)
def sub(a,b):return calc('SUBTRACT',a,b)
def mul(a,b,*more):
    c=calc('MULTIPLY',a,b)
    for v in more:c=mul(c,v)
    return c
def mad(a,b,c,tag=''):return calc('MULTIPLY_ADD',a,b,c,tag=tag)
def clip(a,b=1.,c=0.,tag=''):return calc('MULTIPLY_ADD',a,b,c,sat=True,tag=tag)
def min2(a,b):return calc('MINIMUM',a,b)
def max2(a,b):return calc('MAXIMUM',a,b)
def inv(a):return sub(1.,a)
def lerp(a,b,f,tag=''):return mad(sub(b,a),f,a,tag)
def rgb(f,a,b,tag='',mode='MIX'):
    return node('MixRGB',tag,f,a,b,blend_type=mode).outputs[0]
def scale(c,v,tag=''):return rgb(1.,c,v,tag,'MULTIPLY')
def vec(fn,*args):return node('VectorMath','',*args,operation=fn).outputs[0]
def xyz(p):return node('SeparateXYZ','',p).outputs
def noise(p,scale,detail,rough,label):
    n=node('TexNoise',label,p)
    for k,v in [('Scale',scale),('Detail',detail),('Roughness',rough)]:put(n,k,v)
    return n.outputs[0]
def mid(a):return sub(a,.5)
def height(n,h,distance,strength,name):
    bump=node('Bump',name)
    for k,v in [('Normal',n),('Strength',strength),('Distance',distance),('Height',h),('Filter Width',.21)]:put(bump,k,v)
    return bump.outputs[0]
def layout(t):
    depths={}
    def rank(n):
        if n not in depths:depths[n]=max([rank(l.to_node)+1 for s in n.outputs for l in s.links]+[0])
        return depths[n]
    row={}
    for n in t.nodes:
        k=rank(n)
        n.location=(-k*270,row.get(k,0))
        n.width=217
        row[k]=n.location.y-max(290,150+32*max(len(n.inputs),len(n.outputs)),520 if n.type in {'TEX_IMAGE','TEX_NOISE'} else 0)
        n.select=False

prefix='Perst Satin / '
def p2(name):
    return D.materials['P2 | '+name] if name!='Fine case' else D.materials['Patina   /   Fine case']
def specialize(name,sources):
    new=p2(sources[0][0]).copy()
    new.name=prefix+name
    for src,objects in sources:
        for short in objects:
            obj=D.objects['P2 | '+short]
            assert obj.data.users==1 and 'AK rest' in obj.data.attributes
            i=next(i for i,s in enumerate(obj.material_slots) if s.material==p2(src))
            obj.material_slots[i].material=new
            print('SLOT',obj.name,i,src,'=>',name)
    return new
# Only split objects with a physically distinct finish. None of these mesh data blocks are linked.
metal=specialize('Turned barrels',[('Faint luster',['Main bezel','Battery tunnel','Dark lens bezel','Barrel bead']),
                                ('Cast anthracite',['Reflector fairing','Fluted cap','Battery sleeve','Auxiliary barrel'])])
socket=specialize('Socket faces',[('Parkerized',['Sunken hex','Sunken hex.001','Sunken hex.002','Top lip','Top lip.001','Top lip.002'])])
pointer=specialize('Selector',[('Faint luster',['Moulded lever','Selector indicator']),('Cast anthracite',['Dark hub'])])
retainer=specialize('Selector ring',[('Parkerized',['Castellated ring'])])
recess=specialize('Dial seat',[('Faint luster',['Dial floor'])])
pads=specialize('Key faces',[('Soft touch',['Membrane','Embossed pad','Raised lettering','Raised lettering.001','Raised lettering.002','Raised lettering.003','Raised lettering.004']),
                               ('Cast anthracite',['Pressure dome','Pressure dome.001'])])
rims=specialize('Rubber lips',[('Soft touch',['Moulding','Moulding.001'])])
# Keep the source groups untouched. Machined, peened and elastomer variants share the same interface.
def setval(g,key,index,old,new):
    s=g.nodes[key].inputs[index]
    assert not s.is_linked and abs(s.default_value-old)<1.e-5,(key,index,s.default_value,old)
    s.default_value=new
def grade(group,changes):
    for key,index,old,new in changes:setval(group,key,index,old,new)
def adjust(title,amp,pattern):
    g=D.node_groups['Metal   /   01   Intact finish'].copy()
    g.name=prefix+title
    # Preserve the high spots and bevel normals. Move the enamel texture toward a smaller grain.
    grade(g,[('Noise Texture.002','Scale',1.79,3.65),('Noise Texture.003','Scale',.384,.64),
             ('Math.014',1,.225,.12),('Math.015',1,.38,.38*amp),('Math.016',1,.67,.67*amp),
             ('Math.017',1,1.48,1.48*amp),('Math.021',1,-.19,-.19*amp),('Math.029',1,.141,.141*amp),
             ('Math.036',1,.096,.035),('Math.037',1,.14,.14*pattern),('Math.038',1,.284,.284*pattern),
             ('Math.039',1,.143,.143*pattern),('Math.048',1,.52,.24*amp)])
    return g
satin=adjust('Fine anodizing',.64,.64)
smooth=adjust('Machined finish',.36,.34)
rubber=adjust('Moulded finish',.25,.26)
coat=D.node_groups['Fittings   /   03   Film and exposed finish'].copy()
coat.name=prefix+'Surface handling'
# Keep existing oil and contact placement but suppress low-frequency modulation on clean surfaces.
seen=[]
for n in coat.nodes:
    if n.type!='MATH':continue
    for s in n.inputs:
        if s.is_linked or not s.enabled:continue
        for a,b in [(.157,.061),(.124,.068),(.32,.15),(.31,.14)]:
            if abs(s.default_value-a)<1.e-6 and n.operation=='MULTIPLY_ADD' and s==n.inputs[1]:
                s.default_value=b
                seen.append((n.name,a,b))
print('Handling',seen)
def position(mat):
    return mat.node_tree.nodes['Attribute'].outputs['Vector']
def register(mat,core,tint,rough,met,spec,clear,blur,freq,depth,lay,press,radius,wear,turn):
    global tree
    tree=mat.node_tree
    base=tree.nodes['Group']
    film=tree.nodes['Group.002']
    base.node_tree=core
    film.node_tree=coat
    colour=tuple(q/10000. for q in tint)+(1.,)
    for key,value in [('Colour',colour),('Roughness',rough),('Metallic',met),('Reflection',spec),('Coat',clear),
                      ('Coat spread',blur),('Tooth frequency',freq),('Tooth depth',depth),('Machining',lay),('Forming',press),('Edge radius',radius)]:
        assert not base.inputs[key].is_linked
        put(base,key,value)
    # These four inherited shaders have an extra roughness pivot and an albedo mix.
    if 'Math.001' in tree.nodes and tree.nodes['Math.001'].label=='Softer microfacets':
        put(tree.nodes['Math'],1,rough)
        put(tree.nodes['Math.001'],2,rough)
        put(tree.nodes['Mix (Legacy)'],1,colour)
    put(film,'Local wear',wear)
    put(film,'Turning',turn)
    mat.diffuse_color=colour
    mat.metallic=met
    mat.roughness=rough
    print('Finish',mat.name,core.name,tint,rough,met,depth)
    return film
def localWear(mat,film,deck,amount):
    p=position(mat)
    x,y,z=xyz(p)
    uv=node('CombineXYZ','Deck coordinates',mad(y,-1/82,-414/82),mad(x,1/48,.5),0.).outputs[0]
    tex=node('TexImage','Measured contact',uv,image=im,extension='CLIP')
    r,g,b=node('SeparateColor','Plate, polish, cell cover',tex.outputs[0]).outputs
    nz=xyz(node('NewGeometry','Surface').outputs['Normal'])[2]
    gate=mul(clip(nz,2.1,-.69),clip(z,4.,-247.45 if deck else -245.4))
    original=tree.nodes['Group.001']
    put(film,'Loss',max2(original.outputs['Loss'],mul(r if deck else b,gate,amount)))
    put(film,'Polish',max2(original.outputs['Polish'],mul(g,gate,.71)))
    layout(tree)
# Tint is linear RGB in ten-thousandths. Optical tint and the lamp rig stay unchanged.
a=p2('Satin plate')
f=register(a,satin,(235,244,254),.353,.56,.502,.095,.28,9.3,.313,.08,.052,.115,1.08,0.)
localWear(a,f,True,.92)
a=p2('Cast anthracite')
f=register(a,satin,(199,212,229),.332,.61,.52,.119,.272,9.1,.24,.11,.068,.101,1.,.036)
localWear(a,f,False,1.)
a=p2('Top casting')
f=register(a,satin,(182,191,204),.348,.60,.48,.081,.281,9.79,.283,.12,.04,.092,.95,.014)
localWear(a,f,False,1.04)
register(p2('Fine case'),satin,(181,194,211),.33,.61,.52,.112,.265,9.1,.21,.1,.061,.1,.93,.06)
register(p2('Graphite'),smooth,(123,128,143),.343,.52,.495,.092,.26,8.5,.155,.066,.045,.083,.6,0.)
register(p2('Faint luster'),smooth,(114,123,134),.267,.67,.545,.116,.208,8.6,.16,.06,.046,.072,1.09,.18)
register(p2('Soft touch'),rubber,(82,88,96),.53,0.,.32,0.,.455,8.12,.185,0.,.07,.065,0.,0.)
knob=specialize('Adjustment cap',[('Faint luster',['Top knob crown','Side knob crown','Top knob reeding','Side knob reeding'])])
register(knob,smooth,(64,68,75),.349,.796,.381,.041,.286,8.9,.151,.09,.032,.067,1.1,.095)
register(pointer,smooth,(59,62,68),.219,.391,.386,.11,.207,9.22,.12,.027,.035,.091,.83,0.)
register(retainer,smooth,(775,740,708),.281,.82,.54,.047,.217,8.6,.17,.19,.027,.041,1.1,.08)
register(recess,smooth,(48,56,62),.518,.258,.313,.012,.353,8.9,.1,.02,.03,.055,.48,0.)
register(metal,smooth,(141,145,156),.261,.712,.564,.151,.198,10.,.162,.023,.029,.075,.95,.35)
# Narrow variations perpendicular to the spindle, including across the lit side of the bezel.
p=position(metal)
# Select a few tiny dings at measured barrel surfaces. Use a short, broken cluster
# on the front, in addition to the existing contact map. Never project across the lens.
from math import sin,cos,radians
def flecks(p,spots):
    values=[]
    for t,cx,cz,r,angle,extent,opacity in spots:
        a=radians(angle)
        center=(cx+r*sin(a),-t,cz+r*cos(a))
        dist=node('VectorMath','Contact site',p,center,operation='DISTANCE').outputs['Value']
        values.append(mul(clip(dist,-1.52/extent,1.41),opacity))
    while len(values)>1:values.append(max2(values.pop(0),values.pop(0)))
    return values[0]
edge=flecks(p,[(489.22,1.41,56.24,9.2,-25.4,.086,.77),(489.38,1.41,56.24,9.2,-25.8,.094,.67),
    (485.78,1.41,56.24,9.2,-14.18,.103,.61),(486.13,1.41,56.24,9.2,-16.18,.09,.78),
    (484.15,1.41,56.24,9.2,17.25,.086,.77),(488.47,1.41,56.24,9.2,46.98,.083,.71),
    (485.65,1.41,56.24,9.2,-15.1,.116,.48),(485.5,1.41,56.24,9.2,-14.7,.071,.72),
    (485.91,1.41,56.24,9.2,-15.64,.071,.66),(486.12,1.41,56.24,9.2,-14.93,.052,.74),
    (488.45,1.41,56.24,9.2,9.25,.082,.67),(483.48,1.41,56.24,9.2,29.2,.095,.82),
    (484.25,1.41,56.24,9.2,-39.65,.069,.56),(487.66,1.41,56.24,9.2,-51.2,.106,.68),
    (480.71,1.41,56.24,8.74,1.6,.091,.76),(427.62,-13.46,53.2,8.13,4.5,.13,.61),
    (427.52,-13.46,53.2,8.13,5.9,.095,.53),(427.24,-13.46,53.2,8.13,-24.,.067,.51),
    (428.53,-13.46,53.2,8.13,33.49,.091,.69)])
put(tree.nodes['Group.002'],'Loss',max2(tree.nodes['Group.001'].outputs['Loss'],edge))
n=mid(noise(vec('MULTIPLY',p,(.27,13.5,.27)),1.45,1.04,.55,'Fine turning'))
film=tree.nodes['Group.002']
bs=tree.nodes['Principled BSDF']
put(bs,'Roughness',mad(n,.055,film.outputs['Roughness'],'Turned surface'))
thin=height(film.outputs['Normal'],n,.0000035,.34,'Turning relief')
for k in ('Normal','Coat Normal'):put(bs,k,thin)
layout(tree)
register(socket,smooth,(875,860,835),.333,.846,.567,.038,.242,9.3,.23,.16,.027,.051,1.,.085)
# A darker socket with a burnished annulus. Radial changes respect all three actual centers.
p=position(socket)
x,y,z=xyz(p)
u=node('CombineXYZ','Local plane',x,y,0.).outputs[0]
dist=[node('VectorMath','Socket center',u,(i,j,0.),operation='DISTANCE').outputs['Value'] for i,j in ((-3.74,-433.82),(16.92,-471.74),(-3.87,-474.98))]
r=min2(dist[0],min2(*dist[1:]))
top=clip(z,19.,-1177.88)
film=tree.nodes['Group.002']
bs=tree.nodes['Principled BSDF']
turn=calc('SINE',mad(r,84.,mul(film.inputs['Grain'].links[0].from_socket,2.1)))
pressure=mid(noise(p,1.41,2.1,.57,'Head polish'))
band=clip(r,8.,-8.05)
put(bs,'Roughness',mad(pressure,.136,mad(turn,.028,mad(band,-.07,film.outputs['Roughness']))))
face=mad(pressure,.49,mad(top,.60,.30))
put(bs,'Base Color',scale(film.outputs['Colour'],mad(band,.22,face),'Burnished steel'))
relief=height(film.outputs['Normal'],mul(band,top),.000022,.64,'Head rim')
for k in ('Normal','Coat Normal'):put(bs,k,relief)
layout(tree)
# Shallow crowned faces and a softer transition into the keybed. Leave the rubber seals intact.
def keyprofile(mat,rim):
    p=position(mat)
    x,y,z=xyz(p)
    u=node('CombineXYZ','Control plane',x,y,0.).outputs[0]
    dist=[node('VectorMath','Key centre',u,(2.56,-c,0.),operation='DISTANCE').outputs['Value'] for c in (464.13,471.08)]
    r=min2(*dist)
    if rim:
        a=clip(r,1/.79,-2.21/.79)
        shape=mul(a,inv(a),4.)
        face=clip(z,8.,-490.)
    else:
        a=clip(r,1/2.19,0.)
        shape=inv(mul(a,a,a))
        face=clip(z,9.,-553.6)
    film=tree.nodes['Group.002']
    bs=tree.nodes['Principled BSDF']
    val=mul(shape,face)
    n=height(film.outputs['Normal'],val,.000127 if rim else .000185,.83,'Moulded edge')
    for k in ('Normal','Coat Normal'):put(bs,k,n)
    put(bs,'Roughness',mad(val,-.041 if rim else -.035,film.outputs['Roughness'],'Handling on rubber'))
    layout(tree)
register(pads,rubber,(75,77,84),.481,0.,.286,0.,.38,8.95,.125,0.,.048,.077,0.,0.)
keyprofile(pads,False)
register(rims,rubber,(66,69,74),.42,0.,.338,0.,.367,9.11,.12,0.,.03,.082,0.,0.)
keyprofile(rims,True)
tree=p2('Pad print').node_tree
put(tree.nodes['Mix (Legacy)'],1,(.293,.302,.292,1.))
put(tree.nodes['Math.003'],1,1.27)
put(tree.nodes['Math.005'],2,.534)
for nt in [m.node_tree for m in D.materials if m.node_tree]+list(D.node_groups):
    assert all(l.is_valid for l in nt.links),nt.name
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(dst),compress=True)



