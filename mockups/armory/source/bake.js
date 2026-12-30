import * as THREE from 'three';
const r=new THREE.WebGLRenderer({powerPreference:'high-performance',preserveDrawingBuffer:true});
const NOISE = `float h1(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
vec2 h2(vec2 p){ return vec2(h1(p),h1(p+17.7)); }
float vn(vec2 p){ vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h1(i),h1(i+vec2(1,0)),f.x),mix(h1(i+vec2(0,1)),h1(i+vec2(1,1)),f.x),f.y); }
float fbm(vec2 p){ float s=0.,k=.5; for(int i=0;i<6;i++){ s+=k*vn(p); p=mat2(1.6,1.2,-1.2,1.6)*p+7.3; k*=.5; } return s; }
float crack(vec2 p){ p+=.35*vec2(fbm(p*1.7),fbm(p*1.7+9.)); vec2 n=floor(p),f=fract(p),mr; float m=8.; for(int j=-1;j<=1;j++)for(int i=-1;i<=1;i++){ vec2 g=vec2(i,j),o=h2(n+g),d=g+o-f; float l=dot(d,d); if(l<m){m=l;mr=d;} } m=8.; for(int j=-2;j<=2;j++)for(int i=-2;i<=2;i++){ vec2 g=vec2(i,j),o=h2(n+g),d=g+o-f; if(dot(mr-d,mr-d)>1e-5) m=min(m,dot(.5*(mr+d),normalize(d-mr))); } return m; }`;
const quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2)), qs = new THREE.Scene(), qc = new THREE.Camera(); quad.frustumCulled = false; qs.add(quad);
const VS = 'varying vec2 u; void main(){ u=uv; gl_Position=vec4(position.xy,0.,1.); }';
const only=(new URLSearchParams(location.search).get('t')||'').split(','); window.files={}; let CUR='';
const jobs=[]; function bake(mw,mh,px,surf,o={}){ jobs.push({mw,mh,px,surf}); return jobs.length-1; }
const wall = (seed, extra = '') => `vec2 s=p+${seed.toFixed(1)}; float n1=fbm(s*1.1),n2=fbm(s*7.),n3=fbm(s*46.); float y=p.y;
  vec3 conc=mix(vec3(.15,.145,.13),vec3(.36,.345,.31),n1*.6+n2*.4)*(.8+.4*n3);
  float line=1.34+(fbm(vec2(s.x*3.,2.))-.5)*.02, low=smoothstep(line+.003,line-.003,y);
  vec3 up=vec3(.42,.405,.335)*(.62+.7*n1)*(.9+.2*n3), gr=vec3(.085,.15,.105)*(.55+.9*n1)*(.9+.2*n3); vec3 paint=mix(up,gr,low);
  float f=fbm(s*2.1+31.)+.42*(fbm(s*17.)-.5)+.13*smoothstep(.55,0.,y)+.05*exp(-abs(y-line)*7.)+.05*smoothstep(2.3,2.8,y);
  float chip=smoothstep(.635,.645,f), rim=smoothstep(.60,.637,f)*(1.-chip);
  c=mix(paint*(1.-.35*rim),conc*.8,chip);
  float seam=min(abs(fract(s.x/1.22)-.5)*1.22,9.); float sg=smoothstep(.007,.0,seam); 
  float ck=crack(s*.62), cm=smoothstep(.50,.62,fbm(s*.7+55.)); float cr=smoothstep(.010+.012*n2,.0,ck)*cm;
  float st=pow(fbm(vec2(s.x*10.,p.y*.45+4.)),2.2)*2.2; float drip=st*smoothstep(.4,2.8,y); c*=1.-.62*clamp(drip,0.,1.);
  c=mix(c,vec3(.16,.075,.03),.55*smoothstep(.60,.8,fbm(vec2(s.x*13.+40.,p.y*.5)))*smoothstep(.9,2.6,y));
  c*=mix(.35,1.,smoothstep(0.,.45,y+.25*(n1-.5))); c*=mix(.6,1.,smoothstep(2.8,2.45,y+.2*(n2-.5))); c*=1.-.75*cr; c*=1.-.5*sg;
  h=-.0022*chip+.0011*n3*(.35+chip)+.0016*n2-.006*cr-.004*sg; ro=mix(.50+.32*n2,.93,chip); ro=mix(ro,.9,cr); me=0.; ${extra}`;
