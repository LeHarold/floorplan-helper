"use strict";

const galleryKinds={plan:"2D 平面圖",model:"3D 模型",reference:"參考照片"};
const camera={yaw:-.62,pitch:.6,zoom:1,dx:0,dy:0,room:null,mode:"orbit"};
const galleryState={kind:"all",id:null};
const modelPointers=new Map();
let modelResize;
function overviewExtras(data){
  const zones=Object.create(null);
  for(const [id,notes] of Object.entries(data.zones??{}).slice(0,100)){
    if(typeof notes==="string")zones[id]=notes.slice(0,500);
  }
  const gallery=Array.isArray(data.gallery)?data.gallery.slice(0,10).flatMap(item=>{
    if(!item||typeof item.id!=="string"||!Object.hasOwn(galleryKinds,item.kind)||typeof item.src!=="string"||item.src.length>350000||
      !/^data:image\/(?:jpeg|png|webp);base64,[a-z0-9+/=]+$/i.test(item.src))return [];
    return [{id:item.id,kind:item.kind,src:item.src,title:String(item.title??"").slice(0,100)}];
  }):[];
  return {zones,gallery,wallHeight:Number.isFinite(data.wallHeight)?limit(data.wallHeight,30,800):260};
}
function resetCamera(){
  Object.assign(camera,{yaw:-.62,pitch:.6,zoom:1,dx:0,dy:0,room:null});
}
function defaultElevation(item){
  if(item.type==="block")return 110;
  if(/冰箱|衣櫃/.test(item.name))return 180;
  if(/沙發|單椅|餐椅/.test(item.name))return 85;
  if(/床/.test(item.name))return 55;
  if(/茶几|電視櫃/.test(item.name))return 48;
  return 75;
}
function sceneFaces(model){
  const faces=[];
  function surface(points,height,color){
    faces.push({points:points.map(p=>({...p,z:height})),color,stroke:"#517077"});
  }
  function prism(points,height,color,side,base=0){
    for(let i=0;i<points.length;i++){
      const a=points[i],b=points[(i+1)%points.length];
      faces.push({points:[{...a,z:base},{...b,z:base},{...b,z:base+height},{...a,z:base+height}],color:side,stroke:"#557278"});
    }
    surface(points,base+height,color);
  }
  function along(a,b,width,h,color,side,base=0){
    const length=Math.hypot(b.x-a.x,b.y-a.y);
    if(length<.01)return;
    const x=(b.y-a.y)*width/(2*length),y=(a.x-b.x)*width/(2*length);
    prism([{x:a.x+x,y:a.y+y},{x:b.x+x,y:b.y+y},{x:b.x-x,y:b.y-y},{x:a.x-x,y:a.y-y}],h,color,side,base);
  }
  for(const room of model.rooms)surface(corners(room),0,room.id===camera.room?"#c5e4da":"#e5ddce");
  if(el("model-walls").checked){
    for(const [a,b] of model.lines){
      const custom=model.manual.find(w=>gap(a,w,tip(w))<.01&&gap(b,w,tip(w))<.01);
      const wall=custom?.elevation??project.wallHeight??260;
      along(a,b,5,el("model-cutaway").checked?Math.min(wall,95):wall,"#a6bfc2","#bcd0d1");
    }
    for(const o of project.items.filter(i=>["window","fullWindow"].includes(i.fixture))){
      along(o,tip(o),7,o.fixture==="window"?90:195,"#83c3d3","#84aebd",o.sill??0);
    }
  }
  for(const object of model.obstacles){
    const height=object.elevation??defaultElevation(object);
    const furniture=object.type==="furniture";
    prism(corners(object),height,furniture?"#74a995":"#a2aeb5",furniture?"#568475":"#7c919c");
  }
  for(const door of model.doors){
    for(const [a,b] of doorLines(door,model.openings[door.id].max))along(a,b,3,Math.min(project.wallHeight??260,205),"#c69973","#b68460");
  }
  return faces;
}
function drawModel(model=groups()){
  const canvas=el("model-canvas"),rect=canvas.getBoundingClientRect();
  if(!rect.width||!rect.height)return;
  const ratio=Math.min(2,window.devicePixelRatio||1);
  const width=Math.round(rect.width*ratio),height=Math.round(rect.height*ratio);
  if(canvas.width!==width||canvas.height!==height){canvas.width=width;canvas.height=height;}
  const ctx=canvas.getContext("2d");
  ctx.setTransform(ratio,0,0,ratio,0,0);
  const w=rect.width,h=rect.height;
  ctx.fillStyle="#eaf2f2";ctx.fillRect(0,0,w,h);
  const faces=sceneFaces(model);
  if(!faces.length){
    ctx.fillStyle="#355963";ctx.textAlign="center";ctx.font="16px system-ui";ctx.fillText("先在平面編輯加入空間或家具",w/2,h/2);return;
  }
  const room=model.layouts.find(r=>r.id===camera.room);
  const all=faces.flatMap(f=>f.points);
  const xy=room?roomOutline(room):all;
  const xs=xy.map(p=>p.x),ys=xy.map(p=>p.y);
  const center={x:(Math.min(...xs)+Math.max(...xs))/2,y:(Math.min(...ys)+Math.max(...ys))/2};
  const c=Math.cos(camera.yaw),s=Math.sin(camera.yaw),cp=Math.cos(camera.pitch),sp=Math.sin(camera.pitch);
  const projectPoint=p=>{
    const x=p.x-center.x,y=p.y-center.y;
    const depth=x*s+y*c;
    return {x:x*c-y*s,y:depth*sp-p.z*cp,d:depth*cp+p.z*sp};
  };
  const projected=faces.map(f=>{
    const points=f.points.map(projectPoint);
    return {...f,points,depth:points.reduce((sum,p)=>sum+p.d,0)/points.length};
  }).sort((a,b)=>a.depth-b.depth);
  const fitting=(room?[...xy.map(p=>({...p,z:0})),...xy.map(p=>({...p,z:Math.min(project.wallHeight??260,240)}))]:all).map(projectPoint);
  const span=(key)=>{const values=fitting.map(p=>p[key]);return [Math.min(...values),Math.max(...values)];};
  const [left,right]=span("x"),[top,bottom]=span("y");
  const scale=.86*Math.min(w/Math.max(right-left,1),h/Math.max(bottom-top,1))*camera.zoom;
  for(const f of projected){
    ctx.beginPath();
    f.points.forEach((p,i)=>{
      const x=w/2+camera.dx+(p.x-(left+right)/2)*scale,y=h/2+camera.dy+(p.y-(top+bottom)/2)*scale;
      if(i)ctx.lineTo(x,y);else ctx.moveTo(x,y);
    });
    ctx.closePath();ctx.fillStyle=f.color;ctx.strokeStyle=f.stroke;ctx.lineWidth=.65;ctx.fill();ctx.stroke();
  }
}
function getPlanImage(){
  const previous={zoom:toolState.zoom,center:toolState.center};
  const model=groups();
  Object.assign(toolState,{zoom:1,center:null});
  let copy;
  try{draw(model);copy=svg.cloneNode(true);}
  finally{Object.assign(toolState,previous);draw(model);}
  for(const e of copy.querySelectorAll("[data-rotate],#tool-preview,#marquee"))e.remove();
  copy.removeAttribute("tabindex");
  const [, , w,h]=copy.getAttribute("viewBox").split(/\s+/).map(Number);
  const scale=1000/Math.max(w,h);
  copy.setAttribute("width",Math.max(1,Math.round(w*scale)));
  copy.setAttribute("height",Math.max(1,Math.round(h*scale)));
  return "data:image/svg+xml;charset=utf-8,"+encodeURIComponent(new XMLSerializer().serializeToString(copy));
}
function renderZones(model){
  const cards=model.layouts.map(r=>{
    const area=roomParts(r).reduce((total,p)=>total+p.w*p.h,0);
    const furniture=model.obstacles.filter(o=>roomParts(r).some(p=>inside({x:o.x+o.w/2,y:o.y+o.h/2},p)));
    return '<article class="zone-card"><button data-room="'+escape(r.id)+'">'+escape(r.name)+'</button><p>'+r.w+' × '+r.h+' cm · '+(area/10000).toFixed(2)+' m² · '+(area/33057.851).toFixed(2)+' 坪</p><p>'+escape(furniture.map(o=>o.name).join("、")||"尚無家具")+'</p><label>分區備註<textarea data-zone="'+escape(r.id)+'" maxlength="500">'+escape(project.zones?.[r.id]??"")+'</textarea></label></article>';
  });
  if(!cards.length&&model.floor.length){
    const area=model.floor.reduce((sum,r)=>sum+r.w*r.h,0);
    cards.push('<article class="zone-card"><strong>手繪空間</strong><p>'+(area/10000).toFixed(2)+' m² · '+(area/33057.851).toFixed(2)+' 坪</p></article>');
  }
  el("zone-cards").innerHTML=cards.join("")||"<p>加入房間後，這裡會顯示空間分區。</p>";
}
function renderGallery(){
  const images=project.gallery??[];
  el("gallery-filters").innerHTML=Object.entries({all:"全部",...galleryKinds}).map(([kind,name])=>'<button data-gallery-kind="'+kind+'" aria-pressed="'+(galleryState.kind===kind)+'">'+name+(kind==="all"?"":" · "+images.filter(i=>i.kind===kind).length)+'</button>').join("");
  el("gallery-cards").innerHTML=galleryImages().map(i=>'<article class="gallery-card"><button class="image-preview" data-image="'+escape(i.id)+'"><img loading="lazy" src="'+i.src+'" alt="'+escape(i.title)+'"></button><div class="gallery-details"><small>'+galleryKinds[i.kind]+'</small><label>圖名<input data-image-title="'+escape(i.id)+'" maxlength="100" value="'+escape(i.title)+'"></label><div class="actions"><button data-image="'+escape(i.id)+'">放大</button><button data-delete-image="'+escape(i.id)+'">移除</button></div></div></article>').join("")||"<p>可將目前的 2D 或 3D 檢視存入圖集，也可加入自己的參考照片。</p>";
}
function refreshOverview(model){
  if(el("overview").hidden)return;
  if(!model.layouts.some(o=>o.id===camera.room))camera.room=null;
  el("model-height").value=project.wallHeight??260;
  el("camera-rooms").innerHTML='<button data-room="" aria-pressed="'+!camera.room+'">全屋</button>'+model.layouts.map(o=>'<button data-room="'+escape(o.id)+'" aria-pressed="'+(o.id===camera.room)+'">'+escape(o.name)+'</button>').join("");
  el("overview-plan").src=getPlanImage();
  renderZones(model);
  renderGallery();
  drawModel(model);
}
function galleryImages(){
  return (project.gallery??[]).filter(i=>galleryState.kind==="all"||galleryState.kind===i.kind);
}
function openImage(id){
  const images=galleryImages(),index=images.findIndex(i=>i.id===id);
  if(index<0)return;
  const item=images[index];
  galleryState.id=id;
  el("gallery-large").src=item.src;
  el("gallery-large").alt=item.title;
  el("gallery-caption").textContent=item.title;
  el("gallery-prev").disabled=index===0;
  el("gallery-next").disabled=index===images.length-1;
  if(!el("gallery-lightbox").open)el("gallery-lightbox").showModal();
}
function galleryMove(step){
  const images=galleryImages(),next=images[images.findIndex(i=>i.id===galleryState.id)+step];
  if(next)openImage(next.id);
}
function galleryRaster(image){
  const canvas=document.createElement("canvas"),width=image.naturalWidth||image.width,height=image.naturalHeight||image.height;
  const ratio=Math.min(1,960/Math.max(width,height));
  canvas.width=Math.max(1,Math.round(width*ratio));canvas.height=Math.max(1,Math.round(height*ratio));
  const ctx=canvas.getContext("2d");ctx.fillStyle="#f1f5f5";ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,0,0,canvas.width,canvas.height);
  return canvas.toDataURL("image/jpeg",.76);
}
function addGallery(images){
  const current=project.gallery??[];
  const available=10-current.length;
  if(!available||!images.length){showError("每個方案最多 10 張圖，請先移除不需要的圖片。");return;}
  galleryState.kind="all";
  project.gallery=[...current,...images.slice(0,available)];
  edit();
  if(images.length>available)showError("已加入可容納的圖片。每個方案最多 10 張。");
}
function readGalleryFile(file){
  return new Promise((resolve,reject)=>{
    if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>16000000){reject(Error());return;}
    const url=URL.createObjectURL(file),image=new Image();
    image.onload=()=>{try{resolve(galleryRaster(image));}catch(error){reject(error);}finally{URL.revokeObjectURL(url);}};
    image.onerror=()=>{URL.revokeObjectURL(url);reject(Error());};
    image.src=url;
  });
}
function setupOverview(){
  fields.elevation="3D 高度 cm";
  numberLimits.elevation=[1,800];
  const canvas=el("model-canvas");
  function setView(overview){
    el("overview").hidden=!overview;
    el("editor-view").hidden=overview;
    el("shopping-panel").hidden=overview;
    el("edit-view").setAttribute("aria-pressed",!overview);
    el("overview-view").setAttribute("aria-pressed",overview);
    if(overview)refreshOverview(groups());
  }
  el("edit-view").onclick=()=>setView(false);
  el("overview-view").onclick=()=>setView(true);
  window.addEventListener("beforeprint",()=>{if(!el("overview").hidden)setView(false);});
  const changeZoom=factor=>{camera.zoom=limit(camera.zoom*factor,.25,6);drawModel();};
  for(const mode of ["orbit","pan"])el(mode+"-mode").onclick=()=>{
    camera.mode=mode;
    for(const name of ["orbit","pan"])el(name+"-mode").setAttribute("aria-pressed",mode===name);
  };
  el("model-home").onclick=()=>{resetCamera();refreshOverview(groups());};
  el("model-minus").onclick=()=>changeZoom(.8);
  el("model-plus").onclick=()=>changeZoom(1.25);
  el("model-walls").onchange=()=>drawModel();
  el("model-cutaway").onchange=()=>drawModel();
  el("model-height").onchange=event=>{
    if(!event.target.value||!event.target.reportValidity())return;
    project.wallHeight=Number(event.target.value);edit();
  };
  el("overview").onclick=event=>{
    const button=event.target.closest("[data-room]");
    if(!button)return;
    camera.room=button.dataset.room||null;camera.zoom=1;camera.dx=0;camera.dy=0;
    refreshOverview(groups());
  };
  el("zone-cards").oninput=event=>{
    const id=event.target.dataset.zone;
    if(!id||!project.items.some(o=>o.id===id&&o.type==="room"))return;
    project.zones=Object.assign(Object.create(null),project.zones,{[id]:event.target.value.slice(0,500)});
    saveLocal();
  };
  el("zone-cards").onchange=()=>registerChange();
  canvas.addEventListener("pointerdown",event=>{
    if(event.pointerType==="mouse"&&![0,2].includes(event.button))return;
    if(modelPointers.size>=2)return;
    modelPointers.set(event.pointerId,{x:event.clientX,y:event.clientY,pan:event.button===2||event.shiftKey});
    canvas.setPointerCapture(event.pointerId);
  });
  canvas.addEventListener("pointermove",event=>{
    const old=modelPointers.get(event.pointerId);
    if(!old)return;
    const p={...old,x:event.clientX,y:event.clientY};
    const other=[...modelPointers].find(([id])=>id!==event.pointerId)?.[1];
    const dx=p.x-old.x,dy=p.y-old.y;
    if(other){
      const previous=Math.hypot(other.x-old.x,other.y-old.y);
      if(previous>4)camera.zoom=limit(camera.zoom*Math.hypot(other.x-p.x,other.y-p.y)/previous,.25,6);
      camera.dx+=dx/2;camera.dy+=dy/2;
    }else if(camera.mode==="pan"||p.pan){
      camera.dx+=dx;camera.dy+=dy;
    }else{
      camera.yaw+=dx*.009;
      camera.pitch=limit(camera.pitch+dy*.008,.08,1.53);
    }
    modelPointers.set(event.pointerId,p);drawModel();
  });
  for(const event of ["pointerup","pointercancel","lostpointercapture"])canvas.addEventListener(event,e=>modelPointers.delete(e.pointerId));
  canvas.addEventListener("contextmenu",event=>event.preventDefault());
  canvas.addEventListener("wheel",event=>{event.preventDefault();changeZoom(Math.exp(limit(-event.deltaY*.002,-.5,.5)));},{passive:false});
  canvas.addEventListener("keydown",event=>{
    const turns={ArrowLeft:[-.12,0],ArrowRight:[.12,0],ArrowUp:[0,-.1],ArrowDown:[0,.1]};
    if(turns[event.key]){
      event.preventDefault();event.stopPropagation();
      const [x,y]=turns[event.key];camera.yaw+=x;camera.pitch=limit(camera.pitch+y,.08,1.53);drawModel();
    }else if(["+","=","-"].includes(event.key)){
      event.preventDefault();event.stopPropagation();changeZoom(event.key==="-"?.8:1.25);
    }
  });
  modelResize=new ResizeObserver(()=>{if(!el("overview").hidden)drawModel();});
  modelResize.observe(canvas);
  el("capture-3d").onclick=()=>addGallery([{id:floorId(),kind:"model",title:project.name+" · 3D 模型",src:galleryRaster(canvas)}]);
  el("capture-2d").onclick=()=>{
    const image=new Image(),target=project;
    image.onload=()=>{
      if(project===target)addGallery([{id:floorId(),kind:"plan",title:project.name+" · 2D 平面圖",src:galleryRaster(image)}]);
    };
    image.onerror=()=>showError("無法轉換 2D 平面圖。");
    image.src=getPlanImage();
  };
  el("gallery-import").onchange=async event=>{
    const target=project,files=[...event.target.files];event.target.value="";
    if(!files.length)return;
    const available=10-(project.gallery?.length??0);
    if(available<=0){showError("每個方案最多 10 張圖，請先移除不需要的圖片。");return;}
    const batch=await Promise.allSettled(files.slice(0,available).map(async file=>({
      id:floorId(),kind:"reference",title:file.name.slice(0,100),src:await readGalleryFile(file)
    })));
    if(project!==target)return;
    const images=batch.flatMap(result=>result.status==="fulfilled"?[result.value]:[]);
    if(images.length)addGallery(images);
    if(images.length<files.length)showError("部分圖片未加入。每個方案最多 10 張，支援 16 MB 以下的 PNG、JPEG 或 WebP。");
  };
  el("gallery-filters").onclick=event=>{
    if(event.target.dataset.galleryKind){galleryState.kind=event.target.dataset.galleryKind;renderGallery();}
  };
  el("gallery-cards").onclick=event=>{
    const preview=event.target.closest("[data-image]");
    if(preview){openImage(preview.dataset.image);return;}
    const id=event.target.dataset.deleteImage;
    if(id){project.gallery=project.gallery.filter(i=>i.id!==id);edit();}
  };
  el("gallery-cards").oninput=event=>{
    const image=project.gallery?.find(i=>i.id===event.target.dataset.imageTitle);
    if(image){image.title=event.target.value.trim().slice(0,100)||galleryKinds[image.kind];saveLocal();}
  };
  el("gallery-cards").onchange=()=>registerChange();
  el("gallery-close").onclick=()=>el("gallery-lightbox").close();
  el("gallery-prev").onclick=()=>galleryMove(-1);
  el("gallery-next").onclick=()=>galleryMove(1);
  el("gallery-lightbox").addEventListener("keydown",event=>{
    if(!["ArrowLeft","ArrowRight"].includes(event.key))return;
    event.preventDefault();event.stopPropagation();galleryMove(event.key==="ArrowLeft"?-1:1);
  });
}
