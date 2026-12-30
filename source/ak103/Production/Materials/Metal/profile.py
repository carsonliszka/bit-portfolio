"""Blender shader data. Each RGB row stores roughness change, height and coat roughness change."""
import bpy,sys,hashlib
from pathlib import Path
import numpy as np
D=bpy.data
out=Path(sys.argv[sys.argv.index('--')+1]).resolve()
assert not out.exists()
tex=Path(__file__).resolve().parent/'References'
def read(path):
    f=bpy.data.images.load(str(path),check_existing=False)
    f.colorspace_settings.name='Non-Color'
    x=np.empty((f.size[1],f.size[0],4),'f')
    f.pixels.foreach_get(x.ravel())
    bpy.data.images.remove(f)
    return x[::-1,:,0].copy()

def sat(q): return np.clip(q,0.,1.)
def blur(q,n):
    for ax in (0,1):
        b=[(0,0),(0,0)]
        b[ax]=(n+1,n)
        v=np.cumsum(np.pad(q,b,mode='edge'),axis=ax,dtype=np.float64)
        m=2*n+1
        q=((v[m:]-v[:-m]) if ax==0 else (v[:,m:]-v[:,:-m]))/m
    return q.astype('f')
def sample(q,u,v):
    x=sat(u)*(q.shape[1]-1)
    y=sat(v)*(q.shape[0]-1)
    i=np.minimum(x.astype('i'),q.shape[1]-2)
    j=np.minimum(y.astype('i'),q.shape[0]-2)
    f,g=(x-i).astype('f'),(y-j).astype('f')
    return (q[j,i]*(1-f)+q[j,i+1]*f)*(1-g)+(q[j+1,i]*(1-f)+q[j+1,i+1]*f)*g

def donor(path,boxes):
    print(path,hashlib.sha256(path.read_bytes()).hexdigest())
    image=read(path)
    for x,y,w,h in boxes:
        v=image[y:y+h,x:x+w]
        # Remove lighting-scale drift, retain fine and intermediate roughness.
        high=v-blur(v,5)
        d=high+.23*(blur(v,5)-blur(v,12))
        rms=float(d.std())
        assert rms>1.e-4 and d.shape==(h,w)
        print('Source window',x,y,w,h,'rms',round(rms,5))
        tiles.append(np.clip(d/rms,-2.8,2.8))
tiles=[]
prev=tex
donor(prev/'akm_receiver_barrel_basecolor_roughness_metallic.png',[(1049,37,594,71),(1060,235,340,60)])
donor(prev/'pp19_receiver_dustcover_basecolor_roughness_metallic.png',[(1154,1061,744,119),(1164,1304,406,56)])
donor(tex/'aks74u_Roughness.png',[(795,1861,290,129),(365,1868,272,134)])
donor(tex/'b33AKSU_Roughness.png',[(925,470,505,120)])
donor(tex/'b11ub19n_Roughness.png',[(95,524,179,34)])
scale=14
# (left,bottom,width,height,atlas x,atlas y). Each island has a second flank above it.
regions={'body':(-2,-39,258,58,0,0),'cover':(-2,0,236,40,0,116),
         'lever':(50,-21,112,34,0,196),'arm':(192,8,106,34,112,196),
         'guard':(240,-31,280,72,258,0),'heads':(-2,-39,520,50,0,264)}
W,H=538,364
buf=np.full((H*scale,W*scale,4),128/255,'f')
buf[:,:,3]=1.
def bell(u):return np.exp(-u*u)
def begin(key,flank):
    global t,z,q,side,dr,dh,dc
    side=flank
    t0,z0,w,h,j,k=regions[key]
    k+=side*h
    q=buf[k*scale:(k+h)*scale,j*scale:(j+w)*scale,:3]
    t=t0+(.5+np.arange(w*scale,dtype='f')[None,:])/scale
    z=z0+(.5+np.arange(h*scale,dtype='f')[:,None])/scale
    dr,dh,dc=np.zeros((3,h*scale,w*scale),'f')
def finish():
    for i,(d,s) in enumerate([(dr,.36),(dh,.100),(dc,.36)]):
        q[:,:,i]=sat(128/255+d/s)
    print('Range',*[tuple(round(float(a),5) for a in (d.min(),d.mean(),d.max())) for d in (dr,dh,dc)])
def zone(x,y,w,h):
    return np.s_[max(0,int((y-h-z[0,0])*scale)):max(0,int((y+h-z[0,0])*scale)+1),
                 max(0,int((x-w-t[0,0])*scale)):max(0,int((x+w-t[0,0])*scale)+1)]
def coords(s):return t[:,s[1]],z[s[0],:]
def finish_patch(index,x,y,w,h,angle,value,depth):
    # Smooth local support. Vary the source direction on the reverse side.
    a=np.deg2rad(angle)
    c,b=np.cos(a),np.sin(a)
    ix=zone(x,y,abs(w*c)+abs(h*b),abs(w*b)+abs(h*c))
    X,Y=coords(ix)
    u=((X-x)*c+(Y-y)*b)/w
    v=((Y-y)*c-(X-x)*b)/h
    fade=sat(1-u*u-v*v)**2
    f=sample(tiles[index],.5+u*(.5-side),.5-v*.5)
    dr[ix]+=fade*(value+depth*f)
    dc[ix]+=fade*(value*.68+depth*.36*f)
    dh[ix]+=fade*.00044*f
