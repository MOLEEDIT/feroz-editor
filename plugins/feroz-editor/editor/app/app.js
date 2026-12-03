import { Motor, FORMATOS, ESTILOS_HOOK, SEGURO, normalizar, W, H, cargaFuentes, fuentesTodas, fuenteHook } from '/motor.js';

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
let banco = [], canciones = [], pps = 40, tlScroll = 0, guiaDe = LISTOS[0].id;
const vistos = new Set([0]), revisiones = {};

let pendiente = 0, cortando = false;
const SIN_ = (k, v) => (k[0] === '_' ? undefined : v);
const ocupado = () => cortando || exportando;
// mientras se corta el video no hay reel cargado: guardar ahi escribiria un plan vacio encima del bueno
const guardar = (que, dato) => (cortando && que === 'plan') ? Promise.resolve() : fetch(`/api/guardar/${id}/${que}`, { method: 'POST', body: JSON.stringify(dato, SIN_, 1) });
const guardarPlan = () => { clearTimeout(pendiente); pendiente = setTimeout(() => guardar('plan', M.plan), 250); };
const cerca = (t) => { let k = 0, d = Infinity; M.pal.forEach((p, i) => { const e = Math.abs(p.t0 - t); if (e < d) { d = e; k = i; } }); return k; };
const t0de = (i) => M.pal[i]?.t0 || 0;

async function abrir(pid) {
  for (;;) { // si el programa todavia esta cortando este reel (p. ej. se recargo la pagina), se espera
    const e = await fetch('/api/estado/' + pid).then((r) => r.json()).catch(() => ({}));
    if (e.fase !== 'cortar') break;
    if (!cortando) $('#paso').replaceChildren(h(`<section class="step"><div class="say"><h2>Cortando el video…</h2><p>Tarda unos minutos. No cierres esta página: se actualiza sola cuando termine y tu edición sigue guardada.</p></div></section>`));
    await new Promise((ok) => setTimeout(ok, 2000));
  }
  await M.cargar(pid);
  id = pid; formato = fmt(M.plan.formato).id;
  history.replaceState(null, '', '?p=' + pid);
}
function cerrar() { M.soltar(); id = null; history.replaceState(null, '', location.pathname); }
async function listar() {
  [proyectos, canciones, banco] = await Promise.all(['proyectos', 'canciones', 'banco'].map((q) => fetch('/api/' + q).then((r) => r.json()).then((x) => (Array.isArray(x) ? x : [])).catch(() => [])));
}
async function recargarMedios() { await M.cargarMedios((await (await fetch('/api/proyecto/' + id)).json()).medios); M.recalc(); }

