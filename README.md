<p align="center"><img src="docs/logo.png" alt="RigSave" width="480"></p>

# RigSave

Editor de partidas para **Euro Truck Simulator 2** y **American Truck Simulator**.
Save editor for **Euro Truck Simulator 2** and **American Truck Simulator** — [English below](#english).

> Herramienta no oficial. No está afiliada ni respaldada por SCS Software.

## Descargar

Descarga la última versión en [Releases](https://github.com/DeezTW/RigSave/releases/latest):

- **`RigSave-Setup-x.y.z.exe`**: instalador. Se actualiza solo: al iniciar avisa si hay una versión nueva y la instala con un clic.
- **`RigSave-x.y.z-portable.exe`**: no necesita instalación. Avisa de las versiones nuevas, pero hay que descargarlas a mano.

Windows puede mostrar un aviso de SmartScreen porque el ejecutable no está firmado: pulsa «Más información» → «Ejecutar de todas formas».

## Qué hace

- Dinero, nivel, experiencia y habilidades (ADR incluido), en el modo camión y en el de autocares.
- Reparar y repostar el vehículo en uso o toda la flota (o solo reparar, o solo repostar).
- Cambiar el motor y la transmisión de un camión por los de cualquier otro camión del juego, eléctricos incluidos.
- Descubrir el mapa al 100 %: carreteras (también las secretas), ciudades, empresas, concesionarios, agencias de contratación, terminales de autocar y miradores. Garajes y terminales.
- Crear cargas y rutas de autocar en el mapa del juego, con el recorrido trazado por carretera como en el GPS.
- Renovar el mercado de cargas para remolque propio.
- Copiar controles y configuración entre perfiles, crear perfiles nuevos, activar la consola y la cámara libre.
- Guardar con el juego abierto (como partida nueva) y copia de seguridad automática antes de cada guardado.
- 7 idiomas: español, English, português, français, Deutsch, italiano, polski.

Funciona en tu equipo, sin cuentas. Lo único que consulta en internet son las actualizaciones en GitHub, y se puede desactivar. Consulta la política de privacidad en Ajustes → Privacidad.

## Licencia

El código es público para que puedas revisarlo y aprender de él, pero **no es software libre**. Se publica bajo la [PolyForm Strict License 1.0.0](LICENSE):

- ✅ Puedes usarlo gratis para fines no comerciales y estudiar el código.
- ❌ No puedes venderlo, redistribuirlo (ni modificado ni sin modificar) ni publicar versiones derivadas.

Las fotos, fuentes y librerías conservan sus propias licencias: consulta [THIRD_PARTY.md](THIRD_PARTY.md).

## Desarrollo

Requiere Node.js 22 y Windows.

```
npm install
npm start          # compila la interfaz y abre la app
npm test           # pruebas unitarias
npm run dist       # genera el instalador y el portable en release/
```

**Publicar una versión:** sube el número en `package.json` (`"version": "1.1.0"`), haz commit y crea la etiqueta:

```
git tag v1.1.0
git push origin main --tags
```

GitHub Actions compila el instalador y lo publica en Releases. Las copias instaladas lo detectan al iniciar.

Estructura: `core/` (formatos de partida, datos y mapa del juego, modelos), `electron/` (proceso principal y actualizaciones), `src/` (interfaz React).

---

## English

RigSave edits your Euro Truck Simulator 2 and American Truck Simulator saves: money, levels and skills, vehicles (including engine and transmission swaps from any truck), cities and full map discovery (roads, dealers, recruitment agencies, viewpoints), garages, custom jobs and coach routes drawn on the game map, cargo market refresh, profile tools (copy controls, new profiles, developer console), and automatic backups.

Download it from [Releases](https://github.com/DeezTW/RigSave/releases/latest). The installer version updates itself; the portable version tells you when a new one is out.

The source is available under the [PolyForm Strict License 1.0.0](LICENSE): free for noncommercial use, but you may not sell or redistribute it or publish derivative versions. Unofficial fan tool, not affiliated with SCS Software.
