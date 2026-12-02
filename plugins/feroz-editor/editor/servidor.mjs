// Servidor local de Feroz Editor. Sin dependencias: node servidor.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { spawn, spawnSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const DATOS = process.env.FEROZ_DATOS ? path.resolve(process.env.FEROZ_DATOS) : RAIZ; // donde viven los proyectos y las canciones
const PUERTO = Number(process.env.PORT || 4320);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.mp4': 'video/mp4', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav' };
const ID = /^[\w-]{1,60}$/;
const CON_VOZ = ['basico', 'yapping', 'pro', 'f101']; // formatos que parten de un video hablando a camara
const VIDEO = /^\.(mp4|mov|m4v|webm|mkv)$/;
const AUDIO = /^[^/\\:*?"<>|]{1,120}\.(mp3|m4a|wav)$/i;
const CANCIONES = path.join(DATOS, 'canciones');
const renders = new Map();
const cortando = new Set();
const ingestas = new Map(); // id -> { fase, error }

const leer = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const cuerpo = (req) => new Promise((ok, mal) => { const b = []; req.on('data', (c) => b.push(c)); req.on('end', () => ok(Buffer.concat(b))); req.on('error', mal); });
const json = (res, o, c = 200) => { res.writeHead(c, { 'content-type': MIME['.json'], 'cache-control': 'no-store' }); res.end(JSON.stringify(o)); };
const enviar = (s, res) => { res.on('close', () => s.destroy()); s.on('error', () => res.destroy()); s.pipe(res); };
const dirP = (id) => path.join(DATOS, 'proyectos', id);
const lista = (d, re) => (fs.existsSync(d) ? fs.readdirSync(d).filter((f) => re.test(f)).sort() : []);
// Python: el del entorno propio del editor si existe (asi se instala en Mac), si no el del sistema
const PY = [process.env.FEROZ_PYTHON, path.join(DATOS, '.venv', 'bin', 'python'), path.join(DATOS, '.venv', 'Scripts', 'python.exe')].find((f) => f && fs.existsSync(f)) || (process.platform === 'win32' ? 'python' : 'python3');
const python = (args) => spawn(PY, ['-u', path.join(RAIZ, 'tools', 'ingest.py'), ...args], { env: { ...process.env, PYTHONIOENCODING: 'utf-8', FEROZ_DATOS: DATOS } });
const correr = (cmd, args) => new Promise((ok) => { const p = spawn(cmd, args); let s = ''; p.stderr.on('data', (c) => (s += c)); p.on('error', (e) => ok({ cod: 1, sal: String(e) })); p.on('close', (cod) => ok({ cod, sal: s })); });
const tieneAudio = (f) => spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'a:0', '-show_entries', 'stream=codec_type', '-of', 'csv=p=0', f], { encoding: 'utf8' }).stdout.includes('audio');

function estatico(req, res, archivo) {
  if (![RAIZ, DATOS].some((b) => archivo.startsWith(b)) || !fs.existsSync(archivo) || fs.statSync(archivo).isDirectory()) { res.writeHead(404); return res.end('no existe'); }
  const tam = fs.statSync(archivo).size;
  const tipo = MIME[path.extname(archivo).toLowerCase()] || 'application/octet-stream';
  const r = /bytes=(\d*)-(\d*)/.exec(req.headers.range || '');
  if (r) {
    const ini = r[1] ? Number(r[1]) : 0;
    const fin = r[2] ? Math.min(Number(r[2]), tam - 1) : tam - 1;
    res.writeHead(206, { 'content-type': tipo, 'accept-ranges': 'bytes', 'content-range': `bytes ${ini}-${fin}/${tam}`, 'content-length': fin - ini + 1, 'cache-control': 'no-store' });
    return enviar(fs.createReadStream(archivo, { start: ini, end: fin }), res);
  }
  res.writeHead(200, { 'content-type': tipo, 'content-length': tam, 'accept-ranges': 'bytes', 'cache-control': 'no-store' });
  enviar(fs.createReadStream(archivo), res);
}

function medidas(video) { // ancho, alto (ya girado) y duracion de un video
  const r = spawnSync('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height,r_frame_rate:stream_side_data=rotation:format=duration', '-of', 'json', video], { encoding: 'utf8' });
  try {
    const j = JSON.parse(r.stdout), s = j.streams[0], rot = Math.abs(Number(s.side_data_list?.[0]?.rotation || 0));
    const [w, h] = rot === 90 || rot === 270 ? [s.height, s.width] : [s.width, s.height];
    const [a, b] = String(s.r_frame_rate || '0/1').split('/').map(Number);
    return { w, h, dur: Number(j.format.duration), fps: b ? a / b : 0 };
  } catch { return null; }
}

