"use strict";

const fixtureNames={double:"雙開門",slide:"橫拉門",window:"一般窗",fullWindow:"落地窗",outlet:"插座",network:"弱電箱",ac:"冷氣室內機",water:"給水",drain:"排水",gas:"瓦斯管線"};
const viewKey="scale-floorplan-view";
const localKey="scale-floorplan-library";
let spaceHeld=false, copied=[], calibration=null, toastTimer, customPresets=[];
function readLocal(key,fallback){try{return JSON.parse(localStorage.getItem(key))??fallback;}catch{return fallback;}}
function storeLocal(key,value){
  try {localStorage.setItem(key,JSON.stringify(value));return true;}
  catch {showError("瀏覽器空間不足。請下載 JSON 備份，或縮小底圖檔案。");return false;}
}
function showError(message){
  const banner=el("toast");
  banner.textContent=message;banner.hidden=false;
  clearTimeout(toastTimer);toastTimer=setTimeout(()=>{banner.hidden=true;},8000);
}
function saveView(){
  storeLocal(viewKey,{grid:toolState.grid,snap:toolState.snap,distances:toolState.distances,measure:toolState.measure});
}
function cleanImage(raw){
  if(!raw||typeof raw.src!=="string"||!/^data:image\/(?:png|jpeg|webp);base64,[a-z0-9+/=]+$/i.test(raw.src)||raw.src.length>2500000) return null;
  if(!["x","y","w","h","opacity"].every(k=>Number.isFinite(raw[k]))||raw.w<=0||raw.h<=0||raw.w>20000||raw.h>20000||Math.abs(raw.x)>20000||Math.abs(raw.y)>20000) return null;
  return {src:raw.src,x:raw.x,y:raw.y,w:raw.w,h:raw.h,opacity:limit(raw.opacity,0,1),locked:raw.locked===true};
}
function projectExtras(data){
  const layouts=Array.isArray(data.layouts)?data.layouts.slice(0,8).flatMap(record=>{
    if(!record||typeof record.id!=="string"||typeof record.name!=="string") return [];
    try{return [{id:record.id,name:record.name.slice(0,80),data:validate({...record.data,layouts:[]})}];}catch{return [];}
  }):[];
  return {...overviewExtras(data),centerRotation:true,background:cleanImage(data.background),layouts,activeLayout:typeof data.activeLayout==="string"?data.activeLayout:"main"};
}
function itemExtras(result,raw,data){
  if(["block","furniture"].includes(result.type)&&!data.centerRotation&&result.angle){
    const a=radians(result.angle),x=result.w/2,y=result.h/2;
    result.x=cm(limit(result.x+x*Math.cos(a)-y*Math.sin(a)-x,-5000,5000));
    result.y=cm(limit(result.y+x*Math.sin(a)+y*Math.cos(a)-y,-5000,5000));
  }
  if(result.type==="furniture"){
    result.price=Number.isFinite(raw.price)?limit(raw.price,0,100000000):0;
    result.notes=String(raw.notes??"").slice(0,180);
    result.clearance=Number.isFinite(raw.clearance)?limit(raw.clearance,0,500):0;
    result.facing=typeof raw.facing==="boolean"?raw.facing:/沙發|床|電視|冰箱|衣櫃/.test(result.name);
  }
  if(result.type==="door"&&["double","slide"].includes(raw.variant)) result.variant=raw.variant;
  if(result.type==="label"&&Object.hasOwn(fixtureNames,raw.fixture)&&!["double","slide"].includes(raw.fixture)){
    result.fixture=raw.fixture;
    result.angle=raw.angle===90?90:0;
    result.sill=Number.isFinite(raw.sill)?limit(raw.sill,0,500):0;
  }
  if(Number.isFinite(raw.elevation)&&raw.elevation>=1&&raw.elevation<=800)result.elevation=raw.elevation;
  return result;
}
function editFields(item){
  if(item.type==="furniture") return [...types.furniture,"price","notes","clearance","facing","elevation"];
  if(item.type==="block"||item.type==="wall")return [...types[item.type],"elevation"];
  if(item.type==="door"&&item.variant==="slide") return types.door.filter(f=>!["max","swing"].includes(f));
  if(item.fixture) return [...types.label,...(["window","fullWindow"].includes(item.fixture)?["angle","sill"]:[])];
  return types[item.type];
}
function syncFields(item){
  for(const input of el("editor").querySelectorAll("[data-field]")){
    if(input===document.activeElement||input.hasAttribute("aria-invalid")) continue;
    if(input.type==="checkbox") input.checked=!!item[input.dataset.field];
    else input.value=item[input.dataset.field]??(["url","notes"].includes(input.dataset.field)?"":input.dataset.field==="elevation"?(item.type==="wall"?project.wallHeight??260:defaultElevation(item)):0);
  }
}
function fieldError(input,message){
  input.setAttribute("aria-invalid","true");
  input.setCustomValidity(message);
  el("field-error").textContent=message;
}
function refreshPreview(){
  const model=groups();
  draw(model);checks(model);shopping();updateUpgrade(model);
}
function findPlacement(item){
  const model=groups(),box=svg.viewBox.baseVal;
  const center={x:box.width?box.x+box.width/2:0,y:box.height?box.y+box.height/2:0};
  const candidates=[];
  for(const r of model.rooms){
    const maxX=r.x+r.w-item.w,maxY=r.y+r.h-item.h;
    if(maxX<r.x||maxY<r.y) continue;
    const step=Math.max(5,Math.max(r.w,r.h)/32);
    const axes=(lo,hi,c)=>[lo,hi,limit(c,lo,hi),...Array.from({length:Math.floor((hi-lo)/step)},(_,i)=>lo+(i+1)*step)];
    for(const x of axes(r.x,maxX,center.x-item.w/2)) for(const y of axes(r.y,maxY,center.y-item.h/2)){
      const point={...item,x:cm(x),y:cm(y)};
      if(fitsFloor(point,model)&&!model.obstacles.some(o=>o.id!==item.id&&overlap(o,point))&&
        !model.doors.some(d=>hits(d,model.openings[d.id].max,point,1))) candidates.push(point);
    }
  }
  const score=o=>Math.hypot(o.x+item.w/2-center.x,o.y+item.h/2-center.y);
  const best=candidates.reduce((a,b)=>!a||score(b)<score(a)?b:a,null);
  if(best) return {x:best.x,y:best.y};
  const room=model.rooms[0];
  return {x:cm(limit(room?room.x+(room.w-item.w)/2:center.x-item.w/2,-5000,5000)),y:cm(limit(room?room.y+(room.h-item.h)/2:center.y-item.h/2,-5000,5000))};
}
function doorPlacement(item){
  const model=groups();
  let best=null,score=-Infinity;
  for(const [a,b] of model.lines){
    const length=Math.hypot(b.x-a.x,b.y-a.y);
    if(length<item.w) continue;
    const angle=Math.round(Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI);
    const offset=(length-item.w)/2;
    for(const swing of [-1,1]){
      const trial={...item,x:cm(a.x+Math.cos(radians(angle))*offset),y:cm(a.y+Math.sin(radians(angle))*offset),angle:(angle+360)%360,swing};
      const result=doorOpening(trial,model.obstacles,model.lines);
      const target=tip(trial,result.max||45);
      const rank=result.max+(model.rooms.some(r=>inside(target,r))?180:0);
      if(rank>score){best=trial;score=rank;}
    }
  }
  if(best) return {x:best.x,y:best.y,angle:best.angle,swing:best.swing};
  return {};
}
function doorLeaves(d){
  if(d.variant!=="double") return [d];
  return [{...d,w:d.w/2},{...d,...tip(d),w:d.w/2,angle:(d.angle+180)%360,swing:-d.swing}];
}
function doorLines(d,at){
  if(d.variant==="slide") return [[d,tip({...d,w:at?d.w/2:d.w})]];
  return doorLeaves(d).map(leaf=>[leaf,tip(leaf,at)]);
}
function doorOpening(d,obstacles,lines){
  if(d.variant==="slide")return {max:1,collided:false};
  const states=doorLeaves(d).map(leaf=>opening(leaf,obstacles,lines));
  return {max:Math.min(...states.map(o=>o.max)),collided:states.some(o=>o.collided)};
}
function specialDoorSVG(d,state){
  const segments=doorLines(d,state.max);
  const arcs=d.variant==="double"?doorLeaves(d).map(leaf=>{
    const a=tip(leaf),b=tip(leaf,leaf.max);
    return '<path d="M '+a.x+' '+a.y+' A '+leaf.w+' '+leaf.w+' 0 0 '+(leaf.swing===1?1:0)+' '+b.x+' '+b.y+'" fill="none" stroke="#75989f" stroke-dasharray="3 3"/>';
  }).join(""):"";
  return '<g data-id="'+escape(d.id)+'">'+arcs+segments.map(([a,b])=>line(a,b,'stroke="'+(state.collided?"#ac4934":"#146b76")+'" stroke-width="4"')+line(a,b,'stroke="transparent" stroke-width="12"')).join("")+'</g>';
}
function backgroundSVG(){
  const b=project.background;
  return b?'<image href="'+b.src+'" x="'+b.x+'" y="'+b.y+'" width="'+b.w+'" height="'+b.h+'" opacity="'+b.opacity+'" pointer-events="none"/>':"";
}
function extraBounds(){
  const b=project.background;
  return b?[b,{x:b.x+b.w,y:b.y+b.h}]:[];
}
function clearanceSVG(o){
  if(!o.clearance) return "";
  return '<rect x="0" y="'+o.h+'" width="'+o.w+'" height="'+o.clearance+'" fill="#c0b8f0" fill-opacity=".34" stroke="#7963a9" stroke-dasharray="4 3" pointer-events="none"/>';
}
function facingSVG(o){
  if(o.facing===false||(!o.facing&&!/沙發|床|電視|冰箱|衣櫃/.test(o.name))) return "";
  return '<path d="M '+(o.w/2-4)+' '+(o.h-6)+' l 4 4 4 -4" fill="none" stroke="#15534a" stroke-width="1.6" pointer-events="none"/>';
}
function extrasSVG(model){
  const item=current();
  const fixtures=project.items.filter(o=>o.fixture).map(o=>{
    if(!["window","fullWindow"].includes(o.fixture)) return dot(o,'r="3" fill="#5969ad" pointer-events="none"');
    return line(o,tip(o),'stroke="#287f9f" stroke-width="5" pointer-events="none"');
  }).join("");
  if(!item||!["furniture","block"].includes(item.type)||!["select","multi"].includes(toolState.mode)) return fixtures;
  const a=radians(item.angle), center={x:item.x+item.w/2,y:item.y+item.h/2};
  const p={x:center.x+Math.sin(a)*(item.h/2+11),y:center.y-Math.cos(a)*(item.h/2+11)};
  return fixtures+dot(p,'r="5" fill="#fff" stroke="#126b61" stroke-width="2" data-id="'+escape(item.id)+'" data-rotate="" style="cursor:grab;touch-action:none"');
}
function removeObjects(){
  const ids=new Set(toolState.multi.size?toolState.multi:[selected]);
  if(!project.items.some(o=>ids.has(o.id))) return;
  project.items=project.items.filter(o=>!ids.has(o.id));selected=null;toolState.multi.clear();edit();
}
function selection(){
  return project.items.filter(o=>toolState.multi.size?toolState.multi.has(o.id):o.id===selected);
}
function pasteObjects(items){
  if(!items.length) return;
  if(project.items.length+items.length>100){showError("每份專案最多 100 個物件。");return;}
  const copies=items.map(o=>({...o,id:floorId(),x:limit(o.x+10,-5000,5000),y:limit(o.y+10,-5000,5000)}));
  project.items.push(...copies);
  selected=copies.at(-1).id;toolState.multi=new Set(copies.length>1?copies.map(o=>o.id):[]);edit();
}
function previewTool(event){
  const point=calibration?.a||toolState.point||(choosing?endpoints[0]:null);
  const mode=choosing?"route":toolState.mode;
  if(!point||!["measure","wall","route","calibrate"].includes(mode))return;
  const a=point,b=snapPoint(coords(event));
  if(mode==="wall"){if(Math.abs(b.x-a.x)>=Math.abs(b.y-a.y))b.y=a.y;else b.x=a.x;}
  svg.querySelector("#tool-preview")?.remove();
  svg.insertAdjacentHTML("beforeend",'<g id="tool-preview" pointer-events="none">'+dimension(a,b,cm(Math.hypot(a.x-b.x,a.y-b.y))+" cm")+'</g>');
}
function previewDrag(p,dx,dy){
  if(drag.mode==="rotate"){
    const o=drag.item,angle=Math.atan2(p.y-o.y-o.h/2,p.x-o.x-o.w/2)*180/Math.PI+90;
    o.angle=Math.round(angle);
    draw(groups(),true);return true;
  }
  if(drag.mode==="background"&&drag.background){
    project.background.x=limit(drag.background.x+dx,-20000,20000);
    project.background.y=limit(drag.background.y+dy,-20000,20000);
    draw(groups(),true);return true;
  }
  if(drag.mode==="multi"&&!drag.item){
    svg.querySelector("#marquee")?.remove();
    svg.insertAdjacentHTML("beforeend",'<rect id="marquee" pointer-events="none" x="'+Math.min(drag.from.x,p.x)+'" y="'+Math.min(drag.from.y,p.y)+'" width="'+Math.abs(dx)+'" height="'+Math.abs(dy)+'" fill="#68baa5" fill-opacity=".25" stroke="#168274" stroke-dasharray="3 3"/>');
    return true;
  }
  return false;
}
function finishExtraDrag(mode,item,moved,p,from){
  if(["rotate","background"].includes(mode)){if(moved)edit();else render();return true;}
  if(mode==="multi"&&!item){
    const box={x:Math.min(from.x,p.x),y:Math.min(from.y,p.y),w:Math.abs(from.x-p.x),h:Math.abs(from.y-p.y)};
    toolState.multi=new Set(project.items.filter(o=>{
      if(["furniture","block"].includes(o.type))return overlap(box,o);
      return o.type==="label"&&inside(o,box);
    }).map(o=>o.id));
    selected=[...toolState.multi].at(-1)||null;render();return true;
  }
  return false;
}
function extraClick(event){
  if(toolState.mode!=="calibrate")return false;
  const b=project.background,p=coords(event);
  if(!b||!inside(p,b)){showError("請在底圖上選擇比例尺端點。");return true;}
  if(!calibration?.a){calibration={a:{x:p.x,y:p.y}};render();return true;}
  const a=calibration.a,displayed=Math.hypot(p.x-a.x,p.y-a.y);
  if(displayed<0.01){showError("請選擇兩個不同的位置。");return true;}
  const real=prompt("請輸入兩點的實際距離（公分）","90");
  if(real===null)return true;
  const distance=Number(real),factor=distance/displayed;
  const next=cleanImage({...b,x:a.x+(b.x-a.x)*factor,y:a.y+(b.y-a.y)*factor,w:b.w*factor,h:b.h*factor});
  if(!Number.isFinite(distance)||distance<=0||!next){showError("請輸入有效的公分數，且校正後底圖長寬須在 20,000 公分以內。");return true;}
  project.background=next;calibration=null;toolState.mode="select";toolState.zoom=1;toolState.center=null;edit();return true;
}
function clippedPolygon(points,r){
  for(const [axis,edge,sign] of [["x",r.x,1],["x",r.x+r.w,-1],["y",r.y,1],["y",r.y+r.h,-1]]){
    const source=points;points=[];
    for(let i=0;i<source.length;i++){
      const a=source[i],b=source[(i+1)%source.length],ia=(a[axis]-edge)*sign>=0,ib=(b[axis]-edge)*sign>=0;
      if(ia)points.push(a);
      if(ia!==ib){const t=(edge-a[axis])/(b[axis]-a[axis]);points.push({x:a.x+(b.x-a.x)*t,y:a.y+(b.y-a.y)*t});}
    }
  }
  return points;
}
function polygonArea(p){
  return Math.abs(p.reduce((sum,a,i)=>{const b=p[(i+1)%p.length];return sum+a.x*b.y-a.y*b.x;},0))/2;
}
function areaReport(model){
  const blocks=model.obstacles.filter(o=>o.type==="block");
  const entries=(model.layouts.length?model.layouts.map(r=>[r.name,roomParts(r)]):model.floor.length?[["手繪空間",model.floor]]:[]).map(([name,parts])=>{
    const gross=parts.reduce((sum,r)=>sum+r.w*r.h,0);
    const net=Math.max(0,gross-parts.reduce((sum,r)=>sum+blocks.reduce((area,b)=>area+polygonArea(clippedPolygon(corners(b),r)),0),0));
    return {name,gross,net};
  });
  const unit=area=>(area/10000).toFixed(2)+" m² · "+(area/33057.851).toFixed(2)+" 坪";
  const total=entries.reduce((sum,r)=>sum+r.net,0);
  const overlapRisk=blocks.some((a,i)=>blocks.slice(i+1).some(b=>overlap(a,b)))||model.layouts.some((a,i)=>model.layouts.slice(i+1).some(b=>roomParts(a).some(r=>roomParts(b).some(q=>overlap(r,q)))));
  return entries.length?'<div class="note"><strong>空間面積</strong><br>'+entries.map(r=>escape(r.name)+" "+unit(r.gross)+(r.net!==r.gross?" · 扣除突出物 "+unit(r.net):"")).join("<br>")+"<br>合計估算 "+unit(total)+(overlapRisk?"<br>空間或突出物重疊，合計可能有重複計算。":"")+"</div>":"";
}
function libraryRecords(){const data=readLocal(localKey,[]);return Array.isArray(data)?data:[];}
function snapshotLayout(){
  const {layouts,activeLayout,...data}=project;
  return structuredClone(data);
}
function layoutRecords(){
  const active=project.activeLayout||"main";
  const records=(project.layouts||[]).filter(r=>r.id!==active);
  const name=project.layouts?.find(r=>r.id===active)?.name||"方案 A";
  return [...records,{id:active,name,data:snapshotLayout()}];
}
function layoutSummary(data){
  const previous=project;
  project=data;
  try{
    const model=groups();
    const doors=model.doors.map(d=>d.name+" "+(d.variant==="slide"?cm(d.w/2)+" cm":model.openings[d.id].max+"°")).join("、");
    const p=endpoints.length===2?routeOptions(model.rooms,model.obstacles,[...model.lines,...model.doors.flatMap(d=>doorLines(d,model.openings[d.id].max))],...endpoints).paths:undefined;
    return [doors,p&&(p.length?"最窄約 "+Math.max(...p.map(o=>o.width))+" cm":"未找到路線")].filter(Boolean).join(" · ")||"尚無門或通行起終點";
  }finally{project=previous;}
}
function updateLibrary(){
  const records=layoutRecords();
  el("layouts").innerHTML='<h3>配置方案</h3><p>沿用圖面上的起終點比較各方案的開門動線。</p>'+records.map(r=>'<div class="note"><button data-layout="'+escape(r.id)+'" '+(r.id===(project.activeLayout||"main")?"disabled":"")+'>'+escape(r.name)+'</button> '+escape(layoutSummary(r.data))+'</div>').join("");
  el("library-list").innerHTML='<h3>本機專案</h3>'+(libraryRecords().map(r=>'<div class="note"><button data-library="'+escape(r.id)+'">'+escape(r.name)+'</button></div>').join("")||"尚未收藏專案。");
}
function updateUpgrade(model){
  const item=current(),mode=spaceHeld?"pan":choosing?"route":toolState.mode;
  if(spaceHeld)svg.dataset.mode="pan";
  const guides={wall:toolState.point?"點選牆段終點":"拖曳畫牆，或點選牆段起點",measure:toolState.point?"點選量測終點":"點選量測起點",route:endpoints.length?"點選動線終點":"點選動線起點",label:"點選圖面放置文字",pan:"拖曳平移圖面",multi:"拖曳框選，或用 Shift 加減選取",calibrate:calibration?.a?"在底圖上點選第二點":"在底圖上點選第一點",background:"拖曳移動底圖"};
  const guide=el("canvas-guide");guide.hidden=!guides[mode];guide.textContent=guides[mode]?guides[mode]+" · Esc 結束":"";
  el("empty").hidden=!!(project.items.length||project.background||mode!=="select");
  el("object-actions").hidden=!item||!["furniture","block"].includes(item.type);
  el("batch").hidden=toolState.multi.size<2;
  el("area").innerHTML=areaReport(model);
  for(const id of ["calibrate","background-remove","background-opacity","background-lock"]) el(id).disabled=!project.background;
  el("background-move").disabled=!project.background||project.background.locked;
  el("background-opacity").value=(project.background?.opacity??.45)*100;
  el("background-lock").checked=project.background?.locked??false;
}
function shoppingExpanded(){
  const items=project.items.filter(o=>o.type==="furniture");
  const price=amount=>new Intl.NumberFormat("zh-TW",{maximumFractionDigits:2}).format(amount);
  if(!items.length){el("shopping").textContent="從工具列加入家具。";return;}
  el("shopping").innerHTML='<div class="table"><table><thead><tr><th>品名</th><th>尺寸 cm</th><th>數量</th><th>單價 NT$</th><th>小計 NT$</th><th>估測</th><th>備註</th><th>商品</th></tr></thead><tbody>'+items.map(o=>{
    const url=safeURL(o.url),href=url?'<a href="'+escape(url)+'" target="_blank" rel="noopener noreferrer">查看</a>':"—";
    return '<tr><td><button data-locate="'+escape(o.id)+'">'+escape(o.name)+'</button></td><td>'+o.w+" × "+o.h+"</td><td>"+o.qty+"</td><td>"+price(o.price??0)+"</td><td>"+price((o.price??0)*o.qty)+"</td><td>"+(o.estimated?"是":"—")+"</td><td>"+escape(o.notes||"—")+"</td><td>"+href+"</td></tr>";
  }).join("")+'</tbody></table></div><p><strong>預算合計 NT$ '+price(items.reduce((sum,o)=>sum+(o.price??0)*o.qty,0))+'</strong></p>';
}
function exportPicture(png){
  const old=svg.getAttribute("viewBox"),zoom=toolState.zoom,center=toolState.center;
  toolState.zoom=1;toolState.center=null;draw(groups());
  const copy=svg.cloneNode(true),view=svg.viewBox.baseVal;
  const {x,y,width:w,height:h}=view;
  toolState.zoom=zoom;toolState.center=center;svg.setAttribute("viewBox",old);
  copy.setAttribute("xmlns","http://www.w3.org/2000/svg");
  copy.setAttribute("width",Math.round(2400*w/Math.max(w,h)));
  copy.setAttribute("height",Math.round(2400*h/Math.max(w,h)));
  copy.querySelectorAll("[data-rotate],#tool-preview,#marquee").forEach(node=>node.remove());
  const length=w>500?100:w>150?50:10,bar={x:x+w*.07,y:y+h*.94};
  copy.insertAdjacentHTML("beforeend",dimension(bar,{x:bar.x+length,y:bar.y},length+" cm")+
    '<text x="'+(x+w*.94)+'" y="'+bar.y+'" text-anchor="end" font-size="'+Math.max(9,w*.018)+'" fill="#284850" stroke="white" stroke-width="3" paint-order="stroke">綠線：開門動線　紫線：關門動線　斜紋：碰撞</text>');
  const data=new XMLSerializer().serializeToString(copy);
  if(!png){download(data,"svg","image/svg+xml;charset=utf-8");return;}
  const url=URL.createObjectURL(new Blob([data],{type:"image/svg+xml;charset=utf-8"})),image=new Image();
  image.onload=()=>{
    const canvas=document.createElement("canvas");canvas.width=image.naturalWidth;canvas.height=image.naturalHeight;
    const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(image,0,0);
    canvas.toBlob(blob=>blob?download(blob,"png","image/png"):showError("PNG 轉換失敗，請改用 SVG。"));
    URL.revokeObjectURL(url);
  };
  image.onerror=()=>{URL.revokeObjectURL(url);showError("PNG 轉換失敗，請改用 SVG。");};
  image.src=url;
}
function setupUpgrade(){
  Object.assign(fields,{price:"單價 NT$",notes:"採買備註",clearance:"正面預留深度 cm",facing:"顯示正面方向",sill:"窗台高度 cm"});
  Object.assign(numberLimits,{price:[0,100000000],clearance:[0,500],sill:[0,500]});
  project.centerRotation=true;
  for(const o of project.items) if(o.type==="furniture"&&o.facing===undefined)o.facing=/沙發|床|電視|冰箱|衣櫃/.test(o.name);
  const view=readLocal(viewKey,{});
  for(const field of ["grid","snap","distances"]) if(typeof view[field]==="boolean")toolState[field]=view[field];
  if(Array.isArray(view.measure)&&view.measure.length===2&&view.measure.every(p=>Number.isFinite(p?.x)&&Number.isFinite(p?.y)))toolState.measure=view.measure;
  const list=readLocal(localKey+"-presets",[]);
  customPresets=Array.isArray(list)?list.filter(o=>o?.type==="furniture"&&typeof o.name==="string"&&Number.isFinite(o.w)&&Number.isFinite(o.h)):[];
  function showPresets(){
    el("preset").querySelector('[data-personal]')?.remove();
    if(!customPresets.length)return;
    const section=document.createElement("optgroup");section.label="個人範本";section.dataset.personal="";
    customPresets.forEach((o,i)=>section.append(new Option(o.name,"custom-"+i)));
    el("preset").append(section);
  }
  showPresets();
  const addPreset=el("add-preset").onclick;
  el("add-preset").onclick=()=>{
    if(!el("preset").value.startsWith("custom-")){addPreset();return;}
    const item=customPresets[Number(el("preset").value.slice(7))];
    if(item)addFloorItem({...item,...findPlacement(item)});
  };
  el("more").onclick=()=>{
    const open=el("more").getAttribute("aria-expanded")!=="true";
    el("more").setAttribute("aria-expanded",open);el("project-actions").classList.toggle("expanded",open);
  };
  el("empty").onclick=event=>{
    const action=event.target.dataset.empty;
    if(action==="example")replace(structuredClone(seed));
    else if(action)el(action).click();
  };
  el("object-actions").onclick=event=>{
    const action=event.target.dataset.objectAction,item=current();
    if(!action||!item)return;
    if(action==="copy"){pasteObjects([item]);return;}
    if(action==="preset"){
      const {id,x,y,...preset}=item;
      const next=[...customPresets,preset].slice(-30);
      if(storeLocal(localKey+"-presets",next)){customPresets=next;showPresets();notify("已保存個人範本");}
      return;
    }
    if(action==="return")Object.assign(item,findPlacement(item));
    else item.angle=((item.angle+(action==="cw"?90:-90)+540)%360)-180;
    edit();
  };
  el("batch").onclick=event=>{
    const action=event.target.dataset.batch;
    if(action==="delete"){removeObjects();return;}
    const items=selection().filter(o=>["furniture","block","label"].includes(o.type));
    if(!action||items.length<2)return;
    const extent=o=>{
      const xs=o.type==="label"?[o.x]:corners(o).map(p=>p.x);
      return [Math.min(...xs),Math.max(...xs)];
    };
    const ordered=items.map(o=>({o,edge:extent(o)})).sort((a,b)=>a.edge[0]-b.edge[0]);
    const left=ordered[0].edge[0],right=Math.max(...ordered.map(x=>x.edge[1]));
    const free=(right-left-ordered.reduce((sum,x)=>sum+x.edge[1]-x.edge[0],0))/(ordered.length-1);
    let cursor=left;
    for(const {o,edge} of ordered){
      const width=edge[1]-edge[0];
      const next=action==="left"?left:action==="center"?(left+right-width)/2:cursor;
      o.x=cm(limit(o.x+next-edge[0],-5000,5000));
      cursor+=width+free;
    }
    edit();
  };
  el("shopping").onclick=event=>{
    const id=event.target.dataset.locate;
    if(!id)return;
    selected=id;toolState.multi.clear();setMode("select");
    const item=current();
    if(toolState.zoom!==1){toolState.center={x:item.x+item.w/2,y:item.y+item.h/2};render();}
    el("plan").scrollIntoView({block:"center"});
  };
  el("fixture-add").onclick=()=>{
    const kind=el("fixture").value;
    if(["double","slide"].includes(kind)){
      const item={type:"door",variant:kind,name:fixtureNames[kind],x:0,y:0,w:120,angle:90,swing:1,max:90};
      addFloorItem({...item,...doorPlacement(item)});return;
    }
    const room=groups().rooms[0],window=["window","fullWindow"].includes(kind);
    addFloorItem({type:"label",fixture:kind,name:fixtureNames[kind],x:(room?.x??0)+(window?10:20),y:(room?.y??0)+(window?0:20),w:window?Math.min(90,room?.w??90):12,angle:0,sill:kind==="window"?90:0});
  };
  el("background-file").onchange=async event=>{
    const file=event.target.files[0];event.target.value="";
    if(!file)return;
    if(!["image/png","image/jpeg","image/webp"].includes(file.type)||file.size>16000000){showError("請選擇 16 MB 以下的 PNG、JPG 或 WebP 圖片。");return;}
    try{
      const bitmap=await createImageBitmap(file);
      const canvas=document.createElement("canvas"),ratio=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));
      canvas.width=Math.max(1,Math.round(bitmap.width*ratio));canvas.height=Math.max(1,Math.round(bitmap.height*ratio));
      const ctx=canvas.getContext("2d");ctx.fillStyle="#fff";ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();
      const box=bounds(groups().rooms);
      const width=box.w;
      const background=cleanImage({src:canvas.toDataURL("image/jpeg",.86),x:box.x,y:box.y,w:width,h:width*canvas.height/canvas.width,opacity:.45,locked:false});
      if(!background)throw Error();
      project.background=background;toolState.zoom=1;toolState.center=null;edit();
    }catch{showError("無法讀取底圖，請確認圖片完整並使用一般比例的圖片。");}
  };
  el("background-opacity").oninput=event=>{
    if(project.background){project.background.opacity=Number(event.target.value)/100;draw(groups());}
  };
  el("background-opacity").onchange=()=>{if(project.background)edit();};
  el("background-lock").onchange=event=>{if(project.background){project.background.locked=event.target.checked;if(event.target.checked&&toolState.mode==="background")toolState.mode="select";edit();}};
  el("background-remove").onclick=()=>{project.background=null;calibration=null;toolState.mode="select";edit();};
  el("background-move").onclick=()=>{if(project.background&&!project.background.locked)setMode("background");};
  el("calibrate").onclick=()=>{if(project.background){calibration=null;setMode("calibrate");}};
  el("library-open").onclick=()=>{updateLibrary();el("library").showModal();};
  el("library-close").onclick=()=>el("library").close();
  el("library-save").onclick=()=>{
    const records=libraryRecords(),existing=records.find(r=>r.name===project.name);
    const item={id:existing?.id??floorId(),name:project.name,data:structuredClone(project)};
    if(storeLocal(localKey,[item,...records.filter(r=>r.id!==item.id)].slice(0,12)))updateLibrary();
  };
  el("layout-add").onclick=()=>{
    const records=layoutRecords();
    if(records.length>=8){showError("每份專案最多 8 個配置方案。");return;}
    const name=prompt("新方案名稱","方案 "+String.fromCharCode(65+records.length));
    if(!name?.trim())return;
    const id=floorId(),data=snapshotLayout();
    project.layouts=[...records,{id,name:name.trim().slice(0,80),data}];project.activeLayout=id;edit();updateLibrary();
  };
  el("layouts").onclick=event=>{
    const records=layoutRecords(),target=records.find(r=>r.id===event.target.dataset.layout);
    if(!target)return;
    project={...structuredClone(target.data),name:project.name,layouts:records,activeLayout:target.id};
    toolState.multi.clear();selected=current()?.id??null;edit();updateLibrary();
  };
  el("library-list").onclick=event=>{
    const target=libraryRecords().find(r=>r.id===event.target.dataset.library);
    if(target){replace(validate(target.data));el("library").close();}
  };
  el("export-svg").onclick=()=>exportPicture(false);
  el("export-png").onclick=()=>exportPicture(true);
  document.addEventListener("keydown",event=>{
    if(event.target.matches("input,textarea,select,[contenteditable]")||el("library").open)return;
    const key=event.key.toLowerCase(),modifier=event.ctrlKey||event.metaKey;
    if(key==="escape"){
      event.preventDefault();calibration=null;if(choosing)endpoints=[];selected=null;toolState.multi.clear();setMode("select");return;
    }
    if(key===" "&&!event.target.closest("button,a,summary")){
      event.preventDefault();if(!spaceHeld){spaceHeld=true;updateUpgrade(groups());}return;
    }
    if(modifier&&["c","v","d"].includes(key)){
      if(key==="c"){if(!selection().length||window.getSelection()?.toString())return;copied=structuredClone(selection());}
      if(key==="v"&&!copied.length)return;
      event.preventDefault();if(key!=="c")pasteObjects(key==="v"?copied:selection());return;
    }
    if(["delete","backspace"].includes(key)&&selection().length){event.preventDefault();removeObjects();return;}
    const delta={arrowleft:[-1,0],arrowright:[1,0],arrowup:[0,-1],arrowdown:[0,1]}[key];
    if(delta&&selection().length){
      event.preventDefault();
      for(const o of selection()){o.x=cm(limit(o.x+delta[0]*(event.shiftKey?10:1),-5000,5000));o.y=cm(limit(o.y+delta[1]*(event.shiftKey?10:1),-5000,5000));}
      edit();
    }
  });
  const resetSpace=()=>{if(spaceHeld){spaceHeld=false;svg.dataset.mode=choosing?"route":toolState.mode;updateUpgrade(groups());}};
  document.addEventListener("keyup",event=>{if(event.key===" ")resetSpace();});
  window.addEventListener("blur",resetSpace);
}
function clearanceCorners(o){
  const points=corners(o),a=points[3],b=points[2];
  const shift={x:-Math.sin(radians(o.angle))*o.clearance,y:Math.cos(radians(o.angle))*o.clearance};
  return [a,b,{x:a.x+shift.x,y:a.y+shift.y},{x:b.x+shift.x,y:b.y+shift.y}];
}
function clearanceReport(model){
  return model.obstacles.filter(o=>o.clearance).map(o=>{
    const [a,b,c,d]=clearanceCorners(o);
    const center={x:(a.x+d.x)/2,y:(a.y+d.y)/2};
    const zone={x:center.x-o.w/2,y:center.y-o.clearance/2,w:o.w,h:o.clearance,angle:o.angle};
    const blocked=model.obstacles.filter(other=>other!==o&&overlap(zone,other));
    if(!blocked.length&&[a,b,c,d].every(p=>model.rooms.some(r=>inside(p,r))))return "";
    return '<div class="note warning">'+escape(o.name)+'的正面預留區'+(blocked.length?'與 '+blocked.map(other=>escape(other.name)).join("、")+' 重疊':'延伸出空間')+'</div>';
  }).join("");
}
