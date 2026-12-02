import { Motor, FORMATOS, ESTILOS_HOOK, SEGURO, normalizar, W, H } from '/motor.js';

const $ = (s, r = document) => r.querySelector(s);
const h = (html) => { const t = document.createElement('template'); t.innerHTML = html.trim(); return t.content.firstElementChild; };
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const reloj = (t) => `${Math.floor(t / 60)}:${String(Math.floor(t % 60)).padStart(2, '0')}`;
const cl = (x, a, b) => Math.min(b, Math.max(a, x));
const nn = (n) => String(n).padStart(2, '0');
const PASOS = ['Bienvenida', 'Elige el formato', 'Tu video', 'Tus palabras', 'Edición', 'Tu reel'];
const LISTOS = FORMATOS.filter((f) => f.listo);
const fmt = (fid) => FORMATOS.find((f) => f.id === fid) || FORMATOS[0];

const lienzo = document.createElement('canvas');
const M = new Motor(lienzo);
window.M = M;
let modo = 'editor', paso = 0, id = null, formato = LISTOS[0].id, exportando = false, zonas = true, proyectos = [], proc = null;
let canciones = [], pps = 40, tlScroll = 0, guiaDe = LISTOS[0].id;
const vistos = new Set([0]), revisiones = {};

let pendiente = 0;
const guardar = (que, dato) => fetch(`/api/guardar/${id}/${que}`, { method: 'POST', body: JSON.stringify(dato, (k, v) => (k[0] === '_' ? undefined : v), 1) });
const guardarPlan = () => { clearTimeout(pendiente); pendiente = setTimeout(() => guardar('plan', M.plan), 250); };
const cerca = (t) => { let k = 0, d = Infinity; M.pal.forEach((p, i) => { const e = Math.abs(p.t0 - t); if (e < d) { d = e; k = i; } }); return k; };
const t0de = (i) => M.pal[i]?.t0 || 0;

async function abrir(pid) {
  await M.cargar(pid);
  id = pid; formato = fmt(M.plan.formato).id;
  history.replaceState(null, '', '?p=' + pid);
}
function cerrar() { M.soltar(); id = null; history.replaceState(null, '', location.pathname); }
async function listar() {
  [proyectos, canciones] = await Promise.all([fetch('/api/proyectos').then((r) => r.json()).catch(() => []), fetch('/api/canciones').then((r) => r.json()).catch(() => [])]);
}
async function recargarMedios() { await M.cargarMedios((await (await fetch('/api/proyecto/' + id)).json()).medios); M.recalc(); }

function bucle() {
  if (M.listo && !exportando && lienzo.isConnected) {
    const t = M.v.currentTime;
    M.dibujar(t); M.sonar();
    const b = $('#barra'); if (b && document.activeElement !== b) b.value = 1000 * t / M.dur;
    const r = $('#reloj'); if (r) r.textContent = `${reloj(t)} / ${reloj(M.dur)}`;
    const p = $('#play'); if (p) p.textContent = M.v.paused ? '▶' : '❚❚';
    const c = $('#cabezal'); if (c) {
      c.style.left = t * pps + 'px';
      const s = c.closest('.tl-scroll');
      if (!M.v.paused && s && (t * pps < s.scrollLeft || t * pps > s.scrollLeft + s.clientWidth - 40)) s.scrollLeft = Math.max(0, t * pps - 60);
    }
  } else if (M.a && !M.a.paused && !lienzo.isConnected) M.a.pause();
  requestAnimationFrame(bucle);
}

// arrastrar sobre el video: mueve el hook o una imagen de apoyo
lienzo.addEventListener('pointerdown', (ev) => {
  if (!M.listo || exportando) return;
  const r = lienzo.getBoundingClientRect(), k = W / r.width, px = (ev.clientX - r.left) * k, py = (ev.clientY - r.top) * k;
  const dentro = (c) => c && px >= c.x && px <= c.x + c.w && py >= c.y && py <= c.y + c.h;
  const tarj = [...M.cajas].reverse().find(dentro), obj = tarj ? tarj.item : dentro(M.cajaHook) ? M.plan.hook : null;
  if (!obj) return;
  ev.preventDefault(); lienzo.setPointerCapture(ev.pointerId);
  const x0 = obj.x || 0, y0 = obj.y || 0;
  const mueve = (e) => { obj.x = Math.round(x0 + (e.clientX - ev.clientX) * k); obj.y = Math.round(y0 + (e.clientY - ev.clientY) * k); };
  const fin = () => { lienzo.removeEventListener('pointermove', mueve); lienzo.removeEventListener('pointerup', fin); guardarPlan(); };
  lienzo.addEventListener('pointermove', mueve); lienzo.addEventListener('pointerup', fin);
});

// el reel en vivo, con los controles y las zonas que tapa Instagram
function visor() {
  const d = h(`<div class="visor"><div class="phone vivo"></div>
    <div class="ctrl"><button class="btn" id="play" aria-label="Reproducir o pausar">▶</button><input type="range" id="barra" min="0" max="1000" value="0" aria-label="Posición"><time id="reloj"></time></div>
    <label class="casilla"><input type="checkbox" id="zonas" ${zonas ? 'checked' : ''}>Ver lo que tapa Instagram</label></div>`);
  const ph = $('.phone', d); ph.append(lienzo);
  const Z = ['top', 'bottom', 'side l', 'side r'].map((c) => h(`<div class="zone ${c}"></div>`));
  Z.forEach((z) => { z.hidden = !zonas; ph.append(z); });
  $('#play', d).onclick = () => (M.v.paused ? M.v.play() : M.v.pause());
  $('#barra', d).oninput = (e) => { M.v.currentTime = M.dur * e.target.value / 1000; };
  $('#zonas', d).onchange = (e) => { zonas = e.target.checked; Z.forEach((z) => (z.hidden = !zonas)); };
  return d;
}
const falta = (titulo) => {
  const p = h(`<section class="step"><div class="say"><h2>${titulo}</h2><p>Primero sube lo que grabaste. Con eso lo transcribo, lo corto y te lo muestro editado.</p></div>
    <div class="row"><button class="btn main">Subir mi video</button></div></section>`);
  $('.btn', p).onclick = () => ir(2);
  return p;
};

// ---------- Asistente de rodaje ----------
function vRodaje() {
  const f = fmt(guiaDe);
  const p = h(`<section class="step"><div class="say"><h2>¿Qué vas a grabar?</h2>
    <p>Elige el formato y te digo cómo grabarlo para que la edición salga a la primera.</p></div>
    <div class="chips"></div>
    <div class="check" style="margin-top:18px"><div class="safe"><div class="phone"><div class="person" style="height:${f.id === 'f101' ? 52 : 62}%"></div>
        <div class="zone top">botones de arriba</div><div class="zone bottom">texto y botones</div><div class="zone side l"></div><div class="zone side r"></div></div>
        <p class="legend">Lo rayado lo tapa Instagram. Tu cara y tus textos van fuera de ahí.</p></div>
      <div class="clips"><article class="clip"><header><b>${esc(f.nombre)}</b><code>${f.dur} · ${f.tomas}</code></header>
        <p class="why">${esc(f.desc)}</p><ol class="guia">${f.guia.map((g) => `<li>${esc(g)}</li>`).join('')}</ol></article>
        <div class="row" style="justify-content:flex-start"><button class="btn main" id="editar">Ya grabé, vamos a editarlo</button></div>
        <article class="clip"><header><b>Lo que viene</b><span class="pronto">Pronto</span></header>
          <p class="why">Prueba de encuadre antes de grabar, banco de B-roll y grabar desde el celular conectado.</p></article>
      </div></div></section>`);
  for (const x of LISTOS) {
    const b = h(`<button class="chip ${x.id === guiaDe ? 'on' : ''}">${esc(x.nombre)}</button>`);
    b.onclick = () => { guiaDe = x.id; pintar(); };
    $('.chips', p).append(b);
  }
  $('#editar', p).onclick = () => { modo = 'editor'; if (!M.listo || M.plan.formato !== guiaDe) { cerrar(); formato = guiaDe; } ir(2); };
  return p;
}

