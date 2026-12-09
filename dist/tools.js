"use strict";

const presets = {
  "客廳":[["三人沙發",180,78],["單椅",65,65],["茶几",85,52],["電視櫃",150,40]],
  "餐廳":[["雙人桌",60,60],["四人桌",120,75],["餐椅",45,45]],
  "臥室":[["雙人床",152,188],["衣櫃",120,60],["床頭櫃",45,45]],
  "店面":[["四口爐",80,80],["工作台冰箱",150,75],["雙槽水槽",120,60],["出餐台",120,60],["展示櫃",90,60],["收銀台",120,60]]
};
const toolState = {mode:"select",grid:true,snap:false,distances:false,zoom:1,center:null,point:null,measure:null,multi:new Set()};
const history = {past:[],future:[],present:"",selection:null};
const floorId = ()=>globalThis.crypto?.randomUUID?.() || Date.now()+"-"+Math.random();
function roomParts(room) {
  if (!room.nw || !room.nh || room.nw>=room.w || room.nh>=room.h) return [room];
  return [
    {...room,h:room.h-room.nh},
    {...room,y:room.y+room.h-room.nh,w:room.w-room.nw,h:room.nh}
  ];
}
function roomOutline(room) {
  const {x,y,w,h,nw,nh}=room;
  if(roomParts(room).length===1) return corners(room);
  return [{x,y},{x:x+w,y},{x:x+w,y:y+h-nh},{x:x+w-nw,y:y+h-nh},{x:x+w-nw,y:y+h},{x,y:y+h}];
}
function clippedWall(wall, doors) {
  const horizontal=wall.angle===0, a=horizontal?"x":"y", b=horizontal?"y":"x";
  const result=[], end=wall[a]+wall.w;
  const point = n=>({[a]:n,[b]:wall[b]});
  let cursor=wall[a];
  const cuts=doors.flatMap(d=>{
    const t=tip(d);
    return Math.abs(d[b]-wall[b])<.01&&Math.abs(t[b]-wall[b])<.01
      ? [[Math.min(d[a],t[a]),Math.max(d[a],t[a])]]:[];
  }).sort((left,right)=>left[0]-right[0]);
  for(const [lo,hi] of cuts){
    if(hi<=cursor||lo>=end) continue;
    if(lo>cursor) result.push([point(cursor),point(lo)]);
    cursor=Math.min(end,Math.max(cursor,hi));
  }
  if(cursor<end) result.push([point(cursor),point(end)]);
  return result;
}
function enclosedFloor(manual) {
  if(manual.length<4) return [];
  const endpoints=manual.flatMap(w=>[w,tip(w)]);
  const round=n=>cm(n);
  const axis=k=>[...new Set(endpoints.map(p=>round(p[k])))].sort((a,b)=>a-b);
  const x=axis("x"), y=axis("y");
  x.unshift(x[0]-1);x.push(x.at(-1)+1);
  y.unshift(y[0]-1);y.push(y.at(-1)+1);
  const cols=x.length-1,rows=y.length-1;
  const visited=new Uint8Array(cols*rows), queue=[0];
  const lines=manual.map(w=>[w,tip(w)]);
  visited[0]=1;
  for(let k=0;k<queue.length;k++){
    const index=queue[k],i=index%cols,j=Math.floor(index/cols);
    for(const [di,dj] of [[-1,0],[1,0],[0,-1],[0,1]]){
      const u=i+di,v=j+dj,next=v*cols+u;
      if(u<0||u>=cols||v<0||v>=rows||visited[next]) continue;
      const midpoint=di ? {x:x[Math.max(i,u)],y:(y[j]+y[j+1])/2} : {x:(x[i]+x[i+1])/2,y:y[Math.max(j,v)]};
      const blocked=lines.some(([a,b])=>di ? Math.abs(a.x-b.x)<.01&&gap(midpoint,a,b)<.01 : Math.abs(a.y-b.y)<.01&&gap(midpoint,a,b)<.01);
      if(!blocked){visited[next]=1;queue.push(next);}
    }
  }
  const floor=[];
  for(let j=1;j<rows-1;j++) for(let i=1;i<cols-1;i++) if(!visited[j*cols+i]){
    const previous=floor.at(-1);
    if(previous?.y===y[j]&&previous.x+previous.w===x[i]) previous.w=x[i+1]-previous.x;
    else floor.push({x:x[i],y:y[j],w:x[i+1]-x[i],h:y[j+1]-y[j]});
  }
  return floor;
}
function segmentNearest(p,a,b) {
  const dx=b.x-a.x,dy=b.y-a.y;
  const t=limit(((p.x-a.x)*dx+(p.y-a.y)*dy)/(dx*dx+dy*dy||1),0,1);
  return {x:a.x+t*dx,y:a.y+t*dy};
}
function objectGap(a,b) {
  if(overlap(a,b)) return null;
  const ac=corners(a),bc=corners(b), candidates=[];
  for(let i=0;i<4;i++) for(let j=0;j<4;j++){
    candidates.push([ac[i],segmentNearest(ac[i],bc[j],bc[(j+1)%4])]);
    candidates.push([segmentNearest(bc[i],ac[j],ac[(j+1)%4]),bc[i]]);
  }
  return candidates.map(([p,q])=>({p,q,d:Math.hypot(p.x-q.x,p.y-q.y),a,b})).reduce((best,p)=>p.d<best.d?p:best);
}
function snapPoint(p, exclude, item) {
  if(!toolState.snap) return {x:cm(p.x),y:cm(p.y)};
  const model=groups(), features=[...model.rooms.flatMap(r=>corners(r)),...model.obstacles.filter(o=>o.id!==exclude).flatMap(corners),...model.lines.flat()];
  const offsets=item?corners({...item,x:0,y:0}):[{x:0,y:0}];
  const axis=name=>{
    let best=Math.round(p[name]/5)*5, distance=5;
    for(const corner of features) for(const offset of offsets){
      const value=corner[name]-offset[name], delta=Math.abs(p[name]-value);
      if(delta<distance){best=value;distance=delta;}
    }
    return cm(best);
  };
  return {x:axis("x"),y:axis("y")};
}
function fitView(minX,minY,maxX,maxY) {
  const padding=Math.max(70,Math.max(maxX-minX,maxY-minY)*.14);
  const w=(maxX-minX+padding)/toolState.zoom,h=(maxY-minY+padding)/toolState.zoom;
  const center=toolState.center||{x:(minX+maxX)/2,y:(minY+maxY)/2};
  svg.setAttribute("viewBox",[center.x-w/2,center.y-h/2,w,h].join(" "));
}
function dimension(a,b,label,color="#24686c") {
  const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2},width=String(label).length*5.7+8;
  return line(a,b,`stroke="${color}" stroke-dasharray="3 2" stroke-width="1.3"`)+
    `<rect x="${mid.x-width/2}" y="${mid.y-15}" width="${width}" height="13" rx="5" fill="white" opacity=".85" pointer-events="none"/>`+
    dot(a,`r="2.4" fill="${color}"`)+dot(b,`r="2.4" fill="${color}"`)+
    `<text x="${mid.x}" y="${mid.y-5}" text-anchor="middle" fill="${color}" stroke="white" stroke-width="3" paint-order="stroke" font-size="10">${escape(label)}</text>`;
}
function drawTools(model) {
  const {manual,layouts,obstacles}=model;
  let markup=manual.map(w=>{
    const end=tip(w);
    return `<g data-id="${escape(w.id)}">${clippedWall(w,model.doors).map(([a,b])=>line(a,b,`stroke="${w.id===selected?"#11867a":"#203e49"}" stroke-width="4"`)+line(a,b,'stroke="transparent" stroke-width="10"')).join("")}${dimension(w,end,w.w+" cm")}</g>`;
  }).join("");
  const layout=layouts.find(r=>r.id===selected);
  if(layout){
    const outline=roomOutline(layout);
    markup+=outline.map((a,i)=>{
      const b=outline[(i+1)%outline.length];
      const length=Math.hypot(b.x-a.x,b.y-a.y);
      const mid={x:(a.x+b.x)/2,y:(a.y+b.y)/2};
      const x=mid.x-(b.y-a.y)/length*12,y=mid.y+(b.x-a.x)/length*12;
      return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="middle" fill="#24686c" stroke="white" stroke-width="3" paint-order="stroke" font-size="10">${cm(length)} cm</text>`;
    }).join("");
  }
  markup+=project.items.filter(o=>o.type==="label").map(o=>`<g data-id="${escape(o.id)}" data-move=""><text x="${o.x}" y="${o.y}" style="pointer-events:auto" font-size="${o.fixture?11:o.w}" fill="#173c48" paint-order="stroke" stroke="#f5fbf9" stroke-width="2">${escape(o.name)}</text></g>`).join("");
  if(toolState.measure) {
    const [a,b]=toolState.measure;
    markup+=dimension(a,b,cm(Math.hypot(a.x-b.x,a.y-b.y))+" cm","#8b3d82");
  }
  if(toolState.distances) markup+=nearbyGaps(obstacles).map(({p,q,d})=>dimension(p,q,cm(d)+" cm","#b34932")).join("");
  if(toolState.point) markup+=dot(toolState.point,'r="4" fill="#b34932" stroke="white"');
  return markup;
}
function nearbyGaps(obstacles) {
  const focused=obstacles.filter(o=>toolState.multi.has(o.id));
  const threshold=project.threshold??90;
  const gaps=[];
  for(let i=0;i<obstacles.length;i++) for(let j=i+1;j<obstacles.length;j++) {
    const a=obstacles[i],b=obstacles[j];
    if(focused.length&&!focused.includes(a)&&!focused.includes(b)) continue;
    const nearest=objectGap(a,b);
    if(nearest&&nearest.d<threshold) gaps.push(nearest);
  }
  return gaps.sort((a,b)=>a.d-b.d).slice(0,8);
}
function registerChange() {
  const next=JSON.stringify(project);
  if(history.present&&history.present!==next) {
    history.past.push({data:history.present,selection:history.selection});
    if(history.past.length>60) history.past.shift();
    history.future=[];
  }
  history.present=next;
  history.selection=selected;
}
function restoreHistory(backward) {
  const from=backward?history.past:history.future, to=backward?history.future:history.past;
  if(!from.length) return;
  to.push({data:history.present,selection:history.selection});
  const frame=from.pop();
  history.present=frame.data;
  selected=history.selection=frame.selection;
  project=validate(JSON.parse(history.present));
  toolState.multi.clear();
  if(!current()) selected=null;
  saveLocal();
  render(true);
}
function setMode(mode) {
  choosing=false;
  toolState.mode=mode;
  toolState.point=null;
  render();
}
function updateTools(model) {
  for(const button of document.querySelectorAll("[data-mode]")) if(button.tagName==="BUTTON") button.setAttribute("aria-pressed",toolState.mode===button.dataset.mode&&!choosing);
  for(const id of ["grid","snap","distances"]) el(id).setAttribute("aria-pressed",toolState[id]);
  el("undo").disabled=!history.past.length;
  el("redo").disabled=!history.future.length;
  el("zoom-level").textContent=Math.round(toolState.zoom*100)+"%";
  svg.dataset.mode=choosing?"route":toolState.mode;
  for(const object of svg.querySelectorAll("[data-id]")) if(toolState.multi.has(object.dataset.id)) object.setAttribute("data-selected","");
  for(const id of ["address","author"]) el(id).value=project[id]||"";
  el("print-meta").textContent=[project.address,project.author&&"繪製人 "+project.author].filter(Boolean).join("\n");
  const messages={wall:toolState.point?"點選牆段終點，方向會沿水平或垂直對齊。":"拖曳畫牆，或先點選端點。",measure:toolState.point?"點選量測終點。":"點選兩點量測距離。",label:"點選圖面放置文字，再修改名稱。",multi:"點選物件切換多選，可拖曳整組。"};
  const measurement=toolState.measure ? cm(Math.hypot(toolState.measure[0].x-toolState.measure[1].x,toolState.measure[0].y-toolState.measure[1].y)) : null;
  el("measurements").innerHTML=(messages[toolState.mode]?`<p class="screen-only">${messages[toolState.mode]}</p>`:"")+
    (measurement!==null?`<div class="note">兩點距離 <strong>${measurement} cm</strong> <button id="clear-measure" class="screen-only">清除</button></div>`:"")+
    (toolState.distances?`<label class="screen-only">距離與走道提醒門檻 cm<input type="number" id="threshold" min="1" max="500" value="${project.threshold??90}"></label>
    <p>家具和突出物之間的最短距離，走道請用起終點檢查。</p>
    ${nearbyGaps(model.obstacles).map(({a,b,d})=>`<div class="note warning">${escape(a.name)}與${escape(b.name)}相距 ${cm(d)} cm</div>`).join("")}`:"");
}
function addFloorItem(item) {
  if(project.items.length>=100){notify("每份專案最多 100 個物件。");return;}
  selected=floorId();
  project.items.push({...item,id:selected});
  edit();
}
function addWall(a,b) {
  const horizontal=Math.abs(b.x-a.x)>=Math.abs(b.y-a.y);
  const size=cm(horizontal?Math.abs(b.x-a.x):Math.abs(b.y-a.y));
  if(size<1||size>2500){notify("牆長須在 1 至 2500 公分之間。");render();return;}
  addFloorItem({type:"wall",name:"牆段",x:horizontal?Math.min(a.x,b.x):a.x,y:horizontal?a.y:Math.min(a.y,b.y),w:size,angle:horizontal?0:90});
}
function toolClick(event) {
  const {mode}=toolState;
  if(mode==="multi"||event.shiftKey) {
    const target=event.target.closest("[data-id]");
    if(target) {
      const id=target.dataset.id;
      if(toolState.multi.has(id)) toolState.multi.delete(id);else toolState.multi.add(id);
      selected=id;
      render();
    }
    return true;
  }
  if(mode==="label") {
    const p=snapPoint(coords(event));
    toolState.mode="select";
    addFloorItem({type:"label",name:"區域標註",...p,w:14});
    return true;
  }
  if(mode!=="wall"&&mode!=="measure") return mode==="pan";
  const p=snapPoint(coords(event));
  if(!toolState.point){toolState.point=p;render();return true;}
  const a=toolState.point;
  toolState.point=null;
  if(mode==="wall") addWall(a,p);
  else {toolState.measure=[a,p];saveView();render();}
  return true;
}
function setupTools() {
  history.present=JSON.stringify(project);history.selection=selected;
  const choice=el("preset"), catalog=Object.values(presets).flat();
  let index=0;
  choice.innerHTML=Object.entries(presets).map(([group,entries])=>`<optgroup label="${group}">${entries.map(([name])=>`<option value="${index++}">${name}</option>`).join("")}</optgroup>`).join("");
  el("add-preset").onclick=()=>{
    const [name,w,h]=catalog[Number(choice.value)];
    const room=project.items.find(o=>o.id===selected&&o.type==="room")||project.items.find(o=>o.type==="room");
    const item={type:"furniture",name,w,h,angle:0,qty:1,url:""};
    addFloorItem({...item,...findPlacement(item)});
  };
  el("add-label").onclick=()=>setMode("label");
  el("undo").onclick=()=>restoreHistory(true);
  el("redo").onclick=()=>restoreHistory(false);
  for(const id of ["address","author"]) el(id).onchange=event=>{project[id]=event.target.value.trim();edit();};
  for(const button of document.querySelectorAll("button[data-mode]")) button.onclick=()=>setMode(button.dataset.mode);
  for(const id of ["grid","snap","distances"]) el(id).onclick=()=>{toolState[id]=!toolState[id];saveView();render();};
  for(const [id,factor] of [["zoom-in",1.25],["zoom-out",.8]]) el(id).onclick=()=>{toolState.zoom=limit(toolState.zoom*factor,.25,8);render();};
  el("fit").onclick=()=>{toolState.zoom=1;toolState.center=null;render();};
  for(const l of [false,true]) el(l?"l-room":"rectangle").onclick=()=>{
    const inputs=["template-w","template-h",...(l?["notch-w","notch-h"]:[])].map(el);
    if(!inputs.every(input=>input.value&&input.reportValidity())) return;
    const [w,h,nw=0,nh=0]=inputs.map(input=>Number(input.value));
    if(nw>=w||nh>=h){notify("缺角的寬與深都必須小於空間總尺寸。");return;}
    const rooms=groups().rooms, box=bounds(rooms);
    addFloorItem({type:"room",name:l?"L 形空間":"矩形空間",x:rooms.length?limit(box.x+box.w+20,-5000,5000):0,y:0,w,h,nw,nh});
    toolState.center=null;toolState.zoom=1;render();
  };
  el("measurements").onclick=event=>{if(event.target.id==="clear-measure"){toolState.measure=null;saveView();render();}};
  el("measurements").onchange=event=>{
    if(event.target.id==="threshold"&&event.target.value&&event.target.reportValidity()){project.threshold=Number(event.target.value);edit();}
  };
  document.addEventListener("keydown",event=>{
    if(event.defaultPrevented) return;
    if(event.target.matches("input,textarea,select")||!(event.ctrlKey||event.metaKey)) return;
    if(["z","y"].includes(event.key.toLowerCase())){event.preventDefault();restoreHistory(event.key.toLowerCase()==="z"&&!event.shiftKey);}
  });
}
