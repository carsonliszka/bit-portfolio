"""Apply the registered reflection map to a copy of the packed Relief master."""
from pathlib import Path
import bpy,sys,ast,hashlib
D=bpy.data
path,scene=[Path(x).resolve() for x in sys.argv[sys.argv.index('--')+1:]]
assert not scene.exists()
profile=Path(__file__).with_name('profile.py').read_text(encoding='utf-8-sig')
regions=ast.literal_eval(profile.split('regions=')[1].split('W,H=')[0].strip())
im=D.images.load(str(path),check_existing=False)
im.name='Luster / Profile'
im.colorspace_settings.name='Non-Color'
W,H=538,364
assert tuple(im.size)==(W*14,H*14)
im.pack()
im.filepath='//Luster/Profile.png'
print('SHA256',hashlib.sha256(im.packed_file.data).hexdigest())
def assign(name,part,gate,amount,relief):
    mat=D.materials[name]
    nt=mat.node_tree
    if part in ('heads','guard','lever'):
        for ob in D.scenes['02   /   Film'].objects:
            if ob.type=='MESH' and ob.active_material==mat:
                rest=[p.vector for p in ob.data.attributes['AK rest'].data]
                t0,t1=min(-p.y for p in rest),max(-p.y for p in rest)
                z0,z1=min(p.z for p in rest),max(p.z for p in rest)
                print('Island',part,ob.name,*(round(e,3) for e in (t0,t1,z0,z1)))
    bs=nt.nodes['Principled BSDF']
    if part=='lever':
        finish=nt.nodes['Group']
        for key,level in [('Tooth depth',.335),('Forming',.48),('Tooth frequency',7.6)]:
            assert not finish.inputs[key].is_linked
            finish.inputs[key].default_value=level
        # Limit bead-blast response before handling and wear. Preserve the paint itself.
        layer=nt.nodes['Group.002']
        for i,key in enumerate(('Roughness','Coat spread')):
            dest=layer.inputs[key]
            src=dest.links[0].from_socket
            assert src.node==finish
            central=finish.inputs[key].default_value
            mix=nt.nodes.new('ShaderNodeMath')
            mix.operation='MULTIPLY_ADD'
            mix.name=mix.label='Enamel / '+key
            mix.location=(layer.location.x-225,layer.location.y+500+205*i)
            mix.inputs[1].default_value=.34
            mix.inputs[2].default_value=.66*central
            nt.links.new(src,mix.inputs[0])
            nt.links.new(mix.outputs[0],dest)
    pos=next((n for n in nt.nodes if n.type=='ATTRIBUTE' and n.attribute_name=='AK rest'),None)
    if pos is None:
        pos=nt.nodes.new('ShaderNodeAttribute')
        pos.attribute_name='AK rest'
        pos.location=bs.location.x-570,bs.location.y+880
    g=D.node_groups.new('Luster / '+name,'ShaderNodeTree')
    keys=['Roughness','Normal']
    if bs.inputs['Coat Weight'].is_linked:keys.append('Coat Roughness')
    for direction in ['INPUT','OUTPUT']:
        for key in (['Rest','Metallic'] if direction=='INPUT' else [])+keys:
            typ='Vector' if key in ('Rest','Normal') else 'Float'
            g.interface.new_socket(name=key,in_out=direction,socket_type='NodeSocket'+typ)
    def node(kind,label,x,y):
        n=g.nodes.new(kind)
        n.name=n.label=label
        n.location=(x*220,y*181)
        return n
    def link(src,dest):
        if hasattr(src,'node'):g.links.new(src,dest)
        else:dest.default_value=src
    def math(op,label,x,y,*args,clamp=False):
        n=node('ShaderNodeMath',label,x,y)
        n.operation=op
        n.use_clamp=clamp
        for j,s in enumerate(args):link(s,n.inputs[j])
        return n.outputs[0]
    start=node('NodeGroupInput','Relief',0,1).outputs
    end=node('NodeGroupOutput','Luster',15,0).inputs
    t,z,w,h,j,k=regions[part]
    xs=node('ShaderNodeSeparateXYZ','Surface axes',1,3)
    link(start['Rest'],xs.inputs[0])
    X,Y,Z=xs.outputs
    side=math('GREATER_THAN','Opposite side',2,5,X,0.)
    off=math('MULTIPLY_ADD','Flank offset',3,5,side,h/H,(k-z)/H)
    u=math('MULTIPLY_ADD','Station',3,3,Y,-1/W,(j-t)/W)
    v=math('MULTIPLY_ADD','Height',4,5,Z,1/H,off)
    uv=node('ShaderNodeCombineXYZ','Placement',5,4)
    link(u,uv.inputs[0]);link(v,uv.inputs[1])
    tex=node('ShaderNodeTexImage','Registered surface',6,5)
    tex.image=im
    tex.extension='CLIP'
    link(uv.outputs[0],tex.inputs[0])
    ch=node('ShaderNodeSeparateColor','Spread and form',7.5,4)
    link(tex.outputs[0],ch.inputs[0])
    rr,gg,bb=ch.outputs
    wall=math('ABSOLUTE','Side wall',2,-1,X)
    slope=3.6 if part=='guard' else 1.15
    outer=math('MULTIPLY_ADD','Seat',3,-1,wall,slope,-gate*slope,clamp=True)
    if part=='guard':
        upper='Upper guard' in name
        lo,hi=(12.22,24.56) if upper else (-6.07,10.92)
        lip=17.70 if upper else 19.90
        rim=math('MULTIPLY_ADD','Outer rim',4,-2,wall,3.85,1.22-lip*3.85,clamp=True)
        below=math('MULTIPLY_ADD','Lower bevel',4,-4,Z,-2.7,lo*2.7,clamp=True)
        above=math('MULTIPLY_ADD','Upper bevel',4,-6,Z,2.7,-hi*2.7,clamp=True)
        full=math('MAXIMUM','Unpierced surface',5,-5,below,above)
        mask=math('MAXIMUM','Outer faces',6,-4,rim,full)
        outer=math('MULTIPLY','Exclude inner walls',7,-3,mask,outer)
    if part=='heads':
        if name=='B-Series  /  Mottled phosphate':
            behind=math('GREATER_THAN','Behind eyelet',1,-7,Y,-395.)
            ahead=math('LESS_THAN','Past eyelet',1,-9,Y,-433.)
            valid=math('MAXIMUM','Only fasteners',2,-8,behind,ahead)
            outer=math('MULTIPLY','Preserve eyelet',3,-6,outer,valid)
        if name.endswith('Coined steel'):
            valid=math('LESS_THAN','Beyond keeper',2,-7,Y,-70.)
            outer=math('MULTIPLY','Preserve keeper',3,-6,outer,valid)
        # Keep the shared sling loop, receiver keeper and any exposed shanks untouched.
        zone=math('GREATER_THAN','Above local row floor',4,-2,Z,-38.)
        zone=math('MULTIPLY','Local row',5,-2,zone,math('LESS_THAN','Below row top',4,-4,Z,10.))
        outer=math('MULTIPLY','Head only',6,-2,zone,outer)
    else:
        intact=math('MULTIPLY_ADD','Protect chipped metal',6,-1,start['Metallic'],-5.25,4.51,clamp=True)
        outer=math('MULTIPLY','Coated area',8,-1,intact,outer)
    fac=math('MULTIPLY','Reflection response',9,-1,outer,amount)
    for channel,key,y in [(rr,'Roughness',4),(bb,'Coat Roughness',2)]:
        if key not in keys:continue
        adj=math('MULTIPLY_ADD',key+' change',10,y,channel,.36,-.36*128/255)
        value=math('MULTIPLY_ADD',key+' response',11,y,adj,fac,start[key])
        link(math('MAXIMUM',key+' lower bound',12,y,.112,value),end[key])
    height=math('SUBTRACT','Height zero',9,-3,gg,128/255)
    height=math('MULTIPLY','Local forming',10,-3,height,outer)
    bump=node('ShaderNodeBump','Shallow surface relief',12,-2)
    bump.inputs['Strength'].default_value=relief
    bump.inputs['Distance'].default_value=.00010
    bump.inputs['Filter Width'].default_value=.31
    link(height,bump.inputs['Height'])
    link(start['Normal'],bump.inputs['Normal'])
    link(bump.outputs[0],end['Normal'])
    n=nt.nodes.new('ShaderNodeGroup')
    n.node_tree=g
    n.name=n.label='Luster / '+part
    n.width=225
    n.location=(bs.location.x-255,bs.location.y+835)
    nt.links.new(pos.outputs['Vector'],n.inputs['Rest'])
    nt.links.new(bs.inputs['Metallic'].links[0].from_socket,n.inputs['Metallic'])
    for key in keys:
        dest=bs.inputs[key]
        assert dest.is_linked
        nt.links.new(dest.links[0].from_socket,n.inputs[key])
        nt.links.new(n.outputs[key],dest)
    if bs.inputs['Coat Normal'].is_linked:nt.links.new(n.outputs['Normal'],bs.inputs['Coat Normal'])
    print(name,part,gate,amount,relief)
assign('47   /   Body   /   Black enamel','body',15.9,1.12,.78)
assign('Patina   /   Rear corner','cover',14.05,1.03,.65)
assign('47   /   Lever   /   Black enamel','lever',16.2,.94,.6)
assign('Patina   /   Rail arm','arm',17.28,1.05,.61)
assign('B-Series  /  Anthracite','guard',16.55,1.24,.78)
assign('Patina   /   Upper guard','guard',15.,1.18,.76)
assign('47   /   Rivet   /   Pressed head','heads',16.7,.83,.96)
assign('47   /   Rivet   /   Black enamel','heads',16.7,1.,.68)
assign('47   /   Rivet   /   Coined steel','heads',16.7,1.,.79)
assign('47   /   Pivot   /   Pressed head','heads',18.,1.,.86)
assign('B-Series  /  Mottled phosphate','heads',19.,1.04,.69)
assign('B-30U   /   Pressed phosphate','heads',21.4,1.08,.70)
bpy.context.preferences.filepaths.save_version=0
bpy.ops.wm.save_as_mainfile(filepath=str(scene),compress=True)



