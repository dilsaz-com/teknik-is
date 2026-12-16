(() => {
  const dialog=document.querySelector('.sms-dialog');
  if(!dialog)return;
  const form=dialog.querySelector('form');
  const phoneLabel=dialog.querySelector('[data-sms-phone]');
  const input=dialog.querySelector('#sms-code');
  const status=dialog.querySelector('#sms-status');
  const confirm=form.querySelector('[type=submit]');
  const resend=form.querySelector('[data-sms-resend]');
  const cancel=form.querySelector('[data-sms-cancel]');
  const recent=new Map();

  function inform(message,error=false){
    status.textContent=message;
    status.toggleAttribute('data-error',error);
  }

  window.rainixVerifyPhone=(phone,purpose,submit)=>{
    const compact=phone.replace(/[ ().-]/g,'');
    if(!/^(?:0|(?:\+|00)?90)?5\d{9}$/.test(compact)){
      throw Error('Türkiye’deki cep telefonu numaranızı 05xx xxx xx xx biçiminde girin.');
    }
    if(dialog.open)return Promise.resolve(null);
    const key=purpose+':'+compact.slice(-10);
    phoneLabel.textContent=phone;
    confirm.textContent=purpose==='odeme'?'Doğrula ve ödemeye geç':'Doğrula ve talebi gönder';
    input.value='';
    cancel.disabled=false;
    let sending=false,checking=false,closed=false;
    let challenge=recent.get(key);
    if(challenge?.expires<=Date.now())challenge=null;
    let nextSend=challenge?.nextSend||0;

    function update(){
      const wait=Math.max(0,Math.ceil((nextSend-Date.now())/1000));
      resend.textContent=wait?'Tekrar gönder ('+wait+' sn)':'Tekrar gönder';
      resend.disabled=checking||sending||wait>0;
      cancel.disabled=checking;
      input.disabled=checking||!challenge;
      confirm.disabled=checking||sending||!challenge;
    }
    async function send(){
      sending=true;update();inform('SMS gönderiliyor…');
      try{
        const r=await fetch('/api/tasima/sms',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({phone,purpose})});
        const data=await r.json();
        nextSend=Date.now()+(data.retryAfter||0)*1000;
        if(!r.ok||!data.challenge){
          if(!closed)inform(data.message||'SMS gönderilemedi.',true);
          return;
        }
        challenge={id:data.challenge,nextSend,expires:Date.now()+300000};
        recent.set(key,challenge);
        if(!closed){input.value='';inform('Kod gönderildi.');}
      }catch{
        if(!closed)inform('SMS gönderimi doğrulanamadı. Bağlantınızı kontrol edip tekrar deneyin.',true);
      }finally{
        sending=false;
        if(!closed){update();if(challenge)input.focus();}
      }
    }
    return new Promise((resolve,reject)=>{
      const timer=setInterval(update,1000);
      function finish(value,error){
        closed=true;
        clearInterval(timer);
        input.value='';
        dialog.close();
        form.onsubmit=null;
        if(error)reject(error);
        else resolve(value);
      }
      cancel.onclick=()=>finish(null);
      dialog.oncancel=event=>{event.preventDefault();if(!checking)finish(null);};
      resend.onclick=send;
      form.onsubmit=async event=>{
        event.preventDefault();
        if(!challenge||checking||sending)return;
        checking=true;update();inform('Kod doğrulanıyor…');
        try{
          const response=await submit({smsChallenge:challenge.id,smsCode:input.value});
          recent.delete(key);
          finish(response);
        }catch(error){
          if(error.status===409){recent.delete(key);finish(null,error);return;}
          checking=false;update();
          inform(error.message||'Doğrulama tamamlanamadı. Tekrar deneyin.',true);
          input.focus();input.select();
        }
      };
      update();
      dialog.showModal();
      if(challenge){inform('Son gelen SMS kodunu kullanabilirsiniz.');input.focus();}
      else send();
    });
  };
})();
