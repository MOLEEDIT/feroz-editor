"""Ingesta de un video crudo para el Estudio de Edicion.

  python tools/ingest.py scan  <video> [--hasta 40]
      Transcribe el inicio del video e imprime las frases con tiempos,
      para elegir el tramo a editar.

  python tools/ingest.py build <video> <id> --inicio 0 --dur 10 [--cropx 0.5] [--toma otra.mp4]
      Crea proyectos/<id>/ con:
        crudo.mp4, sbs_crudo.mp4  el video 9:16 sin cortar (y con la mascara de la persona)
        corte.json  cada palabra del crudo y si se quita: muletilla, repetida, sonido, silencio
        src.mp4     el video ya cortado, 1080x1920, 30 fps
        sbs.mp4     video cortado + mascara de la persona lado a lado (para recortes)
        words.json  palabras que quedaron, con sus tiempos en el video cortado
        meta.json   duracion y posicion de la cabeza

  python tools/ingest.py recortar <id>
      Vuelve a cortar despues de cambiar corte.json (y mueve los indices de plan.json).
"""
import argparse
import json
import os
import subprocess
import sys
import urllib.request

RAIZ = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATOS = os.environ.get("FEROZ_DATOS") or RAIZ  # donde viven los proyectos
MODELO_SEG = os.path.join(RAIZ, "tools", "modelos", "selfie_segmenter.tflite")
URL_SEG = ("https://storage.googleapis.com/mediapipe-models/image_segmenter/"
           "selfie_segmenter/float16/latest/selfie_segmenter.tflite")


def run(cmd):
    r = subprocess.run(cmd, capture_output=True)
    if r.returncode != 0:
        sys.stderr.write(r.stderr.decode("utf8", "ignore")[-2000:])
        raise SystemExit("fallo: " + " ".join(cmd[:6]))


def transcribir(wav, modelo="small", muletillas=False):
    from faster_whisper import WhisperModel
    m = WhisperModel(modelo, device="cpu", compute_type="int8")
    import wave
    import numpy as np
    with wave.open(wav, "rb") as wf:  # 16 kHz mono, sin pasar por PyAV
        audio = np.frombuffer(wf.readframes(wf.getnframes()), dtype=np.int16).astype(np.float32) / 32768.0
    segs, _ = m.transcribe(audio, language="es", word_timestamps=True,
                           vad_filter=False, beam_size=5, condition_on_previous_text=not muletillas,
                           # el ejemplo anima a whisper a escribir las muletillas en vez de saltarselas
                           initial_prompt="Eh, mmm, este... o sea, eh, bueno, em, entonces," if muletillas else None)
    frases, palabras = [], []
    for s in segs:
        frases.append({"t0": round(s.start, 2), "t1": round(s.end, 2), "texto": s.text.strip()})
        for w in s.words or []:
            palabras.append({"t0": round(w.start, 3), "t1": round(w.end, 3), "w": w.word.strip()})
    return frases, palabras


def a_wav(video, wav, inicio=None, dur=None):
    cmd = ["ffmpeg", "-v", "error", "-y"]
    if inicio is not None:
        cmd += ["-ss", str(inicio)]
    if dur is not None:
        cmd += ["-t", str(dur)]
    cmd += ["-i", video, "-vn", "-ac", "1", "-ar", "16000", wav]
    run(cmd)


def cmd_scan(a):
    tmp = os.path.join(DATOS, "proyectos", "_scan.wav")
    os.makedirs(os.path.dirname(tmp), exist_ok=True)
    a_wav(a.video, tmp, 0, a.hasta)
    frases, palabras = transcribir(tmp, a.modelo)
    os.remove(tmp)
    for f in frases:
        print(f"{f['t0']:6.2f} - {f['t1']:6.2f}  {f['texto']}")
    print("--- palabras")
    print(" ".join(f"{p['w']}@{p['t0']:.2f}" for p in palabras))


