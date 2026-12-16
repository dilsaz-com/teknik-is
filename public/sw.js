// Only provide an offline contact screen. Never cache forms, account pages or API responses.
self.addEventListener('fetch',event=>{
  if(event.request.mode!=='navigate'||event.request.method!=='GET')return;
  event.respondWith(fetch(event.request).catch(()=>new Response(
    '<!doctype html><html lang="tr"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>RNX Yardım</title><main style="font:18px system-ui;color:#11283c;padding:2rem"><h1>RNX Yardım</h1><p>İnternet bağlantınızı kontrol edin. Yardım hattını telefonla arayabilirsiniz.</p><a href="tel:+908505321242">0 (850) 532 12 42</a></main></html>',
    {headers:{'Content-Type':'text/html; charset=utf-8','Cache-Control':'no-store'}})));
});
