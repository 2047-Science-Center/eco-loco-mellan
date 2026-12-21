// Gemensam testmiljö för servertester. Rör inga spelregler.
//  * testPort(namn, legacy): ger testet en port. Sätts ECO_TEST_PORTBAS (t.ex. 8700 för infrastrukturen) används
//    PORTBAS + förskjutning per testnamn, annars den gamla fasta porten (beteendet oförändrat om variabeln saknas).
//  * serverEnv(port, extra): miljö för en testserver — stänger alla vägar till den fysiska riggen
//    (RIGG_BROKER=127.0.0.1, RIGG_PORT=1) och sätter PORT. Servern når då aldrig riktig MQTT.
//  * Port 8765 (ordinarie spelserver) vägras alltid.
import net from 'node:net';

const OFFSET = {
  paus: 1, 'ceremoni-reload': 2, 'dold-rost-a': 3, 'dold-rost-b': 4, 'orad-event-leak': 5,
  'sjalvspel-atergang': 6, 'byte-rad': 7,
};

export function testPort(namn, legacy) {
  const bas = process.env.ECO_TEST_PORTBAS;
  let p = legacy;
  if (bas) {
    const o = OFFSET[namn];
    if (!o) throw new Error(`testmiljo: okänt testnamn '${namn}'`);
    p = Number(bas) + o;
  }
  if (p === 8765) throw new Error('testmiljo: port 8765 är den ordinarie spelservern och får inte användas av tester');
  return p;
}

export function serverEnv(port, extra = {}) {
  return { ...process.env, PORT: String(port), RIGG_BROKER: '127.0.0.1', RIGG_PORT: '1', ...extra };
}

// Kontrollera att porten är ledig innan test startar; ger ett tydligt MILJÖFEL i stället för ett förvirrande testfel.
export function portLedig(port) {
  return new Promise(res => {
    const s = net.createServer().once('error', () => res(false)).once('listening', () => s.close(() => res(true)));
    s.listen(port, '127.0.0.1');
  });
}
export async function kravPortLedig(port) {
  if (!(await portLedig(port))) {
    console.error(`MILJÖFEL: port ${port} är upptagen (annan session/process). Använd ECO_TEST_PORTBAS eller kör via ec-test.`);
    process.exit(3);
  }
}
