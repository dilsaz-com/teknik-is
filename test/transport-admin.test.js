import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {localTransportEnv} from '../src/transport-local.js';
import {transportAdmin} from '../src/transport-admin.js';

test('Taşıma paneli ücretsiz teklifin garantili hizmete dönüşmesini ve iadeyi aynı talepte gösterir',async()=>{
  const password='panel-fixture';
  const env=localTransportEnv({METRICS_ADMIN_SHA256:createHash('sha256').update(password).digest('hex')},true);
  const db=env.METRICS_DB;
  const render=async()=>{
    const page=await transportAdmin(new Request('https://cekici.rnxyardim.com/admin/tasima/',{
      headers:{Authorization:'Basic '+Buffer.from('admin:'+password).toString('base64')}
    }),env);
    assert.equal(page.status,200);
    return page.text();
  };
  db.prepare(`INSERT INTO transport_requests(id,request_key,site,phone,pickup,dropoff,pickup_lat,pickup_lng,dropoff_lat,dropoff_lng,kind,revision)
    VALUES(77,'test-route','cekici.rnxyardim.com','05000000000','Alış','Bırakış',37,35,37.5,35.5,'manual',1)`).run();
  db.prepare("INSERT INTO transport_request_choices(request_key,mode) VALUES('test-route','free')").run();
  db.prepare(`INSERT INTO ops_jobs(source_key,ref,site,service,region,method,amount)
    VALUES('tow:77','120345','cekici.rnxyardim.com','cekici','Adana','quote',245000)`).run();
  db.prepare("INSERT INTO ops_job_options(source_key,mode) VALUES('tow:77','free')").run();
  assert.match(await render(),/Ücretsiz teklif talebi/);
  db.prepare("UPDATE ops_job_options SET mode='guaranteed',base_minor=245000 WHERE source_key='tow:77'").run();
  assert.match(await render(),/Ücretsiz teklif talebi/);
  db.prepare("UPDATE ops_jobs SET method='service' WHERE source_key='tow:77'").run();
  db.prepare("INSERT INTO ops_service_fees(source_key,fee_minor,payment_id) VALUES('tow:77',100000,?)").bind('e'.repeat(32)).run();
  const html=await render();
  assert.doesNotMatch(html,/Ücretsiz teklif talebi/);
  assert.match(html,/Garantili hizmet<br>Kartla alınan servis ücreti 1\.000 TL<br>Toplam 2\.450 TL<br>Kalan 1\.450 TL/);
  db.prepare("UPDATE ops_service_fees SET refunded_minor=100000 WHERE source_key='tow:77'").run();
  const refund=await render();
  assert.match(refund,/İade edilen 1\.000 TL/);
  assert.doesNotMatch(refund,/Kalan 1\.450 TL/);
  assert.equal(db.prepare('SELECT mode FROM transport_request_choices').first().mode,'free');
});