function bucle() {
  if (M.listo && !exportando && lienzo.isConnected) {
    let t = M.v.currentTime;
    const salta = !M.v.paused && M.corte?._pend?.find(([a, b]) => t >= a && t < b - 0.03); // lo marcado para cortar ya no se oye
    if (salta) { t = Math.min(salta[1], M.dur - 0.02); M.v.currentTime = t; }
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
  { id: 'raw', nombre: 'Talking Head Raw', ids: ['basico'], maq: 'basico' },
  { id: 'maxing', nombre: 'Maxing 101', ids: ['pro'], maq: 'pro' },
  { id: 'story', nombre: 'Storytelling Maxing', ids: ['f101'], maq: 'f101' },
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
      <div class="keys"><span><s>tachado</s> = sale del video</span>${M.corte?.fuera?.length ? `<span>${M.corte.fuera.length} corte(s) hechos en la línea de tiempo <button class="btn mini" id="sinFuera">Devolverlos</button></span>` : ''}<span><i style="background:var(--bad-soft)">rojo</i> = toma repetida</span><span id="res"></span></div>
      <div class="row"><button class="btn main" id="aplica" disabled>Aplicar el corte</button><button class="btn" id="deshace" disabled>Deshacer cambios</button><button class="btn" id="sig">Seguir a la edición</button></div>
      <p class="aviso" id="est" style="text-align:center;margin-top:10px"></p>
    </div></section>`);
  const c = $('.transcript', p);
  $('#sig', p).onclick = () => ir(4);
  if (!M.corte) { c.textContent = M.pal.map((w) => w.w).join(' '); return p; }
  // la base se guarda una sola vez: si la persona cambia de paso y vuelve, sus cambios sin aplicar siguen ahi
  const E = M.corte.palabras, antes = (M.corte._antes ??= E.map((w) => w.q));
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
  if ($('#sinFuera', p)) $('#sinFuera', p).onclick = async () => { if (!confirm('Vuelven al video los tramos que cortaste en la línea de tiempo. Hay que volver a cortar el video (tarda unos minutos).')) return; M.corte.fuera = []; delete M.corte._pend; delete M.corte._base; p.querySelectorAll('.btn').forEach((b) => (b.disabled = true)); $('#est', p).textContent = 'Cortando el video…'; await aplicarCorte(); };
  $('#deshace', p).onclick = () => { E.forEach((w, i) => { w.q = antes[i]; }); spans.forEach((s) => s._pinta()); resumen(); };
  $('#aplica', p).onclick = async () => {
    p.querySelectorAll('.btn').forEach((b) => (b.disabled = true));
    $('#est', p).className = 'aviso'; $('#est', p).textContent = 'Cortando el video… tarda unos minutos. No cambies de paso ni cierres la página: tu edición está guardada.';
    const err = await aplicarCorte();
    if (err && $('#est')) { $('#est').className = 'aviso mal'; $('#est').textContent = 'No se pudo cortar: ' + err; }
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
  seg(); opcionesHook(d, hk); propuestasHook(d, hk); p.append(d);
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
      <select aria-label="Dónde va">${[['fila', 'Fila arriba (2 o 3)'], ['delante', 'Delante de ti'], ['detras', 'Detrás de ti'], ['completo', 'Pantalla completa']].map(([k, n]) => `<option value="${k}" ${k === (e.modo || 'delante') ? 'selected' : ''}>${n}</option>`).join('')}</select>
      <button class="x" aria-label="Quitar">✕</button></div>`);
    $('.t', f).onclick = () => { M.v.currentTime = t0de(e.de) + 0.05; };
    $('input', f).onchange = async (ev) => { if (await subeMedio(e.n, ev.target.files[0])) { delete e.src; guardarPlan(); pintar(); } };
    if (e.src) { const c = h('<button class="btn mini" title="Ver otras opciones parecidas">↻</button>'); c.onclick = () => popCambiar(e, pl); $('.x', f).before(c); }
    $('select', f).onchange = (ev) => { e.modo = ev.target.value; guardarPlan(); pintar(); };
    $('.x', f).onclick = async () => { pl.medios.splice(pl.medios.indexOf(e), 1); guardarPlan(); await fetch(`/api/medio/${id}/${nn(e.n)}`, { method: 'DELETE' }); await recargarMedios(); pintar(); };
    $('.filas', b).append(f);
  });
  $('#mas', b).onchange = async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    M.v.pause(); const de = M.wi;
    const n = libreN(pl);
    $('#estM', b).textContent = f.type.startsWith('video/') ? 'Preparando el clip…' : 'Subiendo…';
    if (n > 99 || !(await subeMedio(n, f))) { $('#estM', b).textContent = 'No se pudo subir.'; return; }
    const esVid = f.type.startsWith('video/');
    pl.medios.push({ de, n, modo: esVid ? 'completo' : 'delante', seg: esVid ? Math.min(4, M.med[n]?.dur || 3) : 2.5 }); guardarPlan(); pintar();
  };
  bancoApoyos(b, pl);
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
    texto: () => ({ fila: 'Fila', delante: 'Delante', detras: 'Detrás', completo: 'Completa' }[e.modo || 'delante']),
    mover: (t) => { e.de = cerca(t); }, estirar: (t) => { e.seg = Math.max(0.5, t - t0de(e.de)); } }))]);
  if (f.apoyos) {
    const A = () => pl.apoyos.filter((e) => P[e.de]).sort((a, b) => a.de - b.de);
    pistas.push(['Imágenes', pl.apoyos.map((e) => ({ t0: () => t0de(e.de), cls: 'apoyo', med: M.imgs[e.img] && { tipo: 'img', src: M.imgs[e.img].src }, texto: () => '',
      t1: () => { const l = A(), i = l.indexOf(e); return i < l.length - 1 ? t0de(l[i + 1].de) : M.dur; }, mover: (t) => { e.de = cerca(t); } }))]);
  }
  if (M.montaje) pistas.push(['Clips', pl.clips.filter((c) => M.med[c.n]).map((c, i) => ({ t0: () => c._t0, t1: () => c._t1, cls: 'apoyo completo', med: M.med[c.n], texto: () => `${i + 1}${c.frase ? ' · ' + c.frase : ''}`,
    estirar: (t) => { c.seg = cl(Math.round((t - c._t0) * 10) / 10, 0.3, M.med[c.n].tipo === 'vid' ? M.med[c.n].dur : 30); M.recalc(); } }))]);
  if (!M.montaje && pl.zooms.length) pistas.push(['Zoom', pl.zooms.filter((z) => P[z.de]).map((z) => ({ t0: () => t0de(z.de), t1: () => Math.min(M.dur, t0de(z.de) + (z.seg || 3)), cls: 'zoomb', texto: () => `+${Math.round(((z.k || 1.15) - 1) * 100)} %`,
    mover: (t) => { z.de = cerca(t); }, estirar: (t) => { z.seg = Math.max(1.2, Math.round((t - t0de(z.de)) * 10) / 10); } }))]);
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
  if (!M.montaje && M.corte) pistaAudio(d, inn, sc, nombres);
  if (P.length) { // tus palabras, para ver donde cae cada cosa
    nombres.append(h('<span>Palabras</span>'));
    const fila = h('<div class="tl-pista pal"></div>');
    const R = new Set(pl.resaltes || []);
    fila.innerHTML = P.map((w, i) => `<b data-i="${i}" class="${R.has(i) ? 'res' : ''}" title="Doble clic: resaltarla" style="left:${w.t0 * pps}px;width:${Math.max(4, (w.t1 - w.t0) * pps - 1)}px">${esc(w.w)}</b>`).join('');
    fila.onclick = ir;
    fila.ondblclick = (ev) => { const i = Number(ev.target.dataset?.i); if (!Number.isInteger(i)) return; const k = pl.resaltes.indexOf(i); if (k >= 0) pl.resaltes.splice(k, 1); else pl.resaltes.push(i); guardarPlan(); tlScroll = sc.scrollLeft; pintar(); };
    inn.append(fila);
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
  const solo = h(`<div class="row" style="margin:0 0 16px;gap:12px"><button class="btn main" id="solo">✦ Que el editor lo edite solo</button><span class="aviso" id="estS">${f.id === 'basico' ? 'Pone el hook, los zooms suaves y las palabras resaltadas.' : f.id === 'pro' ? 'Pone el hook con imágenes, las filas de fotos, el B-roll, los zooms y las palabras resaltadas.' : f.id === 'f101' ? 'Pone el título, una imagen por cada idea, los zooms y las palabras resaltadas.' : ''} Después corriges lo que quieras.</span></div>`);
  if (['basico', 'pro', 'f101'].includes(f.id)) { $('.render', p).before(solo); $('#solo', solo).onclick = async () => { p.querySelectorAll('button').forEach((b) => (b.disabled = true)); await editarSolo($('#estS', solo)); }; }
  const c = $('.campos', p);
  if (f.hook) campoHook(c);
  if (f.id === 'yapping') campoLista(c);
  if (f.medios) campoMedios(c);
  if (f.id === 'f101') campo101(c);
  if (M.montaje) campoClips(c);
  campoCancion(c);
  if (!M.montaje) campoRitmo(c);
  if (!M.montaje) c.append(h(`<div class="campo"><h4>Ajustes</h4><div class="dos">${deslizador('ganchoTam', f.id === 'f101' ? 'Tamaño del título' : 'Tamaño del hook', 0.7, 1.3, 0.05)}${deslizador('capTam', 'Tamaño del texto de abajo', 0.7, 1.4, 0.05)}</div>${deslizador('capY', 'Altura del texto de abajo', -250, 250, 10)}</div>`));
  else c.append(h(`<div class="campo"><h4>Ajustes</h4>${deslizador('ganchoTam', 'Tamaño de la frase', 0.7, 1.6, 0.05)}</div>`));
  p.querySelectorAll('[data-cfg]').forEach((r) => (r.oninput = () => { M.cfg[r.dataset.cfg] = Number(r.value); guardar('cfg', M.cfg); }));
  $('.tl-hueco', p).append(lineaTiempo());
  $('#sig', p).onclick = () => ir(5);
  return p;
}

