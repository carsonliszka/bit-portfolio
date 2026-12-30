"""AK-103 green stills."""
from pathlib import Path
import sys, math
import bpy
from mathutils import Vector, Matrix
from bpy_extras.object_utils import world_to_camera_view

D=bpy.data
s=D.scenes['02   /   Film']
bpy.context.window.scene=s
s.frame_set(1)
r=s.render
assert (r.resolution_x,r.resolution_y)==(3840,2160)
assert r.image_settings.file_format=='PNG' and not r.use_motion_blur
assert abs(s.objects['Film   /   Edge'].data.energy-1.8585)<1e-5
assert s.objects['Film   /   Edge'].data.color.g==1
assert Path(D.filepath).name=='AK-103.blend'
pref=bpy.context.preferences.addons['cycles'].preferences
pref.compute_device_type='OPTIX'
pref.get_devices()
for device in pref.devices:
    device.use=device.type=='OPTIX'
    if device.use: print('Using',device.name,device.type,flush=True)
assert any(d.use for d in pref.devices)
s.cycles.device='GPU'
r.use_persistent_data=True
r.use_border=r.use_crop_to_border=False
out,quality,keys,variants=sys.argv[sys.argv.index('--')+1:]
out=Path(out).resolve()
r.resolution_percentage={'draft':27,'test':45,'final':100}[quality]
s.cycles.adaptive_threshold=.008 if quality=='final' else .023
model=D.collections['AK-103   /   Exterior']
pts=[ob.matrix_world@Vector(p) for ob in model.all_objects if ob.type=='MESH' and not ob.hide_render for p in ob.bound_box]

def bounds(cam):
    coords=[world_to_camera_view(s,cam,p) for p in pts]
    xx,yy,zz=zip(*coords)
    assert min(zz)>0
    return min(xx),max(xx),min(yy),max(yy)

def pose(key,axis,reach,roll,stop,focus,fill,centre=(0,-.177,-.034)):
    cam=s.objects['68   /   Low three-quarter'].copy()
    cam.data=cam.data.copy()
    cam.name='AK103  /  '+key
    s.collection.objects.link(cam)
    data=cam.data
    data.shift_x=data.shift_y=0
    axis=Vector(axis).normalized()
    cam.location=Vector(centre)+axis*reach
    cam.rotation_euler=(-axis).to_track_quat('-Z','Y').to_euler()
    cam.rotation_euler.rotate_axis('Z',math.radians(roll))
    data.dof.use_dof=True
    data.dof.focus_object=None
    data.dof.focus_distance=(cam.location-Vector(focus)).dot(axis)
    data.dof.aperture_fstop=stop
    s.camera=cam
    bpy.context.view_layer.update()
    if isinstance(fill,int):
        data.lens=fill
        return cam
    a,b,c,d=bounds(cam)
    data.lens*=min(fill[0]/(b-a),fill[1]/(d-c))
    a,b,c,d=bounds(cam)
    data.shift_x=(a+b-1)*.5
    data.shift_y=(c+d-1)*.5*2160/3840
    return cam

# View direction, distance, roll, f-stop, focus point and maximum frame coverage.
angles={
    '01':((-.595,-.817,-.19),1.24,0,8,(-.02,-.376,.016),(.91,.855)),
    '02':((-.90,.58,.39),1.22,37,7.1,(-.02,-.143,.045),(.91,.86)),
    '03':((-1,-.025,-.067),2.93,0,10,(-.017,-.214,.017),(.913,.86)),
    # Details substitute a fixed lens and explicit optical centre for automatic fitting.
    '04':((-.76,-.95,.37),.596,-32,7.1,(-.017,-.152,.08),83,(-.012,-.138,.052)),
    '05':((-.64,-.78,.975),.42,4,13,(-.009,-.472,.058),82,(-.008,-.454,.033)),
    '06':((-.67,-.90,.34),.368,-31,12,(-.009,-.660,.006),97,(-.002,-.636,.005)),
}
# Camera motion follows a visible feature on the model through the exposure.
# Coordinates below refer to an 850-wide review, with the origin at the top left.
moves={
    '01':(409,165,1.96,.009,(94,289),(755,85)),
    '02':(463,210,-1.75,.022,(102,140),(774,380)),
    '03':(361,192,1.37,-.025,(60,210),(792,190)),
}

