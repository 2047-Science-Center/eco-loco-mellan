// spelledarstod.js — vilket moment är spelet i, och vilken manustext hör till? Ren logik utan DOM (pulten ritar).
// Texterna ligger i spec/content/spelledarmanus.js. Här avgörs BARA vad som visas; ingenting skickas till spelet.
import { MANUS } from '../spec/content/spelledarmanus.js';

// Moment som varar en stund och inte kan läsas ur serverns state → minns dem från händelserna. Sekunder = som längst.
const VARAR = { nytt_ar: 12, forsta_aret: 20, handelse: 20, kris: 14, utan_forslag: 10 };
const LAGNAMN = { aker: 'Oxen', skog: 'Björnen', tundra: 'Räven', stad: 'Örnen' };
const mening = t => String(t || '').toLowerCase().replace(/(^|[.!?]\s+)(\p{L})/gu, m => m.toUpperCase());   // "BRA SKÖRD" → "Bra skörd"

export class Spelledarstod {
  // forslagNamn(id) och dilemma(id) → innehållsfilernas namn/text. nu() = klocka (bytbar i test).
  constructor({ forslagNamn = id => id, dilemma = () => null, kroningSek = () => 60, nu = () => Date.now() } = {}) {
    Object.assign(this, { forslagNamn, dilemma, kroningSek, nu });
    this.tillfalle = null; this.kronTill = 0; this.kronVanta = 0; this._val = {};
  }
  _satt(id, data, sek = VARAR[id]) { this.tillfalle = { id, data, till: this.nu() + sek * 1000 }; }

  // Samma händelser som pulten redan får från servern.
  hant(ev, p = {}) {
    if (['tilllobby', 'tillattract', 'start', 'startGo'].includes(ev)) { this.tillfalle = null; this.kronTill = this.kronVanta = 0; }
    if (ev === 'gameEnd' || (ev === 'awardDone' && p.over)) this.kronVanta = this.nu() + 15000;   // kröningen kommer strax → visa inte "tryck Ny grupp" i glappet
    const kris = this.tillfalle?.id === 'kris' && this.nu() < this.tillfalle.till;   // krisen utropas vid bokslutet; Örådet och nästa år startar i samma stund → krisen först
    if (kris && (ev === 'awardCeremony' || ev === 'roundStart')) return;
    if (ev === 'roundStart') this._satt(p.round > 1 ? 'nytt_ar' : 'forsta_aret', { ar: p.round });
    else if (ev === 'companyEvent') this._satt('handelse', { namn: mening(p.namn), text: p.text || '' });
    else if (ev === 'crisis' && p.on) this._satt('kris', {});
    else if (ev === 'oradUtanForslag') this._satt('utan_forslag', {});
    else if (ev === 'eventClosed' && this.tillfalle?.id === 'handelse') this.tillfalle = null;
    else if (['awardCeremony', 'politicsStart', 'politicsDone'].includes(ev)) this.tillfalle = null;
    else if (ev === 'kroning') { this.tillfalle = null; this.kronVanta = 0; this.kronTill = this.nu() + this.kroningSek(p.data) * 1000; }
  }

  // x: { fas, slut, finnsLag, pris, orad, s }  pris = null | {i,typ,w}  orad = politiskt beslut pågår  s = motorns state
  moment({ fas, slut, finnsLag, pris, orad, s = {} }) {
    const t = this.tillfalle && this.nu() < this.tillfalle.till ? this.tillfalle : null;
    if (fas === 'lobby') return { id: finnsLag ? 'lobby' : 'lobby_tom' };
    if (fas === 'intro') return { id: 'film' };
    if (fas === 'tutorial') return { id: 'ovning' };
    if (fas === 'slutdel') return { id: 'slutdel' };
    if (pris) {
      if (!(pris.i >= 0)) return t?.id === 'kris' ? t : { id: 'radet_samlas' };
      return pris.w ? { id: 'pris_' + pris.typ, data: { lag: pris.w.namn || LAGNAMN[pris.w.teamId] } } : { id: 'pris_ingen' };
    }
    if (slut) return { id: this.nu() < Math.max(this.kronTill, this.kronVanta) ? 'kroning' : 'slut' };
    const b = s.proposal;
    if (orad) {
      const data = { ordforande: LAGNAMN[s.powerTeam] || 'Ordföranden', forslag: b?.type ? this.forslagNamn(b.type) : '' };
      if (t?.id === 'utan_forslag') return t;
      if (!b || b.type === 'event' || b.kind === 'dilemma') return { id: 'ordforande', data };
      return { id: !b.resolved ? 'omrostning' : b.passed ? 'forslag_ja' : 'forslag_nej', data };
    }
    if (s.finalOrad) return { id: 'radet_klart' };
    if (b && !b.resolved) {                                  // spelledarens dilemma eller erbjudande mitt i året
      const d = b.kind === 'dilemma' ? this.dilemma(b.dilemmaId) : b.event;
      return { id: 'dilemma', data: { namn: d?.namn || d?.rubrik || 'Dilemma', text: (b.kind === 'dilemma' ? d?.text : d?.rostFraga || d?.text) || '' } };
    }
    return t || { id: 'bygge' };
  }

  // → { id, sag, gor }. pa = Centralmaktens meddelanden PÅ. Tomma fält = inget att visa.
  text(m, pa) {
    const post = MANUS[m.id] || {}, lage = post.alltid || (pa ? post.pa : post.av) || {};
    return { id: m.id, sag: this._fyll(this._valj(m, lage.sag, pa), m.data), gor: this._fyll(this._valj(m, lage.gor, pa, 'gor'), m.data) };
  }
  _valj(m, t, pa, falt = 'sag') {                            // lista → samma alternativ så länge momentet varar
    if (!Array.isArray(t)) return t || '';
    const nyckel = `${m.id}|${JSON.stringify(m.data || {})}|${pa}`;
    if (this._val[falt]?.nyckel !== nyckel) this._val[falt] = { nyckel, i: Math.floor(Math.random() * t.length) };
    return t[this._val[falt].i] || '';
  }
  _fyll(t, data = {}) { return t.replace(/\{(\w+)\}/g, (_, k) => data[k] ?? '').replace(/([.!?])\.(\s|$)/g, '$1$2').replace(/\s+/g, ' ').trim(); }
}
