export const transportServices=new Set(['cekici','yol-yardim','motosiklet-yol-yardim','motosiklet-yardim']);
export const partnerHost='cekici.rnxyardim.com';
export const partnerPath='/cekici-basvuru/';

export function validLocation(point) {
  return Array.isArray(point) && point.length===2 && point.every(Number.isFinite) &&
    point[0]>=35.7 && point[0]<=42.2 && point[1]>=25.6 && point[1]<=45;
}

export function selectedPlace(form,key) {
  const raw=form.get(key+'Coords'),label=(form.get(key+'Label')||'').trim();
  if(!raw || raw.length>64 || label.length>240 || /[\r\n\t]/.test(label))return null;
  let point;
  try{point=JSON.parse(raw);}catch{return null;}
  if(!validLocation(point))return null;
  const [lat,lon]=point.map(n=>Number(n.toFixed(6)));
  return {label,lat,lon};
}
