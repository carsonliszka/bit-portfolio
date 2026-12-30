"""Build local shader masks in AK rest coordinates. R deck loss, G edge polish, B cell loss."""
import bpy,numpy as np,sys,hashlib
from pathlib import Path
from collections import Counter
D=bpy.data
file=Path(sys.argv[sys.argv.index('--')+1]).resolve()
assert not file.exists()
S=48
t=414+(.5+np.arange(82*S,dtype='f')[None,:])/S
x=-24+(.5+np.arange(48*S,dtype='f')[:,None])/S
data=np.zeros((x.size,t.size,4),'f')
data[:,:,3]=1.
loss,polish,cell=[data[:,:,i] for i in range(3)]
def sat(v):return np.clip(v,0.,1.)
def patch(u,v,w,h):
    return np.s_[max(0,int((v-h+24)*S)):int((v+h+24)*S)+1,max(0,int((u-w-414)*S)):int((u+w-414)*S)+1]
def xy(ix):return t[:,ix[1]],x[ix[0],:]
def brush(m,u,v,w,h,level,angle=0):
    a=np.deg2rad(angle)
    c,s=np.cos(a),np.sin(a)
    ix=patch(u,v,abs(w*c)+abs(h*s),abs(w*s)+abs(h*c))
    a,b=xy(ix)
    i,j=a-u,b-v
    d=((i*c+j*s)/w)**2+((j*c-i*s)/h)**2
    np.maximum(m[ix],level*sat(1.-d)**1.5,out=m[ix])
def boundary(name,z):
    obj=D.objects['P2 | '+name]
    m=obj.data
    v=np.array([(-a.vector.y,a.vector.x,a.vector.z) for a in m.attributes['AK rest'].data])
    keys=Counter(k for p in m.polygons if p.normal.z>.998 and abs(v[p.vertices[0],2]-z)<.001 for k in p.edge_keys)
    segs=[v[[a,b],:2] for (a,b),n in keys.items() if n==1]
    print('Contour',name,z,len(segs))
    assert len(segs)>15
    out=np.full(loss.shape,2.,'f')
    for (a,b),(c,d) in segs:
        ix=patch((a+c)*.5,(b+d)*.5,abs(a-c)*.5+.55,abs(b-d)*.5+.55)
        T,X=xy(ix)
        p,q=T-a,X-b
        delta=(c-a)**2+(d-b)**2
        if delta<1.e-12:continue
        h=sat((p*(c-a)+q*(d-b))/delta)
        dist=np.hypot(p-h*(c-a),q-h*(d-b))
        np.minimum(out[ix],dist,out=out[ix])
    return out,segs
deck,segments=boundary('Control plate',62.14)
battery,_=boundary('Cell spine',62.11)
# The selector opening is asymmetric. Interpolate the lower lip from the actual top polygon.
ref=Path(__file__).resolve().parent/'References'/'Selector-Wear.png'
def figure():
    print('Reference',ref,hashlib.sha256(ref.read_bytes()).hexdigest())
    im=D.images.load(str(ref),check_existing=False)
    im.colorspace_settings.name='Non-Color'
    assert tuple(im.size)==(1280,720)
    pixels=np.empty((720,1280,4),'f')
    im.pixels.foreach_get(pixels.ravel())
    D.images.remove(im)
    return pixels[::-1,:,0]*255.
def sample(v,u,y):
    i,j=np.floor(u).astype('i'),np.floor(y).astype('i')
    a,b=u-i,y-j
    return (1-b)*((1-a)*v[j,i]+a*v[j,i+1])+b*((1-a)*v[j+1,i]+a*v[j+1,i+1])
ix=patch(442.0,-2.55,3.42,3.67)
T,X=xy(ix)
verts=np.vstack(segments)
verts=verts[(verts[:,0]>438.3)&(verts[:,0]<447.5)&(verts[:,1]<-.5)&(verts[:,1]>-4.2)]
verts=verts[verts[:,0].argsort()]
assert len(verts)>10
lip=np.interp(T,verts[:,0],verts[:,1])
print('Selector rim',verts[::4].round(3))
# Measure the bright chip against the local recess in reference 2, excluding knob and letters.
# Register by distance from the edge. The dark background and the lift in every broad plane drop out.
y=216.5+(T-442.35)*11.7
edge=np.interp(y,[190,205,214,218,222,226,230,235,240,246],[378,378,378,376,373,368,365,361,358,356])
u=edge+(X-lip)*12.2
frag=sample(figure(),u,y)
shape=sat((frag-108.)/41.)*sat((y-195)/7.)*sat((241-y)/5.)*sat((X-lip+3.25)*3.)*sat((lip-X+.16)*10.)
# The index dot on this Perst is nearer to the recess than in the light-background reference.
shape*=sat((np.hypot(T-440.872,X+3.236)-.53)*6.)
np.maximum(loss[ix],shape*.74,out=loss[ix])
print('Selector area in texels',int((shape>.30).sum()))
assert (shape>.3).sum()>500
# Hand-placed pressure zones, then intersect the areas with measured edges.
for target,dist,areas in [
    (loss,deck,[(442,-1.9,5.7,2.7,.96),(438.1,9.2,3.1,4.7,.57),(448.7,13.3,4.3,1.6,.20),
      (452.6,.1,1.9,2.5,.42),(434.2,17.6,5.,3.5,.68),(442.,17.66,6.,1.4,.42),
      (463.8,17.9,5.3,1.6,.56),(472.8,18.3,4.6,2.9,.40),(474.8,9.8,3.1,2.,.44),
      (466.3,7.1,6.,1.8,.31),(470.2,-2.4,4.6,1.8,.39),(460.6,2.1,1.5,3.8,.23),
      (454.1,-6.42,7.,1.6,.29),(433.2,-5.3,3.6,1.9,.41)]),
    (cell,battery,[(439.,-19.6,9.,1.9,.48),(448.,-7.54,7.,2.4,.27),(461.,-8.15,7.,1.6,.38),
      (470.,-19.28,3.1,1.2,.39),(464.57,-19.6,2.4,2.3,.24),(430.4,-9.,1.7,3.1,.70),
      (456.6,-18.35,3.7,2.5,.17),(480.1,-19.5,4.,2.,.38)])]:
    contact=np.zeros_like(loss)
    for spot in areas:brush(contact,*spot)
    np.maximum(target,contact*sat(1.-dist/.165),out=target)
    np.maximum(polish,(contact+.115)*sat(1.-dist/.39),out=polish)
