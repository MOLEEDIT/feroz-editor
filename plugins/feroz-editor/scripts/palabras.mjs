// Lo que se dijo en un reel, con el indice y el segundo de cada palabra: node palabras.mjs <carpeta del reel>
import fs from 'node:fs';
import path from 'node:path';
const d = process.argv[2];
if (!d || !fs.existsSync(path.join(d, 'words.json'))) { console.error('Uso: node palabras.mjs <carpeta del reel>  (la que tiene words.json)'); process.exit(1); }
const leer = (f, x) => { try { return JSON.parse(fs.readFileSync(path.join(d, f), 'utf8')); } catch { return x; } };
const W = leer('words.json', { palabras: [] }).palabras, meta = leer('meta.json', {}), plan = leer('plan.json', {});
console.log(`formato: ${plan.formato || '(sin elegir)'} | duracion: ${(meta.dur || 0).toFixed(1)} s | palabras: ${W.length}`);
if (plan.hook?.lineas?.some((s) => s)) console.log('hook actual:', plan.hook.lineas.filter(Boolean).join(' / '));
if (!W.length) { console.log('Este reel no tiene voz (montaje de B-roll).'); process.exit(0); }
let linea = [];
const suelta = () => { if (linea.length) console.log(`[${linea[0].i} · ${linea[0].t0.toFixed(1)} s] ` + linea.map((p) => p.w).join(' ')); linea = []; };
W.forEach((p, i) => { linea.push({ ...p, i }); if (/[.!?…]$/.test(p.w) || linea.length >= 18) suelta(); }); // una frase por renglon
suelta();