// ---------- corte desde la linea de tiempo ----------
// La onda del audio deja ver los silencios; lo que se marque aqui se quita del video crudo (corte.fuera, en segundos del crudo).
let onda = null, sel = null;
async function traeOnda() {
  if (onda?.id === id && onda.dur === M.dur) return;
  const pid = id, dur = M.dur; onda = { id: pid, dur, p: [] };
  const r = await fetch('/api/onda/' + pid).then((x) => x.json()).catch(() => null);
  if (id !== pid) return;
  onda = { id: pid, dur, p: r?.p || [], porSeg: r?.porSeg || 50 };
  if (onda.p.length && paso === 4 && !ocupado()) pintar();
}
const aCrudo = (t) => { // segundo del reel -> segundo del video crudo
  const mp = M.meta.mapa; let ac = 0;
  for (const [a, b] of mp) { if (t <= ac + (b - a) + 1e-6) return Math.round((a + Math.max(0, t - ac)) * 1000) / 1000; ac += b - a; }
  return mp[mp.length - 1][1];
};
function silencios() { // tramos del reel donde no suena nada
  const p = onda?.p || [], n = onda?.porSeg || 50; if (!p.length) return [];
  const ord = [...p].sort((a, b) => a - b), umbral = Math.max(0.012, 0.09 * ord[Math.floor(ord.length * 0.95)]);
  const pend = M.corte?._pend || [], Z = []; let ini = -1;
  for (let i = 0; i <= p.length; i++) {
    const calla = i < p.length && p[i] < umbral;
    if (calla && ini < 0) ini = i;
    if (!calla && ini >= 0) {
      const a = ini / n + 0.07, b = Math.min(M.dur, i / n) - 0.07;
      if (b - a >= 0.3 && !pend.some(([x, y]) => a < y && b > x)) Z.push([a, b]);
      ini = -1;
    }
  }
  return Z;
}
function cortaTramo(t0, t1) {
  const c = M.corte; if (!c || !M.meta.mapa || t1 - t0 < 0.05) return;
  c._base ??= { fuera: structuredClone(c.fuera || []), q: c.palabras.map((w) => w.q) };
  (c.fuera ??= []).push([aCrudo(t0), aCrudo(t1)]);
  for (const w of M.pal) { const m = (w.t0 + w.t1) / 2; if (m > t0 && m < t1 && c.palabras[w.c]) c.palabras[w.c].q = 'manual'; }
  (c._pend ??= []).push([t0, t1]);
}
function deshaceCortes() {
  const c = M.corte; if (!c?._base) return;
  c.fuera = c._base.fuera; c.palabras.forEach((w, i) => { w.q = c._base.q[i]; }); delete c._base; delete c._pend;
}
async function aplicarCorte() { // vuelve a cortar el video crudo con lo que diga M.corte; devuelve el error, si lo hubo
  clearTimeout(pendiente); await guardar('plan', M.plan);
  const corte = M.corte, pid = id; cortando = true; candado(); M.soltar();
  const r = await fetch('/api/corte/' + pid, { method: 'POST', body: JSON.stringify(corte, SIN_, 1) }).catch(() => null);
  const j = r ? await r.json().catch(() => ({})) : {};
  await abrir(pid).catch(() => {});
  cortando = false; onda = null; sel = null;
  pintar();
  return r?.ok ? '' : (j.error || 'sin conexión con el programa');
}
function pistaAudio(d, inn, sc, nombres) {
  const fino = (t) => `${reloj(t)}.${Math.floor((t % 1) * 10)}`;
  const barra = h('<div class="tl-corte"></div>'); $('.tl-top', d).after(barra);
  if (!M.meta.mapa) { barra.append(h('<span class="aviso">Para cortar silencios aquí, aplica el corte una vez en «Tus palabras».</span>')); return; }
  traeOnda();
  nombres.append(h('<span class="alto">Audio</span>'));
  const fila = h('<div class="tl-pista audio"><canvas></canvas></div>'), cv = $('canvas', fila);
  const ancho = Math.ceil(M.dur * pps), w = Math.min(ancho, 16000), p = onda?.p || [];
  cv.width = w; cv.height = 48; cv.style.width = ancho + 'px';
  const g = cv.getContext('2d'); g.fillStyle = '#a97bff';
  if (p.length) { const tope = Math.max(0.05, ...p); for (let x = 0; x < w; x++) { const a = Math.floor(x / w * p.length), b = Math.max(a + 1, Math.floor((x + 1) / w * p.length)); let m = 0; for (let i = a; i < b; i++) m = Math.max(m, p[i] || 0); const y = Math.max(1, m / tope * 46); g.fillRect(x, 24 - y / 2, 1, y); } }
  const Z = silencios(), pend = M.corte?._pend || [];
  for (const [a, b] of Z) {
    const z = h(`<button class="zona sil" style="left:${a * pps}px;width:${Math.max(4, (b - a) * pps)}px" title="Silencio de ${(b - a).toFixed(1)} s · clic para marcarlo"></button>`);
    z.onpointerdown = (e) => e.stopPropagation(); z.onclick = () => { sel = [a, b]; tlScroll = sc.scrollLeft; pintar(); };
    fila.append(z);
  }
  for (const [a, b] of pend) inn.append(h(`<i class="zona fuera" style="left:${a * pps}px;width:${Math.max(2, (b - a) * pps)}px"></i>`));
  const marca = h('<i class="zona sel" hidden></i>'); fila.append(marca);
  const pon = () => { marca.hidden = !sel; if (sel) { marca.style.left = sel[0] * pps + 'px'; marca.style.width = Math.max(2, (sel[1] - sel[0]) * pps) + 'px'; } };
  pon();
  fila.onpointerdown = (ev) => { // arrastrar sobre la onda marca un tramo; un clic solo lleva el video ahi
    ev.preventDefault(); try { fila.setPointerCapture(ev.pointerId); } catch { /* puntero que ya se solto */ }
    const x0 = ev.clientX, t = (e) => cl((e.clientX - inn.getBoundingClientRect().left) / pps, 0, M.dur); const ta = t(ev); let movio = false;
    fila.onpointermove = (e) => { if (Math.abs(e.clientX - x0) < 4 && !movio) return; movio = true; const tb = t(e); sel = [Math.min(ta, tb), Math.max(ta, tb)]; pon(); };
    fila.onpointerup = () => { fila.onpointermove = fila.onpointerup = null; if (!movio) { M.v.currentTime = Math.min(ta, M.dur - 0.01); if (sel) { sel = null; tlScroll = sc.scrollLeft; pintar(); } } else { tlScroll = sc.scrollLeft; pintar(); } };
  };
  inn.append(fila);
  // botones del corte
  if (sel) {
    barra.append(h(`<span class="aviso">Marcado ${fino(sel[0])} → ${fino(sel[1])} (${(sel[1] - sel[0]).toFixed(1)} s)</span>`));
    const oir = h('<button class="btn mini">▶ Oírlo</button>'), cortar = h('<button class="btn mini main">✂ Cortar esto</button>'), no = h('<button class="btn mini">Cancelar</button>');
    oir.onclick = () => { const fin = sel[1]; M.v.currentTime = sel[0]; M.v.play(); const para = () => { if (M.v.currentTime >= fin || M.v.paused) { M.v.pause(); M.v.removeEventListener('timeupdate', para); } }; M.v.addEventListener('timeupdate', para); };
    cortar.onclick = () => { cortaTramo(sel[0], sel[1]); sel = null; tlScroll = sc.scrollLeft; pintar(); };
    no.onclick = () => { sel = null; tlScroll = sc.scrollLeft; pintar(); };
    barra.append(oir, cortar, no);
  } else if (!pend.length) barra.append(h(`<span class="aviso">${p.length ? 'Arrastra sobre la onda del audio para marcar lo que quieres quitar' + (Z.length ? ', o haz clic en un silencio (zonas amarillas).' : '.') : 'Leyendo el audio…'}</span>`));
  if (Z.length && !sel) { const b = h(`<button class="btn mini">Quitar los ${Z.length} silencio(s)</button>`); b.onclick = () => { Z.forEach(([a, c]) => cortaTramo(a, c)); tlScroll = sc.scrollLeft; pintar(); }; barra.append(b); }
  if (pend.length) {
    const total = pend.reduce((s, [a, b]) => s + b - a, 0);
    const ap = h(`<button class="btn mini main">Aplicar ${pend.length} corte(s) · −${total.toFixed(1)} s</button>`), des = h('<button class="btn mini">Deshacer</button>'), est = h('<span class="aviso"></span>');
    ap.onclick = async () => { d.querySelectorAll('button').forEach((b) => (b.disabled = true)); est.textContent = 'Cortando el video… tarda unos minutos. No cierres la página.'; const err = await aplicarCorte(); if (err) alert('No se pudo cortar: ' + err); };
    des.onclick = () => { deshaceCortes(); tlScroll = sc.scrollLeft; pintar(); };
    barra.append(ap, des, est);
  }
}