// ---------- 1. Bienvenida ----------
function vBienvenida() {
  const p = h(`<section class="step"><div class="say"><h2>¿Qué editamos hoy?</h2>
    <p>Eliges un formato, subes lo que grabaste y te lo devuelvo editado. Tú solo cuentas la historia.</p></div>
    <div class="profile">
      <div class="kv"><span>Formatos listos</span>${LISTOS.map((f) => esc(f.nombre)).join(' · ')}</div>
      <div class="kv"><span>Entrega</span>MP4 de 1080 × 1920, con la voz nivelada y revisado</div>
      <div class="kv"><span>Lo que hago</span>Transcribo, quito pausas y repeticiones, y monto el formato</div>
      <div class="kv"><span>Reels en este equipo</span>${proyectos.length} · ${canciones.length} canción(es) en el banco</div>
    </div>
    <div class="row" style="margin-top:20px"><button class="btn main" id="empezar">Empezar un reel</button></div>
    <div class="reels" ${proyectos.length ? '' : 'hidden'}><h4>Seguir con uno que ya subiste</h4></div></section>`);
  $('#empezar', p).onclick = () => { cerrar(); ir(1); };
  for (const r of proyectos) {
    const b = h(`<button class="reel"><b>${esc(r.id)}</b><small>${esc(fmt(r.formato).nombre)} · ${reloj(r.dur)}</small><small>${r.exports ? 'Exportado' : 'Sin exportar'}</small></button>`);
    b.onclick = async () => { b.disabled = true; try { await abrir(r.id); ir(4); } catch (e) { b.disabled = false; alert(e.message); } };
    $('.reels', p).append(b);
  }
  return p;
}

// ---------- 2. Formato ----------
const MAQUETA = {
  basico: '<div class="hook"><b>Tu hook</b><br>en dos líneas</div><div class="person"></div><div class="cap">dos o tres palabras</div>',
  yapping: '<div class="hook"><b>Tu hook</b><br>de texto</div><div class="person"></div><div class="cap">1. Título del punto</div>',
  pro: '<div class="hook"><b>Tu hook</b></div><div class="person"></div><div class="apoyo" style="top:58%;left:30%;right:30%;height:16%">imagen</div><div class="cap" style="bottom:45%">lo que dices</div>',
  f101: '<div class="tit">Tema 101</div><div class="apoyo">imagen</div><div class="person" style="height:52%"></div><div class="cap">dos palabras</div>',
  broll: '<div class="broll"></div><div class="frase">una frase encima</div>',
  cta: '<div class="tarjeta">tarjeta de apoyo</div><div class="person"></div><div class="cap">comenta «X»</div>',
};
const MUESTRA = { // lo que se pinta sobre tu video para que veas el formato antes de llenar nada
  basico: (p) => p, yapping: (p) => { if (!p.lista.length) p.lista = [{ de: cerca(0.8), texto: '1. Título del punto' }]; return p; },
  pro: (p) => { if (!p.medios.length) p.medios = [{ de: cerca(0.5), n: 99, modo: 'delante', seg: 5 }]; return p; },
  f101: (p) => { p.titulo = p.titulo || 'Tema 101'; if (!p.apoyos.length) p.apoyos = [{ de: 0, img: 99 }]; return p; },
};
async function miniaturas(p) { // cada formato dibujado sobre un cuadro de tu propio video
  if (!M.listo || M.montaje) return;
  const real = M.plan, estaba = M.v.currentTime, t = Math.min(1.2, M.dur / 2);
  M.v.pause(); exportando = true; M.exacto = true;
  try {
    await M.alistar(t);
    for (const c of p.querySelectorAll('canvas[data-id]')) {
      const pl = normalizar(structuredClone(real)); pl.formato = c.dataset.id;
      if (!pl.hook.lineas.some((s) => s.trim())) pl.hook.lineas = ['TU HOOK DE TEXTO', 'EN DOS LÍNEAS', '(y un detalle)'];
      M.plan = MUESTRA[c.dataset.id](pl); M.dibujar(t);
      c.getContext('2d').drawImage(M.c, 0, 0, c.width, c.height);
    }
  } finally { M.plan = real; M.exacto = false; exportando = false; M.v.currentTime = estaba; }
}
// Los formatos se agrupan por familia; al tocar una tarjeta se abre un pop-up con sus estilos y un video de muestra.
const GRUPOS = [
  { id: 'talking', nombre: 'Talking Head', ids: ['basico', 'pro', 'yapping'], maq: 'basico', dur: '30-100 s', tomas: '3 estilos', desc: 'Tú hablando a cámara. Elige el estilo: básico, con apoyos o con lista.' },
  { id: 'f101', nombre: '101', ids: ['f101'], maq: 'f101' },
  { id: 'broll', nombre: 'B-roll con frase', ids: ['broll'], maq: 'broll' },
  { id: 'cta', nombre: 'Tarjetas y CTA', ids: ['cta'], maq: 'cta' },
];
const PREVIA = { basico: 'Hecho con Feroz Editor', pro: 'Reel de referencia de @arjuvm', yapping: 'Reel de referencia de @arjuvm', f101: 'Reel de referencia de @arjuvm', broll: 'Reel de referencia de @arjuvm' };
let sobreMiVideo = false;
function elegir(f) { // deja ese formato elegido; false si la persona se arrepiente
  if (M.listo && f.id !== M.plan.formato) {
    if (!!f.montaje !== M.montaje) { if (!confirm(f.montaje ? 'B-roll con frase es un montaje aparte, sin tu video a cámara. ¿Empiezo uno nuevo?' : 'Este formato parte de un video tuyo hablando. ¿Empiezo uno nuevo?')) return false; cerrar(); }
    else { M.plan.formato = f.id; guardar('plan', M.plan); }
  }
  formato = f.id; return true;
}
function popFormato(g) {
  document.querySelector('.modal')?.remove();
  const vivo = M.listo && !M.montaje && g.ids.every((i) => !fmt(i).montaje);
  const real = vivo && sobreMiVideo;
  const m = h(`<div class="modal" role="dialog" aria-modal="true" aria-label="${esc(g.nombre)}"><div class="modal-caja">
    <header><div><h2>${esc(g.nombre)}</h2><p>${g.ids.length > 1 ? 'Elige un estilo' : 'Así se ve este formato'}</p></div>
      ${vivo ? `<label class="casilla"><input type="checkbox" id="mio" ${real ? 'checked' : ''}>Verlo sobre mi video</label>` : ''}
      <button class="cierra" aria-label="Cerrar">✕</button></header>
    <div class="estilos n${g.ids.length}"></div></div></div>`);
  const cierra = () => { m.remove(); document.removeEventListener('keydown', tecla); };
  const tecla = (e) => { if (e.key === 'Escape') cierra(); };
  for (const i of g.ids) {
    const f = fmt(i);
    const c = h(`<button class="estilo ${i === formato ? 'sel' : ''}"><div class="phone">${real ? `<canvas width="270" height="480" data-id="${i}"></canvas>`
      : PREVIA[i] ? `<video src="/previas/${i}.mp4" autoplay loop muted playsinline></video>` : MAQUETA[i]}</div>
      <h3>${esc(f.corto || f.nombre)}</h3><p>${esc(f.desc)}</p>
      <div class="meta"><span>${f.dur} · ${f.tomas}</span><span>${real ? 'Tu video con textos de ejemplo' : PREVIA[i] || ''}</span></div></button>`);
    $('video', c)?.addEventListener('error', (e) => { e.target.replaceWith(h(`<div>${MAQUETA[i]}</div>`)); });
    c.onclick = () => { if (elegir(f)) { cierra(); pintar(); } };
    $('.estilos', m).append(c);
  }
  $('.cierra', m).onclick = cierra;
  m.onclick = (e) => { if (e.target === m) cierra(); };
  if (vivo) $('#mio', m).onchange = (e) => { sobreMiVideo = e.target.checked; popFormato(g); };
  document.addEventListener('keydown', tecla);
  document.body.append(m);
  if (real) setTimeout(() => miniaturas(m), 30);
}
function vFormato() {
  const p = h(`<section class="step"><div class="say"><h2>Elige el formato</h2>
    <p>Cada uno tiene su plantilla fija: tú pones el contenido, el formato pone el diseño. Toca uno para ver cómo queda.</p></div>
    <div class="formats" role="list"></div>
    <div class="row" style="margin-top:20px"><button class="btn main" id="seguir">Seguir con ${esc(fmt(formato).nombre)}</button></div></section>`);
  for (const g of GRUPOS) {
    const f = fmt(g.ids[0]), listo = g.ids.some((i) => fmt(i).listo), mio = g.ids.includes(formato);
    const c = h(`<button class="card ${mio ? 'sel' : ''}" role="listitem" ${listo ? '' : 'disabled'}><div class="phone">${MAQUETA[g.maq]}</div>
      <h3>${esc(g.nombre)}</h3>${listo ? '' : '<span class="pronto">Pronto</span>'}${mio && g.ids.length > 1 ? `<span class="elegido">${esc(fmt(formato).corto)}</span>` : ''}
      <p>${esc(g.desc || f.desc)}</p><div class="meta"><span>${g.dur || f.dur}</span><span>${g.tomas || f.tomas}</span></div></button>`);
    c.onclick = () => popFormato(g);
    $('.formats', p).append(c);
  }
  $('#seguir', p).onclick = () => ir(M.listo ? 4 : 2);
  return p;
}

