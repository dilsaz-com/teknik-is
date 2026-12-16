// Compact, directed OpenStreetMap graph in decimetres. The index is generated offline.
const degrees = Math.PI / 180;
const cellCode = (y,x) => y * 10000 + x;
function straight(a,b) {
  const dy=(b[0]-a[0])*degrees, dx=(b[1]-a[1])*degrees;
  const h=Math.sin(dy/2)**2+Math.cos(a[0]*degrees)*Math.cos(b[0]*degrees)*Math.sin(dx/2)**2;
  return 12742000*Math.asin(Math.min(1,Math.sqrt(h)));
}
export function beyondBand(a,b,limitKm) {
  // A conservative lower bound, including ellipsoid and road-snapping margins.
  return straight(a,b)*.99-1200 > limitKm*1000;
}

export class RoadNetwork {
  constructor(buffer) {
    const data=new Uint32Array(buffer);
    if (data[0]!==0x524e5831) throw Error('Yol verisi biçimi geçersiz');
    const [nodes,edges,cells,turns]=data.subarray(1,5);
    if (data.length!==6+3*nodes+2*edges+2*cells+2*turns) throw Error('Yol verisi eksik');
    let start=5;
    const take=n=>data.subarray(start,(start+=n));
    this.xy=take(2*nodes); this.start=take(nodes+1); this.to=take(edges); this.cost=take(edges);
    const index=take(2*cells); this.cells=new Map();
    for(let i=0;i<index.length;i+=2)this.cells.set(index[i],[index[i+1],index[i+3]??nodes]);
    this.turns=new Map();
    for (let i=start;i<data.length;i+=2) {
      const incoming=data[i], blocked=this.turns.get(incoming)??new Set();
      blocked.add(data[i+1]);this.turns.set(incoming,blocked);
    }
  }
  point(id) {return [this.xy[id*2]/1e6,this.xy[id*2+1]/1e6];}
  snap(point) {
    const cy=Math.floor(point[0]*100),cx=Math.floor(point[1]*100);
    const ys=111132,xs=111320*Math.cos(point[0]*degrees);
    let best=null,near=350**2;
    for(let y=cy-1;y<=cy+1;y++)for(let x=cx-1;x<=cx+1;x++){
      const cell=this.cells.get(cellCode(y,x));if(!cell)continue;
      for(let u=cell[0];u<cell[1];u++){
        const ay=(this.xy[2*u]/1e6-point[0])*ys,ax=(this.xy[2*u+1]/1e6-point[1])*xs;
        for(let e=this.start[u];e<this.start[u+1];e++){
          const v=this.to[e],dy=(this.xy[2*v]-this.xy[2*u])/1e6*ys,dx=(this.xy[2*v+1]-this.xy[2*u+1])/1e6*xs;
          const len=dx*dx+dy*dy;if(!len)continue;
          const t=Math.max(0,Math.min(1,-(ax*dx+ay*dy)/len));
          const dist=(ax+t*dx)**2+(ay+t*dy)**2;
          if(dist<near){best={u,v,e,t};near=dist;}
        }
      }
    }
    if(!best)return null;
    const arcs=[best];
    for(let e=this.start[best.v];e<this.start[best.v+1];e++){
      if(this.to[e]===best.u)arcs.push({u:best.v,v:best.u,e,t:1-best.t});
    }
    return arcs;
  }
  route(from,to) {
    const starts=this.snap(from),ends=this.snap(to);
    if(!starts||!ends)return null;
    let best=Infinity;
    const queue=new MinHeap(),known=new Map();
    const push=(node,edge,cost)=>{
      if(cost>=best)return;
      const key=this.turns.has(edge)?this.start.length+edge:node;
      if(cost>=(known.get(key)??Infinity))return;
      known.set(key,cost);
      // Subtract snapping tolerance so the heuristic never penalizes a destination off-road.
      const dy=(this.xy[node*2]/1e6-to[0])*110500, dx=(this.xy[node*2+1]/1e6-to[1])*85500;
      const estimate=cost+Math.max(0,Math.sqrt(dx*dx+dy*dy)-351)*10;
      if(estimate<best)queue.push({node,edge,cost,key,estimate});
    };
    for(const a of starts){
      for(const b of ends)if(a.e===b.e && b.t>=a.t)best=Math.min(best,(b.t-a.t)*this.cost[a.e]);
      push(a.v,a.e,(1-a.t)*this.cost[a.e]);
      if(a.t<.00001)push(a.u,-1,0);
    }
    let expanded=0;
    while(queue.size){
      const q=queue.pop();
      if(q.estimate>=best)break;
      if(q.cost!==known.get(q.key))continue;
      if(++expanded>180000)return null;
      const banned=this.turns.get(q.edge);
      for(const b of ends){
        if(q.node===b.u && (b.t<.00001 || !banned?.has(b.e)))best=Math.min(best,q.cost+b.t*this.cost[b.e]);
        if(q.node===b.v && b.t>.99999)best=Math.min(best,q.cost);
      }
      for(let e=this.start[q.node];e<this.start[q.node+1];e++){
        if(!banned?.has(e))push(this.to[e],e,q.cost+this.cost[e]);
      }
    }
    return Number.isFinite(best)?Math.round(best)/10:null;
  }
}

class MinHeap {
  items=[];
  get size(){return this.items.length;}
  push(item){
    const a=this.items;let i=a.length;a.push(item);
    while(i){const parent=(i-1)>>1;if(a[parent].estimate<=item.estimate)break;a[i]=a[parent];i=parent;}
    a[i]=item;
  }
  pop(){
    const a=this.items,first=a[0],last=a.pop();if(!a.length)return first;
    let i=0;
    while(i*2+1<a.length){
      let c=i*2+1;if(c+1<a.length && a[c+1].estimate<a[c].estimate)c++;
      if(a[c].estimate>=last.estimate)break;
      a[i]=a[c];i=c;
    }
    a[i]=last;return first;
  }
}

let loading;
export async function roadNetwork(env,origin) {
  if(!loading)loading=(async()=>{
    const response=await env.ASSETS.fetch(new Request(origin+'/rota/yollar.bin.gz'));
    if(!response.ok)throw Error('Yol verisi yüklenemedi');
    const buffer=await new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).arrayBuffer();
    return new RoadNetwork(buffer);
  })().catch(error=>{loading=undefined;throw error;});
  return loading;
}