def mascara_y_cabeza(src, sbs):
    import cv2
    import numpy as np
    import mediapipe as mp

    if not os.path.exists(MODELO_SEG):
        os.makedirs(os.path.dirname(MODELO_SEG), exist_ok=True)
        print("descargando modelo de segmentacion (Google MediaPipe)...")
        urllib.request.urlretrieve(URL_SEG, MODELO_SEG)

    BaseOptions = mp.tasks.BaseOptions
    V = mp.tasks.vision
    opts = V.ImageSegmenterOptions(
        base_options=BaseOptions(model_asset_path=MODELO_SEG),
        running_mode=V.RunningMode.VIDEO, output_confidence_masks=True,
        output_category_mask=False)
    cap = cv2.VideoCapture(src)
    fps = cap.get(cv2.CAP_PROP_FPS) or 30
    MW, MH = 540, 960
    ff = subprocess.Popen(
        ["ffmpeg", "-v", "error", "-y", "-i", src,
         "-f", "rawvideo", "-pix_fmt", "gray", "-s", f"{MW}x{MH}", "-r", str(fps), "-i", "-",
         "-filter_complex", "[1:v]pad=540:1920:0:0:black,format=yuv420p[m];[0:v][m]hstack=inputs=2[v]",
         "-map", "[v]", "-map", "0:a?", "-c:v", "libx264", "-preset", "veryfast", "-crf", "19",
         "-g", "15", "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "160k", "-movflags", "+faststart", sbs],
        stdin=subprocess.PIPE)
    tops, cxs, ws = [], [], []
    prev = None
    n = 0
    with V.ImageSegmenter.create_from_options(opts) as seg:
        while True:
            ok, fr = cap.read()
            if not ok:
                break
            small = cv2.resize(fr, (MW, MH), interpolation=cv2.INTER_AREA)
            img = mp.Image(image_format=mp.ImageFormat.SRGB, data=cv2.cvtColor(small, cv2.COLOR_BGR2RGB))
            res = seg.segment_for_video(img, int(n * 1000 / fps))
            m = res.confidence_masks[-1].numpy_view().astype(np.float32)
            if m.ndim == 3:
                m = m[:, :, 0]
            if m.shape != (MH, MW):
                m = cv2.resize(m, (MW, MH))
            # suaviza bordes y parpadeo temporal
            m = np.clip((m - 0.35) / 0.4, 0, 1)
            m = cv2.GaussianBlur(m, (0, 0), 1.6)
            if prev is not None:
                m = 0.65 * m + 0.35 * prev
            prev = m
            ff.stdin.write((m * 255).astype(np.uint8).tobytes())
            # cabeza: primera fila con persona y su ancho un poco mas abajo
            filas = np.where((m > 0.5).sum(axis=1) > 12)[0]
            if len(filas):
                top = int(filas[0])
                # ancho de la cabeza: la fila mas ancha dentro del primer tramo
                tramo = m[top: top + int(MH * 0.11)] > 0.5
                anchos = tramo.sum(axis=1)
                k = int(np.argmax(anchos))
                xs = np.where(tramo[k])[0]
                if len(xs):
                    tops.append(top / MH)
                    cxs.append(float(xs.mean()) / MW)
                    ws.append(float(len(xs)) / MW)
            n += 1
    ff.stdin.close()
    ff.wait()
    cap.release()
    med = lambda v, d: float(np.median(v)) if v else d
    top, cx, w = med(tops, 0.3), med(cxs, 0.5), med(ws, 0.3)
    # la cabeza mide ~1.35 veces su ancho; proporcion 9:16 => factor 9/16 en vertical
    alto = w * 1.35 * 9 / 16
    return {"frames": n, "fps": fps,
            "cabeza": {"top": round(top, 4), "cx": round(cx, 4), "w": round(w, 4),
                       "menton": round(top + alto, 4)}}


def leer(f, defecto=None):
    try:
        return json.load(open(f, encoding="utf8"))
    except (OSError, ValueError):
        return defecto


def escribir(f, dato):
    json.dump(dato, open(f, "w", encoding="utf8"), ensure_ascii=False, indent=1)


def duracion(video):
    r = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", video],
                       capture_output=True)
    return float(r.stdout.decode().strip())


