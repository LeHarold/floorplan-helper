"use strict";

const radians = degrees => degrees * Math.PI / 180;
const limit = (value, min, max) => Math.max(min, Math.min(max, value));
const gap = (p, a, b) => {
  const dx = b.x - a.x, dy = b.y - a.y;
  const t = limit(((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1), 0, 1);
  return Math.hypot(p.x - a.x - t * dx, p.y - a.y - t * dy);
};
function local(p, item) {
  const angle = radians(item.angle || 0);
  const x = p.x - item.x, y = p.y - item.y;
  const cx=item.w/2,cy=item.h/2;
  return {x:cx+(x-cx)*Math.cos(angle)+(y-cy)*Math.sin(angle),y:cy+(y-cy)*Math.cos(angle)-(x-cx)*Math.sin(angle)};
}
function corners(item) {
  const angle = radians(item.angle || 0), c = Math.cos(angle), s = Math.sin(angle);
  return [[0,0],[item.w,0],[item.w,item.h],[0,item.h]].map(([x,y]) => ({x:item.x+item.w/2+(x-item.w/2)*c-(y-item.h/2)*s,y:item.y+item.h/2+(x-item.w/2)*s+(y-item.h/2)*c}));
}
function rectGap(point, item) {
  const {x,y} = local(point,item);
  return Math.hypot(Math.max(0,-x,x-item.w),Math.max(0,-y,y-item.h));
}
function inside(p, room) {
  return p.x >= room.x && p.x <= room.x + room.w && p.y >= room.y && p.y <= room.y + room.h;
}
function overlap(a,b) {
  const ca = corners(a), cb = corners(b);
  return [a.angle || 0,b.angle || 0].every(angle => [angle,angle+90].every(direction => {
    const c = Math.cos(radians(direction)), s = Math.sin(radians(direction));
    const pa = ca.map(p=>p.x*c+p.y*s), pb = cb.map(p=>p.x*c+p.y*s);
    return Math.min(Math.max(...pa),Math.max(...pb)) - Math.max(Math.min(...pa),Math.min(...pb)) > 1e-6;
  }));
}
function tip(door, open = 0) {
  const angle = radians(door.angle + (door.swing ?? 1) * open);
  return {x:door.x+door.w*Math.cos(angle),y:door.y+door.w*Math.sin(angle)};
}
function walls(rooms, doors) {
  const result = [];
  for (const room of rooms) {
    for (const horizontal of [true,false]) {
      const axis = horizontal ? "x" : "y", normal = horizontal ? "y" : "x";
      const start = room[axis], end = start + room[horizontal ? "w" : "h"];
      for (const edge of [room[normal],room[normal]+room[horizontal ? "h" : "w"]]) {
        const point = value => horizontal ? {x:value,y:edge} : {x:edge,y:value};
        const cuts = doors.flatMap(door => {
          const other = tip(door);
          return Math.abs(door[normal]-edge)<0.01 && Math.abs(other[normal]-edge)<0.01
            ? [[Math.min(door[axis],other[axis]),Math.max(door[axis],other[axis])]] : [];
        }).sort((a,b)=>a[0]-b[0]);
        let cursor = start;
        for (const [a,b] of cuts) {
          if (b <= cursor || a >= end) continue;
          if (a > cursor) result.push([point(cursor),point(a)]);
          cursor = Math.min(end,Math.max(cursor,b));
        }
        if (cursor < end) result.push([point(cursor),point(end)]);
      }
    }
  }
  return result;
}
function hits(door, angle, item, padding = 0) {
  const a = local(door,item), b = local(tip(door,angle),item);
  let enter = 0, leave = 1;
  for (const [axis, max] of [["x",item.w],["y",item.h]]) {
    const delta = b[axis]-a[axis];
    if (Math.abs(delta)<1e-8) {
      if (a[axis]<-padding || a[axis]>max+padding) return false;
      continue;
    }
    const first = (-padding-a[axis])/delta, last = (max+padding-a[axis])/delta;
    enter = Math.max(enter,Math.min(first,last));
    leave = Math.min(leave,Math.max(first,last));
    if (enter > leave) return false;
  }
  return true;
}
function opening(door, obstacles, wallLines = []) {
  const step = Math.min(1,180 / (Math.PI * door.w * 2));
  const blocked = at => {
    const end = tip(door,at);
    const crossesWall = wallLines.some(([a,b]) => {
      const horizontal = a.y === b.y, axis = horizontal ? "x" : "y", normal = horizontal ? "y" : "x";
      const delta = end[normal] - door[normal];
      if (Math.abs(delta) < 1e-6) return false;
      const t = (a[normal]-door[normal])/delta;
      const along = door[axis]+t*(end[axis]-door[axis]);
      return t > 1e-6 && t <= 1 && along >= Math.min(a[axis],b[axis]) && along <= Math.max(a[axis],b[axis]);
    });
    return crossesWall || obstacles.some(item=>hits(door,at,item,1));
  };
  let max = door.max;
  let collided = false;
  for (let at = 0; at <= door.max; at = Math.min(door.max,at+step)) {
    if (blocked(at)) { max = Math.max(0,Math.floor(at-step)); collided = true; break; }
    if (at === door.max) break;
  }
  return {max,collided};
}
function bounds(rooms) {
  if (!rooms.length) return {x:0,y:0,w:400,h:300};
  const x = Math.min(...rooms.map(r=>r.x)), y = Math.min(...rooms.map(r=>r.y));
  return {x,y,w:Math.max(...rooms.map(r=>r.x+r.w))-x,h:Math.max(...rooms.map(r=>r.y+r.h))-y};
}
function routeOptions(rooms, obstacles, barriers, start, finish) {
  if (!rooms.length || ![start,finish].every(p=>rooms.some(r=>inside(p,r)))) return {step:2,paths:[]};
  const box = bounds(rooms);
  const step = Math.max(2,Math.ceil(Math.max(box.w,box.h)/200));
  const cols = Math.floor(box.w/step)+1, rows = Math.floor(box.h/step)+1, size = cols*rows;
  const point = i => ({x:box.x+i%cols*step,y:box.y+Math.floor(i/cols)*step});
  const clearance = p => {
    if (!rooms.some(r=>inside(p,r))) return 0;
    let distance = Infinity;
    for (const item of obstacles) distance = Math.min(distance,rectGap(p,item));
    for (const [a,b] of barriers) distance = Math.min(distance,gap(p,a,b));
    return distance;
  };
  const widths = Float64Array.from({length:size},(_,i)=>clearance(point(i)));
  const nearest = p => {
    if (clearance(p)<=0) return -1;
    const x = Math.round((p.x-box.x)/step), y = Math.round((p.y-box.y)/step);
    let best = -1, distance = Infinity;
    for (let dy=-1;dy<=1;dy++) for(let dx=-1;dx<=1;dx++) {
      const col=x+dx,row=y+dy,i=row*cols+col;
      if(col<0||col>=cols||row<0||row>=rows||widths[i]<=step/2) continue;
      const q=point(i), d=Math.hypot(q.x-p.x,q.y-p.y);
      if(d<distance && clearance({x:(q.x+p.x)/2,y:(q.y+p.y)/2})>d/4) {best=i;distance=d;}
    }
    return best;
  };
  const first = nearest(start), last = nearest(finish);
  if (first < 0 || last < 0) return {step,paths:[]};
  function find(avoid, radius, minimum = step/2) {
    const prev = new Int32Array(size).fill(-1), queue = [first];
    prev[first] = first;
    for (let index=0;index<queue.length && prev[last]===-1;index++) {
      const i=queue[index], p=point(i);
      const neighbors = [];
      if(i%cols>0) neighbors.push(i-1);
      if(i%cols<cols-1) neighbors.push(i+1);
      if(i>=cols) neighbors.push(i-cols);
      if(i+cols<size) neighbors.push(i+cols);
      for(const j of neighbors) {
        if(prev[j]!==-1 || widths[j]<minimum) continue;
        const q=point(j);
        if(avoid && gap(q,avoid[0],avoid[1])<radius) continue;
        if(clearance({x:(p.x+q.x)/2,y:(p.y+q.y)/2})<minimum) continue;
        prev[j]=i;
        queue.push(j);
      }
    }
    if(prev[last]===-1) return [];
    const path=[];
    for(let i=last;;i=prev[i]) {path.push(point(i));if(i===first) break;}
    return path.reverse();
  }
  function bestPath(avoid, radius) {
    let route = find(avoid,radius);
    if (!route.length) return route;
    let low=step/2, high=Math.min(widths[first],widths[last]);
    while(high-low>1) {
      const middle=(low+high)/2;
      const candidate=find(avoid,radius,middle);
      if(candidate.length) {low=middle;route=candidate;}
      else high=middle;
    }
    return route;
  }
  const main = bestPath();
  if (!main.length) return {step,paths:[]};
  const paths = [main];
  for (const item of obstacles) {
    const center = corners(item).reduce((p,q)=>({x:p.x+q.x/4,y:p.y+q.y/4}),{x:0,y:0});
    const dx=finish.x-start.x, dy=finish.y-start.y;
    const length=Math.hypot(dx,dy);
    if (length<step) break;
    const projection=p=>((p.x-center.x)*dx+(p.y-center.y)*dy)/length;
    if (projection(start)*projection(finish)>=0) continue;
    const crossing=main.reduce((a,b)=>Math.abs(projection(a))<Math.abs(projection(b))?a:b);
    const side=Math.sign((crossing.x-center.x)*-dy+(crossing.y-center.y)*dx);
    if (!side) continue;
    const reach=2*Math.hypot(box.w,box.h)/length;
    const ray=[center,{x:center.x-side*dy*reach,y:center.y+side*dx*reach}];
    const alternate=bestPath(ray,step);
    if(alternate.length && alternate.some(p=>!paths.some(path=>path.some(q=>Math.hypot(p.x-q.x,p.y-q.y)<step*4)))) paths.push(alternate);
    if(paths.length===3) break;
  }
  return {step,paths:paths.map(path=>{
    const samples=[];
    for(let i=0;i<path.length;i++){
      samples.push(path[i]);
      if(i) samples.push({x:(path[i].x+path[i-1].x)/2,y:(path[i].y+path[i-1].y)/2});
    }
    const narrow=samples.reduce((a,b)=>clearance(a)<clearance(b)?a:b);
    return {points:[start,...path,finish],narrow,width:Math.floor(2*clearance(narrow))};
  })};
}
