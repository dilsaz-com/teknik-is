const normalize=s=>s.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').replace(/[^a-z0-9]+/g,' ').trim()
  .replace(/\b(cad|cd)\b/g,'cadde').replace(/\b(sk|sok)\b/g,'sokak').replace(/\bmah\b/g,'mahalle').replace(/\bblv\b/g,'bulvar');
let index;
async function readData(path){
  const r=await fetch(path);
  if(!r.ok)throw Error('Adres verisi yüklenemedi');
  return new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
}
async function load(){
  const rows=await readData('/rota/adresler.json.gz');
  return rows.map(([name,area,y,x])=>({name,area,y,x,label:normalize(name),terms:normalize(name+' '+area).split(' ')}));
}

// Geometry in the local OSM files is stored as alternating latitude/longitude in 1e-5 degrees.
const tiles=new Map();
function contains(ring,y,x){
  let inside=false;
  for(let i=2;i<ring.length;i+=2){
    const y1=ring[i-2],x1=ring[i-1],y2=ring[i],x2=ring[i+1];
    if((y1>y)!==(y2>y) && x<x1+(x2-x1)*(y-y1)/(y2-y1))inside=!inside;
  }
  return inside;
}
function nearestStreet(streets,y,x,xScale){
  let best=150**2,street='';
  for(const [name,line] of streets){
    for(let i=2;i<line.length;i+=2){
      const ay=(line[i-2]-y)*1.11132,by=(line[i]-y)*1.11132;
      if((ay>150&&by>150)||(ay< -150&&by< -150))continue;
      const ax=(line[i-1]-x)*xScale,bx=(line[i+1]-x)*xScale;
      // Project the pin onto the road segment, including long stretches with no intermediate nodes.
      const dx=bx-ax,dy=by-ay,lengthSquared=dx*dx+dy*dy;
      const t=lengthSquared?Math.max(0,Math.min(1,-(ax*dx+ay*dy)/lengthSquared)):0;
      const distance=(ax+t*dx)**2+(ay+t*dy)**2;
      if(distance<best){best=distance;street=name;}
    }
  }
  return street&&best>20**2?street+' yakınında':street;
}
function nearbyPlace(places,y,x,xScale){
  let best=750**2,place='';
  for(const [name,lat,lon] of places){
    const distance=((lat-y)*1.11132)**2+((lon-x)*xScale)**2;
    if(distance<best){best=distance;place=name;}
  }
  return place;
}
async function addressAt([lat,lon]){
  const y=lat*100000,x=lon*100000,xScale=1.1132*Math.cos(lat*Math.PI/180);
  const row=Math.round(lat),column=Math.floor(lon);
  if(row>=36&&row<=39&&column>=32&&column<=36){
    const file='/rota/konum/'+row+'-'+column+'.json.gz';
    if(!tiles.has(file))tiles.set(file,readData(file).catch(error=>{tiles.delete(file);throw error;}));
    const {areas,streets,places}=await tiles.get(file);
    const area={};
    for(const [level,name,rings] of areas){
      if(contains(rings[0],y,x)&&!rings.slice(1).some(ring=>contains(ring,y,x)))area[level]=name;
    }
    const street=nearestStreet(streets,y,x,xScale);
    const locality=area[8]||nearbyPlace(places,y,x,xScale);
    const detail=[locality,street].filter(Boolean).join(', ');
    const district=[area[6],area[4]].filter(Boolean).join(' / ');
    if(detail||district)return [detail,district].filter(Boolean).join(' · ');
  }
  // Outside the detailed coverage, use a close named location from the national gazetteer.
  index??=load().catch(e=>{index=undefined;throw e;});
  let best=1500**2,label='';
  for(const row of await index){
    const distance=((row.y-lat)*111132)**2+((row.x-lon)*100000*xScale)**2;
    if(distance<best){best=distance;label=row.name+' yakınında · '+row.area;}
  }
  return label;
}
self.onmessage=async({data:{id,query,center,near}})=>{
  try{
    if(near){
      self.postMessage({id,nearby:await addressAt(near)});return;
    }
    index??=load().catch(e=>{index=undefined;throw e;});
    const words=normalize(query).split(' ').filter(Boolean);
    if(!words.length){self.postMessage({id,results:[]});return;}
    const hits=[];
    for(const row of await index){
      if(!words.every(w=>row.terms.some(t=>t.startsWith(w))))continue;
      const merit=words.reduce((n,w)=>n+(row.terms.includes(w)?2:0),0)+(row.label===words.join(' ')?12:0)
        +(row.label.startsWith(words[0])?2:0);
      const dist=(row.y-center[0])**2+.64*(row.x-center[1])**2;
      hits.push({row,merit,dist});
    }
    hits.sort((a,b)=>b.merit-a.merit||a.dist-b.dist);
    const seen=new Set(),results=[];
    for(const {row} of hits){
      const key=row.name+'|'+row.area;if(seen.has(key))continue;seen.add(key);
      results.push({label:row.name+' · '+row.area,coords:[row.y,row.x]});if(results.length===8)break;
    }
    self.postMessage({id,results});
  }catch{self.postMessage({id,error:true});}
};