def silencios(video, ruido, pausa, dur):
    import re
    r = subprocess.run(["ffmpeg", "-hide_banner", "-i", video, "-af",
                        f"silencedetect=noise={ruido}dB:d={pausa}", "-f", "null", "-"], capture_output=True)
    log = r.stderr.decode("utf8", "ignore")
    ini = [float(x) for x in re.findall(r"silence_start: ([\d.]+)", log)]
    fin = [float(x) for x in re.findall(r"silence_end: ([\d.]+)", log)]
    fin += [dur] * (len(ini) - len(fin))
    return [[round(max(0, s0), 3), round(s1, 3)] for s0, s1 in zip(ini, fin)]


# ---------- corte automatico: que se quita del video crudo ----------
MULETILLA = r"^(e+h+|e+m+|m{2,}|h+m+|u+h+|u+m+)$"
ENFASIS = {"muy", "no", "si", "mas", "nunca", "mucho", "super", "tan", "ya", "bla", "nada", "todo"}


def norma(w):
    import re
    import unicodedata
    w = unicodedata.normalize("NFD", w.lower())
    return re.sub(r"[^a-z0-9ñ]", "", "".join(c for c in w if unicodedata.category(c) != "Mn" or c == "̃"))


def marcar(pal, sil, pausa):
    """Propone que quitar. Cada palabra queda con q = '' (se queda) o el motivo por el que se quita."""
    import re
    n, N = len(pal), [norma(p["w"]) for p in pal]
    for p in pal:
        p["q"] = ""
    for i, p in enumerate(pal):
        # (no se descartan palabras por caer en un silencio: whisper coloca mal las palabras cortas)
        if re.match(MULETILLA, N[i]) or (N[i] == "este" and re.search(r"(\.\.\.|…|,)$", p["w"])):
            p["q"] = "muletilla"
    viva = [i for i in range(n) if not pal[i]["q"]]
    k = 0
    while k < len(viva):
        hecho = False
        # 1. repeticion inmediata: "el primer, el primer paso" -> se queda la ultima
        for L in (4, 3, 2, 1):
            a, b = viva[k:k + L], viva[k + L:k + 2 * L]
            if len(b) == L and [N[i] for i in a] == [N[i] for i in b] and all(N[i] for i in a):
                if L == 1 and (N[a[0]] in ENFASIS or len(N[a[0]]) < 2):
                    continue
                for i in a:
                    pal[i]["q"] = "repetida"
                del viva[k:k + L]
                hecho = True
                break
        # 2. frase que se vuelve a empezar: se quita el primer intento
        if not hecho:
            # 3 palabras iguales y ademas la siguiente palabra larga tambien parecida. Con menos caen
            # enumeraciones y anaforas dichas a proposito ("soy dueño de mi vida, soy dueño de mi tiempo")
            def sigue(k, j):
                for d in range(3, 7):
                    if j + d >= len(viva) or k + d >= j:
                        return False
                    x, y = N[viva[k + d]], N[viva[j + d]]
                    if x[:4] != y[:4]:
                        return False
                    if len(x) >= 4:
                        return True
                return False
            for j in range(k + 2, min(k + 19, len(viva) - 3)):
                if all(N[viva[k + d]] and N[viva[k + d]] == N[viva[j + d]] for d in range(3)) and sigue(k, j):
                    for i in viva[k:j]:
                        pal[i]["q"] = "repetida"
                    del viva[k:j]
                    hecho = True
                    break
        if not hecho:
            k += 1
    # 3. sonidos sin transcribir (eh, risas, respiraciones largas) en los huecos entre palabras
    extra = []
    for u, v in zip(pal, pal[1:]):
        g0, g1 = u["t1"] + 0.1, v["t0"] - 0.1
        if g1 - g0 < 0.25:
            continue
        t = g0
        for s0, s1 in sil + [[g1, g1]]:
            if s1 <= g0:
                continue
            if min(s0, g1) - t >= 0.25:
                extra.append({"t0": round(t, 3), "t1": round(min(s0, g1), 3), "w": "[sonido]", "q": "sonido", "s": 1})
            t = max(t, s1)
            if t >= g1:
                break
    return sorted(pal + extra, key=lambda p: p["t0"])


