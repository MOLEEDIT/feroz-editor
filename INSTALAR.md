# Feroz Editor · cómo instalarlo

Funciona en **Mac** y en **Windows**, dentro de Claude Code (app de escritorio, pestaña Code, o la terminal).

1. Descomprime este ZIP en una carpeta fija (por ejemplo `Documentos/feroz-editor`). No la borres después. Tiene que estar en el disco del computador: Claude Code no acepta plugins desde un disco externo o de red.
2. Abre **Claude Code**.
3. Escribe, cambiando la ruta por la tuya:
   ```
   /plugin marketplace add "/Users/TU-USUARIO/Documents/feroz-editor"
   ```
   En Windows: `/plugin marketplace add "C:\Users\TU-USUARIO\Documents\feroz-editor"`
4. Luego:
   ```
   /plugin install feroz-editor@feroz-content-lab-editor
   ```
5. Reinicia Claude Code y escribe:
   ```
   /feroz-editor-instalar
   ```
   Te instala lo necesario (Node, FFmpeg y Python con la transcripción) y crea tu carpeta `FerozEditor`.

## Comandos
| Comando | Qué hace |
|---|---|
| `/feroz-editor-instalar` | Prepara tu computadora (solo la primera vez) |
| `/feroz-editor` | Abre el editor en tu navegador |
| `/feroz-hook` | Te propone el hook de texto de tu reel, con variantes y el porqué |

## Qué trae el editor
- **Asistente de rodaje:** cómo grabar cada formato.
- **Formatos:** Talking Head (básico, con apoyos, con lista), 101 y B-roll con frase.
- **Corte automático** de pausas, muletillas y tomas repetidas, que puedes corregir palabra por palabra.
- **Línea de tiempo** para mover textos, imágenes y B-roll.
- **Canción** bajita con la voz nivelada, y **revisión final** del MP4.

Tus videos se quedan en tu computador, en la carpeta `FerozEditor/proyectos`.

## Para quien sigue desarrollándolo
El código vive en `plugins/feroz-editor/editor/`: `servidor.mjs` (programa local, sin dependencias de Node), `app/` (interfaz y `motor.js`, donde está cada formato) y `tools/ingest.py` (transcripción, corte y recorte de la persona). Para probar cambios sin reinstalar: `FEROZ_DATOS=~/FerozEditor node plugins/feroz-editor/editor/servidor.mjs`.