// ---------- 3. Tu video ----------
const FASES = [['subir', 'Subir lo que grabaste'], ['preparar', 'Pasarlo a vertical 1080 × 1920 y unir las tomas'], ['transcribir', 'Transcribir tu voz y proponer el corte'], ['cara', 'Ubicar tu cara y cortar el video']];
function subir(lista) {
  const F = [...(lista || [])].filter((f) => f.type.startsWith('video/') || /\.(mov|mp4|m4v)$/i.test(f.name)).sort((a, b) => a.name.localeCompare(b.name, 'es', { numeric: true }));
  if (!F.length) return;
  const base = F[0].name.replace(/\.[^.]+$/, '').normalize('NFD').replace(/[^\w-]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 30) || 'reel';
  const pid = `${base}-${Date.now().toString(36)}`, total = F.reduce((s, f) => s + f.size, 0);
  cerrar();
  proc = { id: pid, fase: 'subir', pct: 0, error: '', nombre: F.length > 1 ? `${F.length} tomas` : F[0].name };
  pintar();
  let hecho = 0;
  const una = (k) => {
    const x = new XMLHttpRequest();
    x.open('PUT', `/api/subir/${pid}?formato=${formato}&parte=${k}&de=${F.length}&nombre=${encodeURIComponent(F[k].name)}`);
    x.upload.onprogress = (e) => { proc.pct = (hecho + e.loaded) / total; const t = $('#pct'); if (t) t.textContent = Math.round(proc.pct * 100) + ' %'; };
    x.onerror = () => { proc.error = 'No se pudo subir el video.'; pintar(); };
    x.onload = () => {
      if (x.status !== 200) { let m = 'No se pudo subir el video.'; try { m = JSON.parse(x.responseText).error || m; } catch {} proc.error = m; return pintar(); }
      hecho += F[k].size;
      if (k + 1 < F.length) return una(k + 1);
      proc.fase = 'preparar'; pintar(); vigilar();
    };
    x.send(F[k]);
  };
  una(0);
}
async function vigilar() {
  const p = proc; if (!p) return;
  const e = await (await fetch('/api/estado/' + p.id)).json().catch(() => null);
  if (proc !== p) return;
  if (e?.fase === 'error') { p.error = e.error || 'Falló el proceso.'; return pintar(); }
  if (e?.fase === 'listo') {
    try { await abrir(p.id); } catch (err) { p.error = err.message; return pintar(); }
    proc = null; await listar(); return pintar();
  }
  if (e && e.fase !== p.fase && FASES.some(([k]) => k === e.fase)) { p.fase = e.fase; pintar(); }
  setTimeout(vigilar, 1500);
}
function vProceso() {
  const k = FASES.findIndex(([f]) => f === proc.fase);
  const p = h(`<section class="step"><div class="say"><h2>${proc.error ? 'No pude con ese video' : 'Preparando tu video'}</h2>
    <p>${proc.error ? esc(proc.error) : `Estoy trabajando en <b>${esc(proc.nombre)}</b>. Tarda varios minutos; puedes dejar esta ventana abierta.`}</p></div>
    <div class="tasks">${FASES.map(([f, n], i) => `<div class="task ${proc.error ? '' : i < k ? 'done' : i === k ? 'run' : ''}"><i class="ic"></i>${n}<time ${f === 'subir' ? 'id="pct"' : ''}>${f === 'subir' && i === k ? Math.round(proc.pct * 100) + ' %' : ''}</time></div>`).join('')}</div>
    <div class="row" style="margin-top:20px" ${proc.error ? '' : 'hidden'}><button class="btn main">Probar con otro video</button></div></section>`);
  $('.btn', p).onclick = () => { proc = null; pintar(); };
  return p;
}
function vSubir() {
  const f = fmt(formato);
  if (f.montaje) {
    const p = h(`<section class="step"><div class="say"><h2>Montaje de B-roll</h2>
      <p>Este formato no parte de un video hablando: armas el reel con tus clips, una frase y una canción. ${esc(f.regla)}</p></div>
      <div class="row"><button class="btn main">Empezar el montaje</button></div><p class="aviso mal" style="text-align:center;margin-top:10px"></p></section>`);
    $('.btn', p).onclick = async () => {
      const pid = 'montaje-' + Date.now().toString(36), r = await fetch('/api/nuevo/' + pid, { method: 'POST' });
      if (!r.ok) { $('.aviso', p).textContent = 'No se pudo crear el montaje.'; return; }
      await abrir(pid); await listar(); ir(4);
    };
    return p;
  }
  const p = h(`<section class="step"><div class="say"><h2>Sube lo que grabaste</h2>
    <p>Formato <b>${esc(f.nombre)}</b>. ${esc(f.regla)}</p></div>
    <label class="drop"><b>Suelta tu video aquí</b>o haz clic para elegirlo. MP4 o MOV.<br>¿Lo grabaste en varias tomas? Súbelas todas juntas: las uno en orden de nombre y me quedo con el último intento de cada frase.<input type="file" accept="video/*,.mov,.mp4,.m4v" multiple hidden></label></section>`);
  const d = $('.drop', p);
  $('input', d).onchange = (e) => subir(e.target.files);
  d.ondragover = (e) => { e.preventDefault(); d.classList.add('sobre'); };
  d.ondragleave = () => d.classList.remove('sobre');
  d.ondrop = (e) => { e.preventDefault(); d.classList.remove('sobre'); subir(e.dataTransfer.files); };
  return p;
}
function vRevision() {
  if (M.montaje) {
    const p = h(`<section class="step"><div class="say"><h2>Montaje de B-roll</h2><p>Los clips, la frase y la canción se ponen en el paso de edición.</p></div>
      <div class="row"><button class="btn main">Ir a la edición</button><button class="btn" id="otro">Empezar otro</button></div></section>`);
    $('.btn', p).onclick = () => ir(4); $('#otro', p).onclick = () => { cerrar(); pintar(); };
    return p;
  }
  const f = fmt(formato), c = M.meta.cabeza, s = M.subida;
  const T = [], por = [];
  let nivel = 'ok';
  const sube = (n) => { if (n === 'bad' || nivel === 'ok') nivel = n; };
  if (s) {
    if (s.h > s.w) T.push(['v', '✓ Vertical']);
    else { T.push(['w', '! Grabado en horizontal']); sube('warn'); por.push('Lo grabaste en horizontal: recorté el centro para dejarlo vertical. La próxima vez graba con el celular parado.'); }
  }
  if (c.top >= f.peloMin) T.push(['v', '✓ Aire sobre la cabeza']);
  else { T.push(['x', '✗ Cabeza muy arriba']); sube('bad'); por.push(`${f.regla} Tu pelo empieza al ${Math.round(c.top * 100)} % del alto y este formato necesita que empiece del ${Math.round(f.peloMin * 100)} % hacia abajo: aleja el celular o súbelo un poco.`); }
  if (c.cx > 0.38 && c.cx < 0.62) T.push(['v', '✓ Centrado']);
  else { T.push(['w', '! Descentrado']); sube('warn'); por.push('Quedaste hacia un lado. Los textos van centrados, así que se pueden ver corridos respecto a tu cara.'); }
  const PILL = { ok: 'Sirve', warn: 'Sirve, con ojo', bad: 'Repetir' };
  const p = h(`<section class="step"><div class="say"><h2>Revisé tu video</h2>
    <p>Miro que el encuadre le sirva al formato <b>${esc(f.nombre)}</b> antes de editar. La luz y el audio todavía no los reviso.</p></div>
    <div class="check"><div class="safe"></div>
      <div class="clips"><article class="clip">
        <header><b>${s?.tomas > 1 ? `${s.tomas} tomas unidas` : 'Toma principal'}</b><code>${esc(s?.nombre || id)} · ${reloj(M.corte?.dur || M.dur)}</code><span class="pill ${nivel}">${PILL[nivel]}</span></header>
        <div class="tests">${T.map(([k, t]) => `<span class="${k}">${t}</span>`).join('')}</div>
        ${por.map((t) => `<p class="why">${esc(t)}</p>`).join('')}
      </article>
      <div class="row" style="justify-content:flex-start"><button class="btn main" id="sig">Seguir a tus palabras</button><button class="btn" id="otro">Subir otro video</button></div></div></div></section>`);
  $('.safe', p).append(visor(), h('<p class="legend">Lo rayado lo tapa Instagram. Tu cara y tus textos van fuera de ahí.</p>'));
  $('#sig', p).onclick = () => ir(3);
  $('#otro', p).onclick = () => { cerrar(); pintar(); };
  return p;
}
const vVideo = () => (proc ? vProceso() : M.listo ? vRevision() : vSubir());

