// Motor de Feroz Editor: dibuja cada formato sobre el video en un lienzo de 1080x1920.
// Cada formato es una plantilla fija; plan.json solo dice que texto, imagen o clip va y cuando.
export const W = 1080, H = 1920;
export const SEGURO = { arriba: 250, abajo: 1500, lado: 60 }; // lo de afuera lo tapa Instagram
const cl = (x, a = 0, b = 1) => Math.min(b, Math.max(a, x));
export const CFG = { n: 3, capTam: 1, capY: 0, ganchoTam: 1, subCaja: 'min', resColor: '#FFD84D' };
const SANS = '"Helvetica Neue", Helvetica, Arial, sans-serif';
const easeOut = (k) => 1 - Math.pow(1 - cl(k), 3);
const easeIO = (k) => { k = cl(k); return k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2; };

// Fuentes: las que trae el editor y las que la persona sube a su carpeta "fuentes" (se llaman como el archivo).
export const FUENTES = [{ id: 'Inter' }, { id: 'Montserrat' }, { id: 'Helvetica', css: SANS }, { id: 'Playfair Display', it: 1 }, { id: 'Instrument Serif', it: 1 }];
const PROPIAS = new Set();
export async function cargaFuentes() {
  const L = await fetch('/api/fuentes').then((r) => r.json()).catch(() => []);
  for (const n of Array.isArray(L) ? L : []) {
    const id = n.replace(/\.\w+$/, ''); if (PROPIAS.has(id)) continue;
    try { const f = new FontFace(id, `url("/fuentes/${encodeURIComponent(n)}")`); await f.load(); document.fonts.add(f); PROPIAS.add(id); } catch { /* archivo que no es una fuente */ }
  }
  await Promise.all(FUENTES.filter((f) => !f.css).map((f) => document.fonts.load(`${f.it ? 'italic ' : ''}400 40px "${f.id}"`).catch(() => {})));
  return [...PROPIAS];
}
export const fuentesTodas = () => [...PROPIAS, ...FUENTES.map((f) => f.id)];
const fnt = (id, tam, peso = 400) => { const b = FUENTES.find((f) => f.id === id); return b?.css ? `${peso} ${tam}px ${b.css}` : `${b?.it ? 'italic ' : ''}${peso} ${tam}px "${id}", ${b?.it ? 'serif' : 'sans-serif'}`; };
const elige = (pedida, ...op) => pedida || op.find((o) => PROPIAS.has(o)) || op[op.length - 1]; // la que pidio la persona; si no, la del estilo de la casa si esta subida
export const fuenteHook = (hk, cual) => (cual === 2 ? elige(hk.fuente2, 'optitimes-italic', 'Playfair Display') : cual === 3 ? elige(hk.fuente3 || hk.fuente, 'europa-reg', 'Inter') : elige(hk.fuente, 'europa-med', 'Inter'));

// reloj para los montajes, que no tienen un video principal que marque el tiempo
class Reloj {
  constructor() { this.dur = 1; this.t = 0; this.paused = true; this.b = 0; }
  get currentTime() {
    if (!this.paused) { this.t = (performance.now() - this.b) / 1000; if (this.t >= this.dur) { this.t = 0; this.b = performance.now(); } }
    return this.t;
  }
  set currentTime(v) { this.t = cl(v, 0, Math.max(0, this.dur - 0.001)); this.b = performance.now() - this.t * 1000; }
  play() { this.b = performance.now() - this.t * 1000; this.paused = false; }
  pause() { this.t = this.currentTime; this.paused = true; }
}
const saltar = (el, t) => new Promise((ok) => {
  const d = Math.min(Math.max(0, t), Math.max(0, (el.duration || t) - 0.03)) + 0.0005;
  if (Math.abs(el.currentTime - d) < 0.0001 && el.readyState >= 2) return ok();
  const fin = () => { el.removeEventListener('seeked', fin); ok(); };
  el.addEventListener('seeked', fin); el.currentTime = d; setTimeout(fin, 1500);
});

export function normalizar(plan, formato) { // deja el plan con todos los campos que usa su formato
  const p = plan || { formato };
  p.formato = p.formato || formato || 'basico';
  if (!p.hook) p.hook = { lineas: [...(p.gancho || []), '', '', ''].slice(0, 3), estilo: '', x: 0, y: 0, seg: p.ganchoSeg ?? 3.6 };
  delete p.gancho; delete p.ganchoSeg;
  p.hook.lineas = [...(p.hook.lineas || []), '', '', ''].slice(0, 3);
  for (const k of ['lista', 'apoyos', 'medios', 'clips', 'zooms', 'resaltes']) p[k] = p[k] || [];
  p.hook.fotos = p.hook.fotos || [];
  if (p.formato === 'broll' && p.hook.seg !== 0) p.hook.seg = 0;
  return p;
}

export class Motor {
  constructor(canvas) {
    this.c = canvas; canvas.width = W; canvas.height = H;
    this.x = canvas.getContext('2d');
    this.pc = Object.assign(document.createElement('canvas'), { width: W, height: H });
    this.px = this.pc.getContext('2d');
    this.mc = Object.assign(document.createElement('canvas'), { width: 270, height: 480 });
    this.mx = this.mc.getContext('2d', { willReadFrequently: true });
    this.imgs = {}; this.med = {}; this.cfg = { ...CFG }; this.listo = false; this.cajas = [];
  }

