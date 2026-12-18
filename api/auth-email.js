import { createPublicKey, verify } from 'node:crypto';

let keys = [];
let lastRead = 0;
async function authenticate(req, raw) {
  const header = name => req.headers.get('neon-better-auth-' + name) || req.headers.get('x-neon-' + name);
  const ts = header('timestamp');
  const kid = header('signature-kid');
  const parts = (header('signature') || '').split('.');
  if (!ts || !/^\d{13}$/.test(ts) || Math.abs(Date.now()-Number(ts)) > 300000 ||
      !kid || parts.length !== 3 || parts[1] !== '') return false;
  const [encoded,,signature] = parts;
  const meta = JSON.parse(Buffer.from(encoded,'base64url').toString());
  if (meta.alg !== 'EdDSA' || meta.kid !== kid) return false;
  const age = Date.now()-lastRead;
  if (age > 600000 || (age > 10000 && !keys.some(k=>k.kid===kid))) {
    lastRead = Date.now();
    const res = await fetch(process.env.VITE_NEON_AUTH_JWKS_URL,{signal:AbortSignal.timeout(2500)});
    if (!res.ok) throw new Error('Keys unavailable');
    keys = (await res.json()).keys;
  }
  const key = keys.find(k=>k.kid===kid && k.crv==='Ed25519');
  if (!key) return false;
  const signed = Buffer.from(ts+'.'+raw.toString('base64url')).toString('base64url');
  return verify(null,Buffer.from(encoded+'.'+signed),createPublicKey({key,format:'jwk'}),Buffer.from(signature,'base64url'));
}

const reply = status => new Response(null,{status});
export default {
  async fetch(req) {
    if (req.method !== 'POST') return reply(405);
    const raw = Buffer.from(await req.arrayBuffer());
    if (raw.length > 65536) return reply(413);
    try {
      if (!await authenticate(req,raw)) return reply(401);
    } catch { return reply(401); }
    try {
      const {event_type,event_id,user,event_data:d} = JSON.parse(raw.toString());
      if (!['send.otp','send.magic_link'].includes(event_type) || !event_id || !user?.email) return reply(400);
      const otp = event_type==='send.otp';
      const action = {
        'email-verification':'Conferma la tua email',
        'forget-password':'Scegli una nuova password',
        'sign-in':'Accedi a Myllo'
      }[otp ? d.otp_type : d.link_type];
      if (!action) return reply(400);
      const value = otp ? d.otp_code : d.link_url;
      if (otp ? !/^\d{6}$/.test(value) : new URL(value).origin !== new URL(process.env.VITE_NEON_AUTH_URL).origin) return reply(400);
      const deadline = new Date(d.expires_at).toLocaleString('it-IT',{timeZone:'Europe/Rome',hour:'2-digit',minute:'2-digit',day:'numeric',month:'long'});
      const hint = otp ? 'Inserisci questo codice nella finestra di Myllo.' : 'Usa il pulsante per completare la richiesta.';
      const footer = 'Valido fino al '+deadline+' (ora italiana). Se non hai richiesto tu questa operazione, ignora il messaggio. Non condividere il codice o il link.';
      const button = otp ? '<strong style="font-size:30px;letter-spacing:5px">'+value+'</strong>' :
        '<a style="display:inline-block;background:#103f39;color:white;padding:15px 25px;border-radius:8px" href="'+new URL(value).href.replaceAll('&','&amp;').replaceAll('"','&quot;')+'">'+action+'</a>';
      const response = await fetch('https://api.resend.com/emails',{
        method:'POST',signal:AbortSignal.timeout(4500),
        headers:{Authorization:'Bearer '+process.env.RESEND_API_KEY,'Content-Type':'application/json','Idempotency-Key':'auth/'+event_id},
        body: JSON.stringify({from:'Myllo <accesso@mail.tyave.com>',to:[user.email],subject:'Myllo · '+action,
          text:[action,hint,value,footer].join('\n\n'),
          html:'<div style="max-width:480px;margin:auto;padding:28px;font:16px/1.55 Arial;color:#103f39"><b style="font: bold 26px Georgia">Myllo</b><h1 style="font:32px Georgia">'+action+'</h1><p>'+hint+'</p>'+button+'<p style="font-size:14px;color:#51655f">'+footer+'</p></div>'})
      });
      return reply(response.ok?200:502);
    } catch { return reply(502); }
  }
};
