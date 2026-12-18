// Accept a single mailbox. Reject lists, display names, line breaks and header injection.
// Older clients may omit the field entirely.
export function optionalEmail(raw){
  if(raw===undefined||raw===null)return '';
  if(typeof raw!=='string'||/[\x00-\x1f\x7f]/.test(raw))return null;
  const email=raw.trim();
  if(!email)return '';
  if(email.length>254)return null;
  const parts=email.split('@');
  if(parts.length!==2)return null;
  const [local,domain]=parts;
  if(local.length>64||!local.split('.').every(part=>/^[a-z0-9!#$%&'*+\/=?^_`{|}~-]+$/i.test(part)))return null;
  const labels=domain.split('.');
  if(labels.length<2||!labels.every(label=>/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i.test(label)))return null;
  return email;
}
