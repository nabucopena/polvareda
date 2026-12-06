// Malla: una conexión directa (WebRTC) entre cada par de jugadores, además de la sala.
//
// La sala (servidor, PeerJS o pestañas) sigue mandando en lo oficial: quién está, la largada, el orden y
// los tiempos. Por la malla viajan los estados de los autos, por un canal SIN reenvíos y sin orden: si
// un paquete se pierde no se espera (el siguiente llega 40 ms después). Por la sala, en cambio, un
// paquete perdido frena a todos los que vienen atrás.
// Además los invitados se hablan directo entre ellos (antes todo pasaba por el anfitrión: el doble de
// demora), y si el anfitrión se va, los autos se siguen viendo mientras otro toma su lugar.
//
// La "señalización" (ofertas y candidatos para encontrarse) viaja por la sala: no hace falta ningún
// servidor más. Si dos navegadores no logran conectarse directo, se sigue por la sala como antes.

const CHANNEL = { negotiated: true, id: 0, ordered: false, maxRetransmits: 0 };
const OPEN_TIMEOUT = 15000; // ms para lograr la conexión directa
const RETRY_AFTER = 20000; // ms antes de volver a intentar un par que falló

export class Mesh {
  /**
   * @param selfId     mi id de jugador
   * @param sendSignal (to, data) -> manda por la sala un mensaje de señalización
   * @param iceServers servidores STUN/TURN
   */
  constructor(selfId, sendSignal, iceServers = []) {
    this.selfId = selfId;
    this.sendSignal = sendSignal;
    this.iceServers = iceServers;
    this.links = new Map(); // id -> { pc, ch, open, rtt, failedAt, kind }
    this.onMessage = null; // (from, msg)
    this.onChange = null; // se abrió o se cerró algún enlace
    this.pingTimer = setInterval(() => this.ping(), 1000);
  }

  /** Quiero estar conectado con estos jugadores (los demás se cierran). */
  want(ids) {
    const keep = new Set(ids);
    keep.delete(this.selfId);
    for (const id of [...this.links.keys()]) if (!keep.has(id)) this.drop(id);
    for (const id of keep) {
      const L = this.links.get(id);
      if (L && !L.dead) continue;
      if (L?.dead && performance.now() - L.failedAt < RETRY_AFTER) continue;
      // inicia el de id menor (así no se cruzan dos ofertas); el otro espera la oferta
      if (this.selfId < id) this.start(id, true);
    }
  }

  start(id, initiator) {
    this.drop(id, true);
    const pc = new RTCPeerConnection({ iceServers: this.iceServers });
    const ch = pc.createDataChannel('s', CHANNEL); // los dos lados lo crean igual: no hace falta negociarlo
    const L = { pc, ch, open: false, rtt: null, dead: false, failedAt: 0, pending: [], kind: '' };
    this.links.set(id, L);
    pc.onicecandidate = (e) => { if (e.candidate) this.sendSignal(id, { k: 'c', c: e.candidate.toJSON() }); };
    pc.onconnectionstatechange = () => {
      const s = pc.connectionState;
      if (s === 'failed' || s === 'closed') this.fail(id, L);
    };
    ch.onopen = () => {
      L.open = true;
      clearTimeout(L.timer);
      this.onChange?.();
      this.detectKind(L);
    };
    ch.onclose = () => this.fail(id, L);
    ch.onmessage = (e) => {
      let m;
      try { m = JSON.parse(e.data); } catch { return; }
      if (!m || typeof m !== 'object') return;
      if (m.t === 'pi') { this.sendTo(id, { t: 'po', c: m.c }); return; }
      if (m.t === 'po') { if (Number.isFinite(m.c)) { const r = performance.now() - m.c; L.rtt = L.rtt == null ? r : L.rtt * 0.8 + r * 0.2; } return; }
      this.onMessage?.(id, m);
    };
    L.timer = setTimeout(() => { if (!L.open) this.fail(id, L); }, OPEN_TIMEOUT);
    if (initiator) {
      pc.createOffer()
        .then((o) => pc.setLocalDescription(o))
        .then(() => this.sendSignal(id, { k: 'o', sdp: pc.localDescription.sdp }))
        .catch(() => this.fail(id, L));
    }
    return L;
  }