# Handle contact only on the seated cap, top screw lips, exposed shoulder and panel.
for spot in [(441.3,-2.2,5.8,2.1,.61,2),(466.2,11.48,4.1,4.4,.27,0),
             (473.5,-4.,2.,1.,.36,18),(434.8,-3.8,2.3,2.,.43,0),(471.6,16.53,2.8,1.8,.39,0)]:
    brush(polish,*spot)
for spot in [(435.45,15.5,.31,.116,.68,24),(435.1,15.18,.144,.09,.53,-15),(435.41,15.3,.22,.11,.60,38),
             (432.78,17.22,.41,.13,.71,36),(433.25,17.51,.19,.091,.54,24),(440.18,-3.22,.109,.132,.54,-28),
             (447.8,-2.85,.069,.115,.49,29),(449.2,16.51,.12,.17,.40,-9),(469.5,17.34,.098,.13,.29,0)]:
    brush(loss,*spot)
for spot in [(437.68,17.55,.16,.083,.53,38),(433.52,16.67,.13,.077,.49,19),
            (460.12,15.63,.086,.055,.37,5),(472.66,9.83,.143,.08,.46,-5),
            (465.15,-4.71,.08,.077,.29,0),(440.2,15.5,.095,.063,.41,40),(451.33,13.38,.12,.057,.4,15)]:
    brush(loss,*spot)
for spot in [(449.3,-15.24,.35,.20,.76,-14),(449.16,-15.01,.25,.16,.70,35),(449.49,-15.08,.16,.15,.61,3),
             (448.9,-15.47,.098,.24,.53,10),(449.37,-15.78,.073,.11,.48,-13),(439.8,-17.42,.119,.084,.67,-27),
             (436.18,-9.08,.159,.063,.57,27),(457.04,-15.27,.091,.088,.60,1),(463.1,-16.61,.08,.123,.46,57),
             (473.6,-18.8,.11,.27,.57,-32),(432.6,-8.4,.15,.071,.62,21)]:
    brush(cell,*spot)
# Short, separated strips where the pale lip catches the key in both references.
for channel,dist,zones in [
    (loss,deck,[(432.96,9.2,1.31,9.3,.66),(433.08,14.56,.69,2.6,1.01),
      (433.42,16.75,1.6,2.1,1.26),(435.68,17.36,3.85,.61,1.04),
      (441.84,17.36,5.7,.65,.75),(448.36,17.36,5.12,.65,.60),(455.22,17.36,4.4,.51,.42),
      (461.45,19.24,3.24,1.36,.93),(465.72,19.45,4.61,.82,.64),
      (438.29,10.56,2.24,4.58,.65),(436.73,5.16,1.62,4.12,.59),(443.62,13.71,5.85,1.14,.55),
      (452.93,.32,2.76,2.42,.72),(465.65,7.27,6.79,.93,.60),(472.32,-1.96,3.82,1.4,.6)]),
    (cell,battery,[(429.13,-20.71,1.86,1.95,1.09),(431.39,-21.46,5.1,.77,.60),
      (430.29,-16.23,1.02,4.73,.69),(433.82,-7.64,4.8,.87,.73),
      (441.24,-7.65,6.25,.66,.58),(452.19,-7.64,7.46,.96,.46),(476.45,-21.46,5.3,.53,.54)])]:
    narrow=np.zeros_like(loss)
    for spot in zones:brush(narrow,*spot)
    np.maximum(channel,narrow*sat(1.-dist/.18),out=channel)
    np.maximum(polish,narrow*sat(1.-dist/.29),out=polish)
print('Active pixels',*[int((v>.18).sum()) for v in (loss,polish,cell)])
im=D.images.new('Perst local surface data',width=t.size,height=x.size,alpha=False,is_data=True)
im.pixels.foreach_set(data.ravel())
im.filepath_raw=str(file)
im.file_format='PNG'
im.save()
print('Contact SHA256',hashlib.sha256(file.read_bytes()).hexdigest())
