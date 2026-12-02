---
name: feroz-editor-instalar
description: Deja la computadora lista para usar Feroz Editor, el editor de reels de Feroz Content Lab (Node, FFmpeg, Python con sus piezas de transcripción y la carpeta de trabajo). Úsala la primera vez, o cuando digan "instala Feroz Editor", "configura el editor", "prepara mi computadora" o "el editor no me abre". Funciona en Mac y en Windows.
---

# Instalar Feroz Editor

La carpeta del plugin es la **base directory** de esta skill subiendo dos niveles (`../..`). El programa está en `<plugin>/editor/` (`servidor.mjs`, `app/`, `tools/`, `requirements.txt`).

Habla en español, simple, sin tecnicismos. La persona puede ser principiante. Pide permiso antes de instalar cada cosa y no instales nada fuera de esta lista. Revisa primero qué hay y **salta lo que ya funcione**.

## 1. Programas
- **Node.js (versión 20 o más):** Mac `brew install node` · Windows `winget install -e --id OpenJS.NodeJS.LTS`.
- **FFmpeg:** Mac `brew install ffmpeg` · Windows `winget install -e --id Gyan.FFmpeg`.
- **Python 3.10, 3.11 o 3.12** (las más nuevas todavía no sirven para el recorte de la persona): Mac `brew install python@3.12` · Windows `winget install -e --id Python.Python.3.12`.

En Mac, si falta Homebrew, ofrécelo (brew.sh). En Windows, después de instalar algo hay que cerrar y volver a abrir Claude Code para que aparezca.

## 2. Carpeta de trabajo
Crea `~/FerozEditor` (en Windows `%USERPROFILE%\FerozEditor`). Ahí van a quedar los reels (`proyectos/`) y el banco de canciones (`canciones/`). El programa se queda dentro del plugin; los videos de la persona nunca.

## 3. Piezas de Python, en un entorno propio
Para no tocar el Python del sistema, crea un entorno dentro de la carpeta de trabajo e instala ahí:

- Mac: `python3.12 -m venv ~/FerozEditor/.venv` y luego `~/FerozEditor/.venv/bin/python -m pip install -r "<plugin>/editor/requirements.txt"`
- Windows: `py -3.12 -m venv "%USERPROFILE%\FerozEditor\.venv"` y luego `"%USERPROFILE%\FerozEditor\.venv\Scripts\python.exe" -m pip install -r "<plugin>\editor\requirements.txt"`

El editor usa ese entorno solo: no hay que activarlo.

## 4. Prueba
1. Arranca el editor como explica la skill `feroz-editor` y comprueba que `http://localhost:4320/api/proyectos` responde.
2. Comprueba las piezas: `<python del entorno> -c "import faster_whisper, mediapipe, cv2, numpy; print('ok')"`.

Muestra una lista con ✓ o ✗ para: Node, FFmpeg, Python, piezas de Python, carpeta de trabajo y editor abierto. Si algo falla, explícalo en simple y propone cómo arreglarlo.

Avísale a la persona: la primera vez que suba un video se descarga el modelo de transcripción (unos 500 MB) y un video de 2 minutos tarda cerca de 9 minutos en prepararse.

Al terminar dile que para usarlo escribe `/feroz-editor`, y que `/feroz-hook` le propone el hook de texto de su reel.