// ---------- 4. Tus palabras ----------
function vPalabras() {
  if (!M.listo) return falta('Esto fue lo que dijiste');
  if (M.montaje) {
    const p = h(`<section class="step"><div class="say"><h2>Sin palabras</h2><p>El montaje de B-roll no lleva voz: no hay nada que transcribir ni cortar.</p></div><div class="row"><button class="btn main">Ir a la edición</button></div></section>`);
    $('.btn', p).onclick = () => ir(4); return p;
  }
  const MOTIVO = { muletilla: 'muletilla', repetida: 'toma repetida', sonido: 'sonido sin palabras', silencio: 'silencio', manual: 'quitada a mano' };
  const p = h(`<section class="step"><div class="say"><h2>Esto fue lo que dijiste</h2>
    <p>Quito pausas, muletillas y tomas repetidas. Tus palabras quedan como las dijiste: no escribo ni cambio nada. Haz clic en una palabra para quitarla o devolverla.</p></div>
    <div class="words">
      <div class="stat"><div><strong>${reloj(M.corte?.dur || M.meta.crudo || M.dur)}</strong><small>crudo</small></div><span class="arrow">→</span><div><strong>${reloj(M.dur)}</strong><small>reel</small></div></div>
      <div class="transcript"></div>
      <div class="keys"><span><s>tachado</s> = sale del video</span><span><i style="background:var(--bad-soft)">rojo</i> = toma repetida</span><span id="res"></span></div>
      <div class="row"><button class="btn main" id="aplica" disabled>Aplicar el corte</button><button class="btn" id="deshace" disabled>Deshacer cambios</button><button class="btn" id="sig">Seguir a la edición</button></div>
      <p class="aviso" id="est" style="text-align:center;margin-top:10px"></p>
    </div></section>`);
  const c = $('.transcript', p);
  $('#sig', p).onclick = () => ir(4);
  if (!M.corte) { c.textContent = M.pal.map((w) => w.w).join(' '); return p; }
  const E = M.corte.palabras, antes = E.map((w) => w.q);
  const resumen = () => {
    const cambios = E.filter((w, i) => w.q !== antes[i]).length;
    $('#res', p).textContent = cambios ? `${cambios} cambio(s) sin aplicar` : '';
    $('#aplica', p).disabled = $('#deshace', p).disabled = !cambios;
  };
  const spans = E.map((w, i) => {
    const s = h(`<span>${esc(w.s ? '[sonido]' : w.w)}</span>`);
    s._pinta = () => { s.className = (w.q ? 'q ' + w.q : '') + (w.s ? ' son' : ''); s.title = `${reloj(w.t0)} del crudo` + (w.q ? ` · ${MOTIVO[w.q] || w.q}` : ''); };
    s.onclick = () => { w.q = w.q ? '' : (antes[i] || 'manual'); s._pinta(); resumen(); };
    s._pinta(); c.append(s, ' ');
    return s;
  });
  $('#deshace', p).onclick = () => { E.forEach((w, i) => { w.q = antes[i]; }); spans.forEach((s) => s._pinta()); resumen(); };
  $('#aplica', p).onclick = async () => {
    p.querySelectorAll('.btn').forEach((b) => (b.disabled = true));
    $('#est', p).className = 'aviso'; $('#est', p).textContent = 'Cortando el video… tarda unos minutos.';
    clearTimeout(pendiente); await guardar('plan', M.plan);
    const corte = M.corte, pid = id; M.soltar();
    const r = await fetch('/api/corte/' + pid, { method: 'POST', body: JSON.stringify(corte, null, 1) }).catch(() => null);
    const j = r ? await r.json().catch(() => ({})) : {};
    await abrir(pid).catch(() => {});
    pintar();
    if (!r?.ok) { $('#est').className = 'aviso mal'; $('#est').textContent = 'No se pudo cortar: ' + (j.error || 'sin conexión con el programa'); }
  };
  resumen();
  return p;
}

// ---------- 5. Edición ----------
const deslizador = (k, nombre, min, max, paso) => `<label>${nombre}<input type="range" data-cfg="${k}" min="${min}" max="${max}" step="${paso}" value="${M.cfg[k]}"></label>`;
const chipsEstilo = (actual, sugerido) => `<div class="chips izq">${ESTILOS_HOOK.map((e) => `<button class="chip ${e.id === actual ? 'on' : ''}" data-est="${e.id}" title="${esc(e.desc)}">${e.nombre}${e.id === sugerido ? ' <em>recomendado</em>' : ''}</button>`).join('')}</div>`;
async function subeMedio(n, f) {
  if (!f || !(f.type.startsWith('image/') || f.type.startsWith('video/'))) return false;
  const r = await fetch(`/api/medio/${id}/${nn(n)}`, { method: 'PUT', headers: { 'content-type': f.type }, body: f });
  if (!r.ok) return false;
  await recargarMedios(); return true;
}
const miniMedio = (m) => (m ? (m.tipo === 'img' ? `style="background-image:url('${m.src}')"` : 'class="clipv"') : '');

