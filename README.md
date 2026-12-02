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
- **Formatos:** Talking Head (básico, con apoyos, con lista), 101 y B-roll con frase.
- **Corte automático** de pausas, muletillas y tomas repetidas; se corrige palabra por palabra.
- **Hook de texto** con cuatro estilos; el editor recomienda el que mejor se lee sobre tu fondo.
- **Línea de tiempo** para mover textos, imágenes y B-roll, pegados a tus palabras.
- **Canción** bajita con la voz nivelada y **revisión final** del MP4.

Todavía no: buscar imágenes o B-roll por su cuenta, proyecto de CapCut, prueba de encuadre antes de grabar, banco de B-roll, carruseles.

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