// ---------- hook con la clase Psicologia del Hook ----------
// El editor propone hooks ya armados (texto + imagenes del banco) y los muestra en un pop-up, dibujados sobre el video de la persona.
const hooks = {}; // id -> { estado: 'pidiendo' | 'listo' | 'error', variantes, recomendada, error }
async function pideHook() {
  const pid = id; hooks[pid] = { estado: 'pidiendo' };
  const r = await fetch('/api/hook/' + pid, { method: 'POST' }).then((x) => x.json()).catch(() => ({ error: 'sin conexión con el programa' }));
  hooks[pid] = r.variantes?.length ? { estado: 'listo', ...r } : { estado: 'error', error: r.error || 'no llegó ninguna propuesta' };
  return hooks[pid];
}
const cargaImagen = (src) => new Promise((ok) => { const im = new Image(); im.onload = () => ok(im); im.onerror = () => ok(null); im.src = src; });
async function popHooks(otra) {
  document.querySelector('.modal')?.remove();
  const pid = id, hk = M.plan.hook;
  const m = h(`<div class="modal" role="dialog" aria-modal="true" aria-label="Hooks propuestos"><div class="modal-caja ancha">
    <header><div><h2>Elige tu hook</h2><p>Propuestos con la clase Psicología del Hook, sobre tu propio video. Clic en el que te guste; después puedes cambiarle el texto, la fuente y los colores.</p></div>
      <button class="btn mini" id="otros" hidden>Proponer otros</button><button class="cierra" aria-label="Cerrar">✕</button></header>
    <p class="aviso" id="estH">Leyendo lo que dijiste y armando los hooks… tarda cerca de un minuto.</p><div class="estilos n3 hooks"></div></div></div>`);
  const cierra = () => { m.remove(); document.removeEventListener('keydown', tecla); for (const k of Object.keys(M.med)) if (Number(k) >= 900) delete M.med[k]; };
  const tecla = (e) => { if (e.key === 'Escape') cierra(); };
  $('.cierra', m).onclick = cierra; m.onclick = (e) => { if (e.target === m) cierra(); };
  document.addEventListener('keydown', tecla); document.body.append(m);
  if (otra || hooks[pid]?.estado !== 'listo') { $('#estH', m).textContent = 'Buscando imágenes en Pinterest para este video…'; await buscaPinterest(); if (m.isConnected) $('#estH', m).textContent = 'Armando los hooks con la clase Psicología del Hook… cerca de un minuto.'; }
  const H = (!otra && hooks[pid]?.estado === 'listo') ? hooks[pid] : await pideHook();
  if (!m.isConnected || id !== pid) return;
  if (H.estado !== 'listo') { $('#estH', m).className = 'aviso mal'; $('#estH', m).textContent = 'No pude proponer el hook: ' + H.error; return; }
  // las fotos del banco que trae cada propuesta se cargan aparte, solo para dibujar la muestra
  const nombres = [...new Set(H.variantes.flatMap((v) => v.fotos || []))], llave = {};
  await Promise.all(nombres.map(async (n, i) => { const im = await cargaImagen(urlB(n)); if (im) { M.med[900 + i] = { tipo: 'img', el: im, w: im.width, h: im.height, src: im.src }; llave[n] = 900 + i; } }));
  if (!m.isConnected) return;
  const cartas = [], G = $('.estilos', m);
  const carta = (v, i, fotos) => {
    const c = h(`<button class="estilo"><div class="phone"><canvas width="360" height="640"></canvas></div>
      <h3>${fotos.length ? 'Con imágenes' : 'Solo texto'}${i === (H.recomendada || 0) ? ' <em>recomendado</em>' : ''}</h3><p>${esc(v.porque || '')}</p></button>`);
    const pl = normalizar(structuredClone(M.plan));
    pl.hook = { ...pl.hook, lineas: [...v.lineas, '', '', ''].slice(0, 3), estilo: 'editorial', x: 0, y: 0, fotos: fotos.map((n) => llave[n]) };
    cartas.push([$('canvas', c), pl]);
    c.onclick = async () => {
      G.querySelectorAll('button').forEach((b) => (b.disabled = true)); $('#estH', m).textContent = 'Poniendo el hook en tu reel…';
      for (const n of [...hk.fotos]) await fetch(`/api/medio/${pid}/${nn(n)}`, { method: 'DELETE' }); // las imagenes del hook anterior se van
      hk.fotos = []; hk.lineas = [...v.lineas, '', '', ''].slice(0, 3); hk.estilo = 'editorial'; hk.x = hk.y = 0; H.puesta = i;
      await recargarMedios();
      for (const n of fotos) await ponEnHookIndice(n);
      guardarPlan(); cierra(); M.v.currentTime = Math.min(1, (hk.seg || 3.6) / 2); pintar();
    };
    G.append(c);
  };
  if (fmt(M.plan.formato).medios) H.variantes.forEach((v, i) => { const f = (v.fotos || []).filter((n) => llave[n]).slice(0, 3); if (f.length >= 2) carta(v, i, f); }); // el hook con imagenes es del Maxing 101
  H.variantes.forEach((v, i) => carta(v, i, []));
  $('#estH', m).textContent = (!fmt(M.plan.formato).medios || H.variantes.some((v) => (v.fotos || []).length >= 2)) ? '' : 'No encontré imágenes que encajen: por eso solo hay propuestas de texto. Señala tus carpetas en Asistente de rodaje → Tus fotos y videos.';
  $('#otros', m).hidden = false; $('#otros', m).onclick = () => popHooks(true);
  // se dibuja cada propuesta sobre un cuadro del video
  const real = M.plan, estaba = M.v.currentTime, t = Math.min(1, M.dur / 2);
  M.v.pause(); exportando = true; M.exacto = true;
  try {
    await M.alistar(t);
    for (const [c, pl] of cartas) { M.plan = pl; M.dibujar(t); c.getContext('2d').drawImage(M.c, 0, 0, c.width, c.height); }
  } finally { M.plan = real; M.exacto = false; exportando = false; M.v.currentTime = estaba; }
}
function propuestasHook(d, hk) {
  const b = h('<div class="propuestas"><button class="btn main" id="verH">✦ Ver hooks propuestos</button></div>');
  $('#verH', b).onclick = () => popHooks(false);
  $('h4', d).after(b);
  // el hook solo sale los primeros segundos: al tocarlo, el video va ahi para que el cambio se vea
  const verHook = () => { if (hk.seg > 0 && M.v.currentTime >= hk.seg - 0.1) { M.v.pause(); M.v.currentTime = Math.min(1, hk.seg / 2); } };
  d.addEventListener('input', verHook); d.addEventListener('change', verHook);
  d.addEventListener('click', (e) => { if (e.target.closest('.chip, #centra')) verHook(); });
  // la primera vez que se llega con el hook vacio, las propuestas se abren solas
  if (!hooks[id] && !M.montaje && M.pal.length && !hk.lineas.some((s) => s.trim()) && !document.querySelector('.modal')) { hooks[id] = { estado: 'pidiendo' }; setTimeout(() => popHooks(true), 50); }
}

