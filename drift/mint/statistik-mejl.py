#!/usr/bin/env python3
"""statistik-mejl.py — SERVER-NUC: dagens partistatistik som mejl (Klara 2026-12-21).

Körs av systemd-timern eco-loco-statistik.timer kl 18 varje dag (installera-statistik.sh).
Läser data/statistik/partier.csv (en rad per avslutat parti, skriven av server/statistik.js) och, för
varje SPELDAG de senaste 7 dagarna som inte redan är skickad:
  1. sparar dagens partier i data/statistik/dagar/ÅÅÅÅ-MM-DD.csv (Excel-vänlig, sep=;)
  2. skickar ett mejl med kort sammanfattning i texten och dagens CSV som bilaga
  3. antecknar dagen i data/statistik/skickat.txt så den aldrig skickas två gånger
Dagar utan partier → inget mejl. Var NUC:en avstängd kl 18 skickas dagen när timern körs nästa gång.

Mejlinställningarna ligger i .env i repo-roten (ALDRIG i git, se statistik.env.exempel):
  STATISTIK_TILL, STATISTIK_FRAN, STATISTIK_SMTP_SERVER, STATISTIK_SMTP_PORT,
  STATISTIK_SMTP_ANVANDARE, STATISTIK_SMTP_LOSENORD
Saknas något av dem sparas bara dagsfilen, inget skickas och inget antecknas som skickat.

  python3 drift/mint/statistik-mejl.py               # som timern: alla oskickade speldagar
  python3 drift/mint/statistik-mejl.py --torrkor     # visa vad som skulle skickas, skicka inget
  python3 drift/mint/statistik-mejl.py --datum 2026-12-21   # en viss dag (även om den redan skickats)

Ingen extern modul: bara Pythons standardbibliotek (smtplib), så det fungerar på en ren Mint.
"""
import csv
import datetime as dt
import os
import smtplib
import ssl
import sys
from email.message import EmailMessage
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
FIL = Path(os.environ.get('ECO_STATISTIK_FIL') or REPO / 'data' / 'statistik' / 'partier.csv')
MAPP = FIL.parent
DAGAR = MAPP / 'dagar'
SKICKAT = MAPP / 'skickat.txt'
ENV = Path(os.environ.get('ECO_ENV_FIL') or REPO / '.env')
BAKAT = 7   # så långt bakåt oskickade speldagar tas igen
NYCKLAR = ['STATISTIK_TILL', 'STATISTIK_FRAN', 'STATISTIK_SMTP_SERVER', 'STATISTIK_SMTP_PORT',
           'STATISTIK_SMTP_ANVANDARE', 'STATISTIK_SMTP_LOSENORD']
VERSIONER = {'flash': 'Flash', 'mellan': 'Mellan', 'skola': 'Skola', 'standard': 'Standard'}


def las_env():
    """Mejlinställningar ur miljön eller .env. Värdena skrivs aldrig ut."""
    inst = {k: os.environ[k] for k in NYCKLAR if os.environ.get(k)}
    if ENV.exists():
        for rad in ENV.read_text(encoding='utf-8').splitlines():
            rad = rad.strip()
            if not rad or rad.startswith('#') or '=' not in rad:
                continue
            k, v = rad.split('=', 1)
            k, v = k.strip(), v.strip().strip('"').strip("'")
            if k in NYCKLAR and k not in inst and v:
                inst[k] = v
    return inst


def las_partier():
    """partier.csv → (kolumner, lista med rader som dict). Hoppar Excel-hinten sep=;."""
    if not FIL.exists():
        return [], []
    rader = FIL.read_text(encoding='utf-8').splitlines()
    start = next((i for i, l in enumerate(rader) if l.startswith('datum;')), None)
    if start is None:
        return [], []
    las = csv.DictReader(rader[start:], delimiter=';')
    return las.fieldnames, [r for r in las if r.get('datum')]


def mmss(s):
    s = int(round(s))
    return f'{s // 60}:{s % 60:02d}'


