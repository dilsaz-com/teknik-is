(() => {
  const selector=document.querySelector('.location-choice select');
  const filters=document.querySelector('.service-filters');
  const cards=[...document.querySelectorAll('[data-item]')];
  const regions=new Map([...document.querySelectorAll('[data-area]')].map(el=>[el.dataset.area,
    new Map([...el.querySelectorAll('[data-destination]')].map(link=>[link.dataset.destination,link.href]))]));
  function refresh(){
    const links=regions.get(selector.value);
    const group=filters.querySelector('[aria-pressed=true]').dataset.group;
    for(const card of cards){
      const href=links?.get(card.dataset.item);
      card.hidden=!href||(group!=='all'&&group!==card.dataset.kind);
      if(href)card.href=href;
    }
  }
  selector.onchange=refresh;
  filters.onclick=event=>{
    const selected=event.target.closest('[data-group]');
    if(!selected)return;
    for(const button of filters.querySelectorAll('button'))button.setAttribute('aria-pressed',String(selected===button));
    refresh();
  };
  selector.parentNode.hidden=false;filters.hidden=false;
  window.addEventListener('pageshow',refresh);
  refresh();
})();
