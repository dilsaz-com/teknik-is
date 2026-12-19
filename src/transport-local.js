import {DatabaseSync} from 'node:sqlite';
import {readFileSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {publicDir} from './catalog.js';

export function localTransportEnv(config,preview) {
  const path=preview?':memory:':config.TRANSPORT_DB_PATH||'data/transport.sqlite';
  if(!preview)mkdirSync(dirname(path),{recursive:true});
  const sql=new DatabaseSync(path);
  for(const name of ['0001-measurement','0002-transport','0003-transport-orders','0004-transport-sms','0005-transport-closed','0006-transport-partners','0007-operations','0008-tracking','0009-assistant','0010-transport-insurance','0011-transport-policy-orders','0012-request-emails','0013-ai-memberships'])
    sql.exec(readFileSync(new URL('../migrations/'+name+'.sql',import.meta.url),'utf8'));
  function prepare(query,values=[]){
    const statement=sql.prepare(query);
    return {bind:(...args)=>prepare(query,args.map(v=>v instanceof ArrayBuffer?new Uint8Array(v):v)),first:()=>statement.get(...values),
      all:()=>({results:statement.all(...values)}),run:()=>({meta:statement.run(...values)})};
  }
  return {...config,METRICS_DB:{prepare,batch(items){
    sql.exec('BEGIN');try{const result=items.map(item=>item.run());sql.exec('COMMIT');return result;}
    catch(e){sql.exec('ROLLBACK');throw e;}
  }},ASSETS:config.ASSETS??{fetch:async request=>new Response(readFileSync(publicDir+new URL(request.url).pathname))}};
}
