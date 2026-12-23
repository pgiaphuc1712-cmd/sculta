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
 // ---------- move everything except steer groups into bodyG (sprung mass) ----------
 for(const ch of [...car.children]){if(ch.name.startsWith('Steer_'))continue;bodyG.attach(ch)}
 wrap.updateMatrixWorld(true);
 const bbox=new T.Box3().setFromObject(wrap);
 const bCentre=bbox.getCenter(new T.Vector3()),bSize=bbox.getSize(new T.Vector3());
 ctl.target.set(bCentre.x,.72,bCentre.z);
 // ---------- modelled air suspension (viewer space, solved per pose) ----------
 const suspRoot=new T.Group();wrap.add(suspRoot);suspRoot.rotation.y=-(CFG.wrapY||0);
 const steelMat=new T.MeshStandardMaterial({color:0x3a4148,metalness:.9,roughness:.42});
 const chromeMat=new T.MeshStandardMaterial({color:0xc8ccd2,metalness:1,roughness:.18});
 const darkMat=new T.MeshStandardMaterial({color:0x22262b,metalness:.4,roughness:.6});
 const rubberMat=new T.MeshStandardMaterial({color:0x14171a,metalness:.05,roughness:.9});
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
     airBellows:tube(.036,rubberMat,'air'),airCollarT:tube(.04,steelMat,'air'),airCollarB:tube(.04,steelMat,'air'),
     rings:[0,1,2].map(()=>{const m=new T.Mesh(new T.TorusGeometry(.037,.008,8,20),rubberMat);m.userData.susp='air';m.userData.origMat=rubberMat;suspRoot.add(m);return m})};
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
     place(k.airBellows,at(.10),at(.50));place(k.airCollarB,at(.02),at(.12));place(k.airCollarT,at(.46),at(.56));
     k.rings.forEach((r,i)=>{r.position.copy(at(.18+i*.13));r.quaternion.setFromUnitVectors(new T.Vector3(0,0,1),_d.subVectors(dTop,k.dampBot).normalize())});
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
 const tints={air:new T.MeshStandardMaterial({color:0x00b5d9,metalness:.28,roughness:.35,side:T.DoubleSide}),arm:new T.MeshStandardMaterial({color:0xff7e1e,metalness:.28,roughness:.35,side:T.DoubleSide}),damper:new T.MeshStandardMaterial({color:0x00bd7e,metalness:.28,roughness:.35,side:T.DoubleSide})};
 function draw(){sh.visible=camera.position.y>0;sh.material.opacity=mode===0?1:.3;renderer.render(scene,camera)}
 function inspect(i){mode=i;choose(levels,i);pressed($('aero'),i!==0);$('aero').dataset.hint=['X-ray','Mechanical','Show body'][i];const b=$('badge');b.hidden=!(i&&!flow);if(i&&!flow)b.innerHTML=`<b>${i===1?'X-ray':'Mechanical'}</b>`+(i===2?['Air springs','Arms','Dampers'].map((n,k)=>`<span><i style="background:${['#00b5d9','#f47a18','#00b47e'][k]}"></i>${n}</span>`).join(''):'');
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
 let ride=pos=>pos;const heights=all('#heights button');let rideH=0,rideGoal=0;const rideMM=[-35,0,45];
 function setRide(id){rideGoal=rideMM[id]/1000;choose(heights,id);$('lift').dataset.hint=(id===0?'Access · −35 mm':id===1?'Ride · 0 mm':'Lift · +45 mm')+' · L';$('lift').setAttribute('aria-label',heights[id].textContent+' height. Cycle ride height');rideId=id}
 let rideId=1;
 heights.forEach((b,i)=>b.onclick=()=>setRide(i));$('lift').onclick=()=>setRide((rideId+1)%3);
 function pose(){poseSusp(rideH);const mm=Math.round(rideH*1000);$('offset').textContent=(mm>0?'+':'')+mm+' mm'}
 setRide(1);pose();
 // ---------- panels ----------
 const panelBtns=all('#panels button[data-p]');
 function setPanel(key,on){const P=panels[key];if(!P)return;P.t=on?1:0;pressed($('boot'),key==='deck'?on:$('boot').getAttribute('aria-pressed')==='true');if(key==='hood')pressed($('hood'),on);if(key==='deck')$('boot').querySelector('span').textContent=on?'Close lid':(CFG.deckLabel||'Boot');syncDoors()}
 function setDoor(k,on){setPanel(k,on)}
 function setAllDoors(on){for(const k of doorKeys)setPanel(k,on)}
 function syncDoors(){panelBtns.forEach((el,i)=>{const P=panels[doorKeys[i]];if(P)pressed(el,P.t===1)})}
 panelBtns.forEach((el,i)=>el.onclick=()=>{const k=doorKeys[i];setPanel(k,!(panels[k]&&panels[k].t===1))});
 const bothEl=$('both');if(bothEl)bothEl.onclick=()=>setAllDoors(!doorKeys.every(k=>panels[k]&&panels[k].t===1));
 const shutEl=$('shut');if(shutEl)shutEl.onclick=()=>{setAllDoors(false);setPanel('hood',false);setPanel('deck',false)};
 $('boot').onclick=()=>setPanel('deck',!(panels.deck&&panels.deck.t===1));
 $('hood').onclick=()=>setPanel('hood',!(panels.hood&&panels.hood.t===1));
 syncDoors();
 const ray=new T.Raycaster(),ndc=new T.Vector2();let downAt=null;
 renderer.domElement.addEventListener('pointerdown',e=>downAt=[e.clientX,e.clientY]);
 renderer.domElement.addEventListener('pointerup',e=>{if(!downAt||Math.hypot(e.clientX-downAt[0],e.clientY-downAt[1])>6)return;ndc.set(e.clientX/innerWidth*2-1,-(e.clientY/innerHeight)*2+1);ray.setFromCamera(ndc,camera);const hit=ray.intersectObject(bodyG,true)[0];if(!hit)return;let o=hit.object;while(o&&!o.userData.panelKey)o=o.parent;if(o)setPanel(o.userData.panelKey,!(panels[o.userData.panelKey]&&panels[o.userData.panelKey].t===1))});
 // ---------- airflow ----------
 const airG=new T.Group();airG.name='airflowFrame';airG.rotation.y=-(CFG.wrapY||0);bodyG.add(airG);const tracks=FLOW_PATHS,flowCols=CFG.flowCols||['#0474ff','#00ac62','#ff9600','#e62e41'],flowNames=CFG.flowNames||['Grille','Extractors','Sides','Floor'],lines=[],flowDot=new T.SphereGeometry(.013,10,8),flowBasic=(c,o=1)=>new T.MeshBasicMaterial({color:c,toneMapped:false,depthTest:false,depthWrite:false,transparent:true,opacity:o});
 for(const [i,coords] of tracks){const path=new T.CurvePath();const pts=coords.map(([x,y,z])=>new T.Vector3(x,y,z));pts.slice(1).forEach((v,j)=>path.add(new T.LineCurve3(pts[j],v)));let len=path.getLength(),n=Math.max(4,Math.ceil(len/.172));const rail=new T.Mesh(new T.TubeGeometry(path,96,.005,6,false),flowBasic(flowCols[i],.67)),dots=new T.InstancedMesh(flowDot,flowBasic(flowCols[i]),n);rail.renderOrder=12;dots.renderOrder=14;dots.frustumCulled=false;airG.add(rail,dots);dots.visible=rail.visible=false;lines.push({i,path,len,n,dots,rail})}
 const dummy=new T.Object3D();let solo=-1,flowTime=0,paused=false,flow=false;
 function streams(dt){if(!paused)flowTime+=dt;for(const {i,path,len,n,dots,rail} of lines){dots.visible=rail.visible=flow&&(solo===-1||solo===i);if(!dots.visible)continue;for(let j=0;j<n;j++){const u=(flowTime*.49/len+(j+.35)/n)%1;dummy.position.copy(path.getPoint(u));dummy.lookAt(path.getPoint(Math.min(1,u+.006)));dummy.scale.set(.81,.81,1.76);dummy.updateMatrix();dots.setMatrixAt(j,dummy.matrix)}dots.instanceMatrix.needsUpdate=true}}
 $('flowkeys').innerHTML=flowNames.map((s,i)=>`<button style="--ink:${flowCols[i]}">${s}</button>`).join('')+'<button id="freeze" aria-label="Pause paths">Ⅱ</button>';
 const flowKeys=all('#flowkeys button').slice(0,flowNames.length);flowKeys.forEach((e,i)=>e.onclick=()=>{solo=solo===i?-1:i;choose(flowKeys,solo);streams(0);draw()});$('freeze').onclick=()=>{paused=!paused;$('freeze').textContent=paused?'▶':'Ⅱ';$('freeze').setAttribute('aria-label',paused?'Play paths':'Pause paths')};
 function airflow(on){flow=on;pressed($('flow'),on);$('flowkeys').hidden=!on;streams(0);if(on){rig(false);access(false);setAllDoors(false);setPanel('hood',false);setPanel('deck',false);if(view>=7)frame(0);inspect(1)}else inspect(mode)}
 $('flow').onclick=()=>airflow(!flow);
 function access(open){$('panels').hidden=!open;pressed($('access'),open);if(open){if(flow)airflow(false);rig(false)}}
 $('access').onclick=()=>access($('panels').hidden);
 const isSmall=()=>innerWidth<=675&&innerHeight>=485;
 function orbit(on){ctl.autoRotate=on;pressed($('orbit'),on);$('orbit').dataset.hint=on?'Pause rotation':'Auto rotate';$('orbit').querySelector('use').setAttribute('href',on?'#icon-pause':'#icon-play');if(on){move=null;choose(views,-1)}}
 function rig(open){$('rigPanel').hidden=!open;$('wheels').setAttribute('aria-expanded',open);if(open)access(false)}
 function steer(){for(const w of stew){if(w.front)w.steerG.rotation.y=angle;w.spinG.rotation.set(0,0,0);w.spinG.rotation[w.axle]=roll*w.spinSign}}
 function setAngle(a){angle=T.MathUtils.degToRad(a);$('angle').value=a;$('deg').textContent=a+'°';steer();draw()}
 function setSpin(on){spin=on;pressed($('spin'),on);$('spin').textContent=spin?'Stop wheels':'Spin wheels';if(spin&&mode)inspect(0)}
 $('angle').oninput=e=>setAngle(+e.target.value);$('center').onclick=()=>setAngle(0);$('spin').onclick=()=>setSpin(!spin);$('closeRig').onclick=()=>rig(false);$('wheels').onclick=()=>{if(mode&&!flow)inspect(0);rig($('rigPanel').hidden)};
 $('orbit').onclick=()=>orbit(!ctl.autoRotate);$('lights').onclick=()=>{lightsOn=!lightsOn;lamps.forEach(m=>{if(!m.emissive)return;m.emissiveIntensity=lightsOn?(m.name.includes('Red')?1.8:2.4):0});pressed($('lights'),lightsOn);$('lights').dataset.hint=lightsOn?'Lights on':'Lights off';if(mode&&!flow)inspect(0);draw()};$('wire').onclick=()=>{wire=!wire;pressed($('wire'),wire);inspect(mode)};$('aero').onclick=()=>{rig(false);access(false);inspect((mode+1)%3)};
 const centre=bCentre.clone();centre.y=.72;
 const dirs=[[-6.01,2.13,6.5],[0,.25,8],[5.72,2.68,6.1],[0,9,.001],[-.58,.25,2.5],[0,-9,.001],[-8,.35,0],[-.5,2.2,3.4],[-3.7,2.5,2.1]];
 const wheelFL=cornersV.find(k=>k.w.key==='FL')||cornersV[0];
 const wheelFR=cornersV.find(k=>k.w.key==='FR')||cornersV[0];
 function frame(i,instant=false){orbit(false);view=i;if(i===7){setAllDoors(true);if(mode&&!flow)inspect(0)}if(i===8){setPanel('hood',true);if(mode&&!flow)inspect(0)}choose(views,i);inspect(mode);let w=innerWidth,h=innerHeight,low=(isSmall()?document.querySelector('.tools'):document.querySelector('.dock')).getBoundingClientRect().top,high=document.querySelector('.top').getBoundingClientRect().bottom;let avail=Math.max(100,low-high),offset=(high+low-h)*.5;camera.setViewOffset(w,h,0,-offset,w,h);
 const dest=i===7?new T.Vector3(centre.x*.4,.9,0):i===8?new T.Vector3(wheelFL.c.x,.72,0):i===4?wheelFL.c.clone():i===6?new T.Vector3(bbox.min.x+.35,.5,0):centre.clone();
 let dir=new T.Vector3(...dirs[i]).normalize();const yy=new T.Vector3(0,1,0),xx=new T.Vector3().crossVectors(dir,yy).normalize();yy.crossVectors(xx,dir);let dist=0;
 const bw=w*(isSmall()?.93:.872),bh=avail*(isSmall()?.93:.966),foc=.5*h/Math.tan(T.MathUtils.degToRad(camera.fov*.5));
 const pts=[];for(let x of [bbox.min.x,bbox.max.x])for(let z of [bbox.min.z,bbox.max.z])for(let y of [0,bbox.max.y])pts.push(new T.Vector3(x,y,z));
 if(i===4)for(const k of [wheelFL,wheelFR]){const c=k.c;pts.length=0;for(let x of [c.x-.4,c.x+.4])for(let z of [c.z-.45,c.z+.45])for(let y of [0,.72])pts.push(new T.Vector3(x,y,z))}
 for(const p of pts){let v=p.clone().sub(i===4?dest:centre);dist=Math.max(dist,v.dot(dir)+2*foc*Math.max(Math.abs(v.dot(xx))/bw,Math.abs(v.dot(yy))/bh))}
 if(i===4)dist=Math.max(dist,2.2);else dist=Math.max(dist,3.4);
 ctl.maxDistance=Math.max(dist*2,25);let from=new T.Spherical().setFromVector3(camera.position.clone().sub(ctl.target)),to=new T.Spherical().setFromVector3(dir.multiplyScalar(dist));to.theta=from.theta+Math.atan2(Math.sin(to.theta-from.theta),Math.cos(to.theta-from.theta));move={from,to,t:performance.now(),start:ctl.target.clone(),dest};if(instant||reduced)travel(1)}
 function travel(t){let {from:a,to:b,start,dest}=move,s=t*t*(3-2*t),mix=(x,y)=>x+(y-x)*s;ctl.target.lerpVectors(start,dest,s);camera.position.setFromSphericalCoords(mix(a.radius,b.radius),mix(a.phi,b.phi),mix(a.theta,b.theta)).add(ctl.target);ctl.update();if(t===1)move=null;draw()}
 function size(){renderer.setSize(innerWidth,innerHeight,false);camera.aspect=innerWidth/innerHeight;frame(view<0?0:view,true)}camera.position.set(-5,2,5);size();addEventListener('resize',size);ctl.addEventListener('change',()=>{if(!move)draw()});ctl.addEventListener('start',()=>{move=null;orbit(false);choose(views,-1);rig(false);access(false)});views.forEach((b,i)=>b.onclick=()=>frame(i));
 $('reset').onclick=()=>{setSpin(false);roll=0;steer();setAllDoors(false);setPanel('hood',false);setPanel('deck',false);if(flow)airflow(false);setAngle(0);setRide(1);rig(false);access(false);wire=false;pressed($('wire'),false);inspect(0);frame(0)};
 let prev=performance.now();
 function tick(t){const dt=Math.min((t-prev)/1000,.5);prev=t;let moved=false;
  for(const k in panels){const P=panels[k];if(P.p!==P.t){P.p=reduced?P.t:P.p+Math.sign(P.t-P.p)*Math.min(dt/DUR,Math.abs(P.t-P.p));const e=P.p*P.p*(3-2*P.p);P.pivot.rotation.set(0,0,0);P.pivot.rotation[P.axis]=T.MathUtils.degToRad(P.deg)*e;moved=true}}
  if(rideH!==rideGoal){rideH=reduced?rideGoal:rideH+Math.sign(rideGoal-rideH)*Math.min(dt*.05,Math.abs(rideGoal-rideH));if(Math.abs(rideGoal-rideH)<.0006)rideH=rideGoal;moved=true}
  if(moved){pose();draw()}
  if(flow&&!paused){streams(dt);draw()}
  if(spin){roll=(roll+dt*2.65)%(Math.PI*188);steer();draw()}
  if(move)travel(Math.max(0,Math.min(1,(t-move.t)/560)));else if(ctl.autoRotate)ctl.update(dt);
  requestAnimationFrame(tick)}
 let pending=0,back;
 function modal(id){rig(false);access(false);$('modal').hidden=!id;$('sheet').hidden=id!=='sheet';$('ref').hidden=id!=='ref';$('ref').classList.remove('zoomed');if(id){back=document.activeElement;pending=mode;choose(levels,mode);$(id).querySelector('button').focus()}else back?.focus()}
 $('blueprint').onclick=()=>modal('ref');$('info').onclick=()=>modal('sheet');$('switch').onclick=()=>{$('plan').hidden=!$('plan').hidden;$('plan2').hidden=!$('plan').hidden;$('switch').textContent=$('plan').hidden?'← Blueprint sheet':'View side elevation →'};for(let n of ['plan','plan2'])if($(n))$(n).onclick=()=>{$('ref').classList.toggle('zoomed')};all('#modal .close').forEach(b=>b.onclick=()=>modal());$('modal').onclick=e=>{if(e.target===$('modal'))modal()};levels.forEach((el,i)=>el.onclick=()=>{pending=i;choose(levels,i)});$('apply').onclick=()=>{inspect(pending);modal()};
 addEventListener('keydown',e=>{if(e.key==='Escape'){if(!$('modal').hidden)modal();else{rig(false);access(false)}return}if(!$('modal').hidden||e.target.tagName==='INPUT')return;let k=e.key.toLowerCase();if(k==='p'&&!e.repeat)$('access').click();if(k==='b'&&!e.repeat)$('boot').click();if(k==='h'&&!e.repeat)$('hood').click();if(k==='d'&&!e.repeat)$('both').click();if(k==='f'&&!e.repeat)$('flow').click();if(k==='l'&&!e.repeat)$('lift').click();if(/^[1-9]$/.test(e.key))frame(+e.key-1);if(e.key.startsWith('Arrow')){e.preventDefault();orbit(false);move=null;let v=new T.Spherical().setFromVector3(camera.position.clone().sub(ctl.target));v.theta+=e.key==='ArrowRight'?.13:e.key==='ArrowLeft'?-.13:0;v.phi+=e.key==='ArrowDown'?.09:e.key==='ArrowUp'?-.09:0;camera.position.setFromSpherical(v.makeSafe()).add(ctl.target);ctl.update();choose(views,-1)}});
 if(navigator.maxTouchPoints)$('tip').textContent='Drag to orbit · Pinch to zoom';
 paint(finish);inspect(0);document.body.classList.add('ready');requestAnimationFrame(tick);
 window.__studio={car,wrap,bodyG,panels,stew,cornersV,suspRoot,frame,setPanel,setRide,setAngle,setSpin,inspect,airflow,bbox,lamps,paintMats,CFG,get,lines,tracks,parts};
}
launch().catch(e=>{console.error(e);document.body.classList.add('offline');$('message').textContent='Open in a browser with WebGL 2 enabled for interactive 3D.'})