  async cargar(id) {
    this.soltar(); this.id = id;
    const d = await (await fetch('/api/proyecto/' + id)).json();
    if (!d.meta || !d.words) throw new Error('Ese reel no existe o no terminó de procesarse.');
    this.meta = d.meta; this.corte = d.corte; this.subida = d.subida; this.exports = d.exports || [];
    this.montaje = d.meta.tipo === 'montaje';
    this.plan = normalizar(d.plan, this.montaje ? 'broll' : 'basico');
    this.cfg = { ...CFG, ...(d.cfg || {}) };
    this.pal = (d.words.palabras || []).map((p, i) => ({ ...p, i }));
    if (this.montaje) { this.v = new Reloj(); this.cab = { top: 700, cx: W / 2, w: 300, chin: 1000 }; } else {
      const v = this.v = document.createElement('video'); // video cortado + mascara de la persona, lado a lado
      v.src = `/proyectos/${id}/sbs.mp4?${Date.now()}`; v.playsInline = true; v.preload = 'auto'; v.loop = true;
      await new Promise((ok, mal) => { v.onloadeddata = ok; v.onerror = () => mal(new Error('No se pudo abrir el video.')); });
      this.dur = v.duration;
      const c = this.meta.cabeza;
      this.cab = { top: c.top * H, cx: c.cx * W, w: c.w * W, chin: c.menton * H };
    }
    await Promise.all([this.cargarImgs(d.imgs), this.cargarMedios(d.medios)]);
    this.recalc(); this.cancion();
    if (!this.montaje) this.sugerir();
    this.listo = true;
  }

  soltar() { // suelta los videos: en Windows un archivo abierto no se puede reemplazar al volver a cortar
    for (const el of [this.v, ...Object.values(this.med || {}).map((m) => m.el)]) if (el instanceof HTMLVideoElement) { el.pause(); el.removeAttribute('src'); el.load(); }
    if (this.a) { this.a.pause(); this.a.removeAttribute('src'); }
    this.v = null; this.a = null; this.med = {}; this.listo = false;
  }

  async cargarImgs(nombres) {
    this.imgs = {};
    await Promise.all((nombres || []).map((n) => new Promise((ok) => {
      const im = new Image(); im.onload = () => { this.imgs[Number(n.slice(0, 2))] = im; ok(); }; im.onerror = ok;
      im.src = `/proyectos/${this.id}/img/${n}?${Date.now()}`;
    })));
  }
  async cargarMedios(nombres) { // imagenes y clips de apoyo: medios/NN.jpg|png|webp|mp4
    const antes = this.med || {}; this.med = {};
    await Promise.all((nombres || []).map((n) => new Promise((ok) => {
      const k = Number(n.slice(0, 2)), url = `/proyectos/${this.id}/medios/${n}`;
      if (antes[k]?.nombre === n) { this.med[k] = antes[k]; return ok(); }
      if (/\.mp4$/i.test(n)) {
        const el = document.createElement('video'); el.muted = true; el.playsInline = true; el.preload = 'auto'; el.loop = true;
        el.onloadeddata = () => { this.med[k] = { tipo: 'vid', el, nombre: n, w: el.videoWidth, h: el.videoHeight, dur: el.duration }; ok(); };
        el.onerror = ok; el.src = url + '?' + Date.now();
      } else {
        const el = new Image(); el.onload = () => { this.med[k] = { tipo: 'img', el, nombre: n, w: el.width, h: el.height, src: el.src }; ok(); };
        el.onerror = ok; el.src = url + '?' + Date.now();
      }
    })));
  }
  recalc() { // en un montaje la duracion es la suma de los clips
    if (!this.montaje) return;
    let t = 0;
    for (const c of this.plan.clips) { c._t0 = t; t += this.med[c.n] ? Math.max(0.3, c.seg || 2) : 0; c._t1 = t; }
    this.dur = this.v.dur = Math.max(t, 0.5);
  }
  cancion() { // la cancion suena bajita en la vista previa; la mezcla final la hace el programa al exportar
    const c = this.plan.cancion;
    if (!c?.archivo) { if (this.a) this.a.pause(); this.a = null; return; }
    const url = '/canciones/' + encodeURIComponent(c.archivo);
    if (!this.a || this._can !== c.archivo) { this.a?.pause(); this.a = new Audio(url); this.a.loop = true; this._can = c.archivo; }
    this.a.volume = cl(c.vol ?? 0.2, 0, 1);
  }
  sonar() { // mantiene la cancion al paso del video
    const a = this.a, v = this.v; if (!a || !v) return;
    const quiere = (this.plan.cancion.inicio || 0) + v.currentTime;
    if (v.paused || this.exacto) { if (!a.paused) a.pause(); return; }
    if (a.duration && Math.abs((a.currentTime % a.duration) - (quiere % a.duration)) > 0.35) a.currentTime = quiere % a.duration;
    if (a.paused) a.play().catch(() => {});
  }

