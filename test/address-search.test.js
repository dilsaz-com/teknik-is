import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {gunzipSync} from 'node:zlib';
import {createAddressLookup} from '../src/address-details.js';

test('Konum adresi mahalle ve ilçe sınırlarını, yakın yol adını ve yerel veriyi kullanır',async()=>{
  const files=[];
  const messages=[];
  const resolve=createAddressLookup(async path=>{
    files.push(path);
    return JSON.parse(gunzipSync(readFileSync(new URL('../public'+path,import.meta.url))));
  });
  for(const near of [[36.9914,35.3213],[37.051,35.283],[36.741,34.513],[36.976,35.047]]){
    messages.push(await resolve(near));
  }
  assert.match(messages[0],/Çınarlı Mahallesi.*Seyhan \/ Adana/);
  assert.match(messages[1],/Yurt Mahallesi.*Sokak.*Çukurova \/ Adana/);
  assert.match(messages[2],/Merkez Mahallesi.*Mezitli \/ Mersin/);
  assert.match(messages[3],/Yenice.*Tarsus \/ Mersin/);
  assert.deepEqual(files,['/rota/konum/37-35.json.gz','/rota/konum/37-34.json.gz']);
});