def fit(x,y,r,phase,polish,pressed=False):
    # Slight asymmetry around the actual hardware centers. No new marks in albedo.
    ix=zone(x,y,r*2.25,r*2.25)
    X,Y=coords(ix)
    u,v=(X-x)/r,(Y-y)/r
    a=phase+1.82*side
    f=u*np.cos(a)+v*np.sin(a)
    g=v*np.cos(a)-u*np.sin(a)
    rad=np.sqrt((u+.019*np.sin(a))**2+(v-.021*np.cos(a))**2)
    if pressed:
        rim=bell((rad-1.03)/.44)
        dh[ix]-=.015*rim*(1+.33*f-.21*g)
        dr[ix]-=.017*rim*(1-.44*f)
        dc[ix]-=.012*rim
        return
    face=sat((1.16-rad)*7.0)
    bruise=bell((f-.29)/.53)*bell((g+.38)/.80)
    band=bell((rad-.8)/.13)*sat(.54+.53*f-.36*g)
    grain=sample(tiles[4+side],.47+.35*f,.48+.38*g)
    cut=np.sin(rad*(51.+phase)+.55*grain)
    offset=face*(polish-.049*bruise-.046*band+.016*grain+.006*cut)
    dr[ix]+=offset
    dc[ix]+=offset*.68
    dh[ix]+=face*(.020*bruise-.009*band+.00076*grain+.0008*cut+.007*f*g)
domes=[(231.3,-4.12,3.505,.4,-.091),(215.5,-4.36,3.356,2.2,-.062),
       (193.9,-21.48,3.356,-1.2,-.085),(11.9,-4.6,3.119,3.85,-.055),(16.7,-29,3.485,4.42,-.087)]
flats=[(204.34,-4.49,3.23,2.75,-.026),(44.4,-15.8,2.479,1.35,-.035),
       (134.32,-15.92,2.864,5.1,-.022),(80,-30,2.58,2.5,-.052),(117.3,-23.12,2.46,.83,-.049)]
pivots=[(59.79,-11.92,3.764,3.8,-.048),(154.3,5.1,1.203,-1.1,-.028)]
slots=[(267,2,4.17,1.7,-.015),(287,2,4.17,-.1,-.043),(318.5,2,4.17,4.1,-.022),
       (389,2,4.17,2.3,-.046),(503.25,2,4.17,5.65,-.019)]
stamped=[(398.25,1,3.31,.5,-.054),(429.75,1,3.31,2.87,-.036)]
for flank in range(2):
    begin('body',flank)
    dr[:]=-.029-.017*bell((z+34.4)/2.4)
    dc[:]=-.027
    for head in (domes+flats if not side else domes[:3]+[(10.66,-4.2,3.03,1.,0),(16.3,-28.9,2.7,4.,0),(79.85,-30,2.56,1.,0),(133.37,-15.7,3.15,.7,0)]):
        fit(*head,pressed=True)
    finish_patch(0,52+side*16,-9,48,9,.5,-.016,.021)
    finish_patch(1,143-side*41,-29,34,7,-2,-.023,.019)
    finish_patch(4,211+side*4,-12,31,15,11,-.011,.022)
    finish_patch(3,84,-23,26,7,12,.010,.016)
    if not side:finish_patch(5,165,-7,19,12,20,-.027,.024)
    finish()
    begin('cover',flank)
    ridge=23.84+3.55*sat((t-143.)/23.)
    dr[:]=-.034-.033*bell((z-ridge)/2.0)-.014*bell((z-2)/1.7)
    dc[:]=-.029-.025*bell((z-ridge)/2.55)
    finish_patch(6,97-24*side,24,79,10,.2,-.016,.018)
    finish_patch(2,68+55*side,12.5,60,9.4,1,.009,.018)
    finish_patch(3,162-7*side,16.3,28,5.4,1,-.022,.024)
    finish_patch(4,22+4*side,14,8,12,-25,-.024,.020)
    finish()
    begin('lever',flank)
    dr[:]=-.034
    dc[:]=-.018
    finish_patch(1,114,-3.5,47,6,12,-.024,.023)
    finish_patch(5,64,-12,11,8,20,-.009,.023)
    finish()
    begin('arm',flank)
    dr[:]=-.022
    dc[:]=-.013
    finish_patch(6,244,25,44,7,-14.59,-.016,.015)
    finish()
    begin('guard',flank)
    # Satin sides. Narrower reflections on the sloping transitions of the extrusion.
    slope=bell((z-27.1)/3.35)+bell((z+8.5)/2.45)+bell((z-11.85)/1.2)
    dr[:]=.019-.075*slope
    dc[:]=.007-.044*slope
    finish_patch(7,345+32*side,18.3,42,8,0,-.01,.021)
    finish_patch(6,429-15*side,26,50,8,.2,-.019,.020)
    finish_patch(4,475,1,25,12,-2,-.018,.014)
    finish_patch(0,348+37*side,-4,56,8,.2,-.016,.017)
    finish_patch(3,292,2.3,29,8,-.25,-.021,.016)
    finish_patch(1,379-50*side,-17,53,8,.4,-.015,.015)
    finish()
    begin('heads',flank)
    for head in (slots if side else domes+flats+pivots+slots+stamped):fit(*head)
    finish()
im=D.images.new('Luster data',width=W*scale,height=H*scale,alpha=False,is_data=True)
im.pixels.foreach_set(buf.ravel())
im.filepath_raw=str(out)
im.file_format='PNG'
im.save()
print('Profile',W*scale,H*scale,hashlib.sha256(out.read_bytes()).hexdigest())