// ---------- apoyos: el editor conoce las carpetas de la persona y propone ----------
// No hay galeria que administrar: la persona señala sus carpetas una vez (Asistente de rodaje) y aqui solo ve propuestas.
let rodajeVista = 'guia', indiceEst = null;
const urlB = (n) => '/api/mini/' + n;
const catDe = (e) => e.cat || 'sin clasificar';
async function traeIndice() { indiceEst = await fetch('/api/indice').then((r) => r.json()).catch(() => null); }
async function usaIndice(n, k) { // trae al reel un apoyo del indice (el programa lo convierte en ese momento)
  const r = await fetch(`/api/usar/${id}/${nn(k)}?de=${n}`, { method: 'POST' }).catch(() => null);
  if (!r?.ok) return false;
  await recargarMedios(); return true;
}
async function ponDelBanco(e, pl, de, modo, seg) {
  const k = libreN(pl), vid = e.tipo === 'clip';
  if (k > 99 || !(await usaIndice(e.n, k))) return false;
  pl.medios.push({ de, n: k, src: e.n, modo: modo || (vid ? 'completo' : 'fila'), seg: seg || (vid ? Math.min(4, M.med[k]?.dur || 3) : 3) });
  return true;
}
async function ponEnHookIndice(n) {
  const hk = M.plan.hook; if (hk.fotos.length >= 3) return false;
  const k = libreN(M.plan); if (k > 99 || !(await usaIndice(n, k))) return false;
  hk.fotos.push(k); return true;
}
async function buscaPinterest() { // una vez por reel: imagenes de Pinterest para lo que se dice en ESTE video
  const r = await fetch('/api/pinterest/' + id, { method: 'POST' }).then((x) => x.json()).catch(() => ({}));
  if (!r.ya) await listar();
  return r;
}
async function eligeApoyos(est, pl) { // segun lo que la persona dice, el editor escoge entre sus fotos, sus clips y Pinterest
  const pid = id; est.className = 'aviso'; est.textContent = 'Buscando imágenes en Pinterest para este video…';
  await buscaPinterest(); if (id !== pid) return;
  est.textContent = 'Leyendo lo que dices y eligiendo entre tus fotos, tus clips y Pinterest… cerca de un minuto.';
  const r = await fetch('/api/apoyos/' + pid, { method: 'POST' }).then((x) => x.json()).catch(() => ({ error: 'sin conexión con el programa' }));
  if (id !== pid) return;
  if (!r.apoyos?.length) { est.className = 'aviso mal'; est.textContent = 'No pude elegir apoyos: ' + (r.error || 'nada encajó con este video.'); return; }
  let k = 0; const antes = [...pl.medios];
  for (const a of r.apoyos) {
    const e = banco.find((x) => x.n === a.archivo); if (!e || !M.pal[a.de] || id !== pid) continue;
    if (antes.some((x) => Math.abs(t0de(x.de) - t0de(a.de)) < 2)) continue; // ya hay algo en ese momento
    est.textContent = `Poniendo el apoyo ${k + 1} de ${r.apoyos.length}…`;
    if (await ponDelBanco(e, pl, a.de, a.modo, a.seg)) k++;
  }
  guardarPlan(); if (pl.medios[0]) M.v.currentTime = Math.max(0, t0de(Math.min(...pl.medios.map((x) => x.de))) - 0.3);
  pintar();
}
function bancoApoyos(b, pl) { // en la Edicion no hay galeria: un boton y el editor propone
  const c = h(`<div class="banco"><div class="row izq"><button class="btn main" id="auto" ${banco.length || true ? '' : 'disabled'}>✦ Elegir apoyos según lo que digo</button>
    ${pl.medios.length ? '<button class="btn mini" id="otra">Quitar todos y proponer otra vez</button>' : ''}</div>
    <span class="aviso" id="estB">El editor busca entre tus fotos, tus clips y Pinterest lo que encaja con tu guion, y lo pone en filas de 2 o 3 o a pantalla completa, de 3 a 6 segundos. Con ↻ cambias uno por otro parecido.</span></div>`);
  const corre = async () => { c.querySelectorAll('button').forEach((x) => (x.disabled = true)); await eligeApoyos($('#estB', c), pl); c.querySelectorAll('button').forEach((x) => (x.disabled = false)); };
  $('#auto', c).onclick = corre;
  if ($('#otra', c)) $('#otra', c).onclick = async () => {
    if (!confirm('Se quitan los apoyos que hay ahora y el editor propone otros.')) return;
    for (const e of pl.medios) await fetch(`/api/medio/${id}/${nn(e.n)}`, { method: 'DELETE' });
    pl.medios = []; guardarPlan(); await recargarMedios(); await corre();
  };
  b.append(c);
}
function popCambiar(e, pl) { // otras opciones parecidas para un apoyo que el editor puso
  document.querySelector('.modal')?.remove();
  const orig = banco.find((x) => x.n === e.src), tipo = orig?.tipo || (M.med[e.n]?.tipo === 'vid' ? 'clip' : 'foto');
  const usados = new Set(pl.medios.map((x) => x.src));
  const baraja = (L) => L.map((x) => [Math.random(), x]).sort((a, b) => a[0] - b[0]).map(([, x]) => x);
  const mismos = baraja(banco.filter((x) => x.tipo === tipo && !usados.has(x.n) && orig && catDe(x) === catDe(orig)));
  const otros = baraja(banco.filter((x) => x.tipo === tipo && !usados.has(x.n) && !mismos.includes(x)));
  const L = [...mismos, ...otros].slice(0, 12);
  const m = h(`<div class="modal" role="dialog" aria-modal="true" aria-label="Cambiar apoyo"><div class="modal-caja">
    <header><div><h2>Cambiar este apoyo</h2><p>${orig ? `Parecidos a «${esc(catDe(orig))}» primero.` : 'Opciones de tus carpetas y de Pinterest.'} Clic en el que quieras.</p></div><button class="cierra" aria-label="Cerrar">✕</button></header>
    <p class="aviso" id="estX">${L.length ? '' : 'No hay más opciones de ese tipo.'}</p><div class="banco-grid grande"></div></div></div>`);
  const cierra = () => { m.remove(); document.removeEventListener('keydown', tecla); };
  const tecla = (ev) => { if (ev.key === 'Escape') cierra(); };
  for (const x of L) {
    const t = h(`<button class="banco-item" title="${esc(x.desc || '')}"><img src="${urlB(x.n)}" loading="lazy" alt="">${x.tipo === 'clip' ? '<em>clip</em>' : ''}<small>${esc(x.desc || catDe(x))}</small></button>`);
    t.onclick = async () => {
      m.querySelectorAll('button').forEach((b) => (b.disabled = true)); $('#estX', m).textContent = 'Cambiándolo…';
      if (await usaIndice(x.n, e.n)) { e.src = x.n; guardarPlan(); cierra(); M.v.currentTime = t0de(e.de) + 0.4; pintar(); } else $('#estX', m).textContent = 'No se pudo traer ese archivo.';
    };
    $('.banco-grid', m).append(t);
  }
  $('.cierra', m).onclick = cierra; m.onclick = (ev) => { if (ev.target === m) cierra(); };
  document.addEventListener('keydown', tecla); document.body.append(m);
}
function vCarpetas() { // dentro de Asistente de rodaje: donde guarda la persona sus fotos y sus tomas
  const E = indiceEst || { carpetas: [], fotos: 0, clips: 0, sinMirar: 0 };
  const p = h(`<section class="step"><div class="say"><h2>Tus fotos y videos</h2>
    <p>Dile al editor en qué carpetas guardas tus fotos y tus tomas. No copia ni mueve nada: las recorre, anota qué hay en cada archivo y después propone solo lo que encaja con cada video. Lo que busca en Pinterest para un reel también queda anotado.</p></div>
    <div class="campo banco-pag"><h4>Carpetas</h4><div class="filas"></div>
      <div class="row izq"><input type="text" id="ruta" placeholder="Pega aquí la ruta de una carpeta, por ejemplo D:\\Fotos\\2026" style="flex:1;min-width:260px"><button class="btn main" id="mas">Añadir carpeta</button></div>
      <p class="aviso" id="estC">${E.fotos} fotos y ${E.clips} clips anotados${E.escaneando ? ' · revisando las carpetas…' : ''}${E.sinMirar ? ` · ${E.sinMirar} por mirar${E.mirando ? ' (en eso estoy, sin afán)' : ''}` : ''}${E.error ? ' · ' + esc(E.error) : ''}</p></div></section>`);
  const guarda = async (L) => {
    const j = await fetch('/api/indice', { method: 'POST', body: JSON.stringify({ carpetas: L }) }).then((r) => r.json()).catch(() => ({ error: 'sin conexión con el programa' }));
    if (j.error) { $('#estC', p).className = 'aviso mal'; $('#estC', p).textContent = j.error; return; }
    indiceEst = j; await listar(); pintar();
  };
  for (const c of E.carpetas) {
    const f = h(`<div class="fila"><span style="flex:1;font:400 12px var(--mono);overflow-wrap:anywhere">${esc(c)}</span><button class="x" aria-label="Dejar de usar esta carpeta">✕</button></div>`);
    $('.x', f).onclick = () => guarda(E.carpetas.filter((x) => x !== c));
    $('.filas', p).append(f);
  }
  if (!E.carpetas.length) $('.filas', p).append(h('<p class="aviso">Todavía no has señalado ninguna carpeta.</p>'));
  $('#mas', p).onclick = () => { const r = $('#ruta', p).value.trim(); if (r) guarda([...E.carpetas, r]); };
  return p;
}
const vAsistente = () => { // guia de grabacion o las carpetas de la persona
  const v = rodajeVista === 'carpetas' ? vCarpetas() : vRodaje();
  const t = h(`<div class="chips" style="margin-bottom:16px"><button class="chip ${rodajeVista === 'guia' ? 'on' : ''}" data-v="guia">Guía de grabación</button><button class="chip ${rodajeVista === 'carpetas' ? 'on' : ''}" data-v="carpetas">Tus fotos y videos</button></div>`);
  t.querySelectorAll('[data-v]').forEach((b) => (b.onclick = async () => { rodajeVista = b.dataset.v; if (rodajeVista === 'carpetas') await traeIndice(); pintar(); }));
  v.prepend(t); return v;
};

