const normalize=s=>s.toLocaleLowerCase('tr').normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/ı/g,'i').replace(/[^a-z0-9]+/g,' ').trim()
  .replace(/\b(cad|cd)\b/g,'cadde').replace(/\b(sk|sok)\b/g,'sokak').replace(/\bmah\b/g,'mahalle').replace(/\bblv\b/g,'bulvar');
let index;
async function load(){
  const r=await fetch('/rota/adresler.json.gz');
  if(!r.ok)throw Error('Adres verisi yüklenemedi');
  const rows=await new Response(r.body.pipeThrough(new DecompressionStream('gzip'))).json();
  return rows.map(([name,area,y,x])=>({name,area,y,x,label:normalize(name),terms:normalize(name+' '+area).split(' ')}));
}
self.onmessage=async({data:{id,query,center,near}})=>{
  try{
    index??=load().catch(e=>{index=undefined;throw e;});
    if(near){
      const [lat,lon]=near,lonScale=111320*Math.cos(lat*Math.PI/180);
      let best=180**2,nearby='';
      for(const row of await index){
        const dy=(row.y-lat)*111132;
        if(Math.abs(dy)>180)continue;
        const d=dy*dy+((row.x-lon)*lonScale)**2;
        if(d<best){best=d;nearby=row.name+' · '+row.area;}
      }
      self.postMessage({id,nearby});return;
    }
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