  sugerir() { // mira que hay detras de donde va el hook y propone el estilo que mejor se lee ahi
    try {
      const k = Object.assign(document.createElement('canvas'), { width: 108, height: 192 }), g = k.getContext('2d', { willReadFrequently: true });
      g.drawImage(this.v, 0, 0, 1080, 1920, 0, 0, 108, 192);
      const y0 = Math.round(cl(this.cab.top - 230, 250, 1300) / 10), d = g.getImageData(14, y0, 80, 20).data;
      let s = 0, s2 = 0, n = d.length / 4;
      for (let i = 0; i < d.length; i += 4) { const l = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2]; s += l; s2 += l * l; }
      const luz = s / n, var_ = Math.sqrt(Math.max(0, s2 / n - luz * luz));
      this.fondoHook = { luz: Math.round(luz), variacion: Math.round(var_) };
      this.sugerido = luz > 150 ? 'caja' : (luz > 85 || var_ > 40) ? 'titular' : 'limpio';
    } catch { this.sugerido = 'titular'; }
  }

  // ---------- que apoyo esta en pantalla en el segundo t ----------
  activos(t) {
    const P = this.pal, out = [];
    if (this.montaje) {
      const c = this.plan.clips.find((c) => this.med[c.n] && t >= c._t0 && t < c._t1);
      if (c) out.push({ item: c, m: this.med[c.n], t0: c._t0, t1: c._t1, modo: 'completo' });
      return out;
    }
    for (const e of this.plan.medios) {
      if (!P[e.de] || e.modo === 'fila') continue;
      const t0 = P[e.de].t0, t1 = Math.min(this.dur, t0 + (e.seg || 2.5));
      if (t >= t0 && t < t1) out.push({ item: e, m: this.med[e.n], t0, t1, modo: e.modo || 'delante' });
    }
    for (const g of this.filas()) { // cada foto entra cuando se nombra; todas se van juntas
      if (t < g.t0 || t >= g.t1) continue;
      g.items.forEach((it, k) => { if (t >= it.t0) out.push({ item: it.e, m: this.med[it.e.n], t0: it.t0, t1: g.t1, modo: 'fila', k, n: g.items.length }); });
    }
    return out;
  }
  filas() { // filas de 2 o 3 fotos sobre la cabeza: los apoyos "fila" que se pisan en el tiempo forman un grupo
    const P = this.pal, G = [];
    const L = this.plan.medios.filter((e) => e.modo === 'fila' && P[e.de]).map((e) => ({ e, t0: P[e.de].t0, fin: Math.min(this.dur, P[e.de].t0 + (e.seg || 3)) })).sort((a, b) => a.t0 - b.t0);
    for (const it of L) {
      const g = G[G.length - 1];
      if (g && g.items.length < 3 && it.t0 < g.t1) { g.items.push(it); g.t1 = Math.max(g.t1, it.fin); } else G.push({ items: [it], t0: it.t0, t1: it.fin });
    }
    return G;
  }
  zoom(t) { // acercamiento suave sobre la cara: entra y sale con curva, sin saltos
    const P = this.pal;
    for (const z of this.plan.zooms || []) {
      if (!P[z.de]) continue;
      const t0 = P[z.de].t0, t1 = Math.min(this.dur, t0 + (z.seg || 3));
      if (t >= t0 && t < t1) return 1 + ((z.k || 1.15) - 1) * Math.min(easeIO((t - t0) / 0.5), easeIO((t1 - t) / 0.5));
    }
    return 1;
  }
  conZoom(pinta) { // el zoom se hace alrededor de la cara para que quede centrada, ni muy arriba ni muy abajo
    const x = this.x, z = this._z || 1;
    if (z === 1) return pinta();
    const cx = this.cab.cx, cy = (this.cab.top + this.cab.chin) / 2;
    x.save(); x.translate(cx, cy); x.scale(z, z); x.translate(-cx, -cy); pinta(); x.restore();
  }
  async alistar(t) { // deja cada video en el cuadro exacto antes de dibujar (para exportar)
    const A = this.activos(t), ps = [];
    if (this.v instanceof HTMLVideoElement) ps.push(saltar(this.v, t)); else this.v.currentTime = t;
    for (const a of A) if (a.m?.tipo === 'vid') ps.push(saltar(a.m.el, (t - a.t0) % a.m.dur));
    await Promise.all(ps);
  }
  seguir(A) { // en vivo: los clips de apoyo corren al paso del video principal
    const act = new Set(A.filter((a) => a.m?.tipo === 'vid').map((a) => a.m.el));
    for (const m of Object.values(this.med)) if (m.tipo === 'vid' && !act.has(m.el) && !m.el.paused) m.el.pause();
    for (const a of A) {
      if (a.m?.tipo !== 'vid') continue;
      const el = a.m.el, q = (this.t - a.t0) % a.m.dur;
      if (Math.abs(el.currentTime - q) > 0.3) el.currentTime = q;
      if (this.v.paused) { if (!el.paused) el.pause(); } else if (el.paused) el.play().catch(() => {});
    }
  }

  dibujar(t) {
    const x = this.x, f = FORMATOS.find((f) => f.id === this.plan.formato) || FORMATOS[0];
    this.t = t = cl(t, 0, this.dur - 0.001);
    let wi = 0; for (let i = 0; i < this.pal.length; i++) if (this.pal[i].t0 <= t) wi = i;
    this.wi = wi; this._p = false; this.cajas = []; this.cajaHook = null;
    x.save(); x.setTransform(1, 0, 0, 1, 0, 0); x.globalAlpha = 1; x.shadowColor = 'transparent';
    x.fillStyle = '#000'; x.fillRect(0, 0, W, H);
    const A = this.activos(t);
    if (!this.exacto) this.seguir(A);
    if (this.montaje) {
      for (const a of A) this.cubrir(a.m);
      if (!this.plan.clips.some((c) => this.med[c.n])) this.aviso('Añade tus clips');
      fraseMontaje(this);
    } else {
      this._z = this.zoom(t); this._tira = null;
      this.conZoom(() => x.drawImage(this.v, 0, 0, 1080, 1920, 0, 0, W, H));
      const fondo = A.find((a) => a.modo === 'completo') || A.find((a) => a.modo === 'detras');
      if (fondo) { // el apoyo ocupa todo el cuadro; si va "detras", la persona queda recortada encima
        if (fondo.m) this.cubrir(fondo.m); else this.marcador(fondo.item.n, 0, 0, W, H);
        if (fondo.modo === 'detras') this.persona(0.62);
      } else if (f.hook) this.tiraHook();
      if (!fondo || fondo.modo !== 'completo') for (const a of A) if (a.modo === 'fila') this.fila(a);
      for (const a of A) if (a.modo === 'delante') this.tarjeta(a);
      f.r?.(this);
      if (f.subs && this.plan.subs !== false && !(f.id === 'yapping' && this.plan.lista.length)) subtitulos(this);
      if (f.hook) hook(this);
    }
    x.restore();
  }

  cubrir(m) { // llena el cuadro recortando lo que sobre
    const k = Math.max(W / m.w, H / m.h), w = m.w * k, h = m.h * k;
    this.x.drawImage(m.el, (W - w) / 2, (H - h) / 2, w, h);
  }
  tarjeta(a) { // imagen o clip flotando delante de la persona; se puede mover arrastrando
    const x = this.x, e = a.item, m = a.m, mw = 520 * (e.tam || 1), mh = 440 * (e.tam || 1);
    const k = m ? Math.min(mw / m.w, mh / m.h) : 1, w = m ? m.w * k : 420, h = m ? m.h * k : 300;
    const cx = W / 2 + (e.x || 0), cy = cl(this.cab.chin + 440, 900, 1500) + (e.y || 0);
    const X = cx - w / 2, Y = cy - h / 2;
    if (m) { x.save(); x.shadowColor = 'rgba(0,0,0,.45)'; x.shadowBlur = 30; x.shadowOffsetY = 8; x.drawImage(m.el, X, Y, w, h); x.restore(); } else this.marcador(e.n, X, Y, w, h);
    this.cajas.push({ item: e, x: X, y: Y, w, h });
  }
  cubreEn(m, X, Y, w, h) { // llena una casilla con la imagen, recortando lo que sobre
    const x = this.x, k = Math.max(w / m.w, h / m.h);
    x.save(); x.beginPath(); x.rect(X, Y, w, h); x.clip();
    x.drawImage(m.el, X + (w - m.w * k) / 2, Y + (h - m.h * k) / 2, m.w * k, m.h * k); x.restore();
  }
  fila(a) { // una foto de la fila de 2 o 3 que va sobre la cabeza
    const x = this.x, n = a.n, w = n >= 3 ? 297 : n === 2 ? 352 : 380, h = n >= 3 ? 345 : n === 2 ? 443 : 440, g = n >= 3 ? 28 : 60;
    const X = (W - (n * w + (n - 1) * g)) / 2 + a.k * (w + g), Y = cl(this.cab.top - h - 70, 190, 700);
    const k = easeOut((this.t - a.t0) / 0.28) * cl((a.t1 - this.t) / 0.18), s = 0.94 + 0.06 * k;
    x.save(); x.globalAlpha = k; x.translate(X + w / 2, Y + h / 2); x.scale(s, s);
    x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 24; x.shadowOffsetY = 6; x.fillStyle = '#111'; x.fillRect(-w / 2, -h / 2, w, h); x.shadowColor = 'transparent';
    if (a.m) this.cubreEn(a.m, -w / 2, -h / 2, w, h); else this.marcador(a.item.n, -w / 2, -h / 2, w, h);
    x.restore();
  }
  tiraHook() { // hook con imagenes: 1 a 3 fotos en una franja arriba, la persona recortada encima y el texto sobre todo
    const hk = this.plan.hook, F = (hk.fotos || []).map((n) => this.med[n]).filter((m) => m?.tipo === 'img').slice(0, 3);
    if (!F.length || (hk.seg > 0 && this.t >= hk.seg)) return;
    const n = F.length, tres = n === 3, mar = tres ? 50 : 0, g = tres ? 10 : 0, y = tres ? 205 : 150, h = tres ? 435 : 700, w = (W - 2 * mar - g * (n - 1)) / n;
    F.forEach((m, i) => this.cubreEn(m, mar + i * (w + g), y, w, h));
    this.recorta(); this.conZoom(() => this.x.drawImage(this.pc, 0, 0));
    this._tira = { y, h };
  }
  recorta() { // deja en this.pc a la persona recortada con su mascara
    if (!this._p) {
      const { mx, px } = this;
      mx.drawImage(this.v, 1080, 0, 540, 960, 0, 0, 270, 480);
      const d = mx.getImageData(0, 0, 270, 480), a = d.data;
      for (let i = 0; i < a.length; i += 4) { a[i + 3] = a[i]; a[i] = a[i + 1] = a[i + 2] = 255; }
      mx.putImageData(d, 0, 0);
      px.globalCompositeOperation = 'copy'; px.drawImage(this.v, 0, 0, 1080, 1920, 0, 0, W, H);
      px.globalCompositeOperation = 'destination-in'; px.drawImage(this.mc, 0, 0, W, H);
      this._p = true;
    }
  }
  persona(s) { // la persona recortada, mas pequena y pegada al borde de abajo
    this.recorta();
    this.x.drawImage(this.pc, W / 2 - this.cab.cx * s, H - H * s, W * s, H * s);
  }
  rr(X, Y, w, h, r) { const x = this.x; x.beginPath(); x.roundRect(X, Y, w, h, r); }
  trozo(n) { const ini = Math.floor(this.wi / n) * n; return this.pal.slice(ini, ini + n); } // las n palabras que se estan diciendo
  marcador(n, X, Y, w, h) { // hueco de una imagen o clip que todavia no se ha subido
    const x = this.x; x.save();
    x.fillStyle = '#1b1826'; x.fillRect(X, Y, w, h);
    x.strokeStyle = '#a97bff'; x.lineWidth = 3; x.setLineDash([14, 10]); x.strokeRect(X + 2, Y + 2, w - 4, h - 4);
    x.fillStyle = '#eeeaf7'; x.font = '600 34px Arial, sans-serif'; x.textAlign = 'center'; x.textBaseline = 'middle';
    x.fillText('Apoyo ' + n, X + w / 2, Y + h / 2);
    x.restore();
  }
  aviso(s) { const x = this.x; x.save(); x.fillStyle = '#a29aaf'; x.font = '500 44px Arial, sans-serif'; x.textAlign = 'center'; x.fillText(s, W / 2, 700); x.restore(); }
}

