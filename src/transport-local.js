import {DatabaseSync} from 'node:sqlite';
import {readFileSync,readdirSync,mkdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {publicDir} from './catalog.js';

export function localTransportEnv(config,preview) {
  const path=preview?':memory:':config.TRANSPORT_DB_PATH||'data/transport.sqlite';
  if(!preview)mkdirSync(dirname(path),{recursive:true});
  const sql=new DatabaseSync(path);
  const migrations=new URL('../migrations/',import.meta.url);
  for(const name of readdirSync(migrations).filter(file=>/^\d{4}-.+\.sql$/.test(file)).sort()){
    // The local server replays migrations on every boot. SQLite has no ADD COLUMN IF NOT EXISTS.
    if(name==='0024-membership-provider.sql'&&
       sql.prepare("SELECT 1 FROM pragma_table_info('ops_memberships') WHERE name='renewal_provider'").get())continue;
    sql.exec(readFileSync(new URL(name,migrations),'utf8'));
  }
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
