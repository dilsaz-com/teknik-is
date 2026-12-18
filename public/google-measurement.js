(() => {
  const config = window.rainixGoogleConfig;
  const panel = document.querySelector('.measurement-preferences');
  const rnxHost = /(^|\.)rnxyardim\.com$/.test(location.hostname);
  const container = rnxHost && document.querySelector('#rnx-gtm');
  const analyticsEnabled = Boolean(container || config?.ga4);
  if (!panel || !config || (!analyticsEnabled && !config.ads && !config.meta)) return;

  const receiptKey = 'rainix.sent-leads.v1';
  const consentCookie = '__Secure-rnx_consent';
  const reloadKey = 'rnx.consent-withdrawn';
  // A change in measurement providers requires a fresh choice. Never promote
  // an older, single-origin localStorage choice to network-wide consent.
  const scope = 'v1' + (analyticsEnabled?'a':'') + (config.ads?'g':'') + (config.meta?'m':'') + '.';
  const settings = document.querySelector('[data-open-preferences]');
  const analyticsBox = panel.querySelector('[name="analytics"]');
  const adsBox = panel.querySelector('[name="ads"]');
  const configured = new Set(), sent = new Set();
  let loaded = false, viewed = false;
  let choices = {analytics:false, ads:false};

  window.dataLayer = window.dataLayer || [];
  function gtag() { window.dataLayer.push(arguments); }
  function allowed(choice) {
    return {analytics:analyticsEnabled && choice?.analytics === true, ads:Boolean((config.ads||config.meta) && choice?.ads === true)};
  }
  function readGrant() {
    try {
      const entries = document.cookie.split(/;\s*/).filter(entry=>entry.startsWith(consentCookie+'='));
      if (entries.length !== 1) return '';
      const value = entries[0].slice(consentCookie.length+1);
      if (!value.startsWith(scope)) return '';
      const grants = value.slice(scope.length);
      return ['a','d','ad'].includes(grants) ? grants : '';
    } catch { return ''; }
  }
  function writeGrant(choice) {
    const grants = (choice.analytics?'a':'') + (choice.ads?'d':'');
    const domain = rnxHost ? '; Domain=rnxyardim.com' : '';
    const lifetime = grants ? 180*24*60*60 : 0;
    try {
      document.cookie = consentCookie+'='+(grants ? scope+grants : '')+domain+
        '; Path=/; Secure; SameSite=Lax; Max-Age='+lifetime;
    } catch { /* If cookies are blocked, consent applies to this document only. */ }
  }
  function fromGrant(grants) {
    return allowed({analytics:grants.includes('a'),ads:grants.includes('d')});
  }
  function consent() {
    return {
      analytics_storage:choices.analytics ? 'granted' : 'denied',
      ad_storage:choices.ads ? 'granted' : 'denied',
      ad_user_data:choices.ads ? 'granted' : 'denied',
      ad_personalization:'denied'
    };
  }
  gtag('consent','default',consent());
  gtag('set','ads_data_redaction',true);
  function readStored(storageName,key) {
    try { return JSON.parse(window[storageName].getItem(key)); } catch { return null; }
  }
  function storeValue(storageName,key,value) {
    try { window[storageName].setItem(key,JSON.stringify(value)); }
    catch { /* Keep the in-memory choice when storage is unavailable. */ }
  }
  const ids = readStored('sessionStorage',receiptKey);
  if (Array.isArray(ids)) for (const id of ids.slice(-80)) sent.add(id);

  function pageFields() {
    const context = document.body.dataset;
    const url = new URL(location.origin + location.pathname);
    const incoming = new URLSearchParams(location.search);
    const source = context.channel || incoming.get('kaynak');
    const channel = ['google','instagram','facebook','landingpage'].includes(source) ? source : undefined;
    const keys = ['utm_source','utm_medium','utm_campaign','utm_content','utm_term','utm_id'];
    if (choices.ads) keys.push('gclid','gbraid','wbraid','dclid','gad_source','gad_campaignid');
    for (const key of keys) {
      const value = incoming.get(key);
      if (value && /^[\p{L}\p{N}_.+ ~-]{1,180}$/u.test(value)) url.searchParams.set(key,value);
    }
    let referrer = '';
    try { referrer = new URL(document.referrer).origin; } catch { /* Direct visit. */ }
    return {page_location:url.href,page_referrer:referrer,publication_id:context.publication,
      service_id:context.service,region_id:context.region,page_type:context.pageType,campaign_channel:channel};
  }
  function configure(id, fields) {
    if (!id || configured.has(id)) return;
    configured.add(id);
    gtag('config',id,{...fields,send_page_view:false,allow_google_signals:false,allow_ad_personalization_signals:false});
  }
  function apply(choice) {
    const previous=choices;
    choices = allowed(choice);
    if (config.ga4) window['ga-disable-'+config.ga4] = !choices.analytics;
    // An already running container cannot be unloaded. Restart with only the permitted tags.
    if (loaded && !choices.analytics && (previous.analytics || !choices.ads)) {
      gtag('consent','update',consent());
      // Unload third-party code without reopening the prompt on this automatic reload.
      if (!choices.ads) storeValue('sessionStorage',reloadKey,location.pathname);
      location.reload();
      return;
    }
    if(config.meta&&choices.ads&&!previous.ads)pixel('PageView',crypto.randomUUID());
    if (!choices.analytics && !choices.ads) return;
    gtag('consent','update',consent());
    const fields = pageFields();
    gtag('set',{page_location:fields.page_location,page_referrer:fields.page_referrer,send_page_view:false,
      allow_google_signals:false,allow_ad_personalization_signals:false,allow_enhanced_conversions:false});
    if (choices.analytics && !previous.analytics && container) {
      window.dataLayer.push({'gtm.start':Date.now(),event:'gtm.js'});
      document.head.append(document.importNode(container.content,true));
      loaded = true;
    } else if (!loaded && (choices.analytics || (choices.ads && config.ads))) {
      gtag('js',new Date());
      const script = document.createElement('script');
      script.async = true;
      script.src = 'https://www.googletagmanager.com/gtag/js?id='+encodeURIComponent(choices.analytics ? config.ga4 : config.ads);
      document.head.append(script);
      loaded = true;
    }
    // Send ordinary events to the default Analytics group, including GTM's published
    // destination. Ads conversions are addressed separately by their conversion label.
    if (choices.ads) configure(config.ads,{...fields,groups:'rnx_ads'});
    if (choices.analytics) {
      configure(config.ga4,fields);
      if (!viewed) {
        viewed = true;
        gtag('event','page_view',fields);
      }
    }
  }
  function firstDelivery(target,receipt) {
    if (!receipt) return true;
    const key = target + '/' + receipt;
    if (sent.has(key)) return false;
    sent.add(key);
    storeValue('sessionStorage',receiptKey,[...sent].slice(-80));
    return true;
  }
  function pixel(name,id,params={}){
    const fields=new URLSearchParams({id:config.meta,ev:name,eid:id,dl:location.origin+location.pathname,noscript:'1'});
    if(name==='Purchase'){fields.set('cd[value]',params.value);fields.set('cd[currency]','TRY');}
    const img=new Image();img.referrerPolicy='no-referrer';img.src='https://www.facebook.com/tr/?'+fields;
    if(name==='Lead'||name==='Purchase')fetch('/api/merkez/meta',{method:'POST',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({name,id,consent:true,path:location.pathname,ref:params.transaction_id}),keepalive:true}).catch(()=>{});
  }
  window.rainixGoogleEvent = (event,params,receipt) => {
    syncGrant();
    if (!['phone_click','whatsapp_click','generate_lead','purchase'].includes(event) || (!choices.analytics && !choices.ads)) return;
    if (event === 'generate_lead' && !/^[a-f0-9]{64}$/.test(receipt || '')) return;
    const fields = {...pageFields(), ...params};
    if(choices.ads&&config.meta&&firstDelivery('meta',receipt))pixel(event==='purchase'?'Purchase':event==='generate_lead'?'Lead':'Contact',receipt||crypto.randomUUID(),params);
    if (choices.analytics && firstDelivery(config.ga4 || 'gtm',receipt))
      gtag('event',event,fields);
    const label = config.labels[event];
    if (choices.ads && label) {
      const target = config.ads+'/'+label;
      if (firstDelivery(target,receipt))
        gtag('event','conversion',{...fields,send_to:target,...(receipt ? {transaction_id:receipt} : {})});
    }
  };
  const disclosure = panel.querySelector('.measurement-disclosure');
  const details = panel.querySelector('#measurement-details');
  function expand(open) {
    details.hidden = !open;
    disclosure.setAttribute('aria-expanded',String(open));
  }
  disclosure.addEventListener('click',() => expand(details.hidden));
  function show(withDetails = false) {
    expand(withDetails);
    analyticsBox.checked = choices.analytics;
    adsBox.checked = choices.ads;
    panel.hidden = false;
  }
  if(config.meta){
    disclosure.firstChild.textContent='Ölçüm ve reklam paylaşımına izin veriyor musunuz? ';
    panel.querySelector('p').textContent='Tamam ile etkinliklerinizin, sayfa ve cihaz bilgilerinizin Meta ve yapılandırılmış Google hizmetlerine iletilmesine izin verirsiniz. Çarpıyla yalnız anonim sayaçlar çalışır.';
    adsBox.parentElement.lastChild.textContent=' Meta ve yapılandırılmış Google Ads dönüşümlerini ölç';
    panel.querySelector('.measurement-close').setAttribute('aria-label','Paylaşmadan kapat');
  }else if (!analyticsEnabled || !config.ads) {
    panel.querySelector('p').textContent = analyticsEnabled
      ? 'RNX Yardım, ziyaretleri, iletişim tıklamalarını ve iletilen form sayılarını kimlik bilgisi kaydetmeden sayar. Tamam ile sayfa, kampanya ve etkileşim bilgilerini Google Analytics ile paylaşmayı kabul edersiniz. Çarpı ile yalnızca anonim sayım sürer.'
      : 'RNX Yardım, ziyaretleri, iletişim tıklamalarını ve iletilen form sayılarını kimlik bilgisi kaydetmeden sayar. Tamam ile kampanya ve dönüşüm bilgilerini Google Ads ile paylaşmayı kabul edersiniz. Çarpı ile yalnızca anonim sayım sürer.';
    panel.querySelector('.measurement-options').hidden = true;
    panel.querySelector('[data-choice="save"]').hidden = true;
  }
  if (rnxHost) {
    disclosure.firstChild.textContent = config.meta
      ? 'RNX sitelerinde ölçüm ve reklam paylaşımı açılsın mı? '
      : 'RNX sitelerinde Google ölçümü açılsın mı? ';
    panel.querySelector('p').textContent += ' Onayınız bu tarayıcıda rnxyardim.com ve tüm hizmet sitelerinde 180 gün geçerlidir. Çerez tercihlerinden geri alabilirsiniz.';
  }
  settings.hidden = false;
  analyticsBox.parentElement.hidden = !analyticsEnabled;
  adsBox.parentElement.hidden = !config.ads&&!config.meta;
  let returnToSettings = false;
  settings.addEventListener('click',() => {
    returnToSettings = true;
    show(true);
    panel.scrollIntoView({block:'start', behavior:'instant'});
    disclosure.focus({preventScroll:true});
  });
  panel.addEventListener('click',event => {
    const button = event.target.closest('button[data-choice]');
    if (!button) return;
    const action = button.dataset.choice;
    const choice = allowed({
      analytics:action === 'accept' || (action === 'save' && analyticsBox.checked),
      ads:action === 'accept' || (action === 'save' && adsBox.checked)
    });
    window.rainixCount?.({accept:'consent_accept',close:'consent_close',reject:'consent_reject',save:'consent_custom'}[action]);
    writeGrant(choice);
    lastGrant = readGrant();
    apply(choice);
    const restoreFocus = document.activeElement === button;
    panel.hidden = true;
    if (returnToSettings) {
      settings.scrollIntoView({block:'center', behavior:'instant'});
      settings.focus({preventScroll:true});
    } else if (restoreFocus) {
      document.querySelector('header a')?.focus?.({preventScroll:true});
    }
    returnToSettings = false;
  });
  let lastGrant = readGrant();
  const withdrawn = readStored('sessionStorage',reloadKey);
  if (withdrawn) {
    try { window.sessionStorage.removeItem(reloadKey); } catch { /* Storage unavailable. */ }
  }
  const saved = fromGrant(lastGrant);
  if (saved.analytics || saved.ads) apply(saved);
  else if (withdrawn !== location.pathname || window.performance?.getEntriesByType('navigation')[0]?.type !== 'reload') show();

  // Cookies are shared across RNX hosts, but localStorage events are not.
  function syncGrant() {
    const next = readGrant();
    if (next === lastGrant) return;
    lastGrant = next;
    apply(fromGrant(next));
    if (choices.analytics || choices.ads) panel.hidden = true;
    else show();
  }
  window.cookieStore?.addEventListener('change',event=>{
    if ([...event.changed,...event.deleted].some(cookie=>cookie.name===consentCookie)) syncGrant();
  });
  window.addEventListener('pageshow',syncGrant);
  window.addEventListener('focus',syncGrant);
  document.addEventListener('visibilitychange',()=>{
    if (!document.hidden) syncGrant();
  });
})();
