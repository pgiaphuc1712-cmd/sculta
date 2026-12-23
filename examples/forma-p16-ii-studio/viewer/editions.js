// Three original wraps. All paths are in metres on a developed body plan;
// v=0 at the nose centreline and +v on the driver side. Upper strip = fin.
const editions=['Scarlatto','Polaris','Kintsugi'];
const schemes=[['#d70b24','#10111a','#ff5400','#ffedcc'],['#f1f7ff','#1748be','#05e4ff','#061834'],['#16151a','#891427','#f5b948','#ffebae']];
function paintFilm(id){
 const canvas=document.createElement('canvas');canvas.width=3072;canvas.height=2400;
 const ctx=canvas.getContext('2d',{alpha:false});ctx.setTransform(600,0,0,600,1536,1320);
 let [base,b,c,d]=schemes[id];
 function shape(color,pts,w=0){ctx.beginPath();for(let i=0;i<pts.length;i++){let p=pts[i];if(!i)ctx.moveTo(...p);else if(p.length===6)ctx.bezierCurveTo(...p);else ctx.lineTo(...p)}if(w){ctx.lineWidth=w;ctx.strokeStyle=color;ctx.stroke()}else{ctx.closePath();ctx.fillStyle=color;ctx.fill()}}
 function box(color,x,y,w,h){ctx.fillStyle=color;ctx.fillRect(x,y,w,h)}
 function circle(color,x,y,r){ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fillStyle=color;ctx.fill()}
 function fade(x,y,X,Y,...colors){let g=ctx.createLinearGradient(x,y,X,Y);colors.forEach((a,i)=>g.addColorStop(i/(colors.length-1),a));return g}
 function label(msg,x,y,h,color,skew=0){ctx.save();ctx.translate(x,y);ctx.transform(1,0,skew,1,0,0);ctx.fillStyle=color;ctx.font='900 '+(h*1000)+'px Arial,sans-serif';ctx.scale(.001,.001);ctx.fillText(msg,0,0);ctx.restore()}
 function both(fn){for(let s of [-1,1]){ctx.save();ctx.scale(1,s);fn(s);ctx.restore()}}
 box(base,-3,-3,6,6);
 if(id===0){
  // Scarlatto: a single offset black scythe across the bow, interrupted by
  // the cockpit. Its exit forms an inverted spear over the left rear tyre.
  let blood=fade(-2.4,0,2.3,0,'#ee001d','#bb0019','#f41429','#950220');box(blood,-3,-2,6,4);
  shape(b,[[-2.6,-1.72],[-2.6,-.38],[-1.53,-.5,-.82,.13,.34,.67],[1.35,1.14,1.71,1.17,2.65,1.07],[2.65,.16],[1.99,.35,1.14,.59,.35,.23],[-.21,-.02,-1.19,-1.15,-2.6,-1.72]]);
  shape(c,[[-2.6,-.35],[-1.61,-.474,-.79,.157,.319,.688],[1.48,1.24,2.14,1.16,2.64,1.07],[2.64,1.27],[1.41,1.36,.72,1.03,.25,.768],[-1,-.01,-1.64,-.235,-2.6,-.148]]);
  shape(d,[[-2.59,-.126],[-1.23,-.294,-.62,.417,.39,.89]],.012);
  // Three staggered flare blades, rising out of the sill.
  shape(b,[[-2.62,1.53],[-2.62,1.23],[-1.73,.82,-1.54,.256,-.58,.154],[-1.17,.43,-1.35,1.09,-1.66,1.67]]);
  for(let j=0;j<3;j++){
   let x=-2.67+.22*j;
   shape([c,'#fc2731',d][j],[[x,1.57],[x+.24,.86,x+.66,.52,-.67+j*.053,.247+j*.05],[x+.841,.538,x+.54,.931,x+.08,1.57]])
  }
  shape(c,[[-2.65,.58],[-2.06,.49,-1.74,.23,-1.34,.234],[-1.94,.33,-2.1,.67,-2.65,.77]]);
  shape(b,[[.59,-1.65],[1.55,-.69],[2.56,-.18],[2.57,-1.17],[2.1,-.95,1.9,-.93,1.33,-1.65]]);
  for(let j=0;j<8;j++){let x=.49+.091*j;shape(j===0?d:c,[[x,-1.6],[x+.023,-1.6],[x+.93,-.777]])}
  for(let i=0;i<3;i++){let x=.355+i*.161;shape(i===1?d:b,[[x,1.6],[x+.5,.81],[x+.621,.85],[x+.098,1.6]])}
  for(let i=0;i<28;i++){let x=1.03+i*.048;shape('#ff5a1c',[[x,.75],[x+.022,.75],[x+.114,.556-.14*Math.sin(i*.115)],[x+.111,.558-.14*Math.sin(i*.115)]])}
  shape(b,[[.53,-.26],[2.58,-.061],[2.58,.024],[1.03,.066]]);shape(c,[[.83,-.22],[2.58,-.13],[2.58,-.08]]);
 }else if(id===1){
  // Polaris: white negative space, faceted blue ice and cyan north-star rays.
  const deep='#0b2051',mid='#226eea',frost='#92edff';
  both(s=>{
   shape(deep,[[-2.64,.14],[-2.18,.21],[-1.24,.615],[-.927,.502],[-.48,.913],[-1.46,1.65],[-2.65,1.65]]);
   shape(b,[[-2.59,.261],[-1.23,.67],[-1.485,1.35],[-2.62,.87]]);
   const hub=[-1.45,.753];let border=[[-2.61,.332],[-1.68,.455],[-1.179,.613],[-.93,.542],[-.731,.902],[-1.28,1.42],[-1.799,1.43],[-2.43,1.28],[-2.59,.83]];
   for(let i=1;i<border.length;i++)shape([mid,b,deep,'#058edc','#023489',frost,mid,b][i-1],[hub,border[i-1],border[i]]);
   for(let i=0;i<2;i++)shape(i?frost:c,[[-2.61,.127+.049*i],[-2.09,.218+.049*i],[-1.207,.637+.049*i],[-.94,.52+.049*i]],i?.009:.032);
   shape('#f8fcff',[[-2.4,.93],[-1.195,.688],[-2.43,1.08]]);
   shape(c,[[-2.55,1.133],[-1.199,.689],[-1.58,.88]]);
   shape(b,[[-.194,1.72],[.336,.617],[1.166,.124],[2.61,.38],[2.61,1.62]]);
   shape(deep,[[.09,1.67],[.61,.804],[1.164,.125],[1.516,.82],[2.59,1.41],[2.6,1.66]]);
   shape(mid,[[.584,.836],[1.17,.136],[1.436,.662],[1.08,1.43]]);
   shape(c,[[.23,1.58],[.671,.791],[1.17,.13],[.59,1.27]]);
   shape(frost,[[.671,.791],[1.17,.13],[.63,.98]]);
   shape('#f4faff',[[1.026,1.24],[1.63,.345],[2.648,.192],[2.648,1.25],[1.785,.942]]);
   shape('#90c8ee',[[1.7,.821],[2.62,.236],[2.62,.612]]);
   shape(c,[[1.445,.756],[1.667,.327],[2.574,.175],[1.733,.436]]);
   for(let i=0;i<4;i++)shape(i===2?c:deep,[[1.847+i*.067,1.31],[2.27+i*.067,.531]],.014);
   for(let i=0;i<26;i++)for(let j=0;j<8;j++)circle('#3c82d2',-.976+.043*i,.433+.029*j-.005*i,.011*(1-i/27));
   shape(deep,[[-2.58,.012],[-2.58,.042],[-1.32,.013]]);
   shape(deep,[[.69,.018],[2.57,.14],[2.57,.014]]);
  });
  both(()=>{shape(deep,[[-.093,.975],[.636,1.007],[.554,1.18],[-.19,1.104]]);shape(c,[[-.09,.975],[.637,1.007]],.012)})
  function star(x,y,r){for(let i=0;i<8;i++){let a=i*Math.PI/4,h=r*(i%2?.46:1);ctx.save();ctx.translate(x,y);ctx.rotate(a);shape('#fff',[[0,-r*.128],[h,0],[0,r*.128]]);shape(c,[[0,0],[h,0],[0,r*.128]]);ctx.restore()}}
  both(()=>{star(-1.45,.753,.335);star(1.054,.73,.236)});star(1.973,0,.278);
 }else{
  // Kintsugi: a hand-routed network of irregular lacquer islands and gold seams.
  let gold=fade(-2.5,-1,2.5,.8,'#ac631e','#ffe194','#c0872a','#ffe9a5','#d99b3a','#fff0bd','#ab661e');
  let seed=1608;function rand(){seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296}
  box('#111117',-3,-2,6,4);
  shape('#7d0d22',[[-2.6,.55],[-1.89,.79],[-1.58,.71],[-1.131,.947],[-1.963,1.61],[-2.6,1.58]]);
  shape('#9e1726',[[.725,-.21],[1.415,-.53],[1.831,-.386],[2.35,-.628],[2.58,-.59],[2.68,.32],[2.12,.036],[1.418,.26]]);
  shape('#30262a',[[.785,1.3],[1.11,.783],[1.853,.545],[2.512,.96],[2.51,1.55]]);
  circle('#981927',-1.866,-.039,.406);circle('#d52c33',-1.866,-.039,.369);
  ctx.save();ctx.translate(-1.866,-.039);ctx.rotate(-.22);for(let i=0;i<7;i++)box(base,-.37,.108+i*.038,.781,.008+i*.0016);ctx.restore();
  for(let r of [.411,.448,.514]){ctx.beginPath();ctx.arc(-1.866,-.039,r,-.65,4.86);ctx.strokeStyle=gold;ctx.lineWidth=.005;ctx.stroke()}
  function seam(anchors,w){let pts=[anchors[0]];for(let k=1;k<anchors.length;k++){
    let [x,y]=anchors[k-1],[a,b]=anchors[k],n=3+Math.floor(Math.hypot(a-x,b-y)/.066);
    for(let j=1;j<n;j++){let t=j/n;pts.push([x+(a-x)*t+(rand()-.5)*.047,y+(b-y)*t+(rand()-.5)*.049])}pts.push([a,b])}
    ctx.lineJoin='round';shape('#794721',pts,w*1.55);shape(gold,pts,w);shape('#ffeab1',pts,w*.19);
    for(let [x,y]of pts){if(rand()<.54)continue;let q=.004+rand()*w;shape(gold,[[x-q,y],[x+.007,y-q*1.62],[x+q,y+.005],[x,y+q*1.1]]);for(let i=0;i<8;i++)circle(gold,x+(rand()-.5)*.121,y+(rand()-.5)*.121,rand()*.004)}
  }
  seam([[-2.7,.56],[-2.13,.466],[-1.89,.79],[-1.58,.71],[-1.13,.947],[-.84,.661],[-.27,.747],[.24,.527],[.65,.641],[1.11,.783],[1.47,.418],[1.853,.545],[2.212,.427],[2.628,.562]],.024);
  seam([[-2.13,.466],[-2.02,.289],[-2.19,-.128],[-2.58,-.346]],.011);
  seam([[-1.89,.79],[-1.943,1.11],[-2.378,1.56]],.017);seam([[-1.58,.71],[-1.383,.249],[-.955,.116],[-.782,-.193],[-.449,-.226]],.013);
  seam([[.24,.527],[.39,.862],[.28,1.061],[.57,1.644]],.011);seam([[1.11,.783],[.897,1.157],[.975,1.571]],.021);
  seam([[1.853,.545],[2.14,.922],[2.42,1.048],[2.32,1.6]],.012);
  seam([[-2.68,-.748],[-2.21,-.673],[-1.885,-.871],[-1.583,-.58],[-1.199,-.727],[-.782,-.193],[-.18,-.642],[.258,-.487],[.47,-.732],[1.415,-.53],[1.831,-.386],[2.35,-.628],[2.65,-.59]],.022);
  seam([[-1.885,-.871],[-1.995,-1.03],[-1.658,-1.644]],.014);seam([[-1.583,-.58],[-1.673,-.233],[-1.383,.249]],.009);
  seam([[1.47,.418],[1.418,.26],[1.64,.044],[1.415,-.53],[1.234,-1.035],[1.515,-1.482]],.015);seam([[2.212,.427],[2.12,.036],[2.59,-.038]],.017);
  seam([[.47,-.732],[.783,-1.184],[.535,-1.59]],.019);seam([[1.831,-.386],[1.794,-.913],[2.44,-1.42]],.011);
  for(let i=0;i<1250;i++){let x=rand()*5-2.5,y=.92*Math.cos(2*x)+.26*rand();circle(gold,x,y,rand()**4*.006)}
 }
 // Dedicated fin band above the main wrap; white factory lettering sits on the carbon field.
 box('#0b101c',-3,-2.2,6,.57);
 if(id===0){shape(base,[[.67,-1.653],[1.4,-2.19],[1.775,-2.19],[.95,-1.633]]);for(let i=0;i<5;i++)shape(c,[[1.34+.072*i,-2.19],[.92+.072*i,-1.65]],.022)}
 if(id===1){shape(b,[[.64,-1.653],[1.189,-2.13],[2.2,-2.172],[1.998,-1.957]]);shape(c,[[.946,-1.71],[1.195,-2.152],[1.93,-2.124],[1.22,-2.074]])}
 if(id===2){circle('#a6192b',1.283,-1.895,.159);for(let i=0;i<3;i++)shape(c,[[.834,-1.97+i*.014],[1.136,-1.9+i*.014],[1.342,-2+i*.014],[1.595,-1.956+i*.014],[1.824,-2.058+i*.014],[2.13,-2+i*.014]],.006)}
 return canvas;
}
// Preserve the bind-pose UVs through every animation. The same arrays are
// appended to the binary buffer when exporting an edition, not baked per frame.
const film=new T.MeshPhysicalMaterial({side:T.DoubleSide,color:0xffffff,roughness:.32,metalness:.34,clearcoat:.41,clearcoatRoughness:.18});
const pips=new T.MeshStandardMaterial({side:T.DoubleSide}), letter=new T.MeshStandardMaterial({side:T.DoubleSide}), deepInk=new T.MeshStandardMaterial({side:T.DoubleSide,color:0x080c18}),ghostInk=new T.MeshBasicMaterial({visible:false}),metal=new T.MeshStandardMaterial({side:T.DoubleSide});
const palette=[film,pips,letter,deepInk,ghostInk,metal];for(let mat of palette)mats.add(mat);
let edition=-1,liveTexture=null,liveMetal=null,legacy=false;const changes=[];
car.updateMatrixWorld(true);
for(let row of original){let [o,m]=row,n=o.name,k=-1,coord=null,prev=o.geometry.getAttribute('uv');
 if(m.name.startsWith('Fire')&&['Aft','Body','Fore','DoorL','DoorR'].includes(o.parent.name)||n.startsWith('Dorsal_fin'))k=0;
 else if(/^(Works_(Apex|Haunch|Slash|Race_cut|Recoil|Keel|Vector)|Silk|Keystone)/.test(n))k=4;
 else if(m.name.startsWith('Livery '))k=/^(Works_class|Works_sunstrip)/.test(n)?3:m.name.includes('Type')?2:1;
 else if(/^Print_F_O_R_M_A(001)?$|^Print_P–16(001)?$/.test(n))k=2;
 else if(n.startsWith('Launch Pearl')||m.name.startsWith('Launch Pearl'))k=4;
 else if(m.name.startsWith('Fire'))k=5;
 if(k<0)continue;
 if(k===0){let pos=o.geometry.attributes.position,v=new T.Vector3();coord=new T.BufferAttribute(new Float32Array(pos.count*2),2);for(let j=0;j<pos.count;j++){
 v.fromBufferAttribute(pos,j).applyMatrix4(o.matrixWorld);let f=T.MathUtils.smoothstep(Math.abs(v.z),.22,.89),z=v.z+Math.sign(v.z)*(.67-v.y)*f*.91;
 if(n.startsWith('Dorsal_fin'))z=-1.65-(v.y-.53)*.84;
 coord.setXY(j,(v.x+2.56)/5.12,(z+2.2)/4)
 }}
 const a=parser.associations.get(o);if(!a||a.meshes===undefined)throw Error('Missing mesh: '+n);
 changes.push({row,o,m,k,prev,coord,index:a.meshes,prim:a.primitives||0});
}
function wrapTexture(image,col){let t=new T.CanvasTexture(image);t.flipY=false;t.anisotropy=4;if(col)t.colorSpace=T.SRGBColorSpace;return t}
function gild(canvas){let m=document.createElement('canvas');m.width=1536;m.height=1200;let g=m.getContext('2d',{willReadFrequently:true});g.drawImage(canvas,0,0,m.width,m.height);let pic=g.getImageData(0,0,m.width,m.height),p=pic.data;for(let i=0;i<p.length;i+=4){let gold=p[i+1]>62&&p[i]>p[i+1],red=p[i]>80;p[i]=255;p[i+1]=gold?57:red?81:137;p[i+2]=gold?219:red?104:54}g.putImageData(pic,0,0);return m}
function editionMode(id){
 edition=id;let special=id>=0;
 for(let tex of [liveTexture,liveMetal])if(tex){tex.dispose();tex.image.width=tex.image.height=1;}liveTexture=liveMetal=null;
 if(special){let canvas=paintFilm(id);liveTexture=wrapTexture(canvas,true);if(id===2)liveMetal=wrapTexture(gild(canvas),false);
 film.map=liveTexture;film.metalnessMap=film.roughnessMap=liveMetal;film.metalness=liveMetal?1:id===1?.29:.4;film.roughness=liveMetal?1:.312;film.clearcoat=id===2?.12:.52;film.needsUpdate=true;
 pips.color.set(schemes[id][2]);pips.metalness=id===2?.72:.18;pips.roughness=.28;letter.color.set(id===2?'#ffe2a2':'#fffbf2');metal.color.set(schemes[id][2]);metal.metalness=.49;metal.roughness=.34;
 }
 for(let {row,o,m,k,coord,prev}of changes){row[1]=special?palette[k]:m;if(coord){if(special||prev)o.geometry.setAttribute('uv',special?coord:prev);else o.geometry.deleteAttribute('uv')}}
 $('specials').hidden=!special;$('colors').hidden=special;$('kit').hidden=special;$('catalog').textContent=special?'Classic':'Editions';$('catalog').title=special?'Works and Launch colors':'Three special liveries';$('finish').hidden=special;
 if(special){legacy=id;choose(picks,id);$('exportRace').textContent='Download '+editions[id]+' · GLB ↓'}else{finish(current);$('exportRace').textContent='Download Rame 16 Works · GLB ↓'}
 inspect(layer);
}
const picks=editions.map((name,i)=>{let el=document.createElement('button');el.id=name;el.textContent=name;el.style.setProperty('--wrap',[
'linear-gradient(117deg,#ce0020 35%,#ff5810 35% 48%,#11141a 48% 73%,#e30029 73%)',
'conic-gradient(from 32deg at 48% 60%,#f7fcff,#1273fc 14%,#0ff 15% 21%,#0b1d59 22% 36%,#fff 37% 60%,#006bcd 61% 83%,#7efaff 84%)',
'linear-gradient(145deg,#181418 26%,#f8d377 27% 30%,#13141b 31% 58%,#f7ca6c 59% 63%,#931c2b 64%)'][i]);$('specials').append(el);el.onclick=()=>editionMode(i);return el});
click('catalog',()=>editionMode(edition<0?legacy:-1));click('kit',()=>{if(edition>=0){editionMode((edition+1)%3);return}works=!works;finish(current)});finish(0);editionMode(0);
// Patch just the material bindings and UVs. Keep original 18 tracks, node indices,
// packed images, skins and all non-livery accessors byte-for-byte intact.
function editionBlob(){
 if(edition<0)return new Blob([raw],{type:'model/gltf-binary'});
 const head=new DataView(raw),len=head.getUint32(12,true),model=JSON.parse(new TextDecoder().decode(new Uint8Array(raw,20,len))),start=28+len;
 let size=raw.byteLength-start;const parts=[new Uint8Array(raw,start)];
 function view(data,vertex=false){let rec={buffer:0,byteOffset:size,byteLength:data.byteLength};if(vertex)rec.target=34962;parts.push(data);size+=data.byteLength;const pad=(4-size%4)%4;if(pad){parts.push(new Uint8Array(pad));size+=pad}return model.bufferViews.push(rec)-1}
 function image(tex){let buf=Uint8Array.from(atob(tex.image.toDataURL('image/jpeg',.968).split(',')[1]),x=>x.charCodeAt(0));let source=model.images.push({mimeType:'image/jpeg',bufferView:view(buf)})-1;return {index:model.textures.push({source,sampler:0})-1}}
 const ids=palette.map((m,k)=>{let pbr={baseColorFactor:[...m.color.toArray(),k===4?0:1],metallicFactor:m.metalness||0,roughnessFactor:m.roughness||1};let obj={name:editions[edition]+' | '+['Wrap','Detail','Lettering','Ink','Off','Hardware'][k],pbrMetallicRoughness:pbr,doubleSided:true};if(!k){pbr.baseColorTexture=image(liveTexture);if(liveMetal)pbr.metallicRoughnessTexture=image(liveMetal);obj.extensions={KHR_materials_clearcoat:{clearcoatFactor:film.clearcoat,clearcoatRoughnessFactor:.18}}}if(k===4){obj.alphaMode='MASK';obj.alphaCutoff=.5}return model.materials.push(obj)-1});
 const seen=new Set();for(let {k,coord,index,prim}of changes){let p=model.meshes[index].primitives[prim];if(seen.has(p))continue;seen.add(p);p.material=ids[k];if(coord)p.attributes.TEXCOORD_0=model.accessors.push({bufferView:view(coord.array,true),componentType:5126,count:coord.count,type:'VEC2'})-1}
 model.buffers[0].byteLength=size;let json=new TextEncoder().encode(JSON.stringify(model)),n=(json.length+3)&~3,header=new Uint32Array([0x46546c67,2,28+n+size,n,0x4e4f534a]);return new Blob([header,json,new Uint8Array(n-json.length).fill(32),new Uint32Array([size,0x004e4942]),...parts],{type:'model/gltf-binary'});
}
$('exportRace').onclick=()=>{let a=document.createElement('a');a.href=URL.createObjectURL(editionBlob());a.download='Forma-P16-II'+(edition<0?'':'-'+editions[edition])+'.glb';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),8000)};