  /** Llegó un mensaje de señalización de `from` (por la sala). */
  async signal(from, d) {
    if (!d || typeof d !== 'object' || from === this.selfId) return;
    let L = this.links.get(from);
    try {
      if (d.k === 'o' && typeof d.sdp === 'string') {
        if (this.selfId < from) return; // ofertas sólo del de id menor
        L = this.start(from, false);
        await L.pc.setRemoteDescription({ type: 'offer', sdp: d.sdp });
        for (const c of L.pending.splice(0)) await L.pc.addIceCandidate(c).catch(() => {});
        await L.pc.setLocalDescription(await L.pc.createAnswer());
        this.sendSignal(from, { k: 'a', sdp: L.pc.localDescription.sdp });
      } else if (d.k === 'a' && typeof d.sdp === 'string' && L && !L.dead) {
        await L.pc.setRemoteDescription({ type: 'answer', sdp: d.sdp });
        for (const c of L.pending.splice(0)) await L.pc.addIceCandidate(c).catch(() => {});
      } else if (d.k === 'c' && d.c && L && !L.dead) {
        if (L.pc.remoteDescription) await L.pc.addIceCandidate(d.c).catch(() => {});
        else L.pending.push(d.c);
      }
    } catch (e) {
      if (L) this.fail(from, L);
    }
  }

  /** Qué tipo de camino quedó: directo en la red local, directo por internet o por un TURN. */
  async detectKind(L) {
    try {
      const st = await L.pc.getStats();
      let pair = null;
      st.forEach((r) => { if (r.type === 'transport' && r.selectedCandidatePairId) pair = st.get(r.selectedCandidatePairId); });
      if (!pair) st.forEach((r) => { if (r.type === 'candidate-pair' && r.nominated && r.state === 'succeeded') pair = r; });
      const loc = pair && st.get(pair.localCandidateId), rem = pair && st.get(pair.remoteCandidateId);
      const t = [loc?.candidateType, rem?.candidateType];
      L.kind = t.includes('relay') ? 'turn' : t.every((x) => x === 'host') ? 'red local' : 'internet';
    } catch { /* sin estadísticas */ }
  }

  fail(id, L) {
    if (L.dead) return;
    const was = L.open;
    L.dead = true;
    L.open = false;
    L.failedAt = performance.now();
    clearTimeout(L.timer);
    try { L.pc.close(); } catch { /* ya cerrada */ }
    if (was) this.onChange?.();
  }

  drop(id, silent = false) {
    const L = this.links.get(id);
    if (!L) return;
    this.fail(id, L);
    this.links.delete(id);
    if (!silent) this.onChange?.();
  }

  isOpen(id) {
    const L = this.links.get(id);
    return !!(L && L.open && L.ch.readyState === 'open');
  }

  openIds() {
    return [...this.links.keys()].filter((id) => this.isOpen(id));
  }

  rtt(id) {
    return this.isOpen(id) ? this.links.get(id).rtt : null;
  }

  /** Manda por el canal directo; devuelve false si no hay. */
  sendTo(id, msg) {
    const L = this.links.get(id);
    if (!L || !L.open || L.ch.readyState !== 'open') return false;
    // si el canal está atorado (red saturada), no apilar más estados viejos
    if (L.ch.bufferedAmount > 64 * 1024) return true;
    try { L.ch.send(typeof msg === 'string' ? msg : JSON.stringify(msg)); return true; } catch { return false; }
  }

  ping() {
    const c = performance.now();
    for (const id of this.links.keys()) this.sendTo(id, { t: 'pi', c });
  }

  close() {
    clearInterval(this.pingTimer);
    for (const id of [...this.links.keys()]) this.drop(id, true);
  }
}