def tramos_de(corte, fino=True):
    """Tramos del video crudo que se conservan, segun corte.json."""
    E, sil = corte["palabras"], corte["silencios"]
    aire, pausa, dur = corte["aire"], corte["pausa"], corte["dur"]
    K = [i for i, p in enumerate(E) if not p["q"]]
    if not K:
        raise SystemExit("el corte no deja ninguna palabra")
    cerca = lambda t0, t1: [s for s in sil if s[0] <= t1 and s[1] >= t0]
    tramos, ini = [], max(0.0, E[K[0]]["t0"] - 0.15)
    for a, b in zip(K, K[1:]):
        u, v = E[a], E[b]
        if b - a > 1:  # hay algo quitado en medio
            fin = u["t1"] + min(aire, max(0.02, E[a + 1]["t0"] - u["t1"]))
            sig = v["t0"] - min(aire, max(0.02, v["t0"] - E[b - 1]["t1"]))
            s = cerca(u["t1"] - 0.1, E[a + 1]["t0"] + 0.1)
            if s:
                fin = min(s[0][0] + aire, s[0][1])
            s = cerca(E[b - 1]["t1"] - 0.1, v["t0"] + 0.1)
            if s:
                sig = max(s[-1][1] - aire, s[-1][0])
        else:  # dos palabras seguidas: solo se corta un silencio de verdad
            s = cerca(u["t1"] - 0.15, v["t0"] + 0.15)
            if not s:
                continue
            s0, s1 = max(s, key=lambda x: x[1] - x[0])
            if s1 - s0 - 2 * aire < 0.05:
                continue
            fin, sig = s0 + aire, s1 - aire
        fin = max(fin, ini + 0.05)
        if sig - fin < 0.04:
            continue
        tramos.append([ini, fin])
        ini = sig
    tramos.append([ini, min(dur, E[K[-1]]["t1"] + 0.25)])
    def quitar(a, b):  # saca [a, b] de los tramos
        res = []
        for x, y in tramos:
            if b <= x or a >= y:
                res.append([x, y])
                continue
            if a - x > 0.02:
                res.append([x, a])
            if y - b > 0.02:
                res.append([b, y])
        return res
    # silencios que el paso anterior no ve: los que Whisper dejo "dentro" de una palabra o antes de la primera de un tramo
    junta = []
    for s0, s1 in sorted(sil):
        if junta and s0 - junta[-1][1] <= 0.03:
            junta[-1][1] = max(junta[-1][1], s1)
        else:
            junta.append([s0, s1])
    if fino and pausa > 0:
        for s0, s1 in junta:
            if s1 - s0 - 2 * aire >= 0.05:
                tramos = quitar(s0 + aire, s1 - aire)
    for a, b in corte.get("fuera") or []:  # lo que la persona corto a mano en la linea de tiempo
        tramos = quitar(a, b)
    if fino:
        largos = [t for t in tramos if t[1] - t[0] >= 0.2]  # un tramo de un par de cuadros solo hace parpadear
        tramos = largos or tramos[:1]
    f = lambda t: round(round(t * 30) / 30, 4)  # a cuadros enteros
    return [[f(a), f(b)] for a, b in tramos if f(b) > f(a)]


