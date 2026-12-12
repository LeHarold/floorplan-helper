"use strict";

const el = id => document.getElementById(id);
const kinds = {room:"空間",furniture:"家具",block:"突出物",door:"單扇門",wall:"牆段",label:"文字標註"};
const defaults = {
  room:{w:300,h:300},furniture:{w:120,h:65,angle:0,qty:1,url:""},block:{w:25,h:15,angle:0},
  door:{w:85,angle:90,swing:1,max:90}
};
const seed = {centerRotation:true,version:1,name:"客廳配置",items:[
  {id:"living",type:"room",name:"客廳",x:0,y:0,w:185,h:320},
  {id:"hall",type:"room",name:"玄關",x:185,y:0,w:155,h:320},
  {id:"sofa",type:"furniture",name:"三人沙發",x:2,y:12,w:180,h:78,angle:0,qty:1,url:""},
  {id:"table",type:"furniture",name:"茶几",x:57,y:142,w:85,h:52,angle:0,qty:1,url:""},
  {id:"pillar",type:"block",name:"柱子",x:0,y:292,w:28,h:28,angle:0},
  {id:"door",type:"door",name:"客廳門",x:185,y:180,w:84,angle:90,swing:1,max:90}
]};
const key = "scale-floorplan-v1";
const fields = {name:"名稱",x:"左側位置 X",y:"上側位置 Y",w:"寬度",h:"深度",angle:"旋轉角度",max:"現場最大開角",swing:"開門方向",qty:"採買數量",url:"商品網址",estimated:"尺寸為估測",nw:"缺角寬度",nh:"缺角深度"};
const types = {room:["name","x","y","w","h","nw","nh","estimated"],furniture:["name","x","y","w","h","angle","qty","url","estimated"],
  block:["name","x","y","w","h","angle","estimated"],door:["name","x","y","w","angle","swing","max","estimated"],wall:["name","x","y","w","angle","estimated"],label:["name","x","y","w"]};
