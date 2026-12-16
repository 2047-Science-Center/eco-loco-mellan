"""Python-motsvarigheten till natverksvakt.cjs. Läses automatiskt när tools/pyvakt ligger först i PYTHONPATH (görs av ec-test).
Nekar utgående socket-anslutningar (TCP connect, UDP sendto) till allt utom loopback, så Python-skript i testmiljö aldrig når den fysiska riggen."""
import os, socket
_LOGG = os.environ.get('ECO_NATVAKT_LOGG')
_orig_connect, _orig_ex, _orig_sendto = socket.socket.connect, socket.socket.connect_ex, socket.socket.sendto

def _lokal(addr):
    if not isinstance(addr, tuple) or not addr:
        return True                                   # unix-socket
    h = str(addr[0])
    return h in ('', 'localhost', '::1', '0.0.0.0', '::') or h.startswith('127.') or h.startswith('::ffff:127.')

def _neka(vad, addr):
    if _LOGG:
        try: open(_LOGG, 'a').write(f"NEKAD {vad} {addr} pid={os.getpid()}\n")
        except Exception: pass
    raise ConnectionRefusedError(f"natverksvakt: utgående {vad} till {addr} nekad i testmiljö")

def connect(self, addr):
    if not _lokal(addr): _neka('tcp', addr)
    return _orig_connect(self, addr)
def connect_ex(self, addr):
    if not _lokal(addr): _neka('tcp', addr)
    return _orig_ex(self, addr)
def sendto(self, data, *a):
    addr = a[-1] if a else None
    if addr is not None and not _lokal(addr): _neka('udp', addr)
    return _orig_sendto(self, data, *a)
socket.socket.connect, socket.socket.connect_ex, socket.socket.sendto = connect, connect_ex, sendto