def recortar_video(entrada, salida, tramos):
    fc, n = [], len(tramos)
    for i, (t0, t1) in enumerate(tramos):
        fc.append(f"[0:v]trim={t0:.4f}:{t1:.4f},setpts=PTS-STARTPTS[v{i}];"
                  f"[0:a]atrim={t0:.4f}:{t1:.4f},asetpts=PTS-STARTPTS,"
                  f"afade=t=in:d=0.012,afade=t=out:st={max(0, t1 - t0 - 0.012):.4f}:d=0.012[a{i}]")
    fc.append("".join(f"[v{i}][a{i}]" for i in range(n)) + f"concat=n={n}:v=1:a=1[v][a]")
    guion = salida + ".filtro.txt"  # en archivo: con muchos cortes no cabe en la linea de comandos
    open(guion, "w", encoding="utf8").write(";\n".join(fc))
    tmp = salida + ".tmp.mp4"
    run(["ffmpeg", "-v", "error", "-y", "-i", entrada, "-/filter_complex", guion,
         "-map", "[v]", "-map", "[a]", "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-g", "15",
         "-pix_fmt", "yuv420p", "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart", tmp])
    os.remove(guion)
    return tmp


def reemplazar(tmp, destino):
    import time
    for k in range(40):  # en Windows no se puede pisar un video que el navegador aun tiene abierto
        try:
            return os.replace(tmp, destino)
        except PermissionError:
            if k == 39:
                raise SystemExit(f"no se pudo reemplazar {os.path.basename(destino)}: cierra lo que lo tenga abierto")
            time.sleep(0.5)


def remapear_plan(d, viejas, nuevas):
    """Los indices de plan.json apuntan a words.json: al cambiar el corte hay que moverlos."""
    f = os.path.join(d, "plan.json")
    plan = leer(f)
    if not plan or not viejas or any("c" not in p for p in viejas):
        return
    import bisect
    escribir(os.path.join(d, "plan.antes.json"), plan)
    cs = [p["c"] for p in nuevas]
    aqui = {c: i for i, c in enumerate(cs)}
    sig = lambda i: min(len(cs) - 1, bisect.bisect_left(cs, viejas[min(i, len(viejas) - 1)]["c"]))
    txt = [None] * len(nuevas)
    for i, t in enumerate(plan.get("palabras") or []):
        if t and i < len(viejas) and viejas[i]["c"] in aqui:
            txt[aqui[viejas[i]["c"]]] = t
    if plan.get("palabras"):
        plan["palabras"] = txt
    esc = []
    for e in plan.get("escenas", []):
        de = 0 if not esc else sig(e["de"])
        if esc and de <= esc[-1]["de"]:
            continue  # la escena se quedo sin palabras
        e["de"] = de
        e["clave"] = sorted(aqui[viejas[k]["c"]] for k in e.get("clave", []) if k < len(viejas) and viejas[k]["c"] in aqui)
        esc.append(e)
    for e, s in zip(esc, esc[1:] + [None]):
        e["a"] = s["de"] - 1 if s else len(nuevas) - 1
    if "escenas" in plan:
        plan["escenas"] = esc
    for clave in ("lista", "apoyos", "medios"):  # formatos Feroz: cada punto o imagen empieza en una palabra
        for e in plan.get(clave) or []:
            e["de"] = sig(e["de"])
    escribir(f, plan)