// ---------- hook de texto: hasta 3 lineas, 4 estilos medidos en reels publicados ----------
// limpio: letra fina, sin caja (fondos oscuros).  titular: negrita con sombra y una 3a linea pequena, tipo "(por menos de 100 usd)".
// caja: negrita blanca sobre caja negra (fondos claros).  sutil: una frase mediana con borde fino (montajes de B-roll).
export const ESTILOS_HOOK = [
  { id: 'editorial', nombre: 'Editorial', desc: 'Dos fuentes: línea pequeña en mayúsculas, palabra grande en serif itálica y un paréntesis.' },
  { id: 'titular', nombre: 'Titular', desc: 'Negrita con sombra y una tercera línea pequeña.' },
  { id: 'limpio', nombre: 'Limpio', desc: 'Letra fina, sin caja. Para fondos oscuros.' },
  { id: 'caja', nombre: 'Caja negra', desc: 'Negrita sobre caja negra. Se lee sobre cualquier fondo.' },
  { id: 'sutil', nombre: 'Sutil', desc: 'Mediana con borde fino. Discreta.' },
];
const HK = {
  limpio: { f: 'Arial, Helvetica, sans-serif', peso: 400, tam: 54, inter: 70, tam3: 44, esp: 0 },
  titular: { f: SANS, peso: 700, tam: 66, inter: 74, tam3: 38, esp: -0.02 },
  caja: { f: SANS, peso: 700, tam: 62, inter: 76, tam3: 38, esp: -0.015 },
  sutil: { f: SANS, peso: 600, tam: 48, inter: 62, tam3: 38, esp: 0 },
};
// editorial: el estilo de la casa. Linea 1 pequena en mayusculas, linea 2 grande en serif italica, linea 3 entre parentesis.
function editorial(M, lineas, cx, base, escala, op) {
  const x = M.x, [a, b, c] = [0, 1, 2].map((i) => String(lineas[i] || '').trim());
  if (!a && !b && !c) return null;
  const T = (s) => (op.mayus === false ? s : s.toUpperCase()), ta = 46 * escala;
  let tb = 150 * escala;
  x.save(); x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  const esp = op.esp ?? 0.03; // espacio entre letras, como parte del tamaño
  const grande = () => { x.font = fnt(fuenteHook(op, 2), tb); x.letterSpacing = (tb * esp * 0.6).toFixed(1) + 'px'; };
  const chica = (cual) => { x.font = fnt(fuenteHook(op, cual), ta, cual === 1 ? 500 : 400); x.letterSpacing = (ta * (esp + 0.04)).toFixed(1) + 'px'; };
  grande(); let wb = b ? x.measureText(T(b)).width : 0;
  if (wb > 990) { tb *= 990 / wb; grande(); wb = 990; }
  chica(1); const wa = a ? x.measureText(T(a)).width : 0;
  chica(3); const wc = c ? x.measureText(c).width : 0;
  if (op.sombra !== false) { x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = 22; x.shadowOffsetY = 3; }
  const ya = base - (b ? tb * 0.9 : 0), yc = base + ta * 1.3;
  if (a) { chica(1); x.fillStyle = op.color || '#fff'; x.fillText(T(a), cx, ya); }
  if (b) { grande(); x.fillStyle = op.color2 || op.color || '#fff'; x.fillText(T(b), cx, base); }
  if (c) { chica(3); x.fillStyle = op.color || '#fff'; x.fillText(c, cx, yc); }
  x.restore();
  const w = Math.max(wa, wb, wc), y0 = (a ? ya - ta : base - tb * 0.8) - 10, y1 = (c ? yc : base) + 24;
  return { x: cx - w / 2 - 24, y: y0, w: w + 48, h: y1 - y0 };
}
function bloqueTexto(M, lineas, estilo, cx, base, escala = 1, op = {}) { // base = linea base de la ultima linea principal
  if (estilo === 'editorial') return editorial(M, lineas, cx, base, escala, op);
  const x = M.x, k = HK[estilo] || HK.titular, tam = k.tam * escala, inter = k.inter * escala;
  const L = lineas.slice(0, 2).map((s) => String(s || '').trim()).filter(Boolean), l3 = String(lineas[2] || '').trim();
  if (!L.length && !l3) return null;
  const fuente = (peso, t) => (op.fuente ? fnt(op.fuente, t, peso) : `${peso} ${t}px ${k.f}`);
  x.save(); x.textAlign = 'center'; x.textBaseline = 'alphabetic';
  x.font = fuente(k.peso, tam); x.letterSpacing = (tam * k.esp).toFixed(1) + 'px';
  let w = Math.max(0, ...L.map((s) => x.measureText(s).width));
  const t3 = k.tam3 * escala;
  if (l3) { x.font = fuente(estilo === 'limpio' ? 400 : 500, t3); x.letterSpacing = '0px'; w = Math.max(w, x.measureText(l3).width); }
  const y0 = base - (L.length ? (L.length - 1) * inter : 0), alto = (L.length ? (L.length - 1) * inter + tam : 0) + (l3 ? t3 * 1.5 : 0);
  const caja = { x: cx - w / 2 - 24, y: y0 - tam - 14, w: w + 48, h: alto + 40 };
  if (estilo === 'caja') { x.fillStyle = '#000'; M.rr(caja.x, caja.y, caja.w, caja.h, 14); x.fill(); }
  const pinta = (s, y) => {
    if (estilo === 'titular') { x.shadowColor = 'rgba(0,0,0,.6)'; x.shadowBlur = 18; x.shadowOffsetY = 3; x.lineJoin = 'round'; x.lineWidth = 3; x.strokeStyle = 'rgba(0,0,0,.35)'; x.strokeText(s, cx, y); }
    else if (estilo === 'sutil') { x.shadowColor = 'rgba(0,0,0,.5)'; x.shadowBlur = 6; x.lineJoin = 'round'; x.lineWidth = 5; x.strokeStyle = 'rgba(0,0,0,.75)'; x.strokeText(s, cx, y); x.shadowColor = 'transparent'; }
    else if (estilo === 'limpio') { x.shadowColor = 'rgba(0,0,0,.22)'; x.shadowBlur = 10; }
    x.fillStyle = op.color || '#fff'; x.fillText(s, cx, y);
  };
  x.font = fuente(k.peso, tam); x.letterSpacing = (tam * k.esp).toFixed(1) + 'px';
  L.forEach((s, i) => pinta(s, y0 + i * inter));
  if (l3) { x.font = fuente(estilo === 'limpio' ? 400 : 500, t3); x.letterSpacing = '0px'; pinta(l3, (L.length ? base : y0) + t3 * 1.45); }
  x.restore();
  return caja;
}
function hook(M) {
  const hk = M.plan.hook;
  if (hk.seg > 0 && M.t >= hk.seg) return;
  const estilo = hk.estilo || M.sugerido || 'titular', l3 = String(hk.lineas[2] || '').trim();
  // justo encima del pelo; si el hook lleva imagenes, centrado sobre la franja
  const base = (M._tira ? cl(M.cab.top - 110, M._tira.y + 200, M._tira.y + M._tira.h * 0.6) : cl(M.cab.top - 28 - (l3 ? 62 : 0), 330, 620)) + (hk.y || 0);
  M.cajaHook = bloqueTexto(M, hk.lineas, estilo, W / 2 + (hk.x || 0), base, M.cfg.ganchoTam, hk);
}
function fraseMontaje(M) { // en un montaje cada clip puede traer su frase; se queda hasta la siguiente
  const C = M.plan.clips, hk = M.plan.hook;
  let s = '';
  for (const c of C) { if (c._t0 > M.t) break; if (String(c.frase || '').trim()) s = c.frase; }
  if (!s) return;
  const partes = String(s).split('\n').slice(0, 2);
  M.cajaHook = bloqueTexto(M, [partes[0], partes[1] || '', ''], hk.estilo || 'sutil', W / 2 + (hk.x || 0), 975 + (hk.y || 0), M.cfg.ganchoTam);
}

