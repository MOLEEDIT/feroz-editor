---
name: feroz-editor
description: Abre Feroz Editor, el editor de reels de Feroz Content Lab, en el navegador de la persona (asistente de rodaje, formatos Talking Head Raw, Maxing 101 y Storytelling Maxing, corte automático, edición automática por formato, línea de tiempo y exportación a MP4). Úsala cuando escriban /feroz-editor, "abre el editor", "quiero editar un reel", "edita mi video" o "abre Feroz".
---

# Abrir Feroz Editor

La carpeta del plugin es la **base directory** de esta skill subiendo dos niveles (`../..`). El programa es `<plugin>/editor/servidor.mjs`. Los reels de la persona viven en `~/FerozEditor` (Windows: `%USERPROFILE%\FerozEditor`).

Habla en español, simple.

## Pasos
1. Mira si ya está abierto: pide `http://localhost:4320/api/proyectos`. Si responde, no arranques otro.
2. Si no responde, arráncalo **en segundo plano** (tiene que seguir corriendo mientras la persona edita):
   - Mac: `FEROZ_DATOS="$HOME/FerozEditor" node "<plugin>/editor/servidor.mjs"`
   - Windows (PowerShell): `$env:FEROZ_DATOS="$env:USERPROFILE\FerozEditor"; node "<plugin>\editor\servidor.mjs"`
   Si falla porque falta Node o la carpeta `~/FerozEditor/.venv`, corre la skill `feroz-editor-instalar`.
3. Abre `http://localhost:4320` en el navegador (Mac `open`, Windows `start`). Recomienda Chrome o Edge.
4. Dile en dos líneas cómo se usa: arriba elige **Asistente de rodaje** (cómo grabar cada formato) o **Editor**; en el Editor elige formato, sube lo que grabó, revisa el corte, edita y exporta.

## Si el editor dice que no encuentra a Claude o que falta iniciar sesión
Pasa cuando la persona solo usa la app de escritorio, o cuando su sesión venció. No le propongas el hook por el chat como arreglo: corre el paso 5 de la skill `feroz-editor-instalar` (conectar el editor con su Claude) y pídele que vuelva a darle al botón en el editor.

## Mientras edita
- El MP4 queda en `~/FerozEditor/proyectos/<reel>/export/`.
- Si pide el hook de texto o los títulos de su lista, usa la skill `feroz-hook`.
- Si pide un cambio que el editor ya permite (mover un texto, cambiar una imagen, quitar una palabra), explícale dónde se hace en la pantalla en vez de tocar los archivos.
- No borres nada de `~/FerozEditor` sin que lo pida.

## Lo que el editor todavía no hace
Dilo si lo piden, sin inventar: no entrega proyecto de CapCut, y la prueba de encuadre antes de grabar y los carruseles aún no están.

## Formatos
- **Talking Head Raw:** hook de texto, subtítulos y zooms suaves; sin imágenes.
- **Maxing 101:** hook con imágenes, filas de 2 o 3 fotos sobre la cabeza, B-roll a pantalla completa, zooms y palabras resaltadas.
- **Storytelling Maxing:** título fijo y una imagen que cambia con cada idea. Pide grabar con la cabeza baja en el cuadro.

## Lo que hace solo
- En Edición, el botón **«Que el editor lo edite solo»** arma el reel según el formato (usa el comando `claude` de la persona). Después la persona corrige.
- **Apoyos:** no hay banco que llenar. La persona señala sus carpetas una vez en Asistente de rodaje → «Tus fotos y videos»; el editor anota qué hay en cada archivo sin copiarlo (queda en `~/FerozEditor/indice`) y busca en Pinterest lo que cada video necesita. Las imágenes de Pinterest son de terceros: recuérdale revisar que pueda usarlas.
- Al llegar a Edición con el hook vacío se abre un pop-up con hooks propuestos con la clase Psicología del Hook, dibujados sobre su video. Si falla, usa la skill `feroz-hook`.
- En la línea de tiempo hay una pista de audio: los silencios salen en amarillo y se cortan con un clic o arrastrando sobre la onda.
