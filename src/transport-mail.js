import {createAddressLookup} from './address-details.js';
import {escape} from './ui.js';

const multiline=value=>escape(value).replace(/\r?\n/g,'<br>');
const googleMaps='https://www.google.com/maps/';
const linkStyle='display:inline-block;padding:12px 16px;background:#096568;color:#ffffff;border-radius:6px;text-decoration:none;font-weight:600';
const mapLink=(url,title)=>`<a style="${linkStyle}" href="${escape(url)}">${title}</a>`;

function contactLink(contact) {
  if(contact.includes('@'))return `<a href="mailto:${escape(contact)}">${escape(contact)}</a>`;
  const digits=contact.replace(/\D/g,'');
  let number=contact.replace(/[^+\d]/g,'');
  if(!number.startsWith('+')&&/^(90|0)?[1-9]\d{9}$/.test(digits))number='+90'+digits.slice(-10);
  return `<a style="font-weight:bold;font-size:18px" href="tel:${number}">${escape(contact)}</a>`;
}

async function stopDetails(place,lookup,title) {
  const {label,lat,lon}=place;
  const point=lat+','+lon;
  const map=googleMaps+'search/?api=1&query='+encodeURIComponent(point);
  const osm='https://www.openstreetmap.org/?mlat='+lat+'&mlon='+lon+'#map=18/'+lat+'/'+lon;
  const caption=title==='Hizmet'?'Hizmet adresini haritada aç':title+' noktasını haritada aç';
  // Keep the original pin usable even when local street data is missing.
  const fullAddress=label.includes(' Mahallesi, ')&&label.includes(' · ');
  const address=fullAddress?label:await lookup([lat,lon]).catch(()=>'');
  const generic=!label||label==='Cihaz konumu'||label==='Harita noktası';
  const detail=address||(generic?'Adres bulunamadı. Haritada işaretlenen noktayı kontrol edin.':label);
  let landmark='';
  if(!generic&&label!==detail){
    // Older clients saved the nearest landmark, with the district appended to its name.
    landmark=label.endsWith(' yakınında')?'Yakın yer: '+label.split(' · ')[0]:'Seçilen yer: '+label;
  }
  const text=[
    (title==='Alış'?'Aracın bulunduğu yer: ':title+' noktası: ')+(label||detail)+' · '+osm,
    ...(address&&address!==label?[title+' adresi: '+address]:[]),
    caption+': '+map
  ].join('\n');
  const html=`<div style="border-top:1px solid #d5dedc;padding:16px 0">
    <strong style="color:#096568">${title} adresi</strong>
    <p style="margin:5px 0 12px">${escape(detail)}${landmark?'<br>'+escape(landmark):''}</p>
    ${mapLink(map,caption)}
    <div style="margin-top:10px;font-size:14px"><a href="${escape(osm)}">OpenStreetMap’te aç</a></div>
  </div>`;
  return {point,text,html};
}

export function addressLookup(env,origin){
  return createAddressLookup(async path=>{
    if(!env.ASSETS)return {areas:[],streets:[],places:[]};
    const response=await env.ASSETS.fetch(new Request(origin+path));
    if(!response.ok)throw Error('Adres verisi alınamadı');
    return new Response(response.body.pipeThrough(new DecompressionStream('gzip'))).json();
  });
}

export async function locationMail({kind,context,name,contact,pickup,dropoff,servicePlace,details,message},env,origin) {
  const lookup=addressLookup(env,origin);
  const stops=servicePlace ? [await stopDetails(servicePlace,lookup,'Hizmet')] :
    await Promise.all([pickup,dropoff].filter(Boolean).map((place,i)=>stopDetails(place,lookup,i===0?'Alış':'Bırakış')));
  const route=dropoff?googleMaps+'dir/?api=1&origin='+encodeURIComponent(stops[0].point)
    +'&destination='+encodeURIComponent(stops[1].point)+'&travelmode=driving':'';
  const summary=[...details,message].join('\n');
  const text=[kind,...context,'','Ad: '+name,'Geri dönüş: '+contact,'',summary,'',
    ...stops.map(stop=>stop.text+'\n'),...(route?['Alıştan bırakışa yol tarifi: '+route]:[])].join('\n');
  const html=`<!doctype html><html lang="tr"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"></head><body style="margin:0;font:16px/1.5 Arial,sans-serif;color:#1c2929;background:#fff">
    <div style="max-width:580px;margin:auto;padding:18px;overflow-wrap:anywhere">
      <h1 style="font-size:22px;margin:0 0 6px">${escape(kind)}</h1>
      <div style="font-size:14px;color:#475555">${context.map(escape).join('<br>')}</div>
      <p>${escape(name)}<br>${contactLink(contact)}</p>
      <p>${multiline(summary)}</p>
      ${stops.map(stop=>stop.html).join('')}
      ${route?'<p><a href="'+escape(route)+'">Alıştan bırakışa yol tarifi</a></p>':''}
    </div></body></html>`;
  return {text,html};
}
