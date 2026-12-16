import {createAddressLookup} from './address-details.js';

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

const localAddress=createAddressLookup(readData);
async function addressAt([lat,lon]){
  const address=await localAddress([lat,lon]);
  if(address)return address;
  const xScale=1.1132*Math.cos(lat*Math.PI/180);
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
