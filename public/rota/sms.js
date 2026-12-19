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

  // Exchange a short-lived one-time ticket, never the SMS code or the session
  // cookie. No third-party sites, localStorage, query strings or redirects.
  async function exchange(phone,fresh,save){
    const hub='https://rnxyardim.com',source=save?'':hub,target=save?hub:'';
    const post=async(url,data)=>{
      const r=await fetch(url,{method:'POST',credentials:'include',redirect:'error',referrerPolicy:'no-referrer',
        headers:{'Content-Type':'text/plain'},body:JSON.stringify(data),signal:AbortSignal.timeout(3500)});
      return r.ok?r.json():{};
    };
    try{
      const {ticket}=await post(source+'/api/cihaz/aktar',{phone,fresh});
      if(ticket)return (await post(target+'/api/cihaz/kabul',{phone,fresh,ticket})).verified===true;
    }catch{/* Verification on this site is still available. */}
    return false;
  }

  function inform(message,error=false){
    status.textContent=message;
    status.toggleAttribute('data-error',error);
  }

  window.rainixVerifyPhone=async(phone,purpose,submit,fresh=false,confirmText)=>{
    const compact=phone.replace(/[ ().-]/g,'');
    if(!/^(?:0|(?:\+|00)?90)?5\d{9}$/.test(compact)){
      throw Error('Türkiye’deki cep telefonu numaranızı 05xx xxx xx xx biçiminde girin.');
    }
    if(dialog.open)return null;
    const key=purpose+':'+compact.slice(-10)+(fresh?':fresh':'');
    const shared=location.protocol==='https:'&&location.hostname.endsWith('.rnxyardim.com')&&purpose!=='basvuru';
    let sending=false,checking=false,closed=false,transfer=false;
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
    async function requestCode(checkOnly=false){
      try{
        const r=await fetch('/api/tasima/sms',{method:'POST',headers:{'Content-Type':'application/json'},
          body:JSON.stringify({phone,purpose,checkOnly,...(fresh?{fresh:true}:{})})});
        const data=await r.json();
        if(r.ok&&data.verified===true)return {verified:true};
        if(r.ok&&checkOnly&&shared&&data.shared){
          transfer=true;
          if(await exchange(phone,fresh,false))return {verified:true};
        }
        if(r.ok&&checkOnly&&!challenge)return requestCode(false);
        if(r.ok&&checkOnly)return {message:'Son gelen SMS kodunu kullanabilirsiniz.'};
        if(data.retryAfter)nextSend=Date.now()+data.retryAfter*1000;
        if(!r.ok||!data.challenge)return {message:data.message||'SMS gönderilemedi.',error:true};
        challenge={id:data.challenge,nextSend,expires:Date.now()+300000};
        recent.set(key,challenge);
        return {message:'Kod gönderildi.'};
      }catch{
        return {message:'Telefon doğrulanamadı. Bağlantınızı kontrol edip tekrar deneyin.',error:true};
      }
    }
    const initial=await requestCode(shared||Boolean(challenge));
    if(initial.verified){recent.delete(key);return submit(fresh?{fresh:true}:undefined);}
    phoneLabel.textContent=phone;
    const paying=purpose==='odeme'||purpose==='teklif'&&document.querySelector('[data-service-fee]')&&
      !document.querySelector('input[name=serviceMode]:checked:not([value=guaranteed])');
    confirm.textContent=confirmText||(fresh?'Doğrula ve kartları göster':paying?'Doğrula ve ödemeye geç':
      purpose==='basvuru'?'Doğrula ve başvur':'Doğrula ve talebi gönder');
    if(transfer)dialog.querySelector('.sms-remember').textContent='RNX Yardım hizmetlerinde bu numarayı bu tarayıcıda bir yıl hatırlarız. Hesabım bölümünden kayıtlı tarayıcıları kaldırabilirsiniz.';
    input.value='';
    inform(initial.message,initial.error);
    return new Promise((resolve,reject)=>{
      const timer=setInterval(update,1000);
      function finish(value,error){
        closed=true;
        clearInterval(timer);
        input.value='';phoneLabel.textContent='';
        dialog.close();
        form.onsubmit=cancel.onclick=resend.onclick=dialog.oncancel=null;
        if(error)reject(error);
        else resolve(value);
      }
      cancel.onclick=()=>finish(null);
      dialog.oncancel=event=>{event.preventDefault();if(!checking)finish(null);};
      resend.onclick=async()=>{
        sending=true;update();inform('SMS gönderiliyor…');
        const reply=await requestCode();
        if(closed)return;
        sending=false;
        if(reply.verified){
          checking=true;update();recent.delete(key);
          try{finish(await submit(fresh?{fresh:true}:undefined));}catch(error){finish(null,error);}
          return;
        }
        if(!reply.error)input.value='';
        inform(reply.message,reply.error);update();
        if(challenge)input.focus();
      };
      form.onsubmit=async event=>{
        event.preventDefault();
        if(!challenge||checking||sending)return;
        checking=true;update();inform('Kod doğrulanıyor…');
        try{
          const response=await submit({smsChallenge:challenge.id,smsCode:input.value,...(fresh?{fresh:true}:{})});
          recent.delete(key);
          if(transfer&&response)void exchange(phone,true,true);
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
      if(challenge)input.focus();
    });
  };
})();
