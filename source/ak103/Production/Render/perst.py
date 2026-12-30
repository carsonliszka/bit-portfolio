"""Perst-2 cameras, derived from 51."""
import bpy,sys,math
from mathutils import Vector,Matrix
from pathlib import Path
D=bpy.data
s=D.scenes['02   /   Film']
bpy.context.window.scene=s
cfg=bpy.context.preferences.addons['cycles'].preferences
cfg.compute_device_type='OPTIX'
cfg.get_devices()
for d in cfg.devices:d.use=d.type=='OPTIX'
assert any(d.use for d in cfg.devices)
s.cycles.device='GPU'
s.frame_set(1)
base=next(o for o in s.objects if o.type=='CAMERA' and o.name.startswith('51 '))
def pose(label,focus,back,across,field,fstop,roll):
    ob=base.copy()
    ob.data=base.data.copy()
    ob.name=label
    s.collection.objects.link(ob)
    axis=Vector(back).normalized()
    up=axis.cross(Vector(across)).normalized()
    right=up.cross(axis)
    dist=field*.001*ob.data.lens/ob.data.sensor_width
    matrix=Matrix((right,up,axis)).transposed().to_4x4()@Matrix.Rotation(math.radians(roll),4,'Z')
    matrix.translation=Vector(focus)*.001+dist*axis
    ob.matrix_world=matrix
    ob.data.shift_x=ob.data.shift_y=0
    ob.data.dof.focus_object=None
    ob.data.dof.focus_distance=dist
    ob.data.dof.aperture_fstop=fstop
    return ob
cams={'51':base,
    'Plate':pose('Control plate',(-2.5,-455,60.3),(.03,-.46,1),(0,-1,0),109,28,5),
    'Front':pose('Oblique',(-5,-460,58),(-.91,-.83,.81),(0,-1,0),110,23,-12)}
root,quality,shots=sys.argv[sys.argv.index('--')+1:]
root=Path(root).resolve()
root.mkdir(exist_ok=True)
r=s.render
r.use_persistent_data=True
r.use_crop_to_border=r.use_border=False
r.resolution_percentage,s.cycles.samples,s.cycles.adaptive_min_samples={'draft':(34,15,10),'test':(54,30,14),'full':(100,64,16)}[quality]
for key in shots.split(','):
    s.camera=cams[key]
    name={'Plate':'07-Perst-2-Control-Plate','51':'08-Perst-2-Buttons','Front':'09-Perst-2-Front'}[key]
    dst=root/(name+'.png')
    assert not dst.exists()
    r.filepath=str(dst)
    bpy.context.view_layer.update()
    print('Review',key,quality,s.camera.name,s.camera.matrix_world,s.camera.data.dof.focus_distance,flush=True)
    bpy.ops.render.render(write_still=True)
