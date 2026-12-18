(() => {
  const form=document.querySelector('[data-partner-form]');
  if(!form)return;
  const applicant=form.elements.applicant,phone=form.elements.phone;
  const status=form.querySelector('[data-partner-status]');
  const button=form.querySelector('[type=submit]');
  const result=document.querySelector('[data-partner-result]');
  const kind=()=>form.elements.kind.value;
  function updateKind(){
    const company=kind()==='firma';
    form.querySelector('[data-name-label]').textContent=company?'Firma adı':'Adınız ve soyadınız';
    applicant.autocomplete=company?'organization':'name';
    status.textContent='';
  }
  form.querySelectorAll('[name=kind]').forEach(input=>input.addEventListener('change',updateKind));
  updateKind();
  form.addEventListener('submit',async event=>{
    event.preventDefault();
    if(button.disabled||form.hidden)return;
    const name=applicant.value.trim();
    if(name.length<2||!/[\p{L}]/u.test(name)||/[<>]/.test(name)||
      (kind()==='arac'&&name.split(/\s+/).filter(word=>/\p{L}/u.test(word)).length<2)){
      status.textContent=kind()==='firma'?'Firma adını kontrol edin.':'Adınızı ve soyadınızı birlikte girin.';
      applicant.focus();return;
    }
    if(form.querySelector('[data-quote-location][aria-busy=true]')){
      status.textContent='Adres belirleniyor. Birkaç saniye sonra tekrar deneyin.';return;
    }
    const point=form.elements.pickupCoords.value;
    if(!point){
      status.textContent='Hizmet noktanızı konumunuzla veya haritadan seçin.';
      form.querySelector('[data-quote-gps]').focus();return;
    }
    const body={name,kind:kind(),phone:phone.value.trim(),email:form.elements.email.value.trim(),coords:JSON.parse(point),
      address:form.elements.pickupLabel.value,source:document.body.dataset.channel||'site'};
    const submit=async proof=>{
      const response=await fetch(form.action,{method:'POST',headers:{'Content-Type':'application/json'},
        body:JSON.stringify({...body,...proof})});
      const data=await response.json();
      if(!response.ok)throw Object.assign(Error(data.message),{status:response.status});
      return data;
    };
    button.disabled=true;
    status.textContent='Telefon kontrol ediliyor…';
    try{
      const data=await window.rainixVerifyPhone(body.phone,'basvuru',submit);
      if(!data){status.textContent='';return;}
      form.reset();
      const screen=form.closest('[data-partner-screen]');
      screen.classList.add('submitted');
      form.hidden=true;
      const title=result.querySelector('h2');
      title.textContent=data.duplicate?'Başvurunuz zaten kayıtlı':'Başvurunuz alındı';
      result.querySelector('[data-reference]').textContent=(data.duplicate?
        'Bu telefon numarasıyla daha önce başvuru yaptınız. Yeniden başvurmanız gerekmiyor. ':'')+'Takip no: '+data.reference;
      result.hidden=false;
      title.focus({preventScroll:true});result.scrollIntoView({block:'center'});
    }catch(error){
      status.textContent=error instanceof TypeError||error instanceof SyntaxError?
        'Başvuru sonucu alınamadı. Bilgilerinizi kontrol edip yeniden deneyin.':error.message;
    }finally{button.disabled=false;}
  });
})();