const T = {
  back: bake(4.8, 2.8, 640, wall(3.1), { fit: 1 }), left: bake(7, 2.8, 420, wall(23.7), { fit: 1 }), right: bake(7, 2.8, 420, wall(47.3), { fit: 1 }),
  ceil: bake(4.8, 7, 300, `float n1=fbm(p*.9),n2=fbm(p*6.),n3=fbm(p*40.); float bd=abs(fract(p.x/.145)-.5)*.145; float id=floor(p.x/.145); c=mix(vec3(.12,.115,.105),vec3(.30,.285,.255),n1*.55+n2*.45)*(.82+.3*h1(vec2(id,3.)))*(.85+.3*n3); c*=1.-.4*smoothstep(.62,.75,fbm(p*1.3+20.)); h=.0035*h1(vec2(id,8.))-.004*smoothstep(.004,0.,bd)+.0012*n3+.001*fbm(vec2(p.x*60.,p.y*3.)); c*=1.-.35*smoothstep(.005,0.,bd); ro=.9; me=0.;`, { fit: 1 }),
  floor: bake(4.8, 7, 460, `float n1=fbm(p*.8+4.),n2=fbm(p*5.),n3=fbm(p*48.); vec2 g=abs(fract((p+vec2(.55,.2))/1.4)-.5)*1.4; float sl=smoothstep(.009,.003,min(.7-g.x,.7-g.y)); vec2 id=floor((p+vec2(.55,.2))/1.4);
     c=mix(vec3(.10,.096,.088),vec3(.29,.275,.245),n1*.5+n2*.5)*(.78+.35*h1(id))*(.82+.36*n3); float wet=smoothstep(.53,.60,fbm(p*.75+vec2(8.,3.))+.10*(n2-.5)); float ck=crack(p*.7+5.),cr=smoothstep(.012,.0,ck)*smoothstep(.48,.6,fbm(p*.6+70.));
     float oil=smoothstep(.62,.70,fbm(p*1.9+90.)); c*=1.-.55*oil; c*=1.-.42*wet; c*=1.-.7*sl; c*=1.-.7*cr; h=.0011*n3*(1.-wet)+.0014*n2*(1.-wet)-.006*sl-.005*cr; ro=mix(.62+.3*n2,.13+.12*n2,wet); me=0.;`, { fit: 1 }),
  steel: bake(2, 2, 700, `float n1=fbm(p*2.),n2=fbm(p*11.),n3=fbm(p*90.); float sc=smoothstep(.71,.76,fbm(vec2(p.x*4.,p.y*160.)))+smoothstep(.73,.78,fbm(vec2(p.y*5.+p.x*30.,p.x*150.))); c=vec3(1.)*(.72+.45*n1)*(.92+.16*n3); c+=.35*sc; float ru=smoothstep(.66,.72,fbm(p*3.3+12.)+.2*(n2-.5)); c=mix(c,vec3(.55,.28,.14)*(.6+.7*n2),ru*.75); h=.0004*n3-.0006*ru*n2+.0006*n2; ro=clamp(.42+.30*(n1-.3)+.35*ru-.1*sc,.2,1.); me=0.;`),
  galv: bake(2, 2, 600, `float n1=fbm(p*3.),n2=fbm(p*14.),n3=fbm(p*70.); c=vec3(.40,.395,.375)*(.62+.6*n1)*(.9+.2*n3); float ru=smoothstep(.60,.70,fbm(p*4.+31.)+.25*(n2-.5)); c=mix(c,vec3(.20,.095,.045)*(.6+.8*n2),ru); h=.0005*n2; ro=mix(.38+.3*n2,.9,ru); me=mix(.85,.1,ru);`),
  wood: bake(2, 1, 800, `float pl=floor(p.y/.142); vec2 s=vec2(p.x+h1(vec2(pl,2.))*7.,p.y); float gr=fbm(vec2(s.x*2.2,s.y*46.+2.*fbm(s*3.))),n=fbm(p*8.); float e=smoothstep(.0025,.0,abs(fract(p.y/.142)-.0)*.142)+smoothstep(.0025,0.,abs(1.-fract(p.y/.142))*.142); c=mix(vec3(.075,.045,.025),vec3(.27,.175,.095),gr)*(.65+.6*h1(vec2(pl,5.)))*(.7+.55*n); c*=1.-.75*e; c*=1.-.5*smoothstep(.6,.72,fbm(p*3.+9.)); h=.0011*gr-.003*e; ro=.55+.35*gr; me=0.;`),
};

(async()=>{ for(const k of only){ const {mw,mh,px,surf}=jobs[T[k]]; const w=Math.round(mw*px),h=Math.round(mh*px); r.setSize(w,h,false);
 for(let pass=0;pass<3;pass++){ quad.material=new THREE.ShaderMaterial({depthTest:false,vertexShader:VS,fragmentShader:`varying vec2 u; ${NOISE}
  void surf(vec2 p,out vec3 c,out float h,out float ro,out float me){ ${surf} }
  void main(){ vec2 p=u*vec2(${mw.toFixed(4)},${mh.toFixed(4)}); vec3 c; float h,ro,me; surf(p,c,h,ro,me); ${pass===0?'c=clamp(c,0.,1.); gl_FragColor=vec4(mix(c*12.92,1.055*pow(c,vec3(1./2.4))-.055,step(.0031308,c)),1.);':pass===2?'gl_FragColor=vec4(1.,ro,me,1.);':`float e=${(1/px).toFixed(6)},hx,hy,a,b; vec3 k; surf(p+vec2(e,0.),k,hx,a,b); surf(p+vec2(0.,e),k,hy,a,b); gl_FragColor=vec4(normalize(vec3((h-hx)/e,(h-hy)/e,1.))*.5+.5,1.);`} }`});
  r.render(qs,qc); const bl=await new Promise(f=>r.domElement.toBlob(f,'image/webp',pass===1?.97:.93)); const u8=new Uint8Array(await bl.arrayBuffer()); let str=''; for(let i=0;i<u8.length;i+=32768) str+=String.fromCharCode(...u8.subarray(i,i+32768)); window.files[k+'-'+'cno'[pass]+'.webp']=btoa(str); console.log(k,pass,w+'x'+h,(u8.length/1024|0)+'KB'); } } window.ready=true; })();
