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

## 5. Conectar el editor con el Claude de la persona
El editor propone el hook, elige los apoyos y resalta palabras usando el Claude de la persona, llamándolo por dentro. Para eso necesita dos cosas: saber dónde está el programa `claude` y que ese programa tenga la sesión iniciada. Quien solo usa la app de escritorio normalmente **no** la tiene iniciada ahí, aunque esté usando Claude ahora mismo.

1. Con el editor abierto, pide `http://localhost:4320/api/claude?probar=1`. Si responde `"responde": true`, ya está: sigue al resumen.
2. Si dice `"hay": false`: busca el programa. Es la variable de entorno `CLAUDE_CODE_EXECPATH` de esta sesión; si no existe, lo que devuelva `command -v claude` (Mac) o `where claude` (Windows). Mándaselo al editor: `POST http://localhost:4320/api/claude` con `{"ruta": "<ruta completa>"}`.
3. Si hay programa pero `"responde": false` (falta la sesión): explícale a la persona, en simple, que hay que iniciar sesión una sola vez para que el editor pueda usar su Claude, y que se va a abrir el navegador para que entre con **su misma cuenta**. Luego corre `"<ruta del programa>" auth login` y espera a que termine. La persona es quien inicia sesión en el navegador: nunca le pidas ni escribas su contraseña.
4. Vuelve a pedir `http://localhost:4320/api/claude?probar=1` y confirma que ahora responde.

Si la persona no quiere iniciar sesión, dile que el editor sigue sirviendo para cortar, editar a mano y exportar, y que el hook se lo puedes proponer tú con `/feroz-hook`.

Muestra una lista con ✓ o ✗ para: Node, FFmpeg, Python, piezas de Python, carpeta de trabajo, editor abierto y Claude conectado al editor. Si algo falla, explícalo en simple y propone cómo arreglarlo.

Avísale a la persona: la primera vez que suba un video se descarga el modelo de transcripción (unos 500 MB) y un video de 2 minutos tarda cerca de 9 minutos en prepararse.

Al terminar dile que para usarlo escribe `/feroz-editor`, y que `/feroz-hook` le propone el hook de texto de su reel.