const numberLimits = {x:[-5000,5000],y:[-5000,5000],w:[1,2500],h:[1,2500],angle:[-360,360],max:[0,180],qty:[1,999],nw:[0,2499],nh:[0,2499]};
const escape = value => String(value ?? "").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"})[c]);
const cm = number => Number(number.toFixed(1));
function safeURL(value) {
  try {const url = new URL(value);return ["http:","https:"].includes(url.protocol) ? url.href : "";}
  catch { return ""; }
}
function validate(data) {
  if(!data || data.version!==1 || typeof data.name!=="string" || !Array.isArray(data.items) || data.items.length>100) throw Error();
  const seen=new Set();
  return {...projectExtras(data),version:1,name:data.name.slice(0,80),address:String(data.address??"").slice(0,180),author:String(data.author??"").slice(0,80),threshold:Number.isFinite(data.threshold)?limit(data.threshold,1,500):90,items:data.items.map(item=>{
    if(!item || !Object.hasOwn(types,item.type) || typeof item.id!=="string" || seen.has(item.id)) throw Error();
    seen.add(item.id);
    const result={id:item.id,type:item.type};
    for(const field of types[item.type]) {
      const value=item[field]??(["nw","nh"].includes(field)?0:undefined);
      if(numberLimits[field]) {
        if(!Number.isFinite(value) || value<numberLimits[field][0] || value>numberLimits[field][1]) throw Error();
        result[field]=value;
      } else if(field==="swing") {
        if(![1,-1].includes(value)) throw Error();
        result[field]=value;
      } else if(["estimated","facing"].includes(field)) result[field]=value===true;
      else result[field]=String(value??"").slice(0,field==="url"?2048:80);
    }
    if(result.type==="wall"&&![0,90].includes(result.angle)) throw Error();
    return itemExtras(result,item,data);
  })};
}
let project;
try {project=validate(JSON.parse(localStorage.getItem(key)));}
catch {project=structuredClone(seed);}
let selected=project.items.find(item=>item.type==="furniture")?.id;
let checkedDoor=project.items.find(item=>item.type==="door")?.id;
let choosing=false, endpoints=[], picked=[null,null], results=[], drag;
const svg=el("plan");
const current=()=>project.items.find(item=>item.id===selected);
const notify=(message,error=false)=>{el("status").textContent=error?"有錯誤":message; if(error) showError(message);};
function saveLocal() {
  try {localStorage.setItem(key,JSON.stringify(project));notify("已儲存");}
  catch {notify("瀏覽器儲存空間不足或不可用，請下載專案 JSON 備份。",true);}
}
function groups() {
  const layouts=project.items.filter(i=>i.type==="room");
  const roomCells=layouts.flatMap(roomParts);
  const obstacles=project.items.filter(i=>["furniture","block"].includes(i.type));
  const doors=project.items.filter(i=>i.type==="door");
  const manual=project.items.filter(i=>i.type==="wall");
  const seams=layouts.filter(r=>roomParts(r).length===2).map(r=>({x:r.x,y:r.y+r.h-r.nh,w:r.w-r.nw,angle:0}));
  const floor=layouts.length?[]:enclosedFloor(manual);
  const rooms=[...roomCells,...floor];
  const lines=[...walls(roomCells,[...doors,...seams]),...manual.flatMap(w=>clippedWall(w,doors))];
  return {layouts,rooms,floor,obstacles,doors,manual,lines,openings:Object.fromEntries(doors.map(d=>[d.id,doorOpening(d,obstacles,lines)]))};
}
function recalc(model) {
  results=[];
  const door=model.doors.find(d=>d.id===checkedDoor);
  if(endpoints.length!==2) return;
  results=(door?[0,1]:[0]).map(state=>{
    const leaves=model.doors.flatMap(d=>doorLines(d,d===door && state===0?0:model.openings[d.id].max));
    return routeOptions(model.rooms,model.obstacles,[...model.lines,...leaves],...endpoints);
  });
}
const line=(a,b,attrs="")=>`<line x1="${a.x}" y1="${a.y}" x2="${b.x}" y2="${b.y}" ${attrs}/>`;
const dot=(p,attrs)=>`<circle cx="${p.x}" cy="${p.y}" ${attrs}/>`;
function draw(model, keepView=false) {
  const {layouts,doors,obstacles,lines,openings,manual}=model;
  const boundsOfFurniture=obstacles.filter(o=>o.clearance).flatMap(clearanceCorners);
  const shapes=[...layouts.flatMap(roomOutline),...obstacles.flatMap(corners),...doors.flatMap(d=>[d,tip(d),tip(d,d.max)]),...manual.flatMap(d=>[d,tip(d)]),...project.items.filter(o=>o.type==="label").flatMap(o=>[o,...(["window","fullWindow"].includes(o.fixture)?[tip(o)]:[])]),...boundsOfFurniture];
  shapes.push(...extraBounds());
  const minX=shapes.length?Math.min(...shapes.map(p=>p.x)):0, minY=shapes.length?Math.min(...shapes.map(p=>p.y)):0;
  const maxX=shapes.length?Math.max(...shapes.map(p=>p.x)):340, maxY=shapes.length?Math.max(...shapes.map(p=>p.y)):300;
  if(!keepView) fitView(minX,minY,maxX,maxY);
  svg.innerHTML=`<defs><pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse"><path d="M10 0H0V10" fill="none" stroke="#b3c8ca" stroke-width=".45"/></pattern>
    <pattern id="major" width="50" height="50" patternUnits="userSpaceOnUse"> <rect width="50" height="50" fill="${toolState.zoom>=.8?"url(#grid)":"none"}"/><path d="M50 0H0V50" fill="none" stroke="#7a9ca2" stroke-width="1"/></pattern><pattern id="collision" width="6" height="6" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="6" height="6" fill="#fce4dc"/><path d="M0 0V6" stroke="#c9523b" stroke-width="2"/></pattern></defs>
    <rect x="-12000" y="-12000" width="24000" height="24000" fill="${toolState.grid?"url(#major)":"#edf3f3"}"/>
    ${backgroundSVG()}${model.floor.map(r=>`<rect x="${r.x}" y="${r.y}" width="${r.w}" height="${r.h}" fill="#fafdfb" fill-opacity="${project.background ? .30 : 1}"/>`).join("")}
    ${layouts.map(r=>`<g data-id="${escape(r.id)}"><polygon points="${roomOutline(r).map(p=>p.x+","+p.y).join(" ")}" fill="${r.id===selected?"#d7ebe7":"#fafdfb"}" fill-opacity="${project.background ? .30 : 1}"/><text x="${r.x+r.w/2}" y="${r.y+r.h/2}" text-anchor="middle" fill="#5d7c80" font-size="12">${escape(r.name)}</text>
    <text x="${r.x+r.w/2}" y="${r.y-10}" text-anchor="middle" fill="#425f66" font-size="10">${r.w} cm</text>
    <text x="${r.x-9}" y="${r.y+r.h/2}" style="writing-mode:vertical-rl" text-anchor="middle" fill="#425f66" font-size="10">${r.h} cm</text></g>`).join("")}
    ${lines.map(([a,b])=>line(a,b,'stroke="#203e49" stroke-width="3" stroke-linecap="square"')).join("")}
    ${obstacles.map(o=>{
      const risk=obstacles.some(other=>other!==o&&overlap(o,other)) || !fitsFloor(o,model);
      const doorHit=doors.some(d=>{
        if(!openings[d.id].collided) return false;
        for(let a=openings[d.id].max;a<=d.max;a=Math.min(d.max,a+Math.min(1,180/(Math.PI*d.w*2)))) {
          if(doorLeaves(d).some(leaf=>hits(leaf,a,o,1))) return true;
          if(a===d.max) break;
        }
        return false;
      });
      return `<g data-id="${escape(o.id)}" data-move="" transform="translate(${o.x} ${o.y}) rotate(${o.angle} ${o.w/2} ${o.h/2})">
      ${clearanceSVG(o)}<rect width="${o.w}" height="${o.h}" rx="${o.type==="block"?0:3}" fill="${doorHit?"url(#collision)":o.type==="block"?"#9cb0b4":"#cbe5db"}" stroke="${risk||doorHit?"#bc452d":o.id===selected?"#017267":"#5c9083"}" stroke-width="${o.id===selected?2:1}"/>
      ${facingSVG(o)}${o.h>=24&&o.w>=45?`<text x="${o.w/2}" y="${o.h/2-2}" text-anchor="middle" fill="#183b40" font-size="10">${escape(o.name)}</text><text x="${o.w/2}" y="${o.h/2+12}" text-anchor="middle" fill="#42676b" font-size="9">${o.w} × ${o.h}</text>`:""}</g>`;
    }).join("")}
    ${doors.map(d=>{
      if(d.variant&&d.variant!=="single") return specialDoorSVG(d,openings[d.id]);
      const start=tip(d), end=tip(d,d.max), safe=tip(d,openings[d.id].max);
      const arc=`M ${start.x} ${start.y} A ${d.w} ${d.w} 0 0 ${d.swing===1?1:0} ${end.x} ${end.y}`;
      return `<g data-id="${escape(d.id)}"><path d="${arc}" fill="none" stroke="${openings[d.id].collided?"#bf513a":"#729da0"}" stroke-dasharray="3 3" stroke-width="1.5"/>${line(d,start,'stroke="#769096" stroke-width="1.4" stroke-dasharray="3 3"')}${line(d,safe,'stroke="#126c67" stroke-width="3"')}${dot(d,'r="6" fill="#176e66"')}${line(d,safe,'stroke="transparent" stroke-width="13"')}</g>`;
    }).join("")}
    ${results.map(({paths},i)=>paths.map((path,j)=>{
      const active=picked[i]===j;
      const color=i===0?"#923885":"#087a63";
      const points=path.points.map(p=>p.x+","+p.y).join(" ");
      return `<g data-path="${i},${j}"><polyline points="${points}" fill="none" stroke="transparent" stroke-width="12"/><polyline points="${points}" fill="none" stroke="${color}" stroke-width="${active?3:1}" opacity="${active?1:.55}" stroke-dasharray="${i===0?"4 3":""}"/>${active?dot(path.narrow,`r="4" fill="${color}" stroke="white"`):""}</g>`;
    }).join("")).join("")}
    ${drawTools(model)}${extrasSVG(model)}${endpoints.map((p,i)=>dot(p,`r="4" fill="${i===0?"#0c625f":"#c94531"}" stroke="white"`)).join("")}`;
}
function editor() {
  const item=current();
  el("objects").innerHTML='<option value="">選取物件</option>'+project.items.map(o=>`<option value="${escape(o.id)}">${escape(o.name)} · ${kinds[o.type]}</option>`).join("");
  el("objects").value=selected||"";
  if(!item){delete el("editor").dataset.object;el("editor").textContent="從圖面或清單選取物件。";return;}
  const editorKey=item.id+":"+editFields(item).join(",");
  if(el("editor").dataset.object===editorKey){syncFields(item);return;}
  el("editor").dataset.object=editorKey;
  el("editor").innerHTML=`<div class="fields">${editFields(item).map(field=>{
    const value=item[field]??(["notes","url"].includes(field)?"":field==="elevation"?(item.type==="wall"?project.wallHeight??260:defaultElevation(item)):0), label=field==="w"&&item.fixture&&["window","fullWindow"].includes(item.fixture)?"窗寬 cm":field==="w"?({door:"門扇寬度",wall:"牆長",label:"文字大小"}[item.type]||fields[field]):fields[field];
    if(["estimated","facing"].includes(field)) return `<label class="wide"><input type="checkbox" data-field="${field}" ${value?"checked":""}>${label}</label>`;
    if(field==="swing" || field==="angle"&&(["door","wall"].includes(item.type)||item.fixture)) {
      const options=field==="swing"?[[1,"順時針"],[-1,"逆時針"]]:(item.type==="wall"||item.fixture)?[[0,"水平"],[90,"垂直"]]:[[0,"向右"],[90,"向下"],[180,"向左"],[270,"向上"]];
      return `<label>${field==="angle"&&item.type==="door"?"關門時門扇方向":label}<select data-field="${field}">${options.map(([n,s])=>`<option value="${n}" ${n===value?"selected":""}>${s}</option>`).join("")}</select></label>`;
    }
    const range=numberLimits[field];
    return `<label class="${range?"":"wide"}">${label}<input data-field="${field}" ${range?`type="number" min="${range[0]}" max="${range[1]}" step="${field==="qty"?1:field==="price"?.01:.1}"`:`maxlength="2048"`} value="${escape(value)}"></label>`;
  }).join("")}</div><p id="field-error" role="alert"></p><button id="remove" class="danger">移除${kinds[item.type]}</button>`;
}
function fitsFloor(item, model) {
  if(!corners(item).every(p=>model.rooms.some(r=>inside(p,r)))) return false;
  return !model.layouts.some(r=>roomParts(r).length===2 &&
    overlap(item,{x:r.x+r.w-r.nw,y:r.y+r.h-r.nh,w:r.nw,h:r.nh}) &&
    overlap(item,r));
}
function manualDoorFit(door, manual) {
  const end=tip(door);
  return manual.some(w=>gap(door,w,tip(w))<.01&&gap(end,w,tip(w))<.01);
}
function checks(model) {
  const {obstacles,rooms,doors,openings,lines}=model;
  const item=current();
  let html="";
  if(item?.type==="furniture"||item?.type==="block") {
    const points=corners(item);
    const room=model.layouts.find(r=>points.every(p=>roomParts(r).some(part=>inside(p,part)))&&fitsFloor(item,model));
    if(room) {
      const left=Math.min(...points.map(p=>p.x))-room.x, right=room.x+room.w-(roomParts(room).length===2&&Math.max(...points.map(p=>p.y))>room.y+room.h-room.nh?room.nw:0)-Math.max(...points.map(p=>p.x));
      const top=Math.min(...points.map(p=>p.y))-room.y, bottom=room.y+room.h-(roomParts(room).length===2&&Math.max(...points.map(p=>p.x))>room.x+room.w-room.nw?room.nh:0)-Math.max(...points.map(p=>p.y));
      html+=`<div class="note">${escape(item.name)}剩餘淨寬 <strong>${cm(left+right)} cm</strong><br>左 ${cm(left)} · 右 ${cm(right)} · 上 ${cm(top)} · 下 ${cm(bottom)} cm</div>`;
    } else if(!fitsFloor(item,model)) html+='<div class="note warning">物件跨越房間邊界，請檢查牆面。</div>';
    const conflicts=obstacles.filter(o=>o!==item&&overlap(o,item));
    if(conflicts.length) html+=`<div class="note warning">與 ${conflicts.map(o=>escape(o.name)).join("、")} 重疊</div>`;
  }
  html+=clearanceReport(model);
  if(project.items.some(o=>o.estimated)) html+='<div class="note warning">含估測尺寸，採買前需複量。</div>';
  if(doors.length) {
    html+=`<label for="check-door">比較這扇門</label><select id="check-door">${doors.map(d=>`<option value="${escape(d.id)}" ${checkedDoor===d.id?"selected":""}>${escape(d.name)}</option>`).join("")}</select>`;
    for(const d of doors) {
      const end=tip(d);
      const onWall=manualDoorFit(d,model.manual)||rooms.some(r=>[r.x,r.x+r.w].some(x=>Math.abs(d.x-x)<.01&&Math.abs(end.x-x)<.01&&[d.y,end.y].every(y=>y>=r.y&&y<=r.y+r.h)) ||
        [r.y,r.y+r.h].some(y=>Math.abs(d.y-y)<.01&&Math.abs(end.y-y)<.01&&[d.x,end.x].every(x=>x>=r.x&&x<=r.x+r.w)));
      const {max,collided}=openings[d.id];
      html+=`<div class="note ${collided||!onWall?"warning":""}">${escape(d.name)} · ${d.variant==="slide"?"全開時門洞約 "+cm(d.w/2)+" cm":"最多可開 "+max+"°"}${collided?" · 有碰撞":""}${onWall?"":" · 請把門扇完整放在牆邊"}</div>`;
    }
  }
  if(model.manual.length&&!rooms.length) html+=`<div class="note">將牆段首尾接合形成封閉空間，即可檢查走道。</div>`;
  if(endpoints.length<2) html+=`<p>${choosing?(endpoints.length?"請在圖上點選終點。":"請在圖上點選起點。"):"選取起終點，檢查沿途最窄處。"}</p>`;
  for(const [i,{paths,step}] of results.entries()){
    const title=results.length===1?"通行路線":i===0?"門關上":"門開到最大";
    const active=paths[picked[i]];
    html+=`<div class="note"><strong>${title}</strong><br>${active?`最窄 <strong>約 ${active.width} cm</strong> · 圖上圓點標示位置`:paths.length?"請選擇路線":"未找到連通路線"}<br>取樣間距 ${step} cm${active&&active.width<(project.threshold??90)?`<br><strong class="danger">低於設定門檻 ${project.threshold??90} cm</strong>`:""}</div>`;
    if(paths.length>1) html+=paths.map((p,j)=>`<button class="pick" data-path="${i},${j}" aria-pressed="${picked[i]===j}">路線 ${j+1} · 最窄約 ${p.width} cm</button>`).join("");
  }
  el("checks").innerHTML=html;
}
function shopping(){shoppingExpanded();}
function render(rebuildRoutes=false) {
  const model=groups();
  if(!model.doors.some(d=>d.id===checkedDoor)) checkedDoor=model.doors[0]?.id;
  if(rebuildRoutes) {
    recalc(model);
    picked=results.map(({paths})=>paths.length===1?0:null);
  }
  draw(model);
  updateTools(model);
  editor();
  checks(model);
  shopping();
  updateUpgrade(model);
  refreshOverview(model);
  el("route").setAttribute("aria-pressed",choosing);
  el("clear-route").hidden=!choosing&&!endpoints.length;
  el("project").value=project.name;
}
function edit(){registerChange();saveLocal();render(true);}
function coords(event) {
  return new DOMPoint(event.clientX,event.clientY).matrixTransform(svg.getScreenCTM().inverse());
}
function pick(target) {
  const [state,path]=target.dataset.path.split(",").map(Number);
  if(results[state]?.paths[path]) {picked[state]=path;render();}
}
svg.addEventListener("pointerdown",event=>{
  if(!event.isPrimary||event.button!==0||(choosing&&!spaceHeld)||event.shiftKey&&toolState.mode!=="multi") return;
  const mode=spaceHeld?"pan":event.target.closest("[data-rotate]")?"rotate":toolState.mode;
  const target=event.target.closest("[data-move],[data-rotate]");
  const item=target&&project.items.find(o=>o.id===target.dataset.id);
  if(!["pan","wall","multi","rotate","background"].includes(mode)&&(!item||mode!=="select")) return;
  const matrix=svg.getScreenCTM().inverse();
  const from=new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix);
  const view=svg.viewBox.baseVal;
  const origins=item?[item,...project.items.filter(o=>o!==item&&toolState.multi.has(item.id)&&toolState.multi.has(o.id)&&["furniture","block","label"].includes(o.type))].map(o=>({item:o,x:o.x,y:o.y})):[];
  drag={id:event.pointerId,item,mode,from,matrix,origins,view:{x:view.x,y:view.y,w:view.width,h:view.height},center:toolState.center,angle:item?.angle,background:project.background&&{...project.background},moved:false};
  if(mode!=="multi") svg.setPointerCapture(event.pointerId);
});
svg.addEventListener("pointermove",event=>{
  if(drag?.id!==event.pointerId){previewTool(event);return;}
  const p=new DOMPoint(event.clientX,event.clientY).matrixTransform(drag.matrix);
  const dx=p.x-drag.from.x,dy=p.y-drag.from.y;
  if(!drag.moved&&Math.hypot(dx,dy)<3) return;
  if(!drag.moved&&drag.mode==="multi") svg.setPointerCapture(event.pointerId);
  drag.moved=true;
  if(drag.mode==="pan") {
    const {x,y,w,h}=drag.view;
    toolState.center={x:x+w/2-dx,y:y+h/2-dy};
    svg.setAttribute("viewBox",[x-dx,y-dy,w,h].join(" "));
    return;
  }
  if(drag.mode==="wall") {
    const start=toolState.point||snapPoint(drag.from), end=snapPoint(p);
    const b=Math.abs(end.x-start.x)>=Math.abs(end.y-start.y)?{x:end.x,y:start.y}:{x:start.x,y:end.y};
    draw(groups(),true);
    svg.insertAdjacentHTML("beforeend",dimension(start,b,cm(Math.hypot(b.x-start.x,b.y-start.y))+" cm"));
    return;
  }
  if(previewDrag(p,dx,dy)) return;
  selected=drag.item.id;
  const origin=drag.origins[0], next=snapPoint({x:origin.x+dx,y:origin.y+dy},drag.item.id,drag.item);
  for(const o of drag.origins) {
    o.item.x=cm(limit(o.x+next.x-origin.x,-5000,5000));
    o.item.y=cm(limit(o.y+next.y-origin.y,-5000,5000));
  }
  results=[];
  draw(groups(),true);
});
let suppressClick=false;
svg.addEventListener("pointerup",event=>{
  if(drag?.id!==event.pointerId) return;
  const {item,moved,mode,matrix,from}=drag;
  drag=null;
  if(!moved&&mode==="multi") return;
  if(!moved&&["wall","pan"].includes(mode)) return;
  suppressClick=true;
  setTimeout(()=>{suppressClick=false;},0);
  if(mode==="wall") {
    const start=toolState.point||snapPoint(from);
    const end=snapPoint(new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix));
    toolState.point=null;
    addWall(start,end);
  } else if(mode==="pan") render();
  else if(finishExtraDrag(mode,item,moved,new DOMPoint(event.clientX,event.clientY).matrixTransform(matrix),from)) return;
  else {
    selected=item.id;
    if(!toolState.multi.has(item.id)) toolState.multi.clear();
    if(moved) edit();
    else render();
  }
});
svg.addEventListener("pointercancel",event=>{
  if(drag?.id!==event.pointerId) return;
  for(const o of drag.origins) {o.item.x=o.x;o.item.y=o.y;}
  if(drag.mode==="rotate") drag.item.angle=drag.angle;
  if(drag.mode==="background") project.background=drag.background;
  toolState.center=drag.center;
  drag=null;render(true);
});
svg.addEventListener("click",event=>{
  if(suppressClick) return;
  if(choosing) {
    const p=coords(event), {rooms}=groups();
    if(!rooms.some(r=>inside(p,r))) {notify("請選擇房間內的起終點。");return;}
    endpoints.push({x:cm(p.x),y:cm(p.y)});
    if(endpoints.length===2) choosing=false;
    render(true);
    return;
  }
  if(extraClick(event)||toolClick(event)) return;
  const route=event.target.closest("[data-path]");
  if(route){pick(route);return;}
  const target=event.target.closest("[data-id]");
  if(target){selected=target.dataset.id;toolState.multi.clear();render();}
});
el("route").onclick=()=>{toolState.mode="select";toolState.point=null;calibration=null;endpoints=[];choosing=true;render(true);};
el("clear-route").onclick=()=>{endpoints=[];choosing=false;render(true);};
el("objects").onchange=event=>{selected=event.target.value;render();};
el("checks").onchange=event=>{if(event.target.id==="check-door"){checkedDoor=event.target.value;render(true);}};
el("checks").onclick=event=>{const target=event.target.closest("[data-path]");if(target) pick(target);};
el("editor").oninput=event=>updateField(event.target,false);
el("editor").onchange=event=>updateField(event.target,true);
function updateField(input,commit){
  const field=input.dataset.field, item=current();
  if(!field||!item) return;
  input.setCustomValidity("");
  const range=numberLimits[field];
  if(range&&(!input.validity.valid||input.value==="")) return fieldError(input,fields[field]+"須介於 "+range.join("–")+"，請確認數值格式。");
  if(field==="url"&&input.value.trim()&&!safeURL(input.value.trim())) return fieldError(input,"請輸入以 https:// 或 http:// 開頭的商品網址。");
  input.removeAttribute("aria-invalid");
  if(el("field-error")) el("field-error").textContent="";
  if(item.type==="room"&&(["nw","nh"].includes(field)&&Number(input.value)>=item[field==="nw"?"w":"h"]||["w","h"].includes(field)&&Number(input.value)<=(item[field==="w"?"nw":"nh"]||0)))return fieldError(input,"缺角須小於空間總尺寸。");
  item[field]=input.type==="checkbox"?input.checked:numberLimits[field]||field==="swing"?Number(input.value):input.value.slice(0,field==="url"?2048:field==="notes"?180:80);
  if(commit) edit(); else if(range) refreshPreview();
}
el("editor").onclick=event=>{
  if(event.target.id!=="remove") return;
  removeObjects();
};
document.querySelector(".toolbar").onclick=event=>{
  const type=event.target.dataset.add;
  if(!type) return;
  if(project.items.length>=100){notify("每份專案最多 100 個物件。");return;}
  const room=project.items.find(o=>o.id===selected&&o.type==="room")||project.items.find(o=>o.type==="room");
  const x=room?room.x:0,y=room?room.y:0;
  const id=globalThis.crypto?.randomUUID?.() || Date.now()+"-"+Math.random();
  const item={id,type,name:kinds[type],x,y,...defaults[type]};
  if(type==="room"&&room) item.x=limit(bounds(groups().rooms).x+bounds(groups().rooms).w,-5000,5000);
  if(type==="door"&&room) {item.x=room.x+room.w;item.y=room.y+Math.min(20,Math.max(0,room.h-1));item.w=Math.min(item.w,Math.max(1,room.y+room.h-item.y));checkedDoor=id;}
  if(["furniture","block"].includes(type)) Object.assign(item,findPlacement(item));
  if(type==="door") Object.assign(item,doorPlacement(item));
  item.x=limit(item.x,-5000,5000);
  project.items.push(item);selected=id;edit();
};
el("project").onchange=event=>{project.name=event.target.value.trim()||"未命名專案";edit();};
function replace(data) {
  project={centerRotation:true,...data};calibration=null;selected=null;checkedDoor=null;choosing=false;endpoints=[];Object.assign(toolState,{mode:"select",point:null,measure:null,zoom:1,center:null});toolState.multi.clear();edit();
}
el("new").onclick=()=>{if(confirm("建立空白專案？可先儲存目前專案檔。")) replace({version:1,name:"未命名專案",items:[]});};
el("import").onclick=()=>el("file").click();
el("file").onchange=async event=>{
  const file=event.target.files[0];event.target.value="";
  if(!file) return;
  try {
    if(file.size>12*1024*1024) throw Error("檔案超過 12 MB。");
    let raw;
    try {raw=JSON.parse(await file.text());} catch {throw Error("JSON 語法有誤，請確認檔案完整。");}
    const data=validate(raw);
    if(confirm("開啟專案並取代目前畫面？")) replace(data);
  } catch(error) {notify("無法開啟專案。"+(error.message||"欄位或版本不符，請使用本工具匯出的 JSON。"),true);}
};
function download(text, ext, mime) {
  const url=URL.createObjectURL(new Blob([text],{type:mime}));
  const link=document.createElement("a");
  link.href=url;link.download=(project.name.replace(/[\\/:*?"<>|]/g,"-")||"平面圖")+"."+ext;
  document.body.append(link);link.click();link.remove();
  setTimeout(()=>URL.revokeObjectURL(url),1500);
}
el("save").onclick=()=>download(JSON.stringify(project,null,2),"json","application/json");
el("print").onclick=()=>{
  const {zoom,center}=toolState;
  toolState.zoom=1;toolState.center=null;draw(groups());
  try {window.print();}
  finally {toolState.zoom=zoom;toolState.center=center;draw(groups());updateTools(groups());}
};
el("csv").onclick=()=>{
  const cell=value=>{
    let string=String(value);
    if(/^[\s]*[=+@-]/.test(string)) string="'"+string;
    return '"'+string.replaceAll('"','""')+'"';
  };
  const rows=[["品名","寬 cm","深 cm","數量","單價 TWD","小計 TWD","估測","備註","商品網址"],...project.items.filter(o=>o.type==="furniture").map(o=>[o.name,o.w,o.h,o.qty,o.price??0,(o.price??0)*o.qty,o.estimated?"是":"否",o.notes??"",safeURL(o.url)])];
  download("\uFEFF"+rows.map(row=>row.map(cell).join(",")).join("\r\n"),"csv","text/csv;charset=utf-8");
};
setupTools();
setupUpgrade();
setupOverview();
render(true);