function ingerir(id, videos, formato) { // una o varias tomas: se unen en el orden en que llegaron
  const d = dirP(id), est = { fase: 'preparar', error: '' };
  ingestas.set(id, est);
  const py = python(['build', videos[0], id, '--dur', '0', ...videos.slice(1).flatMap((v) => ['--toma', v])]);
  let sal = '';
  py.stdout.on('data', (c) => {
    sal += c;
    if (sal.includes('propuesta de corte')) est.fase = 'cara';
    else if (sal.includes('crudo.mp4 listo')) est.fase = 'transcribir';
  });
  py.stderr.on('data', (c) => (sal += c));
  py.on('error', (e) => { est.fase = 'error'; est.error = String(e); });
  py.on('close', (cod) => {
    if (cod !== 0) { est.fase = 'error'; est.error = sal.trim().slice(-500) || 'falló el proceso'; return; }
    fs.writeFileSync(path.join(d, 'plan.json'), JSON.stringify({ formato }, null, 1));
    for (const v of videos) fs.rmSync(v, { force: true });
    est.fase = 'listo';
  });
}

// ---------- revision final del MP4 exportado ----------
async function revisar(d, nombre, esperado) {
  const f = path.join(d, 'export', nombre + '.mp4'), plan = leer(path.join(d, 'plan.json'), {}), words = leer(path.join(d, 'words.json'), { palabras: [] });
  const m = medidas(f), R = [], pon = (ok, texto, detalle = '') => R.push({ ok, texto, detalle });
  if (!m) return [{ ok: 'mal', texto: 'No se pudo leer el MP4', detalle: '' }];
  const sonido = tieneAudio(f);
  const { sal } = await correr('ffmpeg', ['-hide_banner', '-nostats', '-i', f, '-vf', 'blackdetect=d=0.4:pix_th=0.08', ...(sonido ? ['-af', 'silencedetect=noise=-38dB:d=0.7,loudnorm=print_format=json'] : []), '-f', 'null', '-']);
  pon(m.w === 1080 && m.h === 1920 && Math.abs(m.fps - 30) < 0.5 ? 'ok' : 'mal', 'Tamaño y cuadros por segundo', `${m.w} × ${m.h}, ${m.fps.toFixed(0)} cuadros por segundo`);
  pon(!esperado || Math.abs(m.dur - esperado) < 0.4 ? 'ok' : 'mal', 'Duración igual a la de tu edición', `${m.dur.toFixed(1)} s` + (esperado ? ` (edición: ${esperado.toFixed(1)} s)` : ''));
  if (!sonido) pon(plan.formato === 'broll' && !plan.cancion?.archivo ? 'ojo' : 'mal', 'Sonido', plan.formato === 'broll' ? 'El montaje no tiene canción: sale mudo.' : 'El video salió sin sonido.');
  else {
    const sil = [...sal.matchAll(/silence_start: ([\d.]+)[\s\S]*?silence_end: ([\d.]+)/g)].map((x) => [Number(x[1]), Number(x[2])]);
    const cola = /silence_start: ([\d.]+)(?![\s\S]*silence_end)/.exec(sal), finMudo = cola ? m.dur - Number(cola[1]) : (sil.length && sil.at(-1)[1] > m.dur - 0.15 ? sil.at(-1)[1] - sil.at(-1)[0] : 0);
    pon(finMudo < 1.2 ? 'ok' : 'mal', 'Sonido hasta el final', finMudo < 1.2 ? '' : `Los últimos ${finMudo.toFixed(1)} s quedan en silencio.`);
    const medio = sil.filter(([a, b]) => a > 0.3 && b < m.dur - 0.3);
    pon(!medio.length ? 'ok' : 'ojo', 'Sin pausas largas', medio.length ? `${medio.length} silencio(s) de más de 0,7 s: ` + medio.slice(0, 4).map(([a]) => `${Math.floor(a / 60)}:${String(Math.floor(a % 60)).padStart(2, '0')}`).join(', ') : '');
    const lufs = Number(/"input_i"\s*:\s*"(-?[\d.]+)"/.exec(sal)?.[1]);
    if (Number.isFinite(lufs)) pon(lufs > -18 && lufs < -10 ? 'ok' : 'ojo', 'Volumen parejo', `${lufs.toFixed(1)} LUFS (lo normal en reels es cerca de -14)`);
  }
  const negro = [...sal.matchAll(/black_start:([\d.]+)/g)].map((x) => Number(x[1]));
  pon(!negro.length ? 'ok' : 'ojo', 'Sin cuadros en negro', negro.length ? `Hay negro en el segundo ${negro.slice(0, 3).map((t) => t.toFixed(1)).join(', ')}.` : '');
  if (words.palabras.length) {
    const mul = words.palabras.filter((p) => /^(e+h+|e+m+|m{2,}|h+m+|u+h+|u+m+)[.,…]*$/i.test(p.w));
    pon(!mul.length ? 'ok' : 'ojo', 'Sin muletillas', mul.length ? `Quedaron ${mul.length}: ` + mul.slice(0, 4).map((p) => `«${p.w}» (${p.t0.toFixed(0)} s)`).join(', ') : '');
  }
  return R;
}

