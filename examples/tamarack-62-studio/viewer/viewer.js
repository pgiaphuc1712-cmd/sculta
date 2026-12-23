import * as T from 'three';import {GLTFLoader} from 'three/addons/loaders/GLTFLoader.js';import {OrbitControls} from 'three/addons/controls/OrbitControls.js';
const $=s=>document.getElementById(s);
const CFG=window.CAR_CFG||{};
async function launch(){
 const renderer=new T.WebGLRenderer({canvas:$("view"),alpha:true,antialias:true});renderer.toneMapping=T.ACESFilmicToneMapping;renderer.toneMappingExposure=.98;renderer.setPixelRatio(Math.min(devicePixelRatio,1.65));
 const scene=new T.Scene(), camera=new T.PerspectiveCamera(30,1,.04,80),ctl=new OrbitControls(camera,renderer.domElement);ctl.enablePan=false;ctl.target.set(0,.72,0);ctl.minDistance=.12;ctl.maxPolarAngle=Math.PI*.965;ctl.minPolarAngle=.035;ctl.autoRotateSpeed=1.3;
 const env=new T.Scene();env.background=new T.Color(.38,.43,.51);
 function soft(x,y,z,w,h,v){let o=new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshBasicMaterial({color:new T.Color(v,v*1.01,v*1.04),side:T.DoubleSide}));o.position.set(x,y,z);o.lookAt(0,0,0);env.add(o)}
 soft(0,-4,0,25,25,.082);soft(0,2.6,-5,10,1.3,6);soft(1,4,3,8,2,3.8);soft(-5,2,0,2,6,2.1);soft(5,1.5,1,1,5,3.9);soft(0,4,0,4,2,1.8);soft(0,0,6,12,1.2,.06);
 const pm=new T.PMREMGenerator(renderer);scene.environment=pm.fromScene(env).texture;pm.dispose();
 const sun=new T.DirectionalLight(0xfffafa,1.05);sun.position.set(-3,6,2);scene.add(sun);
 const img=document.createElement('canvas');img.width=512;img.height=256;const ctx=img.getContext('2d');ctx.filter='blur(17px)';ctx.fillStyle='#08101cc9';ctx.fillRect(44,44,424,168);ctx.filter='blur(7px)';ctx.fillStyle="#08101c58";ctx.fillRect(60,58,392,140);ctx.fillStyle="#08101cdb";for(let x of [128,384])for(let y of [52,204])ctx.fillRect(x-23,y-17,46,34);
 const sh=new T.Mesh(new T.PlaneGeometry(6.3,3.05),new T.MeshBasicMaterial({map:new T.CanvasTexture(img),transparent:true,depthWrite:false}));sh.rotation.x=-Math.PI/2;sh.position.y=-.003;scene.add(sh);
 const dec=new Blob([Uint8Array.from(atob($('data').textContent.trim()),x=>x.charCodeAt(0))]).stream().pipeThrough(new DecompressionStream('gzip'));
 const packed=new Uint8Array(await new Response(dec).arrayBuffer()),bytes=new Uint8Array(packed.length);for(let j=0;j<4;j++)for(let k=0;k<packed.length/4;k++)bytes[k*4+j]=packed[k+j*packed.length/4];const raw=bytes.buffer;const {scene:car}=await new GLTFLoader().parseAsync(raw,'');$('exportRace').onclick=()=>{let a=document.createElement('a');a.href=URL.createObjectURL(new Blob([raw],{type:'model/gltf-binary'}));a.download=CFG.glbName;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),8000)};
 const get=n=>car.getObjectByName(n);
 const wrap=new T.Group();wrap.rotation.y=CFG.wrapY||0;wrap.add(car);scene.add(wrap);
 const bodyG=new T.Group();wrap.add(bodyG);
 const all=q=>[...document.querySelectorAll(q)],pressed=(e,v)=>e.setAttribute('aria-pressed',v),choose=(list,i)=>list.forEach((a,j)=>pressed(a,i===j));
 // ---------- wheel rigging (car space): steer group > spin group + fixed (caliper etc) ----------
 const stew=[];
 for(const cn of CFG.corners){
   const centre=new T.Vector3(...cn.centre);
   const steerG=new T.Group();steerG.position.copy(centre);steerG.name='Steer_'+cn.key;car.add(steerG);
   const spinG=new T.Group();spinG.name='Spin_'+cn.key;steerG.add(spinG);
   for(const n of cn.spin){const o=get(n);if(o)spinG.attach(o)}
   for(const n of cn.fixed){const o=get(n);if(o)steerG.attach(o)}
   stew.push({key:cn.key,front:cn.key.startsWith('F'),steerG,spinG,axle:cn.axle||'x',spinSign:cn.spinSign||1,centre});
 }
 // ---------- panels: doors / hood / deck pivots (car space, geometry recentred on hinge) ----------
 const seenGeo=new Set();
 function makePivot(pan){
   const pivot=new T.Group();pivot.name='Pivot_'+pan.key;pivot.position.set(...pan.hinge);car.add(pivot);
   for(const n of pan.parts){const o=get(n);if(!o)continue;
     o.traverse(m=>{if(m.isMesh){if(seenGeo.has(m.geometry.uuid))m.geometry=m.geometry.clone();seenGeo.add(m.geometry.uuid);const g=m.geometry;if(!g.userData._centred){g.translate(-pan.hinge[0],-pan.hinge[1],-pan.hinge[2]);g.userData._centred=true}g.computeBoundingSphere();m.userData.panelKey=pan.key}});
     pivot.add(o);o.position.set(0,0,0);o.rotation.set(0,0,0);o.quaternion.identity();o.scale.set(1,1,1);
   }
   return pivot;
 }
 const panels={};for(const pan of CFG.panels)panels[pan.key]={...pan,pivot:makePivot(pan),p:0,t:0};
 const doorKeys=CFG.doorKeys||['FR','FL'];
 // ---------- added flank vents (car space) ----------
 const ventMat=new T.MeshStandardMaterial({color:0x0a0d10,roughness:.85,metalness:.1});
 const slatMat=new T.MeshStandardMaterial({color:0x1c2126,roughness:.5,metalness:.6});
 for(const v of CFG.vents||[]){
   const g=new T.Group();g.position.set(...v.c);g.rotation.y=v.ry||0;g.name='AddedVent';
   const rec=new T.Mesh(new T.BoxGeometry(v.w,v.h,.012),ventMat);rec.position.z=-.004;g.add(rec);
   const rim=new T.Mesh(new T.BoxGeometry(v.w+.016,v.h+.016,.006),slatMat);rim.position.z=.001;g.add(rim);
   const hole=new T.Mesh(new T.BoxGeometry(v.w,v.h,.008),ventMat);hole.position.z=.004;g.add(hole);
   for(let i=0;i<4;i++){const s=new T.Mesh(new T.BoxGeometry(v.w-.01,.011,.004),slatMat);s.position.set(0,-v.h/2+v.h*(i+.5)/4,.008);s.rotation.x=-.6;g.add(s)}
   car.add(g);
 }
 // ---------- modelled V8 engine + radiator (car space; revealed in Mechanical / Bay view) ----------
 const engineG=new T.Group();engineG.name='Engine';engineG.visible=false;
 const radG=new T.Group();radG.name='Radiator';radG.visible=false;let radFan=null;
 {
  const cast=new T.MeshStandardMaterial({color:0x2e3238,metalness:.75,roughness:.5});
  const alu=new T.MeshStandardMaterial({color:0xa8adb3,metalness:.9,roughness:.35});
  const aluDark=new T.MeshStandardMaterial({color:0x6d747c,metalness:.85,roughness:.45});
  const eblack=new T.MeshStandardMaterial({color:0x14161a,metalness:.4,roughness:.6});
  const headerMat=new T.MeshStandardMaterial({color:0x8a6f57,metalness:.9,roughness:.42});
  const accentMat=new T.MeshStandardMaterial({color:0x9c3524,metalness:.55,roughness:.42});
  const rubberMatE=new T.MeshStandardMaterial({color:0x17181a,metalness:.1,roughness:.9});
  const wireMat=new T.MeshStandardMaterial({color:0x6e1d1d,metalness:.2,roughness:.7});
  const rc=document.createElement('canvas');rc.width=rc.height=128;const rx=rc.getContext('2d');
  rx.fillStyle='#454c55';rx.fillRect(0,0,128,128);rx.fillStyle='#a7b0ba';for(let y=0;y<128;y+=6)rx.fillRect(0,y,128,2);rx.fillStyle='#6a727c';for(let x=0;x<128;x+=16)rx.fillRect(x,0,2,128);
  const finTex=new T.CanvasTexture(rc);finTex.wrapS=finTex.wrapT=T.RepeatWrapping;finTex.repeat.set(7,2);
  const finMat=new T.MeshStandardMaterial({map:finTex,color:0xffffff,metalness:.6,roughness:.5,emissive:0x2b3036,emissiveMap:finTex,emissiveIntensity:.55});
  const bx=(parent,w,h,d,m,x,y,z,rx2=0,rz=0)=>{const o=new T.Mesh(new T.BoxGeometry(w,h,d),m);o.position.set(x,y,z);o.rotation.x=rx2;o.rotation.z=rz;o.name='EnginePart';parent.add(o);return o};
  const cyl=(parent,r1,r2,len,m,x,y,z,axis='x',seg=18)=>{const o=new T.Mesh(new T.CylinderGeometry(r1,r2,len,seg),m);o.position.set(x,y,z);if(axis==='x')o.rotation.z=Math.PI/2;if(axis==='z')o.rotation.x=Math.PI/2;o.name='EnginePart';parent.add(o);return o};
  const tube=(parent,pts,r,m)=>{const o=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(q=>new T.Vector3(...q))),24,r,8),m);o.name='EnginePart';parent.add(o);return o};
  // --- engine block, ribs, sump ---
  bx(engineG,.60,.34,.44,cast,0,0,0);
  for(const rxp of [-.19,0,.19])bx(engineG,.035,.27,.465,cast,rxp,-.01,0);
  bx(engineG,.48,.025,.36,aluDark,-.03,-.155,0);
  bx(engineG,.46,.10,.34,eblack,-.03,-.21,0);
  for(const sd of [1,-1])for(const mxp of [-.18,.18])bx(engineG,.10,.05,.07,cast,mxp,-.24,sd*.24);
  // --- front drive: timing cover, water pump, crank pulley, alternator, belt ---
  bx(engineG,.07,.30,.40,alu,.325,-.02,0);
  bx(engineG,.07,.13,.17,cast,.345,.14,0);
  cyl(engineG,.095,.095,.045,eblack,.38,-.07,0,'x',24);
  cyl(engineG,.068,.068,.17,aluDark,.31,-.03,-.27,'x',20);
  cyl(engineG,.05,.055,.04,eblack,.215,-.03,-.27,'x',16);
  cyl(engineG,.045,.045,.03,eblack,.41,-.03,-.27,'x',16);
  bx(engineG,.05,.16,.045,cast,.27,-.13,-.25,0,.3);
  tube(engineG,[[.415,.03,0],[.415,.025,-.265],[.415,-.03,-.325],[.415,-.085,-.265],[.415,-.17,0],[.415,-.07,.102]],.013,rubberMatE).geometry=new T.TubeGeometry(new T.CatmullRomCurve3([[.415,.03,0],[.415,.025,-.265],[.415,-.03,-.325],[.415,-.085,-.265],[.415,-.17,0],[.415,-.07,.102]].map(q=>new T.Vector3(...q)),true),48,.013,6);
  // --- heads, valve covers, intake + runners ---
  for(const sd of [1,-1]){
    bx(engineG,.56,.10,.20,alu,0,.195,sd*.235,-sd*.72);
    bx(engineG,.50,.055,.15,accentMat,0,.268,sd*.30,-sd*.72);
    for(let i=0;i<4;i++){const x0=-.18+i*.12;tube(engineG,[[x0,.25,sd*.08],[x0,.24,sd*.19],[x0,.205,sd*.29]],.017,alu)}
  }
  bx(engineG,.34,.09,.24,alu,-.02,.235,0);
  // --- carburettor, velocity stack, oval airbox ---
  bx(engineG,.17,.075,.17,cast,-.02,.305,0);
  const stack=new T.Mesh(new T.TorusGeometry(.072,.02,10,24),alu);stack.rotation.x=Math.PI/2;stack.position.set(-.02,.348,0);stack.name='EnginePart';engineG.add(stack);
  const airBase=cyl(engineG,.215,.215,.018,eblack,-.02,.352,0,'y',28);airBase.scale.set(1.3,1,.85);
  const airLid=cyl(engineG,.20,.208,.075,eblack,-.02,.397,0,'y',28);airLid.scale.set(1.3,1,.85);
  const airTop=cyl(engineG,.13,.13,.014,aluDark,-.02,.44,0,'y',24);airTop.scale.set(1.3,1,.85);
  cyl(engineG,.016,.016,.03,alu,-.02,.458,0,'y',10);
  // --- distributor + plug wires ---
  cyl(engineG,.032,.038,.07,eblack,-.27,.27,0,'y',14);
  cyl(engineG,.046,.05,.035,accentMat,-.27,.318,0,'y',14);
  for(const sd of [1,-1])for(let i=0;i<4;i++){const x0=-.19+i*.13;tube(engineG,[[-.27,.335,sd*.03],[-.20,.40,sd*.19],[x0,.315,sd*.305]],.0055,wireMat)}
  // --- exhaust headers, collectors, side pipes ---
  for(const sd of [1,-1]){
    for(let i=0;i<4;i++){const x0=-.195+i*.13;tube(engineG,[[x0,.12,sd*.33],[x0,0,sd*.405],[x0-.09,-.14,sd*.39],[x0-.24,-.21,sd*.30],[-.42,-.23,sd*.21]],.024,headerMat)}
    const col=cyl(engineG,.042,.054,.20,headerMat,-.50,-.245,sd*.185,'x',16);col.rotation.z=1.15;
    tube(engineG,[[-.56,-.27,sd*.19],[-.82,-.30,sd*.28],[-1.06,-.29,sd*.35]],.03,headerMat);
    const tip=cyl(engineG,.033,.037,.09,eblack,-1.12,-.28,sd*.365,'x',14);tip.rotation.z=1.35;
  }
  // --- radiator hoses (engine front -> radiator) ---
  const eng=CFG.engine||{c:[0,.42,1.38],ry:0,s:.85,hoseEnd:.72};
  const he=eng.hoseEnd||.72;
  tube(engineG,[[.30,.15,.02],[.48,.17,.03],[he-.08,.13,.02],[he,.07,.01]],.033,rubberMatE);
  tube(engineG,[[.28,-.15,.05],[.46,-.16,.05],[he-.06,-.13,.04],[he,-.10,.03]],.036,rubberMatE);
  engineG.position.set(...eng.c);engineG.rotation.y=eng.ry||0;engineG.scale.setScalar(eng.s||1);
  car.add(engineG);
  // --- radiator: finned core, tanks, channels, cap, fan ---
  const rcfg=CFG.radiator||{c:[0,.33,2.02],ry:0,w:1.06,h:.34};
  const core=new T.Mesh(new T.BoxGeometry(rcfg.w,rcfg.h,.045),finMat);core.name='RadiatorPart';radG.add(core);
  bx(radG,rcfg.w+.03,.07,.075,aluDark,0,rcfg.h/2+.015,0);
  bx(radG,rcfg.w+.03,.07,.075,aluDark,0,-rcfg.h/2-.015,0);
  bx(radG,.05,rcfg.h,.06,aluDark,-rcfg.w/2-.008,0,0);bx(radG,.05,rcfg.h,.06,aluDark,rcfg.w/2+.008,0,0);
  cyl(radG,.03,.03,.032,alu,rcfg.w*.28,rcfg.h/2+.06,0,'y',14);
  const fanR=Math.min(rcfg.w,rcfg.h)*.44;
  const ring=new T.Mesh(new T.TorusGeometry(fanR+.012,.013,10,40),eblack);ring.position.z=-.085;ring.name='RadiatorPart';radG.add(ring);
  radFan=new T.Group();radFan.position.z=-.085;radG.add(radFan);
  cyl(radFan,.052,.052,.055,eblack,0,0,0,'z',18);
  const bladeGeo=new T.BoxGeometry(.085,fanR*.82,.011);bladeGeo.translate(0,fanR*.46,0);
  for(let i=0;i<7;i++){const piv=new T.Group();piv.rotation.z=i*Math.PI*2/7;const bl=new T.Mesh(bladeGeo,aluDark);bl.rotation.y=.55;bl.name='RadiatorPart';piv.add(bl);radFan.add(piv)}
  radG.position.set(...rcfg.c);radG.rotation.y=rcfg.ry||0;if(rcfg.rx)radG.rotation.x=rcfg.rx;
  car.add(radG);
 }
 // ---------- move everything except steer groups into bodyG (sprung mass) ----------
 for(const ch of [...car.children]){if(ch.name.startsWith('Steer_'))continue;bodyG.attach(ch)}
 wrap.updateMatrixWorld(true);
 const bbox=new T.Box3().setFromObject(wrap);
 const bCentre=bbox.getCenter(new T.Vector3()),bSize=bbox.getSize(new T.Vector3());
 ctl.target.set(bCentre.x,.72,bCentre.z);
 // ---------- modelled coilover suspension (viewer space, static pose) ----------
 const suspRoot=new T.Group();wrap.add(suspRoot);suspRoot.rotation.y=-(CFG.wrapY||0);
 const steelMat=new T.MeshStandardMaterial({color:0x3a4148,metalness:.9,roughness:.42});
 const chromeMat=new T.MeshStandardMaterial({color:0xc8ccd2,metalness:1,roughness:.18});
 const darkMat=new T.MeshStandardMaterial({color:0x22262b,metalness:.4,roughness:.6});
 const rubberMat=new T.MeshStandardMaterial({color:0x14171a,metalness:.05,roughness:.9});
 const springMat=new T.MeshStandardMaterial({color:0x2e4a66,metalness:.85,roughness:.4});
 function tube(r,mat,tag){const geo=new T.CylinderGeometry(r,r,1,10);geo.translate(0,.5,0);const m=new T.Mesh(geo,mat);m.userData.susp=tag;m.userData.origMat=mat;suspRoot.add(m);return m}
 function ball(r,tag){const m=new T.Mesh(new T.SphereGeometry(r,12,10),steelMat);m.userData.susp=tag;m.userData.origMat=steelMat;suspRoot.add(m);return m}
 const _d=new T.Vector3(),_q=new T.Quaternion(),_Y=new T.Vector3(0,1,0);
 function place(m,a,b){m.position.copy(a);_d.subVectors(b,a);const len=_d.length();m.quaternion.setFromUnitVectors(_Y,_d.normalize());m.scale.set(1,len,1)}
 const cornersV=stew.map(w=>{
   const c=w.centre.clone().applyAxisAngle(_Y,CFG.wrapY||0);
   const side=Math.sign(c.z)||1;
   return {w,c,side,
     lowBall:new T.Vector3(c.x,c.y-.03,c.z-side*.15),
     upBall:new T.Vector3(c.x,c.y+.20,c.z-side*.18),
     dampBot:new T.Vector3(c.x,c.y-.05,c.z-side*.13),
     lowMF:new T.Vector3(c.x+.18,.30,side*.40),lowMB:new T.Vector3(c.x-.18,.30,side*.40),
     upMF:new T.Vector3(c.x+.16,.57,side*.36),upMB:new T.Vector3(c.x-.16,.57,side*.36),
     dampTop:new T.Vector3(c.x,w.front?.72:.78,side*.30),
     armLF:tube(.017,steelMat,'arm'),armLB:tube(.017,steelMat,'arm'),armUF:tube(.013,steelMat,'arm'),armUB:tube(.013,steelMat,'arm'),
     ballL:ball(.024,'arm'),ballU:ball(.021,'arm'),
     dampBody:tube(.027,darkMat,'damper'),dampRod:tube(.011,chromeMat,'damper'),
     spring:(()=>{const hp=[];for(let i=0;i<=160;i++){const t=i/160,a=t*Math.PI*12;hp.push(new T.Vector3(Math.cos(a)*.047,t,Math.sin(a)*.047))}const m=new T.Mesh(new T.TubeGeometry(new T.CatmullRomCurve3(hp),240,.0085,6),springMat);m.userData.susp='spring';m.userData.origMat=springMat;suspRoot.add(m);return m})()}
 });
 const _a=new T.Vector3(),_b=new T.Vector3();
 function poseSusp(h){
   bodyG.position.y=h;
   for(const k of cornersV){
     const lmF=new T.Vector3(k.lowMF.x,k.lowMF.y+h,k.lowMF.z),lmB=new T.Vector3(k.lowMB.x,k.lowMB.y+h,k.lowMB.z);
     const umF=new T.Vector3(k.upMF.x,k.upMF.y+h,k.upMF.z),umB=new T.Vector3(k.upMB.x,k.upMB.y+h,k.upMB.z);
     const dTop=new T.Vector3(k.dampTop.x,k.dampTop.y+h,k.dampTop.z);
     place(k.armLF,lmF,k.lowBall);place(k.armLB,lmB,k.lowBall);place(k.armUF,umF,k.upBall);place(k.armUB,umB,k.upBall);
     k.ballL.position.copy(k.lowBall);k.ballU.position.copy(k.upBall);
     const L=k.dampBot.distanceTo(dTop);
     const at=f=>new T.Vector3().lerpVectors(k.dampBot,dTop,f);
     place(k.dampBody,at(0),at(.55));place(k.dampRod,at(.42),dTop);
     place(k.spring,at(.06),at(.54));
   }
 }
 // ---------- parts registry for inspect modes ----------
 const parts=[],lamps=new Set();let paintMats=[];
 wrap.traverse(p=>{if(!p.isMesh||p.userData.susp)return;let m=p.material;if(Array.isArray(m))return;parts.push([p,m]);if(/\d/.test(m.name))m.envMapIntensity=.55});
 for(const n of CFG.paintMats||[]){const mm=[];wrap.traverse(p=>{if(p.isMesh&&p.material&&p.material.name===n&&!mm.includes(p.material))mm.push(p.material)});paintMats.push(...mm)}
 const paintOrig=paintMats.map(m=>m.color?m.color.clone():null);
 for(const n of CFG.lamps||[]){wrap.traverse(p=>{if(p.isMesh&&p.material&&p.material.name===n)lamps.add(p.material)})}
 const shellRe=CFG.shellRe?new RegExp(CFG.shellRe):/Body/,glassRe=CFG.glassRe?new RegExp(CFG.glassRe):/Glass/;
 const swatches=all('.swatch'),views=all('.preset'),levels=all('.level');
 let finish=all('.swatch').findIndex(e=>e.getAttribute('aria-pressed')==='true');if(finish<0)finish=0;
 let mode=0,view=0,wire=false,lightsOn=true,spin=false,roll=0,move=null,angle=0;
 const ghost=new T.MeshBasicMaterial({color:0x0f2942,transparent:true,opacity:.095,depthWrite:false,side:T.DoubleSide});
 const tints={spring:new T.MeshStandardMaterial({color:0x00b5d9,metalness:.28,roughness:.35,side:T.DoubleSide}),arm:new T.MeshStandardMaterial({color:0xff7e1e,metalness:.28,roughness:.35,side:T.DoubleSide}),damper:new T.MeshStandardMaterial({color:0x00bd7e,metalness:.28,roughness:.35,side:T.DoubleSide})};
 function draw(){sh.visible=camera.position.y>0;sh.material.opacity=mode===0?1:.3;renderer.render(scene,camera)}
 function inspect(i){mode=i;if(engineG)engineG.visible=(i===2||view===8);if(radG)radG.visible=engineG.visible;choose(levels,i);pressed($('aero'),i!==0);$('aero').dataset.hint=['X-ray','Mechanical','Show body'][i];const b=$('badge');b.hidden=!(i&&!flow);if(i&&!flow)b.innerHTML=`<b>${i===1?'X-ray':'Mechanical'}</b>`+(i===2?['Coil springs','Arms','Dampers'].map((n,k)=>`<span><i style="background:${['#00b5d9','#f47a18','#00b47e'][k]}"></i>${n}</span>`).join(''):'');
   for(const [p,m] of parts){const skin=shellRe.test(p.name);const gh=i===1?skin:i===2?(skin||glassRe.test(p.name)):false;p.material=gh?ghost:m;if('wireframe' in m)m.wireframe=wire}
   suspRoot.traverse(p=>{if(!p.isMesh)return;const tag=p.userData.susp;if(tag&&i===2){p.material=tints[tag]}else if(p.userData.origMat){p.material=p.userData.origMat}if(p.material&&'wireframe' in p.material)p.material.wireframe=wire});
   ghost.wireframe=wire;draw()}
 function paint(i){finish=i;const el=swatches[i];const hex=el?el.dataset.color:null;
   paintMats.forEach((m,j)=>{if(!m.color)return;if(hex){if(m.map){if(paintOrig[j])m.color.copy(paintOrig[j]);m.color.multiply(new T.Color(parseInt(hex)))}else m.color.setHex(parseInt(hex))}else if(paintOrig[j])m.color.copy(paintOrig[j])});
   choose(swatches,i);$('paintlabel').textContent=el?el.title.split(' ·')[0]:'';inspect(flow?1:mode)}
 swatches.forEach((e,i)=>e.onclick=()=>paint(i));
 const reduced=matchMedia('(prefers-reduced-motion:reduce)').matches;
 const DUR=1.6;
 // ---------- ride height ----------
 function pose(){poseSusp(0)}
 pose();
 // ---------- airflow ----------
 const airG=new T.Group();airG.name='airflowFrame';airG.rotation.y=-(CFG.wrapY||0);bodyG.add(airG);const tracks=FLOW_PATHS,flowCols=CFG.flowCols||['#0474ff','#00ac62','#ff9600','#e62e41'],flowNames=CFG.flowNames||['Grille','Extractors','Sides','Floor'],lines=[],flowDot=new T.SphereGeometry(.013,10,8),flowBasic=(c,o=1)=>new T.MeshBasicMaterial({color:c,toneMapped:false,depthTest:false,depthWrite:false,transparent:true,opacity:o});
 for(const [i,coords] of tracks){const path=new T.CurvePath();const pts=coords.map(([x,y,z])=>new T.Vector3(x,y,z));pts.slice(1).forEach((v,j)=>path.add(new T.LineCurve3(pts[j],v)));let len=path.getLength(),n=Math.max(4,Math.ceil(len/.172));const rail=new T.Mesh(new T.TubeGeometry(path,96,.005,6,false),flowBasic(flowCols[i],.67)),dots=new T.InstancedMesh(flowDot,flowBasic(flowCols[i]),n);rail.renderOrder=12;dots.renderOrder=14;dots.frustumCulled=false;airG.add(rail,dots);dots.visible=rail.visible=false;lines.push({i,path,len,n,dots,rail})}
 const dummy=new T.Object3D();let solo=-1,flowTime=0,paused=false,flow=false;
 function streams(dt){if(!paused)flowTime+=dt;for(const {i,path,len,n,dots,rail} of lines){dots.visible=rail.visible=flow&&(solo===-1||solo===i);if(!dots.visible)continue;for(let j=0;j<n;j++){const u=(flowTime*.49/len+(j+.35)/n)%1;dummy.position.copy(path.getPoint(u));dummy.lookAt(path.getPoint(Math.min(1,u+.006)));dummy.scale.set(.81,.81,1.76);dummy.updateMatrix();dots.setMatrixAt(j,dummy.matrix)}dots.instanceMatrix.needsUpdate=true}}
 $('flowkeys').innerHTML=flowNames.map((s,i)=>`<button style="--ink:${flowCols[i]}">${s}</button>`).join('')+'<button id="freeze" aria-label="Pause paths">Ⅱ</button>';
 const flowKeys=all('#flowkeys button').slice(0,flowNames.length);flowKeys.forEach((e,i)=>e.onclick=()=>{solo=solo===i?-1:i;choose(flowKeys,solo);streams(0);draw()});$('freeze').onclick=()=>{paused=!paused;$('freeze').textContent=paused?'▶':'Ⅱ';$('freeze').setAttribute('aria-label',paused?'Play paths':'Pause paths')};
 function airflow(on){flow=on;pressed($('flow'),on);$('flowkeys').hidden=!on;streams(0);if(on){rig(false);if(view>=8)frame(0);inspect(1)}else inspect(mode)}
 $('flow').onclick=()=>airflow(!flow);
  const isSmall=()=>innerWidth<=675&&innerHeight>=485;
 function orbit(on){ctl.autoRotate=on;pressed($('orbit'),on);$('orbit').dataset.hint=on?'Pause rotation':'Auto rotate';$('orbit').querySelector('use').setAttribute('href',on?'#icon-pause':'#icon-play');if(on){move=null;choose(views,-1)}}
 function rig(open){$('rigPanel').hidden=!open;$('wheels').setAttribute('aria-expanded',open)}
 function steer(){for(const w of stew){if(w.front)w.steerG.rotation.y=angle;w.spinG.rotation.set(0,0,0);w.spinG.rotation[w.axle]=roll*w.spinSign}}
 function setAngle(a){angle=T.MathUtils.degToRad(a);$('angle').value=a;$('deg').textContent=a+'°';steer();draw()}
 function setSpin(on){spin=on;pressed($('spin'),on);$('spin').textContent=spin?'Stop wheels':'Spin wheels';if(spin&&mode)inspect(0)}
 $('angle').oninput=e=>setAngle(+e.target.value);$('center').onclick=()=>setAngle(0);$('spin').onclick=()=>setSpin(!spin);$('closeRig').onclick=()=>rig(false);$('wheels').onclick=()=>{if(mode&&!flow)inspect(0);rig($('rigPanel').hidden)};
 $('orbit').onclick=()=>orbit(!ctl.autoRotate);$('lights').onclick=()=>{lightsOn=!lightsOn;lamps.forEach(m=>{if(!m.emissive)return;m.emissiveIntensity=lightsOn?(m.name.includes('Red')?1.8:2.4):0});pressed($('lights'),lightsOn);$('lights').dataset.hint=lightsOn?'Lights on':'Lights off';if(mode&&!flow)inspect(0);draw()};$('wire').onclick=()=>{wire=!wire;pressed($('wire'),wire);inspect(mode)};$('aero').onclick=()=>{rig(false);inspect((mode+1)%3)};
 const centre=bCentre.clone();centre.y=.72;
 const engineC=CFG.engine?new T.Vector3(...CFG.engine.c).applyAxisAngle(new T.Vector3(0,1,0),CFG.wrapY||0):centre.clone();
 const dirs=[[-6.01,2.13,6.5],[0,.25,8],[5.72,2.68,6.1],[0,9,.001],[-.58,.25,2.5],[0,-9,.001],[-8,.35,0],[-.5,2.2,3.4],[-3.7,2.5,2.1]];
 const wheelFL=cornersV.find(k=>k.w.key==='FL')||cornersV[0];
 const wheelFR=cornersV.find(k=>k.w.key==='FR')||cornersV[0];
 function frame(i,instant=false){orbit(false);const wasBay=view===8;view=i;choose(views,i);inspect(i===8?2:(wasBay?0:mode));let w=innerWidth,h=innerHeight,low=(isSmall()?document.querySelector('.tools'):document.querySelector('.dock')).getBoundingClientRect().top,high=document.querySelector('.top').getBoundingClientRect().bottom;let avail=Math.max(100,low-high),offset=(high+low-h)*.5;camera.setViewOffset(w,h,0,-offset,w,h);
 const dest=i===7?new T.Vector3(centre.x*.4,.9,0):i===8?engineC.clone():i===4?wheelFL.c.clone():i===6?new T.Vector3(bbox.min.x+.35,.5,0):centre.clone();
 let dir=new T.Vector3(...dirs[i]).normalize();const yy=new T.Vector3(0,1,0),xx=new T.Vector3().crossVectors(dir,yy).normalize();yy.crossVectors(xx,dir);let dist=0;
 const bw=w*(isSmall()?.93:.872),bh=avail*(isSmall()?.93:.966),foc=.5*h/Math.tan(T.MathUtils.degToRad(camera.fov*.5));
 const pts=[];for(let x of [bbox.min.x,bbox.max.x])for(let z of [bbox.min.z,bbox.max.z])for(let y of [0,bbox.max.y])pts.push(new T.Vector3(x,y,z));
 if(i===4)for(const k of [wheelFL,wheelFR]){const c=k.c;pts.length=0;for(let x of [c.x-.4,c.x+.4])for(let z of [c.z-.45,c.z+.45])for(let y of [0,.72])pts.push(new T.Vector3(x,y,z))}
 if(i===8){pts.length=0;for(let x of [engineC.x-.55,engineC.x+.55])for(let z of [engineC.z-.55,engineC.z+.55])for(let y of [.12,.95])pts.push(new T.Vector3(x,y,z))}
 for(const p of pts){let v=p.clone().sub(i===4?dest:centre);dist=Math.max(dist,v.dot(dir)+2*foc*Math.max(Math.abs(v.dot(xx))/bw,Math.abs(v.dot(yy))/bh))}
 if(i===4)dist=Math.max(dist,2.2);else dist=Math.max(dist,3.4);
 ctl.maxDistance=Math.max(dist*2,25);let from=new T.Spherical().setFromVector3(camera.position.clone().sub(ctl.target)),to=new T.Spherical().setFromVector3(dir.multiplyScalar(dist));to.theta=from.theta+Math.atan2(Math.sin(to.theta-from.theta),Math.cos(to.theta-from.theta));move={from,to,t:performance.now(),start:ctl.target.clone(),dest};if(instant||reduced)travel(1)}
 function travel(t){let {from:a,to:b,start,dest}=move,s=t*t*(3-2*t),mix=(x,y)=>x+(y-x)*s;ctl.target.lerpVectors(start,dest,s);camera.position.setFromSphericalCoords(mix(a.radius,b.radius),mix(a.phi,b.phi),mix(a.theta,b.theta)).add(ctl.target);ctl.update();if(t===1)move=null;draw()}
 function size(){renderer.setSize(innerWidth,innerHeight,false);camera.aspect=innerWidth/innerHeight;frame(view<0?0:view,true)}camera.position.set(-5,2,5);size();addEventListener('resize',size);ctl.addEventListener('change',()=>{if(!move)draw()});ctl.addEventListener('start',()=>{move=null;orbit(false);choose(views,-1);rig(false);});views.forEach((b,i)=>b.onclick=()=>frame(i));
 $('reset').onclick=()=>{setSpin(false);roll=0;steer();if(flow)airflow(false);setAngle(0);rig(false);wire=false;pressed($('wire'),false);inspect(0);frame(0)};
 let prev=performance.now();
 function tick(t){const dt=Math.min((t-prev)/1000,.5);prev=t;let moved=false;
  for(const k in panels){const P=panels[k];if(P.p!==P.t){P.p=reduced?P.t:P.p+Math.sign(P.t-P.p)*Math.min(dt/DUR,Math.abs(P.t-P.p));const e=P.p*P.p*(3-2*P.p);P.pivot.rotation.set(0,0,0);P.pivot.rotation[P.axis]=T.MathUtils.degToRad(P.deg)*e;moved=true}}
  if(moved){pose();draw()}
  if(flow&&!paused){streams(dt);draw()}
  if(spin){roll=(roll+dt*2.65)%(Math.PI*188);steer();draw()}
  if(radFan&&engineG.visible)radFan.rotation.z-=dt*24;
  if(move)travel(Math.max(0,Math.min(1,(t-move.t)/560)));else if(ctl.autoRotate)ctl.update(dt);
  requestAnimationFrame(tick)}
 let pending=0,back;
 function modal(id){rig(false);$('modal').hidden=!id;$('sheet').hidden=id!=='sheet';$('ref').hidden=id!=='ref';$('ref').classList.remove('zoomed');if(id){back=document.activeElement;pending=mode;choose(levels,mode);$(id).querySelector('button').focus()}else back?.focus()}
 $('blueprint').onclick=()=>modal('ref');$('info').onclick=()=>modal('sheet');$('switch').onclick=()=>{$('plan').hidden=!$('plan').hidden;$('plan2').hidden=!$('plan').hidden;$('switch').textContent=$('plan').hidden?'← Blueprint sheet':'View side elevation →'};for(let n of ['plan','plan2'])if($(n))$(n).onclick=()=>{$('ref').classList.toggle('zoomed')};all('#modal .close').forEach(b=>b.onclick=()=>modal());$('modal').onclick=e=>{if(e.target===$('modal'))modal()};levels.forEach((el,i)=>el.onclick=()=>{pending=i;choose(levels,i)});$('apply').onclick=()=>{inspect(pending);modal()};
 addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('modal').hidden)modal();else{rig(false);}return}if(!$('modal').hidden||e.target.tagName==='INPUT')return;let k=e.key.toLowerCase();if(k==='f'&&!e.repeat)$('flow').click();if(/^[1-9]$/.test(e.key))frame(+e.key-1);if(e.key.startsWith('Arrow')){e.preventDefault();orbit(false);move=null;let v=new T.Spherical().setFromVector3(camera.position.clone().sub(ctl.target));v.theta+=e.key==='ArrowRight'?.13:e.key==='ArrowLeft'?-.13:0;v.phi+=e.key==='ArrowDown'?.09:e.key==='ArrowUp'?-.09:0;camera.position.setFromSpherical(v.makeSafe()).add(ctl.target);ctl.update();choose(views,-1)}});
 if(navigator.maxTouchPoints)$('tip').textContent='Drag to orbit · Pinch to zoom';
 paint(finish);inspect(0);document.body.classList.add('ready');requestAnimationFrame(tick);
 window.__studio={car,wrap,bodyG,panels,stew,cornersV,suspRoot,frame,setAngle,setSpin,inspect,airflow,bbox,lamps,paintMats,CFG,get,lines,tracks,parts,engineG,radG};
}
launch().catch(e=>{console.error(e);document.body.classList.add('offline');$('message').textContent='Open in a browser with WebGL 2 enabled for interactive 3D.'})
