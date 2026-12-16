// Geometry in the local OSM files is stored as alternating latitude/longitude in 1e-5 degrees.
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
export function createAddressLookup(loadTile){
  const tiles=new Map();
  return async ([lat,lon])=>{
    const row=Math.round(lat),column=Math.floor(lon);
    if(row<36||row>39||column<32||column>36)return '';
    const file='/rota/konum/'+row+'-'+column+'.json.gz';
    if(!tiles.has(file))tiles.set(file,loadTile(file).catch(error=>{tiles.delete(file);throw error;}));
    const {areas,streets,places}=await tiles.get(file);
    const y=lat*100000,x=lon*100000,xScale=1.1132*Math.cos(lat*Math.PI/180);
    const area={};
    for(const [level,name,rings] of areas){
      if(contains(rings[0],y,x)&&!rings.slice(1).some(ring=>contains(ring,y,x)))area[level]=name;
    }
    const street=nearestStreet(streets,y,x,xScale);
    const locality=area[8]||nearbyPlace(places,y,x,xScale);
    const detail=[locality,street].filter(Boolean).join(', ');
    const district=[area[6],area[4]].filter(Boolean).join(' / ');
    return [detail,district].filter(Boolean).join(' · ');
  };
}
