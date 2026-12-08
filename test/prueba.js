// Pruebas del módulo con datos simulados de YouTube TV.
// Ejecutar con:  node test/prueba.js
'use strict';
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert');

const codigo = fs.readFileSync(path.join(__dirname, '..', 'userScript.js'), 'utf8');

let ok = 0;
async function prueba(nombre, fn) {
  try { await fn(); ok++; console.log('  ✔ ' + nombre); }
  catch (e) { console.log('  ✘ ' + nombre + '\n    ' + e.message); process.exitCode = 1; }
}

// Crea una "página" falsa con el script cargado.
function crearPagina(opciones) {
  opciones = opciones || {};
  const intervalos = [];
  const video = { currentTime: 0, duration: 600, paused: false };
  const pagina = {
    console,
    TextEncoder,
    crypto: globalThis.crypto,
    location: { hash: '#/' },
    setInterval: (fn) => { intervalos.push(fn); return intervalos.length; },
    setTimeout: () => 0,
    clearTimeout: () => {},
    addEventListener: () => {},
    fetch: opciones.fetch || (() => Promise.reject(new Error('sin red'))),
    document: {
      body: { appendChild: () => {} },
      querySelector: (sel) => (sel === 'video' ? video : null),
      getElementById: () => null,
      createElement: () => ({ style: {} })
    }
  };
  pagina.window = pagina;
  vm.createContext(pagina);
  vm.runInContext(codigo, pagina);
  // JSON es propio de la página: lo exponemos para las pruebas.
  pagina.JSON = vm.runInContext('JSON', pagina);
  return { pagina, video, tick: () => intervalos.forEach((f) => f()), api: pagina.__ytSinAnuncios };
}

// Copia "normal" de un objeto creado dentro de la página simulada.
const plano = (x) => JSON.parse(JSON.stringify(x));
const esperar = () => new Promise((r) => setTimeout(r, 20));

