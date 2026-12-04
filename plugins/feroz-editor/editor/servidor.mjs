// Servidor local de Feroz Editor. Sin dependencias: node servidor.mjs
import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { spawn, spawnSync } from 'node:child_process';
import { pipeline } from 'node:stream/promises';
import { fileURLToPath } from 'node:url';

const RAIZ = path.dirname(fileURLToPath(import.meta.url));
const CASA = path.join(os.homedir(), 'FerozEditor');
const DATOS = process.env.FEROZ_DATOS ? path.resolve(process.env.FEROZ_DATOS) : fs.existsSync(path.join(CASA, 'proyectos')) ? CASA : RAIZ; // donde viven los proyectos y las canciones
const PUERTO = Number(process.env.PORT || 4320);
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8', '.mp4': 'video/mp4', '.mov': 'video/quicktime', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg',
  '.png': 'image/png', '.webp': 'image/webp', '.svg': 'image/svg+xml', '.mp3': 'audio/mpeg', '.m4a': 'audio/mp4', '.wav': 'audio/wav' };
const ID = /^[\w-]{1,60}$/;
const CON_VOZ = ['basico', 'yapping', 'pro', 'f101']; // formatos que parten de un video hablando a camara
const VIDEO = /^\.(mp4|mov|m4v|webm|mkv)$/;
const AUDIO = /^[^/\\:*?"<>|]{1,120}\.(mp3|m4a|wav)$/i;
const CANCIONES = path.join(DATOS, 'canciones');
const BANCO = path.join(DATOS, 'banco');
const FUENTES = path.join(DATOS, 'fuentes');
const FUENTE = /^[^/\\:*?"<>|#%&]{1,120}\.(ttf|otf|woff2)$/i;
const APOYO = /^[^/\\:*?"<>|#%&]{1,120}\.(jpe?g|png|webp|mp4|mov)$/i;
const CONOCE = [path.join(RAIZ, '..', 'conocimiento'), path.join(RAIZ, 'plugin', 'conocimiento')]; // el criterio de FCL: dentro del plugin o en la carpeta de desarrollo
const ENTORNO = process.env;
// El Claude de la persona: el editor lo usa para proponer el hook, elegir apoyos y describir sus fotos.
// Se busca donde lo deja cada forma de instalarlo (la sesion que abrio el editor, la terminal, la app de escritorio, npm) y se recuerda en claude.txt.
const F_CLAUDE = path.join(DATOS, 'claude.txt');
function buscaClaude() {
  const casa = os.homedir(), win = process.platform === 'win32', E = ENTORNO;
  const guardado = (() => { try { return fs.readFileSync(F_CLAUDE, 'utf8').trim(); } catch { return ''; } })();
  const fijos = [E.FEROZ_CLAUDE, E.CLAUDE_CODE_EXECPATH, guardado, path.join(casa, '.local', 'bin', win ? 'claude.exe' : 'claude'), path.join(casa, '.claude', 'local', 'claude'),
    '/opt/homebrew/bin/claude', '/usr/local/bin/claude', path.join(casa, '.npm-global', 'bin', 'claude'), path.join(casa, '.bun', 'bin', 'claude')];
  let f = fijos.find((x) => x && fs.existsSync(x));
  if (!f && !win) { // lo que la terminal de la persona encuentra al escribir "claude"
    try { const r = spawnSync(E.SHELL || '/bin/zsh', ['-lic', 'command -v claude'], { encoding: 'utf8', timeout: 8000 }); f = (r.stdout || '').split(/\r?\n/).map((s) => s.trim()).filter((s) => s.startsWith('/') && fs.existsSync(s)).pop(); } catch { /* sin terminal */ }
  }
  if (!f) { // el que trae la app de escritorio, dentro de sus datos
    const raices = win ? [path.join(E.LOCALAPPDATA || '', 'Claude-Data'), path.join(E.APPDATA || '', 'Claude')]
      : [path.join(casa, 'Library', 'Application Support', 'Claude-Data'), path.join(casa, 'Library', 'Application Support', 'Claude'), path.join(casa, '.config', 'Claude')];
    const hallados = [], baja = (d, n) => {
      if (n > 6) return; let L = []; try { L = fs.readdirSync(d, { withFileTypes: true }); } catch { return; }
      for (const e of L) { const p = path.join(d, e.name); if (e.isDirectory()) { if (!/cache|storage|indexeddb|logs|blob/i.test(e.name)) baja(p, n + 1); } else if (/^claude(\.exe)?$/i.test(e.name) && /claude-code/i.test(p)) hallados.push(p); }
    };
    raices.forEach((r) => baja(r, 0));
    f = hallados.map((p) => [fs.statSync(p).mtimeMs, p]).sort((a, b) => b[0] - a[0])[0]?.[1];
  }
  if (f) { if (f !== guardado) { try { fs.mkdirSync(DATOS, { recursive: true }); fs.writeFileSync(F_CLAUDE, f); } catch { /* carpeta de solo lectura */ } } return { cmd: f, shell: false, hay: true }; }
  const npm = win ? path.join(E.APPDATA || '', 'npm', 'claude.cmd') : '';
  if (npm && fs.existsSync(npm)) return { cmd: `"${npm}"`, shell: true, hay: true };
  return { cmd: 'claude', shell: win, hay: false };
}
let CLAUDE = buscaClaude();
const ENTORNO_CLAUDE = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^CLAUDE_?CODE/.test(k)));
const FALTA = {
  no: 'el editor no encuentra tu Claude. En Claude Code escribe /feroz-editor-instalar y lo dejo conectado (es una sola vez).',
  sesion: 'tu Claude todavía no tiene la sesión iniciada para el editor. En Claude Code escribe /feroz-editor-instalar y te guío para iniciarla (es una sola vez).',
};
const sinClaude = (r) => r.cod === 127 || /not recognized|not found|ENOENT|no se reconoce/i.test(r.err);
const sinSesion = (r) => /not logged in|please run \/login|invalid api key|authentication_error|token has expired|unauthorized/i.test((r.sal || '').slice(0, 600) + (r.err || '').slice(0, 600));
// le pregunta algo al Claude de la persona (sin pantalla) y devuelve lo que contesto; si no se pudo, r.falta dice por que
const preguntar = (pedido, extra = []) => new Promise((ok) => {
  if (!CLAUDE.hay || (!CLAUDE.shell && !fs.existsSync(CLAUDE.cmd))) CLAUDE = buscaClaude(); // pudo instalarse o actualizarse mientras tanto
  const fin = (r) => { if (sinClaude(r)) r.falta = FALTA.no; else if (r.cod !== 0 && sinSesion(r)) r.falta = FALTA.sesion; ok(r); };
  const p = spawn(CLAUDE.cmd, ['-p', ...extra], { cwd: os.tmpdir(), env: ENTORNO_CLAUDE, shell: CLAUDE.shell, windowsHide: true });
  let sal = '', err = ''; const t = setTimeout(() => p.kill(), 240000);
  p.stdout.on('data', (c) => (sal += c)); p.stderr.on('data', (c) => (err += c));
  p.on('error', (e) => { clearTimeout(t); fin({ cod: 127, sal, err: String(e) }); });
  p.on('close', (cod) => { clearTimeout(t); fin({ cod, sal, err }); });
  p.stdin.on('error', () => {}); p.stdin.end(pedido);
});
// ---------- indice de apoyos ----------
// El editor no copia las fotos ni los clips de la persona: recorre las carpetas que ella señala y guarda, de cada archivo,
// donde esta, una miniatura y una descripcion corta. Solo se convierte lo que termina dentro de un reel.
const INDICE = path.join(DATOS, 'indice'), F_IND = path.join(INDICE, 'indice.json'), F_CARP = path.join(INDICE, 'carpetas.json');
const FOTO = /\.(jpe?g|png|webp)$/i, CLIP = /\.(mp4|mov|m4v)$/i;
let IND = null, guardaT = 0;
const indice = () => (IND ??= leer(F_IND, {}));
const guardaIndice = () => { clearTimeout(guardaT); guardaT = setTimeout(() => { fs.mkdirSync(INDICE, { recursive: true }); fs.writeFileSync(F_IND, JSON.stringify(IND)); }, 400); };
const idDe = (ruta) => crypto.createHash('md5').update(path.resolve(ruta).toLowerCase()).digest('hex').slice(0, 10);
const sirve = (e) => e.tipo === 'foto' || (e.h > e.w && e.dur >= 2 && e.dur <= 20); // clips verticales cortos; lo demas no entra a un reel
const catalogo = () => Object.entries(indice()).filter(([, e]) => sirve(e)).map(([n, e]) => ({ n, tipo: e.tipo, cat: e.cat || '', desc: e.desc || e.carp || '' }));
const suave = (cmd, args) => new Promise((ok) => { // corre con prioridad baja para no frenar el computador
  const p = spawn(cmd, args, { windowsHide: true }); let s = '';
  try { os.setPriority(p.pid, os.constants.priority.PRIORITY_LOW); } catch { /* ya termino */ }
  p.stdout.on('data', (c) => (s += c)); p.stderr.on('data', () => {}); p.on('error', () => ok({ cod: 1, sal: '' })); p.on('close', (cod) => ok({ cod, sal: s }));
});
const miniDe = async (n) => { // miniatura de un apoyo; se hace una vez
  const e = indice()[n], f = path.join(INDICE, 'mini', n + '.jpg');
  if (!e || !fs.existsSync(e.ruta)) return null;
  if (!fs.existsSync(f)) { fs.mkdirSync(path.dirname(f), { recursive: true }); await suave('ffmpeg', ['-v', 'error', '-y', '-threads', '1', ...(e.tipo === 'clip' ? ['-ss', '0.5'] : []), '-i', e.ruta, '-frames:v', '1', '-vf', "scale='min(420,iw)':-2", '-q:v', '4', f]); }
  return fs.existsSync(f) ? f : null;
};
const EST = { escaneando: false, mirando: false, mirados: 0, error: '' };
async function escanear() { // busca archivos nuevos en las carpetas señaladas y quita los que ya no existen
  if (EST.escaneando) return; EST.escaneando = true;
  try {
    const I = indice(), recorre = (d, out = []) => { let L = []; try { L = fs.readdirSync(d, { withFileTypes: true }); } catch { return out; } for (const e of L) { if (e.name.startsWith('.') || e.name === 'node_modules') continue; const f = path.join(d, e.name); if (e.isDirectory()) recorre(f, out); else if (FOTO.test(e.name) || CLIP.test(e.name)) out.push(f); } return out; };
    for (const [n, e] of Object.entries(I)) if (!fs.existsSync(e.ruta)) { delete I[n]; guardaIndice(); }
    const huella = (f) => { try { const fd = fs.openSync(f, 'r'), b = Buffer.alloc(65536), k = fs.readSync(fd, b, 0, 65536, 0); fs.closeSync(fd); return fs.statSync(f).size + ':' + crypto.createHash('md5').update(b.subarray(0, k)).digest('hex'); } catch { return ''; } };
    const vistas = new Set();
    for (const e of Object.values(I)) if (e.tipo === 'foto') { e.hu ??= huella(e.ruta); vistas.add(e.hu); }
    for (const carpeta of leer(F_CARP, [])) {
      for (const f of recorre(carpeta)) {
        const n = idDe(f); if (I[n]) continue;
        const carp = path.basename(path.dirname(f));
        if (FOTO.test(f)) { const hu = huella(f); if (vistas.has(hu)) continue; vistas.add(hu); I[n] = { ruta: f, tipo: 'foto', carp, hu }; }
        else {
          const r = await suave('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height:stream_side_data=rotation:format=duration', '-of', 'json', f]);
          try { const j = JSON.parse(r.sal), s = j.streams[0], rot = Math.abs(Number(s.side_data_list?.[0]?.rotation || 0)), gira = rot === 90 || rot === 270; I[n] = { ruta: f, tipo: 'clip', carp, w: gira ? s.height : s.width, h: gira ? s.width : s.height, dur: Math.round(Number(j.format.duration) * 10) / 10 }; } catch { continue; }
        }
        guardaIndice();
      }
    }
  } finally { EST.escaneando = false; }
  mirar();
}
async function mirar() { // el Claude de la persona mira (una sola vez) lo que aun no tiene descripcion, de a 10 y sin afan
  if (EST.mirando) return; EST.mirando = true;
  try {
    while (EST.mirados < 400) { // tope por sesion, para no gastar de mas sin que la persona lo pida
      const I = indice(), faltan = Object.entries(I).filter(([, e]) => sirve(e) && !e.cat).slice(0, 10);
      if (!faltan.length) break;
      const rutas = []; for (const [n] of faltan) rutas.push(await miniDe(n));
      const ok = faltan.map((x, i) => [x, rutas[i]]).filter(([, r]) => r);
      for (const [[n], r] of faltan.map((x, i) => [x, rutas[i]])) if (!r) I[n].cat = 'sin clasificar'; // no se pudo abrir
      if (ok.length) {
        const temas = [...new Set(Object.values(I).map((e) => e.cat).filter((c) => c && c !== 'sin clasificar'))].slice(0, 60);
        const pedido = `Describe estas ${ok.length} imágenes del archivo personal de un creador de contenido (fotos y cuadros de sus videos), para poder buscarlas después. Lee cada una con la herramienta Read, con su ruta exacta:
${ok.map(([, r], i) => `${i}: ${r}`).join('\n')}

Para cada una da:
- "cat": el tema, una o dos palabras en minúsculas y en español. Usa uno de estos si encaja: ${temas.join(', ') || 'físico, entrenar, comida, trabajo, viaje, pareja, amigos, ciudad, naturaleza'}. Si ninguno encaja, crea otro.
- "desc": qué se ve y dónde, máximo 12 palabras, en español.
Responde SOLO con JSON válido, sin texto antes ni después: [{"i":0,"cat":"","desc":""}]`;
        const r = await preguntar(pedido, ['--allowedTools', 'Read', '--add-dir', path.join(INDICE, 'mini')]);
        if (r.falta) { EST.error = r.falta; break; }
        try { for (const x of JSON.parse(r.sal.slice(r.sal.indexOf('['), r.sal.lastIndexOf(']') + 1))) { const n = ok[x.i]?.[0]?.[0]; if (n && x.cat) { I[n].cat = String(x.cat).trim().toLowerCase().slice(0, 40); I[n].desc = String(x.desc || '').slice(0, 140); } } } catch { EST.error = 'Claude no respondió bien'; break; }
        for (const [[n]] of ok) if (!I[n].cat) I[n].cat = 'sin clasificar';
        EST.mirados += ok.length; EST.error = '';
      }
      guardaIndice();
      await new Promise((s) => setTimeout(s, 8000));
    }
  } finally { EST.mirando = false; }
}
const estadoIndice = () => { const C = catalogo(); return { carpetas: leer(F_CARP, []), fotos: C.filter((e) => e.tipo === 'foto').length, clips: C.filter((e) => e.tipo === 'clip').length, sinMirar: C.filter((e) => !e.cat).length, ...EST }; };
// Pinterest: busca imagenes para un tema y devuelve las primeras, con su titulo
async function pinterest(q, cuantas = 6) {
  const data = { options: { query: q, scope: 'pins', page_size: 25 }, context: {} };
  const url = 'https://www.pinterest.com/resource/BaseSearchResource/get/?source_url=' + encodeURIComponent('/search/pins/?q=' + encodeURIComponent(q)) + '&data=' + encodeURIComponent(JSON.stringify(data));
  const r = await fetch(url, { headers: { 'user-agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0 Safari/537.36', accept: 'application/json', 'x-pinterest-pws-handler': 'www/search/[scope].js' }, signal: AbortSignal.timeout(20000) });
  const j = await r.json(), out = [];
  for (const p of j?.resource_response?.data?.results || []) {
    const im = p?.images?.['736x'] || p?.images?.orig; if (!im?.url || p.videos || p.is_promoted) continue;
    out.push({ url: im.url, titulo: String(p.grid_title || p.title || p.description || '').replace(/\s+/g, ' ').trim().slice(0, 100) });
    if (out.length >= cuantas) break;
  }
  return out;
}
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
  if (que === 'claude') { // ¿el editor tiene con quien pensar? GET dice donde esta y si contesta; POST {ruta} lo señala a mano
    if (req.method === 'POST') {
      const ruta = String(JSON.parse((await cuerpo(req)).toString('utf8') || '{}').ruta || '').trim().replace(/^"|"$/g, '');
      if (!ruta || !fs.existsSync(ruta)) return json(res, { error: 'no existe ese archivo' }, 400);
      fs.mkdirSync(DATOS, { recursive: true }); fs.writeFileSync(F_CLAUDE, ruta); CLAUDE = { cmd: ruta, shell: false, hay: true };
    }
    if (!CLAUDE.hay) CLAUDE = buscaClaude();
    if (!CLAUDE.hay) return json(res, { hay: false, responde: false, problema: FALTA.no });
    const r = url.searchParams.get('probar') === '1' || req.method === 'POST' ? await preguntar('Responde solo con la palabra LISTO.') : null;
    return json(res, { hay: true, ruta: CLAUDE.cmd, responde: r ? !r.falta && r.cod === 0 : null, problema: r?.falta || '' });
  }
  if (que === 'fuentes') { // fuentes propias de la persona, para el hook y las palabras resaltadas
    if (!id) return json(res, lista(FUENTES, FUENTE));
    if (!FUENTE.test(id) || req.method !== 'PUT') return json(res, { error: 'La fuente tiene que ser ttf, otf o woff2.' }, 400);
    fs.mkdirSync(FUENTES, { recursive: true }); await pipeline(req, fs.createWriteStream(path.join(FUENTES, id)));
    return json(res, { ok: 1, nombre: id });
  }
  if (que === 'mini') { // miniatura de un apoyo del indice
    const f = /^[0-9a-f]{10}$/.test(id || '') ? await miniDe(id) : null;
    if (!f) { res.writeHead(404); return res.end(); }
    return estatico(req, res, f);
  }
  if (que === 'banco') return json(res, catalogo()); // lo que el editor conoce de la persona (para proponer; no se muestra como galeria)
  if (que === 'indice') {
    if (req.method === 'POST') { // la persona dice cuales son sus carpetas
      const c = JSON.parse((await cuerpo(req)).toString('utf8') || '{}').carpetas;
      if (!Array.isArray(c)) return json(res, { error: 'carpetas' }, 400);
      const L = [...new Set(c.map((s) => String(s || '').trim().replace(/^"|"$/g, '')).filter(Boolean).map((s) => path.resolve(s)))];
      const mala = L.find((d) => !fs.existsSync(d) || !fs.statSync(d).isDirectory());
      if (mala) return json(res, { error: 'No encuentro esa carpeta: ' + mala }, 400);
      fs.mkdirSync(INDICE, { recursive: true }); fs.writeFileSync(F_CARP, JSON.stringify(L, null, 1));
      escanear();
    }
    return json(res, estadoIndice());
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
  if (que === 'estado') return json(res, cortando.has(id) ? { fase: 'cortar', error: '' } : ingestas.get(id) || { fase: fs.existsSync(path.join(d, 'words.json')) ? 'listo' : 'nada', error: '' });
  if (que === 'onda') { // volumen del audio del reel, 50 valores por segundo, para dibujar la onda en la linea de tiempo
    const src = path.join(d, 'src.mp4'), f = path.join(d, 'onda.json');
    if (!fs.existsSync(src)) return json(res, { error: 'sin video' }, 404);
    const de = fs.statSync(src).mtimeMs, c = leer(f, null);
    if (c && c.de === de) return json(res, c);
    const r = spawnSync('ffmpeg', ['-v', 'error', '-i', src, '-vn', '-ac', '1', '-ar', '8000', '-f', 's16le', '-'], { maxBuffer: 1 << 29 });
    if (r.status !== 0 || !r.stdout?.length) return json(res, { error: 'no se pudo leer el audio' }, 500);
    const b = r.stdout, n = Math.floor(b.length / 2), p = [];
    for (let i = 0; i < n; i += 160) { let m = 0; for (let k = i; k < Math.min(n, i + 160); k++) m = Math.max(m, Math.abs(b.readInt16LE(k * 2))); p.push(Math.round(m / 327.68) / 100); }
    const o = { de, porSeg: 50, p }; fs.writeFileSync(f, JSON.stringify(o));
    return json(res, o);
  }
  if (que === 'usar' && req.method === 'POST' && /^\d\d$/.test(a || '')) { // trae al reel un apoyo del indice: aqui si se convierte, y solo este
    const e = indice()[url.searchParams.get('de') || ''];
    if (!e || !fs.existsSync(e.ruta)) return json(res, { error: 'ese apoyo ya no está en su carpeta' }, 404);
    const enImg = url.searchParams.get('en') === 'img'; // las imagenes del Storytelling van en su propia carpeta
    if (enImg && e.tipo !== 'foto') return json(res, { error: 'ahí solo van fotos' }, 400);
    const di = path.join(d, enImg ? 'img' : 'medios'); fs.mkdirSync(di, { recursive: true });
    for (const f of lista(di, new RegExp('^' + a + '\\.'))) fs.rmSync(path.join(di, f), { force: true });
    const sal = path.join(di, a + (e.tipo === 'clip' ? '.mp4' : '.jpg')), tmp = path.join(di, '_' + a + (e.tipo === 'clip' ? '.tmp.mp4' : '.tmp.jpg'));
    const r = e.tipo === 'clip'
      ? await correr('ffmpeg', ['-v', 'error', '-y', '-t', '12', '-i', e.ruta, '-an', '-vf', "scale='min(1080,iw)':-2,fps=30", '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-g', '10', '-pix_fmt', 'yuv420p', '-movflags', '+faststart', tmp])
      : await correr('ffmpeg', ['-v', 'error', '-y', '-i', e.ruta, '-frames:v', '1', '-vf', "scale='min(1600,iw)':-2", '-q:v', '3', tmp]);
    if (r.cod !== 0 || !fs.existsSync(tmp)) { fs.rmSync(tmp, { force: true }); return json(res, { error: 'no se pudo preparar ese apoyo' }, 500); }
    fs.renameSync(tmp, sal);
    return json(res, { ok: 1 });
  }
  if (que === 'pinterest' && req.method === 'POST') { // busca en Pinterest imagenes para ESTE video y las deja en su carpeta y en el indice
    const pal = (leer(path.join(d, 'words.json'), {}).palabras || []), dp = path.join(d, 'pinterest'), hecho = path.join(dp, 'busquedas.json');
    if (fs.existsSync(hecho) && url.searchParams.get('otra') !== '1') return json(res, { ...leer(hecho, {}), ya: 1 });
    if (pal.length < 5) return json(res, { error: 'este reel no tiene palabras transcritas' }, 400);
    const r = await preguntar(`Esto dice alguien en un reel:
<dicho>
${pal.map((w) => w.w).join(' ')}
</dicho>
Voy a buscar en Pinterest imágenes de apoyo con estética cuidada para ilustrarlo. Dame 6 búsquedas: cada una nombra algo concreto que se menciona o que representa una idea del video (un objeto, un lugar, una acción), de 2 a 4 palabras, en inglés, y termina con la palabra aesthetic. Que sean distintas entre sí. Para cada una da también "tema": una o dos palabras en español.
Responde SOLO con JSON válido: [{"q":"barrel sauna aesthetic","tema":"sauna"}]`);
    if (r.falta) return json(res, { error: r.falta }, 500);
    let B; try { B = JSON.parse(r.sal.slice(r.sal.indexOf('['), r.sal.lastIndexOf(']') + 1)).filter((b) => b.q).slice(0, 6); } catch { return json(res, { error: 'no pude armar las búsquedas' }, 500); }
    fs.mkdirSync(dp, { recursive: true });
    const I = indice(), bajadas = new Set(); let n = 0;
    for (const [k, b] of B.entries()) {
      let pins = []; try { pins = await pinterest(String(b.q), 5); } catch { /* sin conexion o Pinterest no contesto */ }
      for (const [i, p] of pins.entries()) {
        const f = path.join(dp, `${String(b.tema || 'tema').toLowerCase().replace(/[^a-z0-9áéíóúñ]+/gi, '-').slice(0, 24)}-${k}${i}.jpg`);
        try { const x = await fetch(p.url, { signal: AbortSignal.timeout(20000) }); if (!x.ok) continue; const dato = Buffer.from(await x.arrayBuffer()), hu = crypto.createHash('md5').update(dato).digest('hex'); if (bajadas.has(hu)) continue; bajadas.add(hu); fs.writeFileSync(f, dato); } catch { continue; }
        I[idDe(f)] = { ruta: f, tipo: 'foto', carp: 'pinterest', cat: String(b.tema || 'pinterest').toLowerCase().slice(0, 40), desc: ('Pinterest · ' + (p.titulo || b.q)).slice(0, 140), reel: id }; n++;
      }
    }
    guardaIndice();
    const o = { busquedas: B.map((b) => b.q), imagenes: n }; fs.writeFileSync(hecho, JSON.stringify(o, null, 1));
    return n ? json(res, o) : json(res, { error: 'Pinterest no devolvió imágenes (¿sin internet?)' }, 502);
  }
  if (que === 'historia' && req.method === 'POST') { // Storytelling: titulo fijo y una imagen por idea, una tras otra
    const pal = (leer(path.join(d, 'words.json'), {}).palabras || []), cat = catalogo().filter((e) => e.tipo === 'foto');
    if (pal.length < 5) return json(res, { error: 'este reel no tiene palabras transcritas' }, 400);
    if (!cat.length) return json(res, { error: 'todavía no conozco tus fotos: señala tus carpetas en Asistente de rodaje → Tus fotos y videos' }, 400);
    const dur = pal[pal.length - 1].t1, cuantas = Math.min(40, Math.max(4, Math.round(dur / 3.5)));
    const dicho = pal.map((w, i) => `${i}:${w.w}` + (i % 8 === 0 ? `[${w.t0.toFixed(1)}s]` : '')).join(' ');
    const porTema = {};
    for (const e of cat) (porTema[e.cat || 'sin clasificar'] ??= []).push(e);
    const banco = Object.entries(porTema).map(([t, L]) => `## ${t}\n` + L.map((e) => [Math.random(), e]).sort((a, b) => a[0] - b[0]).slice(0, 24).map(([, e]) => `${e.n}${e.desc ? ' — ' + e.desc : ''}`).join('\n')).join('\n\n');
    const r = await preguntar(`Eres el editor de un reel vertical de alguien hablando a cámara, en formato "101": arriba va un título fijo en una caja negra y, pegada debajo, UNA imagen que cambia con cada idea que la persona va diciendo.

Lo que dice (cada palabra lleva delante su índice; cada 8 palabras va entre corchetes el segundo en que suena). El reel dura ${dur.toFixed(0)} segundos:
<dicho>
${dicho}
</dicho>

Imágenes disponibles, por tema:
<banco>
${banco}
</banco>

Dame:
- "titulo": el tema del video en 2 o 3 palabras, al estilo «Sauna 101» o «Testosterona 101».
- "imagenes": alrededor de ${cuantas}, en orden, desde el primer segundo hasta el final. Cada una entra en la palabra donde empieza esa idea ("de" = índice de esa palabra) y se queda hasta que entra la siguiente: entre 2.5 y 6 segundos cada una. Tiene que mostrar lo que se está diciendo en ese momento; si no hay una exacta, la que mejor lo represente. "archivo" = el código exacto de la imagen. No repitas ninguna.
Responde SOLO con JSON válido, sin texto antes ni después: {"titulo":"","imagenes":[{"de":0,"archivo":""}]}`);
    if (r.falta) return json(res, { error: r.falta }, 500);
    try {
      const j = JSON.parse(r.sal.slice(r.sal.indexOf('{'), r.sal.lastIndexOf('}') + 1)), nombres = new Set(cat.map((e) => e.n)), usados = new Set(), imagenes = [];
      let libre = -1;
      for (const a of (j.imagenes || []).filter((a) => Number.isInteger(a.de) && a.de >= 0 && a.de < pal.length && nombres.has(a.archivo)).sort((a, b) => a.de - b.de)) {
        const t = pal[a.de].t0; if (t < libre || usados.has(a.archivo) || imagenes.length >= 60) continue;
        imagenes.push({ de: imagenes.length ? a.de : 0, archivo: a.archivo }); usados.add(a.archivo); libre = t + 2;
      }
      return json(res, { titulo: String(j.titulo || '').slice(0, 40), imagenes });
    } catch { return json(res, { error: (r.err || r.sal || 'Claude no respondió').trim().slice(-300) }, 500); }
  }
  if (que === 'apoyos' && req.method === 'POST') { // elige del banco los apoyos que encajan con lo que la persona dice
    const pal = (leer(path.join(d, 'words.json'), {}).palabras || []), cat = catalogo();
    if (pal.length < 5) return json(res, { error: 'este reel no tiene palabras transcritas' }, 400);
    if (!cat.length) return json(res, { error: 'todavía no conozco tus fotos ni tus clips: señala tus carpetas en Asistente de rodaje → Tus fotos y videos' }, 400);
    const dur = pal[pal.length - 1].t1, cuantos = Math.min(10, Math.max(2, Math.round(dur / 11)));
    const dicho = pal.map((w, i) => `${i}:${w.w}` + (i % 8 === 0 ? `[${w.t0.toFixed(1)}s]` : '')).join(' ');
    const porTema = {};
    for (const e of cat) (porTema[e.cat || 'sin clasificar'] ??= []).push(e);
    const banco = Object.entries(porTema).map(([t, L]) => { // de cada tema se ofrecen hasta 24, al azar, para que no pese
      const m = L.map((e) => [Math.random(), e]).sort((a, b) => a[0] - b[0]).slice(0, 24).map(([, e]) => `${e.n}${e.tipo === 'clip' ? ' [clip]' : ''}${e.desc ? ' — ' + e.desc : ''}`);
      return `## ${t}\n${m.join('\n')}`;
    }).join('\n\n');
    const pedido = `Eres el editor de un reel vertical de alguien hablando a cámara. Elige del banco las tomas de apoyo que ilustran lo que dice.

Lo que dice (cada palabra lleva delante su índice; cada 8 palabras va entre corchetes el segundo en que suena). El reel dura ${dur.toFixed(0)} segundos:
<dicho>
${dicho}
</dicho>

Banco de apoyos, por tema (los que dicen [clip] son videos; el resto, fotos):
<banco>
${banco}
</banco>

Cómo se edita este formato:
- Las FOTOS van en FILAS de 2 o 3 sobre la cabeza de la persona: cada foto entra cuando nombra esa cosa (o avanza la idea), una tras otra, y al final se van las tres juntas. Las fotos de una misma fila llevan el mismo número en "grupo" y deben combinar entre sí (mismo tema o estética). Entre una foto y la siguiente de la fila deja de 0.5 a 2 segundos.
- Los CLIPS van solos, a pantalla completa ("completo"), mientras sigue la voz.
- Elige alrededor de ${cuantos} momentos (filas o clips), repartidos por el video. Solo donde lo que dice se puede mostrar; si nada del banco encaja con un momento, déjalo sin apoyo.
- Ninguno antes del segundo 3.6: ahí va el hook.
- "de": índice de la palabra donde empieza a decir eso.
- "seg": cuánto dura el momento completo (la fila entera desde su primera foto, o el clip), entre 3 y 6 segundos según lo que dura esa idea. Deja al menos 2 segundos libres entre un momento y el siguiente.
- "archivo": el nombre exacto, tal como está en el banco. No repitas ninguno.
Responde SOLO con JSON válido, sin texto antes ni después: [{"de":0,"archivo":"","modo":"fila","grupo":1,"seg":4}]`;
    const r = await preguntar(pedido);
    if (r.falta) return json(res, { error: r.falta }, 500);
    try {
      const nombres = new Map(cat.map((e) => [e.n, e])), usados = new Set(), apoyos = [], G = new Map();
      const L = JSON.parse(r.sal.slice(r.sal.indexOf('['), r.sal.lastIndexOf(']') + 1)).filter((a) => Number.isInteger(a.de) && a.de >= 0 && a.de < pal.length && nombres.has(a.archivo)).sort((a, b) => a.de - b.de);
      L.forEach((a, i) => { const k = nombres.get(a.archivo).tipo === 'clip' ? 'c' + i : 'g' + (a.grupo ?? 'x' + i); if (!G.has(k)) G.set(k, []); G.get(k).push(a); });
      let libre = 3.6;
      for (const [k, M] of [...G].sort((a, b) => a[1][0].de - b[1][0].de)) {
        const t0 = pal[M[0].de].t0; if (t0 < libre || t0 > dur - 2.5) continue;
        const miembros = []; let ult = t0;
        for (const a of M) { // hasta 3 fotos, cada una un poco despues de la anterior
          const t = pal[a.de].t0; if (usados.has(a.archivo) || miembros.length >= 3 || (miembros.length && (t - ult < 0.35 || t - t0 > 4.5))) continue;
          miembros.push(a); usados.add(a.archivo); ult = t;
        }
        if (!miembros.length) continue;
        const total = Math.min(6, Math.max(3, Number(M[0].seg) || 4, ult - t0 + 1.6), dur - t0), clip = k[0] === 'c';
        for (const a of miembros) apoyos.push({ de: a.de, archivo: a.archivo, modo: clip ? 'completo' : 'fila', seg: Math.round((t0 + total - pal[a.de].t0) * 10) / 10 });
        libre = t0 + total + 1.5;
      }
      return json(res, { apoyos });
    } catch { return json(res, { error: (r.err || r.sal || 'Claude no respondió').trim().slice(-300) }, 500); }
  }
  if (que === 'resaltes' && req.method === 'POST') { // que palabras merecen ir resaltadas en los subtitulos
    const pal = (leer(path.join(d, 'words.json'), {}).palabras || []);
    if (pal.length < 5) return json(res, { error: 'este reel no tiene palabras transcritas' }, 400);
    const dur = pal[pal.length - 1].t1, n = Math.max(3, Math.round(dur / 6));
    const pedido = `Estos son los subtítulos de un reel (cada palabra lleva delante su índice):
${pal.map((w, i) => `${i}:${w.w}`).join(' ')}

Elige alrededor de ${n} palabras clave para resaltar con color: la palabra que carga el significado de la frase (una cifra, el concepto, el resultado, el contraste). Una sola palabra por vez, nunca dos seguidas, repartidas por todo el video y no más de una cada 3 segundos. Nada de artículos, preposiciones ni muletillas.
Responde SOLO con JSON válido: una lista de índices, por ejemplo [4, 19, 33]`;
    const r = await preguntar(pedido);
    if (r.falta) return json(res, { error: r.falta }, 500);
    try {
      const L = JSON.parse(r.sal.slice(r.sal.indexOf('['), r.sal.lastIndexOf(']') + 1)).filter((i) => Number.isInteger(i) && i >= 0 && i < pal.length);
      return json(res, { resaltes: [...new Set(L)].sort((a, b) => a - b) });
    } catch { return json(res, { error: (r.err || r.sal || 'Claude no respondió').trim().slice(-300) }, 500); }
  }
  if (que === 'hook' && req.method === 'POST') { // propone el hook de texto con el criterio de la clase, usando el Claude de la persona
    const clase = CONOCE.map((c) => { try { return fs.readFileSync(path.join(c, 'psicologia-del-hook.md'), 'utf8') + '\n\n' + fs.readFileSync(path.join(c, 'formato-hook-texto.md'), 'utf8'); } catch { return ''; } }).find(Boolean);
    if (!clase) return json(res, { error: 'no encuentro la clase Psicología del Hook dentro del plugin' }, 500);
    const pal = (leer(path.join(d, 'words.json'), {}).palabras || []), formato = leer(path.join(d, 'plan.json'), {}).formato || 'basico';
    if (pal.length < 5) return json(res, { error: 'este reel no tiene palabras transcritas' }, 400);
    const conLista = formato === 'yapping';
    const fotosBanco = catalogo().filter((e) => e.tipo === 'foto'), temasB = {};
    for (const e of fotosBanco) (temasB[e.cat || 'sin clasificar'] ??= []).push(e);
    const bancoTxt = Object.entries(temasB).map(([t, L]) => '## ' + t + '\n' + L.map((e) => [Math.random(), e]).sort((a, b) => a[0] - b[0]).slice(0, 10).map(([, e]) => e.n + (e.desc ? ' — ' + e.desc : '')).join('\n')).join('\n\n');
    const dicho = conLista ? pal.map((w, i) => `${i}:${w.w}`).join(' ') : pal.map((w) => w.w).join(' ');
    const pedido = `Eres el asistente de Feroz Editor. Usa SOLO el criterio de esta clase de Feroz Content Lab; nada de fórmulas de otras fuentes.

<clase>
${clase}
</clase>

Esto fue lo que la persona dijo en su reel${conLista ? ' (cada palabra lleva delante su índice)' : ''}:
<dicho>
${dicho}
</dicho>

Propón 3 variantes del hook de TEXTO que va escrito arriba del video. Reglas:
- 2 líneas cortas y, si suma, una tercera línea pequeña entre paréntesis con el marco de tiempo o la condición (si no suma, cadena vacía).
- De 6 a 14 palabras en total. Los números van en cifra.
- No prometas nada que el video no cumpla: sale de lo que la persona dijo. En su idioma.
- "porque": una frase corta que diga qué principio de la clase usa.
${bancoTxt ? '- Cada variante lleva además "fotos": 2 o 3 nombres de archivo de este banco de imágenes, que van detrás del texto. Tienen que mostrar de qué va el video y combinar entre sí (mismo tema o estética); usa fotos distintas en cada variante. Si nada del banco encaja, deja la lista vacía.\n<banco>\n' + bancoTxt + '\n</banco>\n' : ''}${conLista ? '- Además "puntos": el título de cada punto de la lista que la persona enumera, máximo 6 palabras, numerado ("1. Título"), con "de" = índice de la palabra donde empieza a decirlo.\n' : ''}
Responde SOLO con JSON válido, sin texto antes ni después y sin bloque de código:
{"variantes":[{"lineas":["","",""],"porque":""},{"lineas":["","",""],"porque":""},{"lineas":["","",""],"porque":""}],"recomendada":0${conLista ? ',"puntos":[{"de":0,"texto":"1. ..."}]' : ''}}`;
    const r = await preguntar(pedido);
    if (r.falta) return json(res, { error: r.falta }, 500);
    try {
      const j = JSON.parse(r.sal.slice(r.sal.indexOf('{'), r.sal.lastIndexOf('}') + 1));
      const variantes = (j.variantes || []).filter((v) => Array.isArray(v.lineas) && v.lineas.some((s) => String(s || '').trim())).map((v) => ({ lineas: v.lineas.slice(0, 3).map((s) => String(s || '')), porque: String(v.porque || ''), fotos: (Array.isArray(v.fotos) ? v.fotos : []).filter((n) => fotosBanco.some((e) => e.n === n)).slice(0, 3) }));
      if (!variantes.length) throw new Error('vacío');
      const puntos = (j.puntos || []).filter((e) => Number.isInteger(e.de) && e.de >= 0 && e.de < pal.length && e.texto).map((e) => ({ de: e.de, texto: String(e.texto) }));
      return json(res, { variantes, recomendada: Math.min(variantes.length - 1, Math.max(0, Number(j.recomendada) || 0)), puntos });
    } catch { return json(res, { error: (r.err || r.sal || 'Claude no respondió').trim().slice(-300) }, 500); }
  }
  if (que === 'proyecto') {
    if (fs.existsSync(path.join(d, 'corte.json')) && !leer(path.join(d, 'meta.json'), {}).mapa && !cortando.has(id)) spawnSync(PY, [path.join(RAIZ, 'tools', 'ingest.py'), 'mapa', id], { env: { ...process.env, PYTHONIOENCODING: 'utf-8', FEROZ_DATOS: DATOS } });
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
    if (p.startsWith('/proyectos/') || p.startsWith('/canciones/') || p.startsWith('/banco/') || p.startsWith('/fuentes/')) return estatico(req, res, path.join(DATOS, p));
    estatico(req, res, path.join(RAIZ, 'app', p === '/' ? 'index.html' : p));
  } catch (e) { console.error(e); json(res, { error: String(e) }, 500); }
}).listen(PUERTO, '127.0.0.1', () => { fs.mkdirSync(path.join(DATOS, 'proyectos'), { recursive: true }); fs.mkdirSync(CANCIONES, { recursive: true }); setTimeout(escanear, 3000); setInterval(escanear, 600000); console.log(`Feroz Editor en http://localhost:${PUERTO} (datos en ${DATOS})`); });