def sammanfattning(datum, rader):
    """Kort text till mejlet: antal partier per version, snittlängd, vinst/förlust, lag som blev bot."""
    per = {}
    for r in rader:
        per.setdefault(r.get('variant') or 'okand', []).append(r)
    rubrik = f'Maktspelet {datum}: {len(rader)} parti' + ('' if len(rader) == 1 else 'er')
    text = [f'Partistatistik från spelledardatorn för {datum}.', '']
    for v in sorted(per):
        rs = per[v]
        langder = [int(r['langd_s']) for r in rs if (r.get('langd_s') or '').isdigit()]
        vinst = sum(r.get('utfall') == 'vinst' for r in rs)
        forlust = sum(r.get('utfall') == 'forlust' for r in rs)
        bot = sum(int(r['lag_blev_bot']) for r in rs if (r.get('lag_blev_bot') or '').isdigit())
        text.append(f'{VERSIONER.get(v, v)}: {len(rs)} parti' + ('' if len(rs) == 1 else 'er'))
        if langder:
            text.append(f'  snittlängd {mmss(sum(langder) / len(langder))} (min:sek)')
        text.append(f'  ön överlevde {vinst} · ön föll {forlust}')
        if bot:
            text.append(f'  lag som lämnade och togs över av datorn: {bot}')
        text.append('')
    text.append('Alla partier finns i bilagan (öppnas i Excel).')
    text.append('Mejlet skickas automatiskt kl 18 de dagar något parti har spelats.')
    return rubrik, '\n'.join(text) + '\n'


def spara_dag(datum, kolumner, rader):
    DAGAR.mkdir(parents=True, exist_ok=True)
    fil = DAGAR / f'{datum}.csv'
    with fil.open('w', encoding='utf-8', newline='') as f:
        f.write('sep=;\n')
        w = csv.DictWriter(f, fieldnames=kolumner, delimiter=';', lineterminator='\n', extrasaction='ignore')
        w.writeheader()
        w.writerows(rader)
    return fil


def skicka(inst, rubrik, text, bilaga):
    msg = EmailMessage()
    msg['Subject'] = rubrik
    msg['From'] = inst['STATISTIK_FRAN']
    msg['To'] = inst['STATISTIK_TILL']   # flera mottagare: kommaseparerat
    msg.set_content(text)
    msg.add_attachment(bilaga.read_bytes(), maintype='text', subtype='csv', filename=f'maktspelet-{bilaga.name}')
    port = int(inst['STATISTIK_SMTP_PORT'])
    ctx = ssl.create_default_context()
    if port == 465:
        with smtplib.SMTP_SSL(inst['STATISTIK_SMTP_SERVER'], port, context=ctx, timeout=30) as s:
            s.login(inst['STATISTIK_SMTP_ANVANDARE'], inst['STATISTIK_SMTP_LOSENORD'])
            s.send_message(msg)
    else:
        with smtplib.SMTP(inst['STATISTIK_SMTP_SERVER'], port, timeout=30) as s:
            lokal = inst['STATISTIK_SMTP_SERVER'] in ('127.0.0.1', 'localhost')
            if not (lokal and os.environ.get('ECO_SMTP_UTAN_TLS') == '1'):   # okrypterat BARA mot testserver på datorn själv
                s.starttls(context=ctx)
            s.login(inst['STATISTIK_SMTP_ANVANDARE'], inst['STATISTIK_SMTP_LOSENORD'])
            s.send_message(msg)


def main(argv):
    torr = '--torrkor' in argv
    vald = argv[argv.index('--datum') + 1] if '--datum' in argv and argv.index('--datum') + 1 < len(argv) else None
    kolumner, alla = las_partier()
    skickade = set(SKICKAT.read_text().split()) if SKICKAT.exists() else set()
    idag = dt.date.today()
    if vald:
        dagar = [vald]
    else:
        fonster = {(idag - dt.timedelta(days=n)).isoformat() for n in range(BAKAT)}
        dagar = sorted({r['datum'] for r in alla if r['datum'] in fonster} - skickade)
    if not dagar:
        print('Inga oskickade speldagar — inget mejl.')
        return 0
    inst = las_env()
    saknas = [k for k in NYCKLAR if k not in inst]
    fel = 0
    for datum in dagar:
        rader = [r for r in alla if r['datum'] == datum]
        if not rader:
            print(f'{datum}: inga partier — inget mejl.')
            continue
        fil = spara_dag(datum, kolumner, rader)
        rubrik, text = sammanfattning(datum, rader)
        if torr:
            print(f'--- TORRKÖRNING {datum} (skickas inte) · bilaga {fil}\nÄmne: {rubrik}\n{text}')
            continue
        if saknas:
            print(f'{datum}: {len(rader)} partier sparade i {fil}. Mejlet är inte inställt än '
                  f'(saknas i .env: {", ".join(saknas)}) — inget skickat.')
            continue
        try:
            skicka(inst, rubrik, text, fil)
        except Exception as e:   # fel meddelande-text kan innehålla serversvar men aldrig lösenordet
            fel += 1
            print(f'{datum}: kunde inte skicka mejlet ({type(e).__name__}: {e}). Försöker igen vid nästa körning.')
            continue
        if not vald:
            with SKICKAT.open('a') as f:
                f.write(datum + '\n')
        print(f'{datum}: mejl med {len(rader)} partier skickat.')
    return 1 if fel else 0


if __name__ == '__main__':
    sys.exit(main(sys.argv[1:]))