(async () => {
  console.log('Anuncios');

  await prueba('quita anuncios del reproductor', () => {
    const { pagina } = crearPagina();
    const r = plano(pagina.JSON.parse(JSON.stringify({
      videoDetails: { videoId: 'abc' },
      adPlacements: [{ adPlacementRenderer: {} }],
      adSlots: [{ adSlotRenderer: {} }],
      playerAds: [{ playerLegacyDesktopWatchAdsRenderer: {} }],
      streamingData: { formats: [1, 2] }
    })));
    assert.deepStrictEqual(r.adPlacements, []);
    assert.deepStrictEqual(r.adSlots, []);
    assert.strictEqual(r.playerAds, false);
    assert.deepStrictEqual(r.streamingData.formats, [1, 2], 'no debe tocar el vídeo');
  });

  await prueba('quita el banner y los anuncios de las filas del inicio', () => {
    const { pagina } = crearPagina();
    const inicio = {
      contents: { tvBrowseRenderer: { content: { tvSurfaceContentRenderer: { content: { sectionListRenderer: { contents: [
        { adSlotRenderer: { banner: true } },
        { shelfRenderer: { content: { horizontalListRenderer: { items: [
          { tileRenderer: { id: 'v1' } }, { adSlotRenderer: {} }, { tileRenderer: { id: 'v2' } }
        ] } } } }
      ] } } } } } }
    };
    const r = plano(pagina.JSON.parse(JSON.stringify(inicio)));
    const secciones = r.contents.tvBrowseRenderer.content.tvSurfaceContentRenderer.content.sectionListRenderer.contents;
    assert.strictEqual(secciones.length, 1);
    const items = secciones[0].shelfRenderer.content.horizontalListRenderer.items;
    assert.deepStrictEqual(items.map((i) => i.tileRenderer.id), ['v1', 'v2']);
  });

  await prueba('quita anuncios al cargar más filas', () => {
    const { pagina } = crearPagina();
    const r = pagina.JSON.parse(JSON.stringify({
      continuationContents: { horizontalListContinuation: { items: [{ adSlotRenderer: {} }, { tileRenderer: {} }] } }
    }));
    assert.strictEqual(r.continuationContents.horizontalListContinuation.items.length, 1);
  });

  await prueba('quita anuncios entre Shorts', () => {
    const { pagina } = crearPagina();
    const r = pagina.JSON.parse(JSON.stringify({ entries: [
      { command: { reelWatchEndpoint: { videoId: 'a' } } },
      { command: { reelWatchEndpoint: { adClientParams: { isAd: true } } } }
    ] }));
    assert.strictEqual(r.entries.length, 1);
  });

  await prueba('no cambia respuestas normales', () => {
    const { pagina } = crearPagina();
    const normal = { a: 1, b: [1, 2, { c: 'x' }], d: null };
    assert.deepStrictEqual(JSON.parse(JSON.stringify(pagina.JSON.parse(JSON.stringify(normal)))), normal);
    assert.strictEqual(pagina.JSON.parse('42'), 42);
    assert.strictEqual(pagina.JSON.parse('"hola"'), 'hola');
  });

  await prueba('marca la reproducción como "sin anuncios" sin modificar el original', () => {
    const { pagina } = crearPagina();
    const peticion = { playbackContext: { contentPlaybackContext: { vis: 0 } } };
    const texto = pagina.JSON.stringify(peticion);
    assert.strictEqual(JSON.parse(texto).playbackContext.contentPlaybackContext.isInlinePlaybackNoAd, true);
    assert.strictEqual(peticion.playbackContext.contentPlaybackContext.isInlinePlaybackNoAd, undefined);
    assert.strictEqual(pagina.JSON.stringify({ x: 1 }), '{"x":1}');
  });

  console.log('SponsorBlock');

  await prueba('lee el ID del vídeo de la URL de YouTube TV', () => {
    const { api } = crearPagina();
    assert.strictEqual(api.extraerVideoId('#/watch?v=dQw4w9WgXcQ&list=x'), 'dQw4w9WgXcQ');
    assert.strictEqual(api.extraerVideoId('#/watch?list=x&v=dQw4w9WgXcQ'), 'dQw4w9WgXcQ');
    assert.strictEqual(api.extraerVideoId('#/'), null);
  });

  await prueba('decide bien cuándo saltar', () => {
    const { api } = crearPagina();
    const segs = [{ inicio: 10, fin: 40, categoria: 'sponsor' }, { inicio: 590, fin: 600, categoria: 'outro' }];
    assert.strictEqual(api.segmentoActual(5, 600, segs), null);
    assert.strictEqual(api.segmentoActual(12, 600, segs).destino, 40);
    assert.strictEqual(api.segmentoActual(39.9, 600, segs), null, 'casi al final no salta');
    assert.strictEqual(api.segmentoActual(591, 600, segs).destino, 599, 'no salta más allá del final');
  });

  await prueba('envía solo 4 caracteres del hash, nunca el ID del vídeo', async () => {
    const urls = [];
    const fetch = (url) => { urls.push(url); return Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve('[]') }); };
    const { api } = crearPagina({ fetch });
    await api.pedirSegmentos('dQw4w9WgXcQ');
    assert.strictEqual(urls.length, 1);
    assert.ok(!urls[0].includes('dQw4w9WgXcQ'), 'la URL no debe llevar el ID');
    assert.match(urls[0], /^https:\/\/sponsor\.ajay\.app\/api\/skipSegments\/[0-9a-f]{4}\?categories=/);
  });

  await prueba('salta el patrocinio mientras se reproduce', async () => {
    const respuesta = [
      { videoID: 'otroVideo01', segments: [{ segment: [0, 99], category: 'sponsor' }] },
      { videoID: 'dQw4w9WgXcQ', segments: [
        { segment: [30, 60], category: 'sponsor', actionType: 'skip' },
        { segment: [100, 110], category: 'filler', actionType: 'skip' },
        { segment: [200, 210], category: 'sponsor', actionType: 'mute' }
      ] }
    ];
    const fetch = () => Promise.resolve({ ok: true, status: 200, text: () => Promise.resolve(JSON.stringify(respuesta)) });
    const { pagina, video, tick, api } = crearPagina({ fetch });
    pagina.location.hash = '#/watch?v=dQw4w9WgXcQ';
    tick();
    await esperar();
    assert.strictEqual(api.estado.segmentos.length, 1, 'solo el patrocinio con acción "skip" de este vídeo');
    video.currentTime = 31; tick();
    assert.strictEqual(video.currentTime, 60);
    video.currentTime = 101; tick();
    assert.strictEqual(video.currentTime, 101, 'filler no está activado');
  });

  await prueba('sin red, el vídeo sigue normal', async () => {
    const { pagina, video, tick, api } = crearPagina();
    pagina.location.hash = '#/watch?v=dQw4w9WgXcQ';
    tick(); await esperar();
    video.currentTime = 31; tick();
    assert.strictEqual(video.currentTime, 31);
    assert.strictEqual(api.estado.segmentos.length, 0);
  });

  console.log('Compatibilidad con la TV');

  await prueba('no usa sintaxis que el navegador de Tizen 6 no entiende', () => {
    const sinComentarios = codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    assert.ok(!/\?\./.test(sinComentarios), 'usa ?.');
    assert.ok(!/\?\?/.test(sinComentarios), 'usa ??');
  });

  await prueba('package.json abre bien en TizenBrew', () => {
    const pkg = JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'package.json'), 'utf8'));
    assert.strictEqual(pkg.packageType, 'mods');
    assert.strictEqual(pkg.main, 'userScript.js');
    assert.match(pkg.websiteURL, /^https:\/\/www\.youtube\.com\/tv/);
    // Con evaluateScriptOnDocumentStart TizenBrew no navega al pulsar el módulo
    // y en algunas TV no llega a abrir nada.
    assert.ok(!pkg.evaluateScriptOnDocumentStart, 'no debe usar evaluateScriptOnDocumentStart');
  });

  await prueba('solo se conecta a sponsor.ajay.app', () => {
    const sinComentarios = codigo.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/ .*$/gm, '');
    const urls = sinComentarios.match(/https?:\/\/[A-Za-z0-9.-]+/g) || [];
    assert.deepStrictEqual([...new Set(urls)], ['https://sponsor.ajay.app']);
  });

  console.log(`\n${ok} pruebas correctas` + (process.exitCode ? ' — HAY FALLOS' : ''));
})();