def track(cam,key):
    u,v,roll,zoom,left,right=moves[key]
    pose=cam.matrix_world.copy()
    dg=bpy.context.evaluated_depsgraph_get()
    a,b,c,d=cam.data.view_frame(scene=s)
    def hit(x,y):
        nx,ny=x/850,y/(850*9/16)
        ray=pose.to_quaternion()@d.lerp(a,nx).lerp(c.lerp(b,nx),ny)
        yes,p,n,i,ob,m=s.ray_cast(dg,pose.translation,ray.normalized())
        if yes:return (ob.name,p)
    centre=hit(u,v)
    assert centre,(key,u,v)
    pivot=centre[1]
    checks=[p for p in (hit(*left),centre,hit(*right)) if p]
    r.use_motion_blur=True
    r.motion_blur_position='CENTER'
    r.motion_blur_shutter=.5
    axis=pose.to_3x3()@Vector((0,0,1))
    for f in (0,1,2):
        t=(f-1)/r.motion_blur_shutter
        spin=Matrix.Rotation(t*math.radians(roll),4,axis)
        mat=spin@pose
        mat.translation=pivot+(spin.to_3x3()@(pose.translation-pivot))*(1+t*zoom)
        cam.matrix_world=mat
        for path in ('location','rotation_euler'):
            cam.keyframe_insert(data_path=path,frame=f)
    for layer in cam.animation_data.action.layers:
        for strip in layer.strips:
            for bag in strip.channelbags:
                for curve in bag.fcurves:
                    for p in curve.keyframe_points:p.interpolation='LINEAR'
    def view(t):
        s.frame_set(int(t),subframe=t-int(t))
        if key in ('01','02','03'):
            x0,x1,y0,y1=bounds(cam)
            print('Exposure',t,'bounds',x0,x1,y0,y1,flush=True)
            assert min(x0,1-x1,y0,1-y1)>.024
        return [Vector((x*3840,y*2160)) for x,y,z in (world_to_camera_view(s,cam,p) for name,p in checks)]
    start=view(.75)
    end=view(1.25)
    s.frame_set(1)
    assert max(abs(a-b) for row,col in zip(pose,cam.matrix_world) for a,b in zip(row,col))<1e-5
    print('Tracked',centre[0],u,v,roll,zoom,flush=True)
    for (name,p),startpx,endpx in zip(checks,start,end):
        print('Travel',key,name,round((endpx-startpx).length,2),'px',flush=True)

def render(key,variant):
    name=["01-Low-Front","02-High-Rear","03-Side-Profile","04-UH-1-and-Receiver","05-Perst-2-and-Handguard","06-Drakon"][int(key)-1]
    dst=out/(name+('-Motion' if variant=='Motion' else '')+'.png')
    dst.parent.mkdir(exist_ok=True,parents=True)
    assert not dst.exists(),dst
    s.cycles.samples={'draft':(12,20),'test':(26,42),'final':(80,128)}[quality][variant=='Motion']
    s.cycles.adaptive_min_samples={'draft':8,'test':14,'final':24 if variant=='Sharp' else 48}[quality]
    r.filepath=str(dst)
    print('Render',key,variant,quality,s.cycles.samples,flush=True)
    bpy.ops.render.render(write_still=True)

for key in keys.split(','):
    r.use_motion_blur=False
    s.frame_set(1)
    cam=pose(key,*angles[key])
    print('CAM',key,'lens',cam.data.lens,'f',cam.data.dof.aperture_fstop,'focus',cam.data.dof.focus_distance,'shift',cam.data.shift_x,cam.data.shift_y, 'bounds',bounds(cam) if key in moves else 'detail',flush=True)
    if 'sharp' in variants:render(key,'Sharp')
    if 'motion' in variants:
        track(cam,key)
        render(key,'Motion')
