// Temporary: shows only the shape of the feed (letters -> a, digits -> 9) so the parser can be written. Delete after that.
const NS = 'http://tempuri.org/';
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
const unesc = s => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&amp;/g, '&');
const mask = s => ({ length: s.length, shape: s.slice(0, 600).replace(/\p{L}/gu, 'a').replace(/\p{N}/gu, '9') });

async function call(op, fields) {
  const { ESSL_URL, ESSL_USER, ESSL_PASSWORD } = process.env;
  const args = Object.entries({ UserName: ESSL_USER, Password: ESSL_PASSWORD, ...fields })
    .map(([k, v]) => `<${k}>${esc(v)}</${k}>`).join('');
  const r = await fetch(ESSL_URL, {
    method: 'POST',
    headers: { 'Content-Type': 'text/xml; charset=utf-8', SOAPAction: `"${NS}${op}"` },
    body: `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body><${op} xmlns="${NS}">${args}</${op}></soap:Body></soap:Envelope>`,
    signal: AbortSignal.timeout(8000),
  });
  if (!r.ok) throw new Error(`feed HTTP ${r.status}`);
  const m = (await r.text()).match(new RegExp(`<${op}Result>([\\s\\S]*?)</${op}Result>`));
  return m ? unesc(m[1]) : '';
}

module.exports = async (req, res) => {
  const missing = ['ESSL_URL', 'ESSL_USER', 'ESSL_PASSWORD'].filter(k => !process.env[k]);
  if (missing.length) return res.status(503).json({ missing });
  try {
    const list = await call('GetDeviceList', { Location: '' });
    const serial = (list.match(/[A-Z0-9]{10,}/g) || []).find(s => /\d{6}/.test(s));
    const ping = serial ? await call('GetDeviceLastPing', { DeviceSerialNumber: serial }) : null;
    // Cached so public visits cannot hammer the eSSL login.
    res.setHeader('Cache-Control', 's-maxage=300');
    res.json({ list: mask(list), serialFound: !!serial, ping: ping === null ? null : mask(ping) });
  } catch (e) {
    console.error(e);
    res.setHeader('Cache-Control', 's-maxage=60');
    res.status(200).json({ error: e.name === 'TimeoutError' ? 'feed timed out' : /^feed HTTP/.test(e.message) ? e.message : 'feed unreachable' });
  }
};
