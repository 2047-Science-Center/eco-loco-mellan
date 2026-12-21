// Node-preload för tester (NODE_OPTIONS=--require …). Nekar utgående TCP/UDP till allt utom loopback, så ett test aldrig
// kan nå den fysiska riggen (MQTT) eller annan dator, oavsett vilken väg koden försöker. Loggar försök till $ECO_NATVAKT_LOGG.
const net = require('node:net'), fs = require('node:fs'), dgram = require('node:dgram'), dns = require('node:dns');
const LOGG = process.env.ECO_NATVAKT_LOGG;
const lokal = h => !h || ['localhost', '127.0.0.1', '::1', '::ffff:127.0.0.1', '0.0.0.0', '::'].includes(String(h)) || /^127\./.test(String(h));
function neka(vad, h) {
  if (LOGG) try { fs.appendFileSync(LOGG, `${new Date().toISOString()} NEKAD ${vad} ${h} pid=${process.pid}\n`); } catch {}
  const e = new Error(`natverksvakt: utgående ${vad} till ${h} nekad i testmiljö`); e.code = 'ECONNREFUSED'; return e;
}
const origConnect = net.Socket.prototype.connect;
net.Socket.prototype.connect = function (...a) {
  let o = a[0], h;
  if (Array.isArray(o)) o = o[0];                                           // Node normaliserar argumenten till en array
  if (o && typeof o === 'object' && !Array.isArray(o)) { if (o.path) return origConnect.apply(this, a); h = o.host; }
  else if (typeof o === 'number' || (typeof o === 'string' && /^\d+$/.test(o))) h = typeof a[1] === 'string' ? a[1] : undefined;
  else return origConnect.apply(this, a);                                   // unix-socket-sökväg
  if (!lokal(h)) { const e = neka('tcp', h); process.nextTick(() => this.destroy(e)); return this; }
  return origConnect.apply(this, a);
};
const origSend = dgram.Socket.prototype.send;
dgram.Socket.prototype.send = function (...a) {
  const h = a.find((x, i) => typeof x === 'string' && i >= 2);
  if (h && !lokal(h)) throw neka('udp', h);
  return origSend.apply(this, a);
};
const origLookup = dns.lookup;
dns.lookup = function (h, ...r) { if (!lokal(h) && typeof h === 'string' && !/^\d+\.\d+\.\d+\.\d+$/.test(h)) { const cb = r[r.length - 1]; if (typeof cb === 'function') { neka('dns', h); return process.nextTick(cb, Object.assign(new Error('natverksvakt: dns nekad'), { code: 'ENOTFOUND' })); } } return origLookup.call(this, h, ...r); };