def aplicar_corte(d):
    corte = leer(os.path.join(d, "corte.json"))
    if not corte or not os.path.exists(os.path.join(d, "crudo.mp4")):
        raise SystemExit("este proyecto no guarda el video crudo: vuelve a crearlo con build")
    tramos = tramos_de(corte)
    # primero se codifican los dos y luego se cambian juntos: si algo falla no quedan desparejados
    nuevos = [(recortar_video(os.path.join(d, c), os.path.join(d, s), tramos), os.path.join(d, s))
              for c, s in (("crudo.mp4", "src.mp4"), ("sbs_crudo.mp4", "sbs.mp4"))]
    for tmp, destino in nuevos:
        reemplazar(tmp, destino)
    # los tiempos de cada palabra pasan del crudo al video cortado
    inicio, t = [], 0.0
    for a, b in tramos:
        inicio.append(t)
        t += b - a
    def mover(x, k):
        a, b = tramos[k]
        return round(inicio[k] + min(max(x, a), b) - a, 3)
    palabras = []
    fuera = corte.get("fuera") or []
    for c, p in enumerate(corte["palabras"]):
        if p["q"] or p.get("s"):
            continue
        m = (p["t0"] + p["t1"]) / 2
        if any(a <= m <= b for a, b in fuera):
            continue  # la palabra quedo dentro de un corte a mano
        k = min(range(len(tramos)), key=lambda i: 0 if tramos[i][0] <= m <= tramos[i][1] else min(abs(m - tramos[i][0]), abs(m - tramos[i][1])))
        t0 = mover(p["t0"], k)
        palabras.append({"t0": t0, "t1": max(mover(p["t1"], k), round(t0 + 0.05, 3)), "w": p["w"], "c": c})
    fw = os.path.join(d, "words.json")
    viejas = (leer(fw) or {}).get("palabras")
    escribir(fw, {"palabras": palabras})
    remapear_plan(d, viejas, palabras)
    meta = leer(os.path.join(d, "meta.json"), {})
    meta.update({"dur": round(t, 3), "frames": round(t * 30), "fps": 30, "crudo": corte["dur"], "tramos": len(tramos), "mapa": tramos})
    escribir(os.path.join(d, "meta.json"), meta)
    quitadas = {}
    for p in corte["palabras"]:
        if p["q"]:
            quitadas[p["q"]] = quitadas.get(p["q"], 0) + 1
    print(f"corte: {corte['dur']:.1f}s -> {t:.1f}s en {len(tramos)} tramos. Quitado: {quitadas or 'solo pausas'}")
    return palabras


def cmd_recortar(a):
    d = os.path.join(DATOS, "proyectos", a.id)
    if a.auto:  # descarta los cambios a mano y vuelve a la propuesta automatica
        f = os.path.join(d, "corte.json")
        corte = leer(f)
        if not corte:
            raise SystemExit("este proyecto no tiene corte.json")
        reales = [{k: p[k] for k in ("t0", "t1", "w")} for p in corte["palabras"] if not p.get("s")]
        corte["palabras"] = marcar(reales, corte["silencios"], corte["pausa"])
        escribir(f, corte)
        print(" ".join(f"[{p['w']}]" if p["q"] else p["w"] for p in corte["palabras"]))
    aplicar_corte(d)


def cmd_mapa(a):
    """Reels cortados con una version anterior: guarda en meta.json que tramos del crudo quedaron."""
    d = os.path.join(DATOS, "proyectos", a.id)
    corte, meta = leer(os.path.join(d, "corte.json")), leer(os.path.join(d, "meta.json"), {})
    if not corte or not meta.get("dur"):
        return
    for fino in (True, False):  # el corte de antes no quitaba los silencios escondidos
        tr = tramos_de(corte, fino)
        if abs(sum(b - x for x, b in tr) - meta["dur"]) < 0.15:
            meta["mapa"] = tr
            escribir(os.path.join(d, "meta.json"), meta)
            return


