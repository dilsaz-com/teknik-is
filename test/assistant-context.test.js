import test from 'node:test';
import assert from 'node:assert/strict';
import {system,buildContext,directReply} from '../src/assistant-context.js';

const job={service:'elektrik-ustasi',verified:1,stage:'teklif',appointment:'2027-01-15T09:30'};

test('Asistan yalnız son altı yazışmayı ve izinli talep bağlamını kullanır',()=>{
  const history=Array.from({length:8},(_,i)=>({question:'soru '+i,answer:'cevap '+i,operator:'özel not',technical:'ekip notu'}));
  const raw=buildContext({...job,ref:'123456',phone:'05000000000',name:'Özel İsim',address:'bina B',message:'özel form'},
    {question:'Nasıl? 0500 000 00 00, 36.99142,35.32134, RNX-123456 ve x@example.org',client:'gizli'},history);
  const ctx=JSON.parse(raw);
  assert.equal(ctx.geçmiş.length,6);
  assert.deepEqual(ctx.geçmiş[0],{question:'soru 2',answer:'cevap 2'});
  assert.equal(ctx.geçmiş.at(-1).answer,'cevap 7');
  assert.match(ctx.sonSoru,/Nasıl/);
  assert.doesNotMatch(raw,/özel|ekip notu|0500|123456|36\.991|35\.321|@|gizli|bina B|Özel İsim|09:30/);
  assert.equal(ctx.kayıt.durum,'Talebiniz ekibe iletildi');
  assert.match(ctx.kayıt.randevuTercihi,/teyitsiz/);
  assert.deepEqual(JSON.parse(buildContext({...job,verified:0},{question:'Durum?'})).kayıt,{});
});

test('Model video için yalnız sessiz örnek kareler, fotoğraf ve metin için ayrı bilgi alır',()=>{
  for(const [photo,expected] of [['video',/sessiz kareler/],['original',/Fotoğraf/],['chat',/Fotoğraf/],['',/Görsel yok/]]){
    const ctx=JSON.parse(buildContext(job,{question:'Sorun ne?',photo}));
    assert.match(ctx.medya,expected);
  }
  for(const field of ['answer','technical','operator'])assert.ok(system.includes('"'+field+'"'));
  assert.equal(directReply(job,{photo:'video',question:'Ne zaman?'}),undefined);
});

test('Saat soruları eski model yanıtı yerine yalnız mevcut kayda dayanır',()=>{
  const history=[{answer:'Ekip yarın 11.00’de orada.'}];
  const when=(override={})=>directReply({...job,...override},{question:'Ne zaman?'},history).answer;
  assert.match(when(),/Talebiniz ekibe iletildi.*09:30.*tercihiniz.*Kesin varış saati görünmüyor/);
  assert.doesNotMatch(buildContext(job,{question:'Peki?'},[{answer:when()}]),/09:30|2027/);
  assert.doesNotMatch(when(),/11.00|yarın|kabul etti/);
  assert.doesNotMatch(when({stage:'iptal'}),/09:30/);
  assert.doesNotMatch(when({verified:0}),/09:30|iletildi/);
  assert.doesNotMatch(when({appointment:'2027-02-30T09:30'}),/09:30/);
  assert.match(when({stage:'yolda',appointment:null}),/Ekip yola çıktı/);
  assert.match(directReply(job,{question:'Ne zaman?'}).answer,/soruyorsunuz\?/);
  assert.equal(directReply(job,{question:'Ne zaman sigorta atar?'}),undefined);
});

test('Su ve elektrik birlikte anıldığında güvenli adımlara öncelik verilir, tekrar yerine takip sorusu yanıtlanır',()=>{
  const turn={question:'Salon ışığını açınca sigorta atıyor, musluk akıtıyor',photo:'chat'};
  const first=directReply(job,turn);
  assert.match(first.answer,/dokunmayın.*yeniden açmayın.*112/);
  assert.match(first.answer,/bağlantısı buradan anlaşılamaz/);
  const followup=directReply(job,{question:'Nasıl?'},[first]);
  assert.match(followup.answer,/geri dönmeyin/);
  assert.notEqual(followup.answer,first.answer);
  assert.doesNotMatch(followup.answer,/gönderilecektir|randevu/);
  assert.equal(directReply(job,{question:'Musluk tamirini sigorta karşılıyor mu?'}),undefined);
  assert.equal(directReply(job,{question:'Elektrikli musluk fiyatı ne kadar?'}),undefined);
});