// ---------- hook: fuentes, colores e imagenes detras ----------
const libreN = (pl) => { let k = 1; while (pl.medios.some((x) => x.n === k) || (pl.hook.fotos || []).includes(k)) k++; return k; };
async function ponEnHook(f) { // una imagen mas para la franja del hook (hasta 3)
  const hk = M.plan.hook; if (hk.fotos.length >= 3) return false;
  const k = libreN(M.plan); if (k > 99 || !(await subeMedio(k, f))) return false;
  hk.fotos.push(k); return true;
}
function opcionesHook(d, hk) {
  const todas = fuentesTodas(), ops = (cual, k) => `<option value="">La del estilo (${esc(fuenteHook({}, cual))})</option>` + todas.map((f) => `<option ${hk[k] === f ? 'selected' : ''}>${esc(f)}</option>`).join('');
  const o = h(`<div class="hk-op">
    <div class="dos"><label>Fuente de las líneas pequeñas<select data-f="fuente">${ops(1, 'fuente')}</select></label><label>Fuente de la línea grande<select data-f="fuente2">${ops(2, 'fuente2')}</select></label></div>
    <div class="row izq"><label class="color">Color <input type="color" data-c="color" value="${esc(hk.color || '#ffffff')}"></label><label class="color">Color de la línea grande <input type="color" data-c="color2" value="${esc(hk.color2 || hk.color || '#ffffff')}"></label>
      <label class="chk"><input type="checkbox" data-b="mayus" ${hk.mayus === false ? '' : 'checked'}> Mayúsculas</label><label class="chk"><input type="checkbox" data-b="sombra" ${hk.sombra === false ? '' : 'checked'}> Sombra</label>
      <label class="btn mini">Subir una fuente<input type="file" accept=".ttf,.otf,.woff2" hidden id="fnt"></label></div>
    <label>Espacio entre letras<input type="range" data-n="esp" min="-0.03" max="0.14" step="0.01" value="${hk.esp ?? 0.03}"></label>
    <p class="aviso">La fuente grande y las mayúsculas se ven en el estilo Editorial. La fuente grande también se usa en las palabras resaltadas de los subtítulos.</p>
    <label>Imágenes detrás del hook <span class="aviso">· hasta 3; tú quedas recortado encima y el texto va sobre ellas</span></label>
    <div class="row izq" id="hkF"></div></div>`);
  o.querySelectorAll('[data-f]').forEach((s) => (s.onchange = () => { if (s.value) hk[s.dataset.f] = s.value; else delete hk[s.dataset.f]; guardarPlan(); }));
  o.querySelectorAll('[data-c]').forEach((s) => (s.oninput = () => { hk[s.dataset.c] = s.value; guardarPlan(); }));
  o.querySelectorAll('[data-n]').forEach((s) => (s.oninput = () => { hk[s.dataset.n] = Number(s.value); guardarPlan(); }));
  o.querySelectorAll('[data-b]').forEach((s) => (s.onchange = () => { hk[s.dataset.b] = s.checked; guardarPlan(); }));
  $('#fnt', o).onchange = async (ev) => {
    const f = ev.target.files[0]; if (!f) return;
    const r = await fetch('/api/fuentes/' + encodeURIComponent(f.name.replace(/[/\\:*?"<>|#%&]/g, '_')), { method: 'PUT', body: f }).catch(() => null);
    if (!r?.ok) return alert('No se pudo guardar: tiene que ser un archivo .ttf, .otf o .woff2.');
    await cargaFuentes(); pintar();
  };
  const F = $('#hkF', o);
  for (const n of hk.fotos) {
    const m = M.med[n], t = h(`<span class="hk-foto" ${m?.src ? `style="background-image:url('${m.src}')"` : ''}><i title="Quitar">✕</i></span>`);
    $('i', t).onclick = async () => { hk.fotos.splice(hk.fotos.indexOf(n), 1); guardarPlan(); await fetch(`/api/medio/${id}/${nn(n)}`, { method: 'DELETE' }); await recargarMedios(); pintar(); };
    F.append(t);
  }
  if (hk.fotos.length < 3) {
    const mas = h('<label class="btn mini">Añadir imagen<input type="file" accept="image/*" multiple hidden></label>');
    $('input', mas).onchange = async (ev) => { for (const f of [...ev.target.files].slice(0, 3 - hk.fotos.length)) await ponEnHook(f); guardarPlan(); pintar(); };
    F.append(mas, h('<span class="aviso">o deja que el editor las proponga con «Ver hooks propuestos».</span>'));
  }
  d.append(o);
}

// ---------- subtitulos y zoom ----------
function zoomsAuto(pl, k) { // un acercamiento al empezar una frase, cada tanto, para dar ritmo sin marear
  const P = M.pal, fin = (w) => /[.?!…]$/.test(w.w), Z = []; let libre = 4;
  for (let i = 1; i < P.length; i++) {
    if (!fin(P[i - 1]) || P[i].t0 < libre || P[i].t0 > M.dur - 3) continue;
    let j = i; while (j < P.length - 1 && !fin(P[j]) && P[j].t1 - P[i].t0 < 4.5) j++;
    const seg = Math.round(cl(P[j].t1 - P[i].t0, 2, 4.5) * 10) / 10;
    Z.push({ de: i, seg, k }); libre = P[i].t0 + seg + 6;
  }
  pl.zooms = Z;
}
function campoRitmo(p) {
  const pl = M.plan, cfg = M.cfg, guardaCfg = () => guardar('cfg', cfg);
  const d = h(`<div class="campo"><h4>Subtítulos y zoom</h4>
    <label>Letras de los subtítulos</label>
    <div class="chips izq">${[['min', 'minúsculas'], ['may', 'MAYÚSCULAS'], ['frase', 'Como lo dije']].map(([k, n]) => `<button class="chip ${(cfg.subCaja || 'min') === k ? 'on' : ''}" data-caja="${k}">${n}</button>`).join('')}</div>
    <label>Estilo de los subtítulos</label>
    <div class="chips izq"><button class="chip ${cfg.subRes === false ? 'on' : ''}" data-res="0">Básicos</button><button class="chip ${cfg.subRes === false ? '' : 'on'}" data-res="1">Básicos + palabra resaltada aparte</button></div>
    <label>Palabras resaltadas <span class="aviso">· ${pl.resaltes.length} puestas</span></label>
    <p class="aviso">La palabra resaltada no va dentro de la frase: sale en su propia línea, debajo, en color y con la fuente grande del hook, y entra subiendo con un fundido. Doble clic en una palabra de la línea de tiempo para resaltarla o quitarla.</p>
    <div class="row izq"><button class="btn mini main" id="resAuto">✦ Resaltar palabras clave</button><button class="btn mini" id="res">Resaltar la que suena</button>
      <label class="color">Color <input type="color" id="resC" value="${esc(cfg.resColor || '#FFD84D')}"></label><button class="btn mini" id="resNo" ${pl.resaltes.length ? '' : 'disabled'}>Quitar todas</button><span class="aviso" id="estR"></span></div>
    <label>Zoom <span class="aviso">· acercamiento suave y centrado en tu cara · ${pl.zooms.length} puestos</span></label>
    <div class="row izq"><button class="btn mini main" id="zAuto">✦ Zooms automáticos</button><button class="btn mini" id="zMas">Añadir zoom aquí</button>
      <select id="zK" aria-label="Cuánto se acerca"><option value="1.15">15 %</option><option value="1.2">20 %</option></select><button class="btn mini" id="zNo" ${pl.zooms.length ? '' : 'disabled'}>Quitar todos</button></div></div>`);
  d.querySelectorAll('[data-caja]').forEach((b) => (b.onclick = () => { cfg.subCaja = b.dataset.caja; guardaCfg(); d.querySelectorAll('[data-caja]').forEach((o) => o.classList.toggle('on', o === b)); }));
  d.querySelectorAll('[data-res]').forEach((b) => (b.onclick = () => { cfg.subRes = b.dataset.res === '1'; guardaCfg(); d.querySelectorAll('[data-res]').forEach((o) => o.classList.toggle('on', o === b)); if (cfg.subRes && pl.resaltes[0] != null) { M.v.currentTime = Math.max(0, t0de(Math.min(...pl.resaltes)) - 0.4); M.v.play(); } }));
  $('#resC', d).oninput = (e) => { cfg.resColor = e.target.value; guardaCfg(); };
  $('#res', d).onclick = () => { const i = M.wi, k = pl.resaltes.indexOf(i); if (k >= 0) pl.resaltes.splice(k, 1); else pl.resaltes.push(i); guardarPlan(); pintar(); };
  $('#resNo', d).onclick = () => { pl.resaltes = []; guardarPlan(); pintar(); };
  $('#resAuto', d).onclick = async () => {
    const pid = id; d.querySelectorAll('button').forEach((b) => (b.disabled = true)); $('#estR', d).textContent = 'Leyendo lo que dices… cerca de medio minuto.';
    const r = await fetch('/api/resaltes/' + pid, { method: 'POST' }).then((x) => x.json()).catch(() => ({ error: 'sin conexión con el programa' }));
    if (id !== pid) return;
    if (r.resaltes?.length) { pl.resaltes = r.resaltes.filter((i) => M.pal[i]); guardarPlan(); if (pl.resaltes.length) { M.v.currentTime = Math.max(0, t0de(pl.resaltes[0]) - 0.4); M.v.play(); } pintar(); } else { d.querySelectorAll('button').forEach((b) => (b.disabled = false)); $('#estR', d).className = 'aviso mal'; $('#estR', d).textContent = 'No pude: ' + (r.error || 'no llegó nada'); }
  };
  const zk = () => Number($('#zK', d).value);
  $('#zMas', d).onclick = () => { M.v.pause(); pl.zooms.push({ de: M.wi, seg: 3, k: zk() }); guardarPlan(); pintar(); };
  $('#zAuto', d).onclick = () => { zoomsAuto(pl, zk()); guardarPlan(); if (pl.zooms[0]) { M.v.currentTime = Math.max(0, t0de(pl.zooms[0].de) - 0.4); M.v.play(); } pintar(); }; // se va al primero para que se vea
  $('#zNo', d).onclick = () => { pl.zooms = []; guardarPlan(); pintar(); };
  p.append(d);
}

// ---------- cada formato tiene su edicion: el editor la hace solo y la persona corrige ----------
// Talking Head Raw: hook de texto, subtitulos y zooms suaves.  Maxing 101: ademas, hook con imagenes, filas de fotos y B-roll.
// Storytelling Maxing: titulo fijo y una imagen que cambia con cada idea.
async function editarSolo(est) {
  const pid = id, pl = M.plan, f = fmt(pl.formato), hk = pl.hook, sigue = () => id === pid;
  const di = (s) => { if (est) est.textContent = s; };
  if (f.medios || f.apoyos) { di('Buscando imágenes en Pinterest para este video…'); await buscaPinterest(); if (!sigue()) return; }
  if (f.hook) {
    di('Armando el hook con la clase Psicología del Hook…');
    const H = hooks[pid]?.estado === 'listo' ? hooks[pid] : await pideHook(); if (!sigue()) return;
    if (H.estado === 'listo') {
      const v = H.variantes[H.recomendada || 0];
      for (const n of [...hk.fotos]) await fetch(`/api/medio/${pid}/${nn(n)}`, { method: 'DELETE' });
      hk.fotos = []; hk.lineas = [...v.lineas, '', '', ''].slice(0, 3); hk.estilo = 'editorial'; hk.x = hk.y = 0; H.puesta = H.recomendada || 0;
      await recargarMedios();
      if (f.medios) for (const n of (v.fotos || []).slice(0, 3)) await ponEnHookIndice(n);
    }
  }
  if (f.medios && !pl.medios.length) { await eligeApoyos(est || document.createElement('span'), pl); if (!sigue()) return; }
  if (f.apoyos) { // una imagen por idea, debajo del titulo
    di('Eligiendo una imagen para cada idea…');
    const r = await fetch('/api/historia/' + pid, { method: 'POST' }).then((x) => x.json()).catch(() => ({})); if (!sigue()) return;
    if (r.imagenes?.length) {
      for (const a of pl.apoyos) await fetch(`/api/img/${pid}/${nn(a.img)}`, { method: 'DELETE' });
      pl.apoyos = []; if (r.titulo) pl.titulo = r.titulo;
      let n = 1;
      for (const a of r.imagenes) {
        di(`Poniendo la imagen ${n} de ${r.imagenes.length}…`);
        const x = await fetch(`/api/usar/${pid}/${nn(n)}?de=${a.archivo}&en=img`, { method: 'POST' }).catch(() => null);
        if (x?.ok) { pl.apoyos.push({ de: a.de, img: n, src: a.archivo }); n++; }
      }
      await M.cargarImgs((await (await fetch('/api/proyecto/' + pid)).json()).imgs);
    } else if (r.error) di('No pude elegir las imágenes: ' + r.error);
  }
  zoomsAuto(pl, 1.15);
  di('Resaltando las palabras clave…');
  const r = await fetch('/api/resaltes/' + pid, { method: 'POST' }).then((x) => x.json()).catch(() => ({})); if (!sigue()) return;
  if (r.resaltes?.length) pl.resaltes = r.resaltes.filter((i) => M.pal[i]);
  clearTimeout(pendiente); await guardar('plan', pl);
  M.v.currentTime = 0; pintar();
}
window.editarSolo = editarSolo;

// ---------- 6. Tu reel ----------
// render determinista: deja cada cuadro exacto, lo dibuja, lo codifica aqui (WebCodecs) y lo manda por lotes al programa
async function renderizar(nombre, avance = () => {}) {
  const fps = 30, n = Math.floor(M.dur * fps), base = `/api/render/${id}/${nombre}/`;
  clearTimeout(pendiente); await guardar('plan', M.plan);
  exportando = true; candado(); M.exacto = true; M.v.pause(); M.sonar();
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
  } finally { exportando = false; M.exacto = false; candado(); }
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
// mientras se corta o se exporta no se cambia de paso: la pantalla quedaria vacia y parece que se borro todo
function candado() { const s = ocupado(); document.querySelectorAll('#tabs .tab, .modos button').forEach((b) => (b.disabled = s)); $('#prev').disabled = s || paso === 0; $('#next').disabled = s; }
function ir(i) { if (ocupado()) return; paso = Math.max(0, Math.min(PASOS.length - 1, i)); vistos.add(paso); pintar(); }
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
  $('#paso').replaceChildren(ed ? VISTAS[paso]() : vAsistente());
  candado();
  window.scrollTo(0, y);
}
window.addEventListener('beforeunload', (e) => { if (ocupado()) { e.preventDefault(); e.returnValue = ''; } });
document.querySelectorAll('.modos button').forEach((b) => (b.onclick = () => { if (ocupado()) return; modo = b.dataset.m; if (M.listo) M.v.pause(); pintar(); }));
$('#prev').onclick = () => ir(paso - 1);
$('#next').onclick = () => ir(paso === PASOS.length - 1 ? 0 : paso + 1);
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, textarea, select') || ocupado() || modo !== 'editor') return;
  if (e.key === 'ArrowRight') ir(paso + 1);
  if (e.key === 'ArrowLeft') ir(paso - 1);
  if (e.key === ' ' && M.listo && lienzo.isConnected) { e.preventDefault(); M.v.paused ? M.v.play() : M.v.pause(); }
});

await listar(); await cargaFuentes();
const inicial = new URLSearchParams(location.search).get('p');
if (inicial) { try { await abrir(inicial); paso = 4; vistos.add(4); } catch { history.replaceState(null, '', location.pathname); } }
pintar(); bucle();