// ---------- subtitulos: 1 a 3 palabras, letra fina, sin signos ----------
function subtitulos(M) {
  const x = M.x, ws = M.trozo(Math.min(M.cfg.n, 3)), sz = 62 * M.cfg.capTam;
  if (!ws.length) return;
  const y = cl(M.cab.chin + 165, 1150, H - 420) + M.cfg.capY;
  // todo en minusculas, todo en mayusculas o como se dijo: una sola forma en todo el video
  const caja = M.cfg.subCaja || 'min', R = new Set(M.plan.resaltes || []);
  const T = (s) => { s = s.replace(/[.,;:¿?¡!]/g, ''); return caja === 'may' ? s.toUpperCase() : caja === 'min' ? s.toLowerCase() : s; };
  const normal = `400 ${sz}px ${SANS}`, conRes = M.cfg.subRes !== false; // dos estilos: basicos, o basicos con la palabra resaltada aparte
  // si la palabra resaltada cerraba la frase anterior, esa frase se queda un momento mas: si no, la palabra apenas se alcanza a ver
  const n = Math.min(M.cfg.n, 3), ini = Math.floor(M.wi / n) * n, antes = ini > 0 ? M.pal.slice(Math.max(0, ini - n), ini) : [];
  const WS = conRes && antes.some((p) => R.has(p.i) && M.t - p.t0 < 0.95) ? antes : ws;
  const fuertes = conRes ? WS.filter((p) => R.has(p.i)) : [], base = WS.filter((p) => !fuertes.includes(p));
  x.save(); x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.shadowColor = 'rgba(0,0,0,.55)'; x.shadowBlur = 14;
  x.font = normal; x.letterSpacing = (-sz * 0.04).toFixed(1) + 'px'; x.fillStyle = '#fff';
  if (base.length) x.fillText(base.map((p) => T(p.w)).join(' '), W / 2, y);
  // la palabra resaltada no va dentro de la frase: sale en su propia linea, debajo, y entra subiendo con un fundido cuando se dice
  const dichas = fuertes.filter((p) => M.t >= p.t0);
  if (dichas.length) {
    const k = easeOut((M.t - dichas[0].t0) / 0.35), tam = sz * 1.5;
    x.globalAlpha = k; x.font = fnt(fuenteHook(M.plan.hook, 2), tam); x.letterSpacing = '0px'; x.fillStyle = M.cfg.resColor || '#FFD84D';
    x.fillText(dichas.map((p) => T(p.w)).join(' '), W / 2, y + (base.length ? tam * 0.98 : 0) + (1 - k) * 36);
  }
  x.restore();
}

