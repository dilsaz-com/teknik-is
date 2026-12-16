import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

test('Konum adresi mahalle ve ilçe sınırlarını, yakın yol adını ve yerel veriyi kullanır',async()=>{
  const files=[];
  const messages=[];
  const self={postMessage:data=>messages.push(data)};
  const fetch=async path=>{
    files.push(path);
    return new Response(readFileSync(new URL('../public'+path,import.meta.url)));
  };
  runInNewContext(readFileSync(new URL('../public/rota/address-search.js',import.meta.url),'utf8'),
    {self,fetch,DecompressionStream,Response});
  for(const near of [[36.9914,35.3213],[37.051,35.283],[36.741,34.513],[36.976,35.047]]){
    await self.onmessage({data:{near,id:messages.length}});
  }
  assert.match(messages[0].nearby,/Çınarlı Mahallesi.*Seyhan \/ Adana/);
  assert.match(messages[1].nearby,/Yurt Mahallesi.*Sokak.*Çukurova \/ Adana/);
  assert.match(messages[2].nearby,/Merkez Mahallesi.*Mezitli \/ Mersin/);
  assert.match(messages[3].nearby,/Yenice.*Tarsus \/ Mersin/);
  assert.deepEqual(files,['/rota/konum/37-35.json.gz','/rota/konum/37-34.json.gz']);
});