function campoHook(p) {
  const hk = M.plan.hook, actual = hk.estilo || M.sugerido || 'titular';
  const d = h(`<div class="campo"><h4>Hook de texto</h4>
    <p class="aviso">Dos líneas y, si quieres, una tercera pequeña entre paréntesis. Arrástralo sobre el video para moverlo. ${M.fondoHook ? `El fondo ahí arriba es ${M.fondoHook.luz > 150 ? 'claro' : M.fondoHook.luz > 85 ? 'medio' : 'oscuro'}: por eso recomiendo ese estilo.` : ''}</p>
    <label>Línea 1<input type="text" data-l="0" value="${esc(hk.lineas[0])}" placeholder="Ej.: 10/10 Mejoras masculinas"></label>
    <label>Línea 2<input type="text" data-l="1" value="${esc(hk.lineas[1])}" placeholder="Ej.: que optimizan tu vida"></label>
    <label>Línea 3, pequeña<input type="text" data-l="2" value="${esc(hk.lineas[2])}" placeholder="Ej.: (por menos de 100 usd)"></label>
    <label>Aspecto del texto</label>${chipsEstilo(actual, M.sugerido)}
    <div class="dos"><label>Se queda <b id="segV"></b><input type="range" id="seg" min="0" max="10" step="0.2" value="${hk.seg}"></label>
      <div class="row" style="justify-content:flex-start"><button class="btn mini" id="centra">Volver a centrarlo</button></div></div></div>`);
  d.querySelectorAll('[data-l]').forEach((i) => (i.oninput = () => { hk.lineas[i.dataset.l] = i.value; guardarPlan(); }));
  d.querySelectorAll('[data-est]').forEach((b) => (b.onclick = () => { hk.estilo = b.dataset.est; guardarPlan(); d.querySelectorAll('[data-est]').forEach((o) => o.classList.toggle('on', o === b)); }));
  const seg = () => { $('#segV', d).textContent = hk.seg > 0 ? `${hk.seg.toFixed(1)} s` : 'todo el video'; };
  $('#seg', d).oninput = (e) => { hk.seg = Number(e.target.value); seg(); guardarPlan(); };
  $('#seg', d).onchange = () => pintar();
  $('#centra', d).onclick = () => { hk.x = hk.y = 0; guardarPlan(); };
  seg(); p.append(d);
}
function campoLista(p) {
  const pl = M.plan;
  const b = h(`<div class="campo"><h4>Lista de puntos</h4>
    <p class="aviso">El título de cada punto aparece sobre tu pecho cuando empiezas a decirlo. Pon el video donde arranca el punto y añádelo; luego lo mueves en la línea de tiempo. Sin puntos, salen subtítulos.</p>
    <div class="filas"></div><div class="row" style="justify-content:flex-start"><button class="btn" id="mas">Añadir punto aquí</button></div></div>`);
  pl.lista.sort((x, y) => x.de - y.de).forEach((e, i) => {
    const f = h(`<div class="fila"><button class="t" title="Ir a este momento">${reloj(t0de(e.de))}</button><input type="text" value="${esc(e.texto)}" placeholder="${i + 1}. Título del punto"><button class="x" aria-label="Quitar punto">✕</button></div>`);
    $('.t', f).onclick = () => { M.v.currentTime = t0de(e.de) + 0.05; };
    $('input', f).oninput = (ev) => { e.texto = ev.target.value; guardarPlan(); };
    $('.x', f).onclick = () => { pl.lista.splice(pl.lista.indexOf(e), 1); guardarPlan(); pintar(); };
    $('.filas', b).append(f);
  });
  $('#mas', b).onclick = () => { M.v.pause(); pl.lista.push({ de: M.wi, texto: '' }); guardarPlan(); pintar(); };
  p.append(b);
}
function campoMedios(p) {
  const pl = M.plan;
  const b = h(`<div class="campo"><h4>Imágenes y B-roll</h4>
    <p class="aviso">Lo que complementa lo que dices. Pon el video donde nombras algo y añade su imagen o su clip. <b>Delante</b>: flota sobre tu pecho y se puede arrastrar. <b>Detrás</b>: llena la pantalla y tú quedas recortado encima. <b>Pantalla completa</b>: se ve solo el B-roll mientras sigue tu voz.</p>
    <div class="filas"></div><div class="row" style="justify-content:flex-start"><label class="btn">Añadir imagen o B-roll aquí<input type="file" accept="image/*,video/*" hidden id="mas"></label><span class="aviso" id="estM"></span></div></div>`);
  pl.medios.sort((x, y) => x.de - y.de).forEach((e) => {
    const m = M.med[e.n];
    const f = h(`<div class="fila cuatro"><button class="t" title="Ir a este momento">${reloj(t0de(e.de))}</button>
      <label class="mini-img ${m ? 'llena' : ''}"><i ${miniMedio(m)}></i><input type="file" accept="image/*,video/*" hidden></label>
      <select aria-label="Dónde va">${[['delante', 'Delante de ti'], ['detras', 'Detrás de ti'], ['completo', 'Pantalla completa']].map(([k, n]) => `<option value="${k}" ${k === (e.modo || 'delante') ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <button class="x" aria-label="Quitar">✕</button></div>`);
    $('.t', f).onclick = () => { M.v.currentTime = t0de(e.de) + 0.05; };
    $('input', f).onchange = async (ev) => { if (await subeMedio(e.n, ev.target.files[0])) pintar(); };
    $('select', f).onchange = (ev) => { e.modo = ev.target.value; guardarPlan(); };
    $('.x', f).onclick = async () => { pl.medios.splice(pl.medios.indexOf(e), 1); guardarPlan(); await fetch(`/api/medio/${id}/${nn(e.n)}`, { method: 'DELETE' }); await recargarMedios(); pintar(); };
    $('.filas', b).append(f);
  });
  $('#mas', b).onchange = async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    M.v.pause(); const de = M.wi;
    let n = 1; while (pl.medios.some((e) => e.n === n)) n++;
    $('#estM', b).textContent = f.type.startsWith('video/') ? 'Preparando el clip…' : 'Subiendo…';
    if (n > 99 || !(await subeMedio(n, f))) { $('#estM', b).textContent = 'No se pudo subir.'; return; }
    const esVid = f.type.startsWith('video/');
    pl.medios.push({ de, n, modo: esVid ? 'completo' : 'delante', seg: esVid ? Math.min(4, M.med[n]?.dur || 3) : 2.5 }); guardarPlan(); pintar();
  };
  p.append(b);
}
function campo101(p) {
  const pl = M.plan;
  const a = h(`<div class="campo"><h4>Título</h4>
    <p class="aviso">Va en la caja negra de arriba todo el video. Corto: «Tema 101».</p>
    <label>Título<input type="text" id="tit" value="${esc(pl.titulo || '')}" placeholder="Ej.: Testosterona 101"></label></div>`);
  $('#tit', a).oninput = (e) => { pl.titulo = e.target.value; guardarPlan(); };
  const b = h(`<div class="campo"><h4>Imágenes de apoyo</h4>
    <p class="aviso">Una imagen por idea, pegada debajo del título. Pon el video donde empieza la idea y añade la imagen; se queda hasta la siguiente. Lo normal es cambiar cada 2 o 3 segundos.</p>
    <div class="filas"></div><div class="row" style="justify-content:flex-start"><label class="btn">Añadir imagen aquí<input type="file" accept="image/*" hidden id="mas"></label></div></div>`);
  const subeImg = async (n, f) => {
    if (!f || !f.type.startsWith('image/')) return false;
    await fetch(`/api/img/${id}/${nn(n)}`, { method: 'PUT', headers: { 'content-type': f.type }, body: f });
    await M.cargarImgs((await (await fetch('/api/proyecto/' + id)).json()).imgs);
    return true;
  };
  pl.apoyos.sort((x, y) => x.de - y.de).forEach((e) => {
    const im = M.imgs[e.img];
    const f = h(`<div class="fila"><button class="t" title="Ir a este momento">${reloj(t0de(e.de))}</button>
      <label class="mini-img ${im ? 'llena' : ''}"><i ${im ? `style="background-image:url('${im.src}')"` : ''}></i>${im ? 'Cambiar imagen' : 'Falta la imagen: clic para subirla'}<input type="file" accept="image/*" hidden></label>
      <button class="x" aria-label="Quitar imagen">✕</button></div>`);
    $('.t', f).onclick = () => { M.v.currentTime = t0de(e.de) + 0.05; };
    $('input', f).onchange = async (ev) => { if (await subeImg(e.img, ev.target.files[0])) pintar(); };
    $('.x', f).onclick = async () => { pl.apoyos.splice(pl.apoyos.indexOf(e), 1); guardarPlan(); await fetch(`/api/img/${id}/${nn(e.img)}`, { method: 'DELETE' }); delete M.imgs[e.img]; pintar(); };
    $('.filas', b).append(f);
  });
  $('#mas', b).onchange = async (ev) => {
    M.v.pause(); const de = M.wi;
    let n = 1; while (pl.apoyos.some((e) => e.img === n)) n++;
    if (n > 99 || !(await subeImg(n, ev.target.files[0]))) return;
    pl.apoyos.push({ de, img: n }); guardarPlan(); pintar();
  };
  p.append(a, b);
}
function campoClips(p) {
  const pl = M.plan, hk = pl.hook;
  const b = h(`<div class="campo"><h4>Tus clips</h4>
    <p class="aviso">Van en este orden, uno detrás del otro. Cada uno dura lo que pongas (2 o 3 segundos es lo normal). Escribe la frase en el clip donde empieza: se queda hasta que otro clip traiga otra frase.</p>
    <div class="filas"></div><div class="row" style="justify-content:flex-start"><label class="btn">Añadir clips<input type="file" accept="video/*,image/*" multiple hidden id="mas"></label><span class="aviso" id="estM"></span></div></div>`);
  pl.clips.forEach((e, i) => {
    const m = M.med[e.n];
    const f = h(`<div class="fila clipf"><span class="t">${i + 1}</span><span class="mini-img ${m ? 'llena' : ''}"><i ${miniMedio(m)}></i></span>
      <label class="corto">Segundos<input type="number" min="0.3" max="${m?.tipo === 'vid' ? m.dur.toFixed(1) : 15}" step="0.1" value="${e.seg}"></label>
      <input type="text" value="${esc(e.frase || '')}" placeholder="Frase desde este clip (opcional)">
      <button class="x" aria-label="Quitar clip">✕</button></div>`);
    $('input[type=number]', f).onchange = (ev) => { e.seg = cl(Number(ev.target.value) || 2, 0.3, 30); M.recalc(); guardarPlan(); pintar(); };
    $('input[type=text]', f).oninput = (ev) => { e.frase = ev.target.value; guardarPlan(); };
    $('.x', f).onclick = async () => { pl.clips.splice(i, 1); M.recalc(); guardarPlan(); await fetch(`/api/medio/${id}/${nn(e.n)}`, { method: 'DELETE' }); await recargarMedios(); pintar(); };
    $('.filas', b).append(f);
  });
  $('#mas', b).onchange = async (ev) => {
    const F = [...ev.target.files].sort((x, y) => x.name.localeCompare(y.name, 'es', { numeric: true }));
    for (let k = 0; k < F.length; k++) {
      let n = 1; while (pl.clips.some((e) => e.n === n)) n++;
      $('#estM', b).textContent = `Preparando clip ${k + 1} de ${F.length}…`;
      if (n > 99 || !(await subeMedio(n, F[k]))) continue;
      pl.clips.push({ n, seg: Math.round(10 * Math.min(2.5, M.med[n]?.dur || 2.5)) / 10, frase: '' });
    }
    M.recalc(); guardarPlan(); pintar();
  };
  const e = h(`<div class="campo"><h4>Aspecto de la frase</h4><p class="aviso">Arrastra la frase sobre el video para moverla.</p>${chipsEstilo(hk.estilo || 'sutil', 'sutil')}</div>`);
  e.querySelectorAll('[data-est]').forEach((x) => (x.onclick = () => { hk.estilo = x.dataset.est; guardarPlan(); e.querySelectorAll('[data-est]').forEach((o) => o.classList.toggle('on', o === x)); }));
  p.append(b, e);
}
function campoCancion(p) {
  const pl = M.plan, c = pl.cancion || {};
  const d = h(`<div class="campo"><h4>Canción</h4>
    <p class="aviso">${M.montaje ? 'Es el sonido del montaje.' : 'Suena bajita debajo de tu voz; al exportar nivelo la voz.'} ${canciones.length ? '' : 'El banco de canciones está vacío: sube una y queda guardada para los siguientes reels.'}</p>
    <div class="dos"><label>Del banco<select id="can"><option value="">Sin canción</option>${canciones.map((n) => `<option ${n === c.archivo ? 'selected' : ''}>${esc(n)}</option>`).join('')}</select></label>
      <label>Volumen<input type="range" id="vol" min="0.05" max="1" step="0.05" value="${c.vol ?? (M.montaje ? 1 : 0.2)}"></label></div>
    <div class="dos"><label>Empieza en el segundo<input type="number" id="ini" min="0" step="0.5" value="${c.inicio || 0}"></label>
      <div class="row" style="justify-content:flex-start"><label class="btn mini">Subir una canción al banco<input type="file" accept=".mp3,.m4a,.wav,audio/*" hidden id="subeCan"></label><span class="aviso" id="estC"></span></div></div></div>`);
  const pon = () => { pl.cancion = $('#can', d).value ? { archivo: $('#can', d).value, vol: Number($('#vol', d).value), inicio: Number($('#ini', d).value) || 0 } : null; M.cancion(); guardarPlan(); };
  $('#can', d).onchange = () => { pon(); pintar(); };
  $('#vol', d).oninput = $('#ini', d).onchange = pon;
  $('#subeCan', d).onchange = async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    const nombre = f.name.replace(/[/\\:*?"<>|]/g, '-');
    const r = await fetch('/api/cancion/' + encodeURIComponent(nombre), { method: 'PUT', body: f });
    if (!r.ok) { $('#estC', d).textContent = (await r.json().catch(() => ({}))).error || 'No se pudo subir.'; return; }
    await listar(); pl.cancion = { archivo: nombre, vol: M.montaje ? 1 : 0.2, inicio: 0 }; M.cancion(); guardarPlan(); pintar();
  };
  p.append(d);
}

// Linea de tiempo: cada texto, imagen y clip es un bloque que se arrastra y se pega a las palabras.
function lineaTiempo() {
  const pl = M.plan, f = fmt(pl.formato), P = M.pal;
  const d = h(`<div class="tl"><div class="tl-top"><h4>Línea de tiempo</h4>
    <span class="aviso">Arrastra un bloque para moverlo y estira su borde derecho para que dure más. ${M.montaje ? '' : 'Todo se pega a tus palabras. '}Clic en la regla para ir a ese momento.</span>
    <span class="zoom"><button class="btn mini" data-z="0.7" aria-label="Alejar">−</button><button class="btn mini" data-z="1.4" aria-label="Acercar">+</button></span></div>
    <div class="tl-cuerpo"><div class="tl-nombres"></div><div class="tl-scroll"><div class="tl-in"><div class="tl-regla"></div><i id="cabezal"></i></div></div></div></div>`);
  const inn = $('.tl-in', d), sc = $('.tl-scroll', d), regla = $('.tl-regla', d), nombres = $('.tl-nombres', d);
  inn.style.width = Math.ceil(M.dur * pps) + 20 + 'px';
  const paso = [0.5, 1, 2, 5, 10, 15, 30, 60].find((s) => s * pps >= 56) || 60;
  for (let t = 0; t <= M.dur; t += paso) regla.append(h(`<span style="left:${t * pps}px">${paso < 1 ? t.toFixed(1) : reloj(t)}</span>`));
  nombres.append(h('<span class="reg"></span>'));
  const ir = (ev) => { M.v.currentTime = cl((ev.clientX - inn.getBoundingClientRect().left) / pps, 0, M.dur - 0.01); };
  regla.onclick = ir;

  const pistas = [];
  const hk = pl.hook, finHook = () => (hk.seg > 0 ? Math.min(hk.seg, M.dur) : M.dur);
  if (f.hook) pistas.push(['Hook', [{ t0: () => 0, t1: finHook, texto: () => hk.lineas.filter((s) => s.trim()).join(' · ') || 'Hook vacío', cls: 'hook',
    estirar: (t) => { hk.seg = t >= M.dur - 0.3 ? 0 : Math.max(0.6, Math.round(t * 10) / 10); } }]]);
  if (f.id === 'yapping') {
    const L = () => pl.lista.filter((e) => P[e.de]).sort((a, b) => a.de - b.de);
    pistas.push(['Puntos', pl.lista.map((e) => ({ t0: () => t0de(e.de), texto: () => e.texto || 'Punto sin título', cls: 'punto',
      t1: () => { const l = L(), i = l.indexOf(e), sig = i < l.length - 1 ? t0de(l[i + 1].de) : M.dur; return Math.min(t0de(e.de) + (e.seg ?? 4.6), sig - 0.4); },
      mover: (t) => { e.de = cerca(t); }, estirar: (t) => { e.seg = Math.max(0.8, t - t0de(e.de)); } }))]);
  }
  if (f.medios) pistas.push(['Apoyos', pl.medios.map((e) => ({ t0: () => t0de(e.de), t1: () => Math.min(M.dur, t0de(e.de) + (e.seg || 2.5)), cls: 'apoyo ' + (e.modo || 'delante'), med: M.med[e.n],
    texto: () => ({ delante: 'Delante', detras: 'Detrás', completo: 'Completa' }[e.modo || 'delante']),
    mover: (t) => { e.de = cerca(t); }, estirar: (t) => { e.seg = Math.max(0.5, t - t0de(e.de)); } }))]);
  if (f.apoyos) {
    const A = () => pl.apoyos.filter((e) => P[e.de]).sort((a, b) => a.de - b.de);
    pistas.push(['Imágenes', pl.apoyos.map((e) => ({ t0: () => t0de(e.de), cls: 'apoyo', med: M.imgs[e.img] && { tipo: 'img', src: M.imgs[e.img].src }, texto: () => '',
      t1: () => { const l = A(), i = l.indexOf(e); return i < l.length - 1 ? t0de(l[i + 1].de) : M.dur; }, mover: (t) => { e.de = cerca(t); } }))]);
  }
  if (M.montaje) pistas.push(['Clips', pl.clips.filter((c) => M.med[c.n]).map((c, i) => ({ t0: () => c._t0, t1: () => c._t1, cls: 'apoyo completo', med: M.med[c.n], texto: () => `${i + 1}${c.frase ? ' · ' + c.frase : ''}`,
    estirar: (t) => { c.seg = cl(Math.round((t - c._t0) * 10) / 10, 0.3, M.med[c.n].tipo === 'vid' ? M.med[c.n].dur : 30); M.recalc(); } }))]);
  if (pl.cancion?.archivo) pistas.push(['Canción', [{ t0: () => 0, t1: () => M.dur, cls: 'cancion', texto: () => '♪ ' + pl.cancion.archivo }]]);

  const todos = [];
  const coloca = () => {
    inn.style.width = Math.ceil(M.dur * pps) + 20 + 'px';
    for (const [el, b] of todos) { el.style.left = b.t0() * pps + 'px'; el.style.width = Math.max(10, (b.t1() - b.t0()) * pps - 2) + 'px'; $('span', el).textContent = b.texto(); }
  };
  for (const [nombre, bloques] of pistas) {
    nombres.append(h(`<span>${nombre}</span>`));
    const fila = h('<div class="tl-pista"></div>');
    for (const b of bloques) {
      const el = h(`<div class="blq ${b.cls} ${b.mover ? 'mueve' : ''}" ${b.med?.tipo === 'img' ? `style="background-image:linear-gradient(#0009,#0009),url('${b.med.src}')"` : ''}><span></span>${b.estirar ? '<i class="asa"></i>' : ''}</div>`);
      el.onpointerdown = (ev) => {
        const estira = ev.target.classList.contains('asa');
        if (!estira && !b.mover) { M.v.currentTime = b.t0() + 0.05; return; }
        ev.preventDefault(); el.setPointerCapture(ev.pointerId);
        const dx0 = ev.clientX - inn.getBoundingClientRect().left - b.t0() * pps; let movio = false;
        el.onpointermove = (e) => {
          if (Math.abs(e.clientX - ev.clientX) < 3 && !movio) return;
          movio = true; const xx = e.clientX - inn.getBoundingClientRect().left;
          (estira ? b.estirar : b.mover)(cl((estira ? xx : xx - dx0) / pps, 0, M.dur)); coloca();
        };
        el.onpointerup = () => { el.onpointermove = el.onpointerup = null; if (movio) { guardarPlan(); tlScroll = sc.scrollLeft; pintar(); } else M.v.currentTime = b.t0() + 0.05; };
      };
      todos.push([el, b]); fila.append(el);
    }
    inn.append(fila);
  }
  if (P.length) { // tus palabras, para ver donde cae cada cosa
    nombres.append(h('<span>Palabras</span>'));
    const fila = h('<div class="tl-pista pal"></div>');
    fila.innerHTML = P.map((w) => `<b style="left:${w.t0 * pps}px;width:${Math.max(4, (w.t1 - w.t0) * pps - 1)}px">${esc(w.w)}</b>`).join('');
    fila.onclick = ir; inn.append(fila);
  }
  coloca();
  d.querySelectorAll('[data-z]').forEach((b) => (b.onclick = () => { const c = (sc.scrollLeft + sc.clientWidth / 2) / pps; pps = cl(pps * Number(b.dataset.z), 8, 240); tlScroll = Math.max(0, c * pps - sc.clientWidth / 2); pintar(); }));
  sc.onscroll = () => { tlScroll = sc.scrollLeft; };
  setTimeout(() => { sc.scrollLeft = tlScroll; }, 0);
  return d;
}

function vEdicion() {
  if (!M.listo) return falta('Editando tu reel');
  const f = fmt(M.plan.formato);
  const p = h(`<section class="step"><div class="say"><h2>Editando tu reel</h2>
    <p>Formato <b>${esc(f.nombre)}</b>. El diseño es fijo; tú pones el contenido. Lo que cambies se ve en vivo y se guarda solo.</p></div>
    <div class="render"><div class="izq"></div><div class="campos"></div></div><div class="tl-hueco"></div>
    <div class="row" style="margin-top:20px"><button class="btn main" id="sig">Me gusta, exporta</button></div></section>`);
  $('.izq', p).append(visor());
  const c = $('.campos', p);
  if (f.hook) campoHook(c);
  if (f.id === 'yapping') campoLista(c);
  if (f.medios) campoMedios(c);
  if (f.id === 'f101') campo101(c);
  if (M.montaje) campoClips(c);
  campoCancion(c);
  if (!M.montaje) c.append(h(`<div class="campo"><h4>Ajustes</h4><div class="dos">${deslizador('ganchoTam', f.id === 'f101' ? 'Tamaño del título' : 'Tamaño del hook', 0.7, 1.3, 0.05)}${deslizador('capTam', 'Tamaño del texto de abajo', 0.7, 1.4, 0.05)}</div>${deslizador('capY', 'Altura del texto de abajo', -250, 250, 10)}</div>`));
  else c.append(h(`<div class="campo"><h4>Ajustes</h4>${deslizador('ganchoTam', 'Tamaño de la frase', 0.7, 1.6, 0.05)}</div>`));
  p.querySelectorAll('[data-cfg]').forEach((r) => (r.oninput = () => { M.cfg[r.dataset.cfg] = Number(r.value); guardar('cfg', M.cfg); }));
  $('.tl-hueco', p).append(lineaTiempo());
  $('#sig', p).onclick = () => ir(5);
  return p;
}

// ---------- 6. Tu reel ----------
// render determinista: deja cada cuadro exacto, lo dibuja, lo codifica aqui (WebCodecs) y lo manda por lotes al programa
async function renderizar(nombre, avance = () => {}) {
  const fps = 30, n = Math.floor(M.dur * fps), base = `/api/render/${id}/${nombre}/`;
  clearTimeout(pendiente); await guardar('plan', M.plan);
  exportando = true; M.exacto = true; M.v.pause(); M.sonar();
  try {
    let r = await fetch(base + 'inicio', { method: 'POST', body: JSON.stringify({ fps, dur: n / fps }) }); if (!r.ok) throw new Error('no se pudo iniciar');
    let cola = [], lote = 0, errEnc = null;
    const enc = new VideoEncoder({ output: (c) => { const b = new Uint8Array(c.byteLength); c.copyTo(b); cola.push(b); }, error: (e) => { errEnc = e; } });
    enc.configure({ codec: 'avc1.640032', width: W, height: H, bitrate: 24e6, framerate: fps, avc: { format: 'annexb' } });
    const enviar = async () => {
      if (!cola.length) return; const blob = new Blob(cola); cola = []; const k0 = lote++;
      for (let k = 0; ; k++) {
        try { r = await fetch(base + 'frame?f=' + k0, { method: 'POST', body: blob }); if (r.ok) break; } catch (e) { if (k >= 4) throw e; }
        if (k >= 4) throw new Error('falló el envío del lote ' + k0); await new Promise((ok) => setTimeout(ok, 300));
      }
    };
    for (let f = 0; f < n; f++) {
      await M.alistar(f / fps); M.dibujar(f / fps);
      const vf = new VideoFrame(M.c, { timestamp: Math.round(f * 1e6 / fps), duration: Math.round(1e6 / fps) });
      enc.encode(vf, { keyFrame: f % 60 === 0 }); vf.close();
      while (enc.encodeQueueSize > 3) await new Promise((ok) => setTimeout(ok, 8));
      if (errEnc) throw errEnc;
      if (f % 30 === 29) await enviar();
      if (f % 5 === 0) avance(f / n);
    }
    await enc.flush(); await enviar(); enc.close();
    r = await fetch(base + 'fin', { method: 'POST' }); const j = await r.json(); if (!r.ok) throw new Error(j.error || 'ffmpeg');
    return j.url;
  } finally { exportando = false; M.exacto = false; }
}
window.renderizar = renderizar;
async function revisar(nombre) { // revision del MP4 que salio + que el hook no quede debajo de los botones de Instagram
  const R = await (await fetch(`/api/revision/${id}/${nombre}?dur=${(Math.floor(M.dur * 30) / 30).toFixed(3)}`)).json().catch(() => []);
  const estaba = M.v.currentTime; M.dibujar(0.3); const c = M.cajaHook; M.v.currentTime = estaba;
  if (c) {
    const fuera = c.y < SEGURO.arriba || c.y + c.h > SEGURO.abajo || c.x < SEGURO.lado || c.x + c.w > W - SEGURO.lado;
    R.push({ ok: fuera ? 'ojo' : 'ok', texto: 'El texto queda fuera de lo que tapa Instagram', detalle: fuera ? 'Parte del hook cae en la zona de botones. Muévelo en Edición.' : '' });
  }
  revisiones[id + '/' + nombre] = R; return R;
}
function vReel() {
  if (!M.listo) return falta('Tu reel');
  const f = fmt(M.plan.formato), archivo = f.id + '.mp4', hay = M.exports.includes(archivo), R = revisiones[id + '/' + f.id];
  const mal = R?.filter((r) => r.ok !== 'ok').length;
  const p = h(`<section class="step"><div class="say"><h2>${hay ? 'Tu reel está listo' : 'Exporta tu reel'}</h2>
    <p>Se arma cuadro a cuadro a 1080 × 1920 y 30 cuadros por segundo, con la voz nivelada${M.plan.cancion?.archivo ? ' y la canción' : ''}. Al terminar lo reviso entero.</p></div>
    <div class="deliver"><div class="izq"></div><div>
      <div class="out sel"><b>MP4</b><span>${esc(id)} · ${esc(f.nombre)} · ${reloj(M.dur)} · 1080 × 1920</span></div>
      <progress id="prog" value="0" max="1" hidden></progress>
      <p class="aviso" id="est">${hay ? `Guardado en <code>proyectos/${esc(id)}/export/${archivo}</code>` : ''}</p>
      <div class="row" style="justify-content:flex-start;margin:12px 0">
        <button class="btn main" id="exp">${hay ? 'Volver a exportar' : 'Exportar MP4'}</button>
        <a class="btn" href="/proyectos/${esc(id)}/export/${archivo}?${Date.now()}" target="_blank" ${hay ? '' : 'hidden'}>Abrir el MP4</a>
        <button class="btn" id="rev" ${hay ? '' : 'hidden'}>Revisar el MP4</button>
        <button class="btn" id="otro">Hacer otro reel</button></div>
      ${R ? `<div class="campo"><h4>Revisión final · ${mal ? `${mal} cosa(s) para mirar` : 'todo en orden'}</h4>${R.map((r) => `<div class="chk ${r.ok}"><i>${{ ok: '✓', ojo: '!', mal: '✗' }[r.ok]}</i><div><b>${esc(r.texto)}</b>${r.detalle ? `<span>${esc(r.detalle)}</span>` : ''}</div></div>`).join('')}</div>` : ''}
    </div></div></section>`);
  $('.izq', p).append(visor());
  $('#otro', p).onclick = () => { cerrar(); ir(1); };
  const bloquea = (s) => p.querySelectorAll('button.btn').forEach((b) => (b.disabled = s));
  $('#rev', p).onclick = async () => { bloquea(true); $('#est', p).textContent = 'Revisando el MP4…'; await revisar(f.id); pintar(); };
  $('#exp', p).onclick = async () => {
    bloquea(true); $('#prog', p).hidden = false; $('#est', p).className = 'aviso';
    try {
      await renderizar(f.id, (k) => { $('#prog', p).value = k; $('#est', p).textContent = `Exportando… ${Math.round(k * 100)} %`; });
      $('#est', p).textContent = 'Revisando el MP4…';
      M.exports = (await (await fetch('/api/proyecto/' + id)).json()).exports; await revisar(f.id); await listar(); pintar();
    } catch (e) { $('#est', p).className = 'aviso mal'; $('#est', p).textContent = 'No se pudo exportar: ' + e.message; bloquea(false); }
  };
  return p;
}

// ---------- ventana ----------
const VISTAS = [vBienvenida, vFormato, vVideo, vPalabras, vEdicion, vReel];
function ir(i) { paso = Math.max(0, Math.min(PASOS.length - 1, i)); vistos.add(paso); pintar(); }
function pintar() {
  const y = window.scrollY, ed = modo === 'editor';
  document.querySelectorAll('.modos button').forEach((b) => b.classList.toggle('on', b.dataset.m === modo));
  $('.foot').hidden = !ed; $('.progress').hidden = !ed;
  const T = $('#tabs'); T.innerHTML = '';
  PASOS.forEach((n, i) => {
    const b = h(`<button class="tab ${i === paso ? 'on' : ''} ${vistos.has(i) ? 'seen' : ''}" type="button" ${i === paso ? 'aria-current="step"' : ''}><em>${i + 1}</em>${n}</button>`);
    b.onclick = () => ir(i); T.append(b);
  });
  $('#crumb').textContent = ed ? PASOS[paso] : 'Guía de grabación';
  $('#saved').textContent = `${vistos.size} de ${PASOS.length} pasos`;
  $('#fill').style.width = `${100 * vistos.size / PASOS.length}%`;
  $('#prev').disabled = paso === 0;
  $('#next').textContent = paso === PASOS.length - 1 ? 'Volver al inicio' : 'Siguiente';
  $('#reelAct').textContent = id ? `${id} · ${fmt(M.plan.formato).nombre}` : '';
  $('#paso').replaceChildren(ed ? VISTAS[paso]() : vRodaje());
  window.scrollTo(0, y);
}
document.querySelectorAll('.modos button').forEach((b) => (b.onclick = () => { modo = b.dataset.m; if (M.listo) M.v.pause(); pintar(); }));
$('#prev').onclick = () => ir(paso - 1);
$('#next').onclick = () => ir(paso === PASOS.length - 1 ? 0 : paso + 1);
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select') || exportando || modo !== 'editor') return;
  if (e.key === 'ArrowRight') ir(paso + 1);
  if (e.key === 'ArrowLeft') ir(paso - 1);
  if (e.key === ' ' && M.listo && lienzo.isConnected) { e.preventDefault(); M.v.paused ? M.v.play() : M.v.pause(); }
});

await listar();
const inicial = new URLSearchParams(location.search).get('p');
if (inicial) { try { await abrir(inicial); paso = 4; vistos.add(4); } catch { history.replaceState(null, '', location.pathname); } }
pintar(); bucle();