// ---------- Yapping con lista: el titulo de cada punto sobre el pecho ----------
const YAP = { fuente: 'Arial, Helvetica, sans-serif', etq: 52, etqInter: 60, ancho: 760, etqSeg: 4.6 };
function partir(M, s, size, max) {
  const x = M.x; x.save(); x.font = `400 ${size}px ${YAP.fuente}`;
  const out = []; let l = '';
  for (const w of String(s).split(/\s+/)) { const p = l ? l + ' ' + w : w; if (l && x.measureText(p).width > max) { out.push(l); l = w; } else l = p; }
  if (l) out.push(l);
  x.restore(); return out;
}
function yapping(M) {
  const P = M.pal, t = M.t, x = M.x;
  const yE = cl(M.cab.chin + 215, 1250, H - 420 - YAP.etqInter) + M.cfg.capY, sE = YAP.etq * M.cfg.capTam;
  const L = M.plan.lista.filter((e) => P[e.de]).sort((a, b) => a.de - b.de);
  for (let i = 0; i < L.length; i++) {
    const t0 = P[L[i].de].t0, sig = i < L.length - 1 ? P[L[i + 1].de].t0 : M.dur;
    const t1 = Math.min(t0 + (L[i].seg ?? YAP.etqSeg), sig - 0.4);
    if (t < t0 || t >= t1 || !L[i].texto) continue;
    x.save(); x.font = `400 ${sE}px ${YAP.fuente}`; x.textAlign = 'center'; x.textBaseline = 'alphabetic';
    x.shadowColor = 'rgba(0,0,0,.4)'; x.shadowBlur = 12; x.fillStyle = '#fff';
    partir(M, L[i].texto, sE, YAP.ancho).slice(0, 2).forEach((s, k) => x.fillText(s, W / 2, yE + k * YAP.etqInter));
    x.restore();
  }
}