def cmd_build(a):
    d = os.path.join(DATOS, "proyectos", a.id)
    os.makedirs(d, exist_ok=True)
    crudo = os.path.join(d, "crudo.mp4")
    # recorte 9:16 centrado en cropx (fraccion del ancho donde esta la persona)
    vf = (f"crop='min(iw,ih*9/16)':'min(ih,iw*16/9)':"
          f"'max(0,min(iw-min(iw,ih*9/16),iw*{a.cropx}-min(iw,ih*9/16)/2))':'(ih-min(ih,iw*16/9))/2',"
          "scale=1080:1920:flags=lanczos,fps=30,setsar=1")
    cod = ["-vf", vf, "-c:v", "libx264", "-preset", "medium", "-crf", "17", "-g", "15", "-pix_fmt", "yuv420p",
           "-c:a", "aac", "-b:a", "192k", "-ar", "48000", "-ac", "2", "-movflags", "+faststart"]
    tomas = [a.video] + (a.toma or [])
    if len(tomas) == 1:
        tiempo = ["-ss", str(a.inicio)] + (["-t", str(a.dur)] if a.dur > 0 else [])
        run(["ffmpeg", "-v", "error", "-y", *tiempo, "-i", a.video, *cod, crudo])
    else:  # varias tomas: se unen enteras, en el orden en que se grabaron
        partes = []
        for i, v in enumerate(tomas):
            partes.append(os.path.join(d, f"_toma{i}.mp4"))
            run(["ffmpeg", "-v", "error", "-y", "-i", v, *cod, partes[-1]])
        lista = os.path.join(d, "_tomas.txt")
        open(lista, "w", encoding="utf8").write("".join(f"file '{os.path.basename(x)}'\n" for x in partes))
        run(["ffmpeg", "-v", "error", "-y", "-f", "concat", "-safe", "0", "-i", lista, "-c", "copy",
             "-movflags", "+faststart", crudo])
        for x in partes + [lista]:
            os.remove(x)
    dur = duracion(crudo)
    print(f"crudo.mp4 listo ({dur:.1f}s, {len(tomas)} toma(s))")
    wav = os.path.join(d, "_a.wav")
    a_wav(crudo, wav)
    _, palabras = transcribir(wav, a.modelo, muletillas=True)
    os.remove(wav)
    sil = silencios(crudo, a.ruido, a.pausa, dur) if a.pausa > 0 else []
    pal = marcar(palabras, sil, a.pausa) if a.pausa > 0 else [dict(p, q="") for p in palabras]
    escribir(os.path.join(d, "corte.json"), {
        "nota": "Corte del video crudo. q = '' la palabra se queda; cualquier otro texto es el motivo por el que se quita. "
                "Cambia q y corre: python tools/ingest.py recortar <id>",
        "pausa": a.pausa, "aire": a.aire, "dur": round(dur, 3), "silencios": sil, "palabras": pal})
    print("propuesta de corte ([entre corchetes] = se quita):")
    print(" ".join(f"[{p['w']}]" if p["q"] else p["w"] for p in pal))
    meta = mascara_y_cabeza(crudo, os.path.join(d, "sbs_crudo.mp4"))
    meta["origen"] = " + ".join(os.path.basename(v) for v in tomas)
    escribir(os.path.join(d, "meta.json"), meta)
    for f in ("words.json", "plan.json"):  # un build nuevo no hereda indices del anterior
        if os.path.exists(os.path.join(d, f)):
            os.replace(os.path.join(d, f), os.path.join(d, f.replace(".json", ".antes.json")))
    aplicar_corte(d)
    print("src.mp4, sbs.mp4, words.json y meta.json listos")


if __name__ == "__main__":
    p = argparse.ArgumentParser()
    sp = p.add_subparsers(dest="cmd", required=True)
    s = sp.add_parser("scan")
    s.add_argument("video")
    s.add_argument("--hasta", type=float, default=40)
    s.add_argument("--modelo", default="small")
    b = sp.add_parser("build")
    b.add_argument("video")
    b.add_argument("id")
    b.add_argument("--inicio", type=float, default=0)
    b.add_argument("--dur", type=float, default=10, help="segundos del crudo a usar (0 = hasta el final)")
    b.add_argument("--toma", action="append", help="otra toma del mismo video; se une despues de la anterior (repetible)")
    b.add_argument("--cropx", type=float, default=0.5)
    b.add_argument("--pausa", type=float, default=0.28, help="silencio maximo permitido (0 = no cortar)")
    b.add_argument("--ruido", type=float, default=-30, help="umbral de silencio en dB")
    b.add_argument("--aire", type=float, default=0.07, help="aire que se deja a cada lado del corte")
    b.add_argument("--modelo", default="small")
    r = sp.add_parser("recortar")
    r.add_argument("id")
    r.add_argument("--auto", action="store_true", help="vuelve a la propuesta automatica de corte")
    sp.add_parser("mapa").add_argument("id")
    a = p.parse_args()
    {"scan": cmd_scan, "build": cmd_build, "recortar": cmd_recortar, "mapa": cmd_mapa}[a.cmd](a)