async function api(req, res, p, url) {
  const [, , que, id, a, b] = p.split('/');
  if (que === 'proyectos') {
    return json(res, lista(path.join(DATOS, 'proyectos'), ID).filter((x) => fs.existsSync(path.join(dirP(x), 'words.json')) && fs.existsSync(path.join(dirP(x), 'plan.json'))).map((x) => {
      const m = leer(path.join(dirP(x), 'meta.json'), {}), pl = leer(path.join(dirP(x), 'plan.json'), {});
      return { id: x, formato: pl.formato || '', dur: m.dur || 0, exports: lista(path.join(dirP(x), 'export'), /\.mp4$/).length };
    }));
  }
  if (que === 'canciones') return json(res, lista(CANCIONES, AUDIO));
  if (que === 'cancion' && req.method === 'PUT') { // añade una cancion al banco
    if (!AUDIO.test(id || '')) return json(res, { error: 'La canción tiene que ser mp3, m4a o wav.' }, 400);
    fs.mkdirSync(CANCIONES, { recursive: true });
    await pipeline(req, fs.createWriteStream(path.join(CANCIONES, id)));
    return json(res, { ok: 1, nombre: id });
  }
  if (!ID.test(id || '')) return json(res, { error: 'id' }, 400);
  const d = dirP(id);
  if (que === 'subir' && req.method === 'PUT') { // recibe una toma; con la ultima arranca el proceso
    const formato = url.searchParams.get('formato'), ext = (path.extname(url.searchParams.get('nombre') || '') || '.mp4').toLowerCase();
    const parte = Number(url.searchParams.get('parte') || 0), total = Number(url.searchParams.get('de') || 1);
    if (!CON_VOZ.includes(formato)) return json(res, { error: 'formato' }, 400);
    if (!VIDEO.test(ext)) return json(res, { error: 'Ese archivo no es un video (mp4 o mov).' }, 400);
    if (!(parte >= 0 && parte < total && total <= 12)) return json(res, { error: 'tomas' }, 400);
    if (ingestas.has(id) && !['listo', 'error'].includes(ingestas.get(id).fase)) return json(res, { error: 'ya se está procesando' }, 409);
    fs.mkdirSync(d, { recursive: true });
    const video = path.join(d, `_subida${parte}${ext}`);
    await pipeline(req, fs.createWriteStream(video));
    const m = medidas(video);
    if (!m) { fs.rmSync(video, { force: true }); return json(res, { error: 'No se pudo leer el video.' }, 400); }
    if (parte === 0) fs.writeFileSync(path.join(d, 'subida.json'), JSON.stringify({ nombre: url.searchParams.get('nombre') || '', tomas: total, ...m }, null, 1));
    if (parte === total - 1) ingerir(id, lista(d, /^_subida\d+\./).sort((x, y) => parseInt(x.slice(7)) - parseInt(y.slice(7))).map((f) => path.join(d, f)), formato);
    return json(res, { ok: 1, ...m });
  }
  if (que === 'nuevo' && req.method === 'POST') { // montaje de B-roll: no hay video hablando ni transcripcion
    if (fs.existsSync(d)) return json(res, { error: 'ya existe' }, 409);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ tipo: 'montaje', dur: 0 }, null, 1));
    fs.writeFileSync(path.join(d, 'words.json'), JSON.stringify({ palabras: [] }));
    fs.writeFileSync(path.join(d, 'plan.json'), JSON.stringify({ formato: 'broll' }, null, 1));
    return json(res, { ok: 1 });
  }
  if (que === 'estado') return json(res, ingestas.get(id) || { fase: fs.existsSync(path.join(d, 'words.json')) ? 'listo' : 'nada', error: '' });
  if (que === 'proyecto') {
    return json(res, { meta: leer(path.join(d, 'meta.json')), words: leer(path.join(d, 'words.json')), plan: leer(path.join(d, 'plan.json'), null),
      cfg: leer(path.join(d, 'cfg.json'), {}), corte: leer(path.join(d, 'corte.json'), null), subida: leer(path.join(d, 'subida.json'), null),
      imgs: lista(path.join(d, 'img'), /^\d\d\.(jpe?g|png|webp)$/i), medios: lista(path.join(d, 'medios'), /^\d\d\.(jpe?g|png|webp|mp4)$/i),
      exports: lista(path.join(d, 'export'), /\.mp4$/) });
  }
  if (que === 'guardar' && req.method === 'POST' && ['plan', 'cfg'].includes(a)) {
    const t = (await cuerpo(req)).toString('utf8'); JSON.parse(t);
    fs.writeFileSync(path.join(d, a + '.json'), t);
    if (a === 'plan' && leer(path.join(d, 'meta.json'), {}).tipo === 'montaje') { // la duracion de un montaje sale de sus clips
      const pl = JSON.parse(t), hay = new Set(lista(path.join(d, 'medios'), /^\d\d\./).map((f) => Number(f.slice(0, 2))));
      const dur = (pl.clips || []).reduce((s, c) => s + (hay.has(c.n) ? Math.max(0.3, c.seg || 2) : 0), 0);
      fs.writeFileSync(path.join(d, 'meta.json'), JSON.stringify({ tipo: 'montaje', dur }, null, 1));
    }
    return json(res, { ok: 1 });
  }
  if (que === 'corte' && req.method === 'POST') { // guarda corte.json y vuelve a cortar el video crudo
    const t = (await cuerpo(req)).toString('utf8'); JSON.parse(t);
    if (cortando.has(id)) return json(res, { error: 'ya se está cortando este video' }, 409);
    cortando.add(id);
    try {
      fs.writeFileSync(path.join(d, 'corte.json'), t);
      const py = python(['recortar', id]);
      let sal = ''; py.stdout.on('data', (c) => (sal += c)); py.stderr.on('data', (c) => (sal += c));
      const cod = await new Promise((ok) => { py.on('close', ok); py.on('error', (e) => { sal += e; ok(1); }); });
      return cod === 0 ? json(res, { ok: 1 }) : json(res, { error: sal.trim().slice(-600) || 'falló el corte' }, 500);
    } finally { cortando.delete(id); }
  }
  if (['img', 'medio'].includes(que) && /^\d\d$/.test(a || '') && ['PUT', 'DELETE'].includes(req.method)) {
    const di = path.join(d, que === 'img' ? 'img' : 'medios'); fs.mkdirSync(di, { recursive: true });
    const borra = () => { for (const f of lista(di, new RegExp('^' + a + '\\.'))) fs.rmSync(path.join(di, f), { force: true }); };
    if (req.method === 'DELETE') { borra(); return json(res, { ok: 1 }); }
    const tipo = req.headers['content-type'] || '';
    if (que === 'medio' && tipo.startsWith('video/')) { // un clip: se deja en mp4 a 30 cuadros, sin sonido y facil de saltar
      const tmp = path.join(di, `_${a}.tmp`);
      await pipeline(req, fs.createWriteStream(tmp));
      borra();
      const r = await correr('ffmpeg', ['-v', 'error', '-y', '-i', tmp, '-an', '-vf', "scale='min(1080,iw)':-2:flags=lanczos,fps=30,setsar=1", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '19', '-g', '10', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', path.join(di, a + '.mp4')]);
      fs.rmSync(tmp, { force: true });
      if (r.cod !== 0) return json(res, { error: 'No se pudo leer ese clip.' }, 400);
      return json(res, { ok: 1, nombre: a + '.mp4', ...medidas(path.join(di, a + '.mp4')) });
    }
    if (!tipo.startsWith('image/')) return json(res, { error: 'Tiene que ser una imagen o un video.' }, 400);
    const ext = { 'image/png': '.png', 'image/webp': '.webp' }[tipo] || '.jpg', dato = await cuerpo(req);
    borra(); fs.writeFileSync(path.join(di, a + ext), dato); return json(res, { ok: 1, nombre: a + ext });
  }
  if (que === 'revision' && ID.test(a || '')) return json(res, await revisar(d, a, Number(url.searchParams.get('dur')) || 0));
  if (que === 'render' && req.method === 'POST' && ID.test(a || '')) {
    const k = id + '/' + a;
    if (b === 'inicio') {
      const { fps = 30, dur = 0 } = JSON.parse((await cuerpo(req)).toString() || '{}');
      const de = path.join(d, 'export'); fs.mkdirSync(de, { recursive: true });
      const out = path.join(de, a + '.mp4'), src = path.join(d, 'src.mp4'), can = leer(path.join(d, 'plan.json'), {}).cancion;
      const hayVoz = fs.existsSync(src) && tieneAudio(src), fCan = can?.archivo && AUDIO.test(can.archivo) ? path.join(CANCIONES, can.archivo) : '';
      const hayCan = fCan && fs.existsSync(fCan);
      const args = ['-v', 'error', '-y', '-f', 'h264', '-r', String(fps), '-i', '-'];
      let n = 1, iV = 0, iC = 0, filtro = '';
      if (hayVoz) { args.push('-i', src); iV = n++; }
      if (hayCan) { args.push('-stream_loop', '-1', '-ss', String(Math.max(0, Number(can.inicio) || 0)), '-i', fCan); iC = n++; }
      const NIV = 'loudnorm=I=-14:TP=-1.5:LRA=11'; // la voz se nivela; la cancion va bajita debajo
      if (hayVoz && hayCan) filtro = `[${iV}:a]${NIV}[v];[${iC}:a]volume=${Math.min(1, Math.max(0, Number(can.vol) || 0.2)).toFixed(2)}[m];[v][m]amix=inputs=2:duration=first:dropout_transition=0:normalize=0[a]`;
      else if (hayVoz) filtro = `[${iV}:a]${NIV}[a]`;
      else if (hayCan) filtro = `[${iC}:a]${NIV}[a]`;
      if (filtro) args.push('-filter_complex', filtro, '-map', '0:v', '-map', '[a]', '-c:a', 'aac', '-b:a', '192k', '-ar', '48000'); else args.push('-map', '0:v');
      args.push('-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p', '-r', String(fps), ...(dur > 0 ? ['-t', String(dur)] : ['-shortest']), '-movflags', '+faststart', out);
      const ff = spawn('ffmpeg', args);
      let err = ''; ff.stderr.on('data', (c) => (err += c)); ff.stdin.on('error', () => {});
      renders.get(k)?.ff.kill();
      renders.set(k, { ff, n: 0, err: () => err });
      return json(res, { ok: 1 });
    }
    const r = renders.get(k);
    if (!r) return json(res, { error: 'sin render' }, 400);
    if (b === 'frame') {
      const buf = await cuerpo(req), f = Number(url.searchParams.get('f') ?? r.n);
      if (f < r.n) return json(res, { ok: 1, repetido: 1 });
      r.n = f + 1; return r.ff.stdin.write(buf, () => json(res, { ok: 1 }));
    }
    if (b === 'fin') {
      r.ff.stdin.end();
      const cod = await new Promise((ok) => r.ff.on('close', ok));
      renders.delete(k);
      return cod === 0 ? json(res, { ok: 1, url: `/proyectos/${id}/export/${a}.mp4` }) : json(res, { error: r.err().slice(-400) }, 500);
    }
  }
  json(res, { error: 'ruta' }, 404);
}

http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://x'), p = decodeURIComponent(url.pathname);
    if (p.startsWith('/api/')) return await api(req, res, p, url);
    if (p.startsWith('/proyectos/') || p.startsWith('/canciones/')) return estatico(req, res, path.join(DATOS, p));
    estatico(req, res, path.join(RAIZ, 'app', p === '/' ? 'index.html' : p));
  } catch (e) { console.error(e); json(res, { error: String(e) }, 500); }
}).listen(PUERTO, '127.0.0.1', () => { fs.mkdirSync(path.join(DATOS, 'proyectos'), { recursive: true }); fs.mkdirSync(CANCIONES, { recursive: true }); console.log(`Feroz Editor en http://localhost:${PUERTO} (datos en ${DATOS})`); });
