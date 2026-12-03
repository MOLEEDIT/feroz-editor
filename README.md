# Feroz Editor

Asistente de rodaje y editor de reels de **Feroz Content Lab**, como plugin de Claude Code. Subes lo que grabaste y sale un MP4 de 1080 × 1920 con el formato elegido. Todo corre en tu computador: tus videos no se suben a ningún lado.

Funciona en **Mac** y **Windows**. No funciona en celulares (Android o iPhone): necesita Node, Python y FFmpeg.

## Instalarlo

Necesitas [Claude Code](https://claude.com/claude-code) (app de escritorio, pestaña Code, o la terminal).

```
/plugin marketplace add MOLEEDIT/feroz-editor
/plugin install feroz-editor@feroz-content-lab-editor
```

Reinicia Claude Code y escribe `/feroz-editor-instalar`: revisa e instala lo que falte (Node, FFmpeg y Python con la transcripción) y crea tu carpeta `FerozEditor`.

Si prefieres bajarlo como ZIP, sigue [INSTALAR.md](INSTALAR.md).

## Comandos

| Comando | Qué hace |
|---|---|
| `/feroz-editor-instalar` | Prepara tu computadora (solo la primera vez) |
| `/feroz-editor` | Abre el editor en tu navegador |
| `/feroz-hook` | Propone el hook de texto de tu reel según la clase Psicología del Hook |

## Qué trae

- **Asistente de rodaje:** cómo grabar cada formato.
- **Tres formatos**, cada uno con su edición:
  - **Talking Head Raw:** hook de texto, subtítulos y zooms suaves. Sin imágenes.
  - **Maxing 101:** hook con imágenes, filas de 2 o 3 fotos sobre la cabeza, B-roll a pantalla completa, zooms y palabras resaltadas.
  - **Storytelling Maxing:** título fijo y una imagen que cambia con cada idea.
- **«Que el editor lo edite solo»:** un botón arma el reel según el formato; después corriges lo que quieras.
- **Corte automático** de pausas, muletillas y tomas repetidas; se corrige palabra por palabra o marcando silencios sobre la onda del audio.
- **Hook** propuesto con la clase Psicología del Hook: un pop-up muestra las variantes ya dibujadas sobre tu video (con y sin imágenes). Fuentes, colores y espaciado a elección; puedes subir tus propias fuentes.
- **Apoyos sin banco que administrar:** señalas tus carpetas una vez (Asistente de rodaje → Tus fotos y videos). El editor anota qué hay en cada archivo sin copiarlo, busca en Pinterest lo que cada video necesita y propone.
- **Subtítulos** en minúsculas, mayúsculas o como lo dijiste, con la palabra clave resaltada aparte, en su propia línea.
- **Línea de tiempo** para mover textos, imágenes, B-roll y zooms pegados a tus palabras.
- **Canción** bajita con la voz nivelada y **revisión final** del MP4.

El hook, la elección de apoyos y las palabras clave usan tu propio Claude (el comando `claude` de Claude Code). Las imágenes que el editor baja de Pinterest son de terceros: revisa que puedas usarlas antes de publicar.

Todavía no: proyecto de CapCut, prueba de encuadre antes de grabar, carruseles.

## Para desarrollar

Todo el código está en [`plugins/feroz-editor/`](plugins/feroz-editor):

| Carpeta | Qué es |
|---|---|
| `editor/servidor.mjs` | Programa local (Node, sin dependencias): sube videos, guarda el plan, mezcla el audio y revisa el MP4 |
| `editor/app/` | Interfaz. `motor.js` dibuja cada formato sobre el video; `app.js` son las pantallas y la línea de tiempo |
| `editor/tools/ingest.py` | Transcripción (faster-whisper), propuesta de corte y recorte de la persona (mediapipe) |
| `skills/` | Los tres comandos del plugin |
| `conocimiento/` | El criterio de FCL que usa `/feroz-hook` |

Para probar cambios sin reinstalar el plugin:

```
FEROZ_DATOS=~/FerozEditor node plugins/feroz-editor/editor/servidor.mjs
```

y abre `http://localhost:4320`. En Windows (PowerShell): `$env:FEROZ_DATOS="$env:USERPROFILE\FerozEditor"; node plugins\feroz-editor\editor\servidor.mjs`.

La idea de fondo: **Claude decide qué va** (hook, puntos, apoyos: queda en `plan.json` de cada reel) y **una plantilla fija por formato decide cómo se ve** (`motor.js`). Las medidas de cada plantilla y de dónde salieron están en [`docs/`](docs).