// ---------- 101: titulo fijo en caja negra + imagen de apoyo pegada debajo ----------
const F101 = { tit: 97, cajaY: 255, cajaH: 128, pad: 16, imgW: 765, imgH: 315 };
function f101(M) {
  const x = M.x, pl = M.plan, P = M.pal, tit = String(pl.titulo || '').trim();
  if (tit) {
    let s = F101.tit * M.cfg.ganchoTam;
    x.save(); x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.letterSpacing = (-s * 0.015).toFixed(1) + 'px';
    x.font = `700 ${s}px ${SANS}`;
    let w = x.measureText(tit).width;
    if (w > 940) { s *= 940 / w; x.letterSpacing = (-s * 0.015).toFixed(1) + 'px'; x.font = `700 ${s}px ${SANS}`; w = 940; }
    const bw = w + F101.pad * 2;
    x.fillStyle = '#000'; M.rr(W / 2 - bw / 2, F101.cajaY, bw, F101.cajaH, 12); x.fill();
    x.fillStyle = '#fff'; x.fillText(tit, W / 2, F101.cajaY + F101.cajaH * 0.73);
    x.restore();
  }
  const A = pl.apoyos.filter((e) => P[e.de]).sort((a, b) => a.de - b.de), y0 = F101.cajaY + F101.cajaH;
  for (let i = 0; i < A.length; i++) {
    const t0 = P[A[i].de].t0, t1 = i < A.length - 1 ? P[A[i + 1].de].t0 : M.dur;
    if (M.t < t0 || M.t >= t1) continue;
    const im = M.imgs[A[i].img];
    if (im) M.cubreEn({ el: im, w: im.width, h: im.height }, W / 2 - F101.imgW / 2, y0, F101.imgW, cl(M.cab.top - y0 - 16, 210, F101.imgH));
    else M.marcador(A[i].img, W / 2 - 240, y0, 480, F101.imgH);
  }
}

// Formatos. Los que no tienen "listo" todavia no estan construidos.
// peloMin: fraccion del alto por debajo de la cual tiene que empezar el pelo (lo de arriba lo ocupa la grafica).
export const FORMATOS = [
  { id: 'basico', corto: 'Raw', nombre: 'Talking Head Raw', listo: 1, hook: 1, subs: 1, peloMin: 0.22, dur: '30-90 s', tomas: '1 o más tomas',
    desc: 'Tú a cámara, limpio: sin pausas ni muletillas, hook de texto arriba, subtítulos y zooms suaves. Sin imágenes.',
    regla: 'Deja aire sobre la cabeza: ahí va el hook de texto.',
    guia: ['Celular parado, a la altura de los ojos.', 'Deja aire sobre la cabeza: el pelo debe empezar más abajo del primer quinto de la pantalla.', 'Si te equivocas, repite la frase completa: me quedo con el último intento.', 'Habla de corrido; las pausas las quito yo.'] },
  { id: 'yapping', corto: 'Con lista', nombre: 'Talking Head con lista', hook: 1, subs: 1, r: yapping, peloMin: 0.22, dur: '45-90 s', tomas: '1 o más tomas',
    desc: 'Tú a cámara contando una lista. Hook arriba y el título de cada punto sobre el pecho.',
    regla: 'Deja aire sobre la cabeza: ahí va el hook de texto.',
    guia: ['Di el número o el nombre de cada punto al empezarlo: ahí entra su título.', 'Deja el pecho libre (sin manos quietas ahí): los títulos van sobre el pecho.', 'Deja aire sobre la cabeza para el hook.', 'Entre 5 y 10 puntos; más de 90 segundos se hace largo.'] },
  { id: 'pro', corto: 'Maxing 101', nombre: 'Maxing 101', listo: 1, hook: 1, subs: 1, medios: 1, peloMin: 0.22, dur: '45-100 s', tomas: '1 toma + imágenes y B-roll',
    desc: 'Tú a cámara con todo: hook con imágenes, filas de fotos tuyas y de Pinterest sobre la cabeza, B-roll a pantalla completa, zooms y palabras resaltadas.',
    regla: 'Deja aire sobre la cabeza y el pecho libre: ahí van el hook y las imágenes.',
    guia: ['Graba la toma a cámara igual que el Básico.', 'Ten listas las imágenes de lo que nombras: una por idea.', 'Graba B-roll vertical de 3 a 5 segundos de lo que cuentas; entra a pantalla completa mientras sigue tu voz.', 'Fondo sencillo: las imágenes van encima y un fondo cargado las pelea.'] },
  { id: 'f101', corto: 'Storytelling', nombre: 'Storytelling Maxing', listo: 1, subs: 1, r: f101, apoyos: 1, peloMin: 0.37, dur: '45-60 s', tomas: '1 toma + imágenes',
    desc: 'Tú a cámara contando algo. Título fijo en caja negra y, debajo, una imagen que cambia con cada idea que vas diciendo.',
    regla: 'Graba con la cabeza baja en el cuadro: arriba van el título y la imagen.',
    guia: ['Cabeza baja en el cuadro: el pelo debe empezar más abajo de un tercio de la pantalla.', 'Una idea cada 2 o 3 segundos, cada una con su imagen.', 'Frases cortas: los subtítulos salen de 1 a 3 palabras.'] },
  { id: 'broll', nombre: 'B-roll con frase', montaje: 1, dur: '10-20 s', tomas: '5-8 clips + canción',
    desc: 'Montaje de tus clips con una frase encima y una canción. Sin hablar a cámara.',
    regla: 'Clips verticales de 2 o 3 segundos cada uno.',
    guia: ['De 5 a 8 clips verticales, 2 o 3 segundos cada uno.', 'La frase es una sola línea corta; puedes cambiarla a mitad del video para el contraste (antes / después).', 'Elige la canción antes de montar: los cortes se sienten mejor si caen con el ritmo.'] },
  { id: 'cta', nombre: 'Tarjetas y CTA', dur: '30-60 s', tomas: '1 toma', desc: 'Tú a cámara con tarjetas de apoyo y cierre «comenta X».', guia: [] },
];
