// SYNAPSE — settings UI (runs in WebView2 inside SynapseWallpaper.exe).
// Controls are generated from properties.json (the same file that defines the Wallpaper Engine
// properties); every change is applied live to the running wallpaper and saved by the host.
'use strict';

window.__errors = [];
addEventListener('error', (e) => window.__errors.push(String(e.message)));
addEventListener('unhandledrejection', (e) => window.__errors.push(String(e.reason)));

const wv = window.chrome && window.chrome.webview;
const send = (m) => { if (wv) wv.postMessage(m); };

const LABELS = {
  preset: 'Preset gráfico', visualmode: 'Modo visual', cameramode: 'Modo de câmera', cameramotion: 'Amplitude do movimento da câmera',
  flowspeed: 'Velocidade do fluxo', pulseintensity: 'Intensidade dos pulsos', pulsefrequency: 'Frequência dos pulsos',
  fibercount: 'Fibras ópticas', fibermotion: 'Respiração das fibras', matrixdensity: 'Densidade da matriz binária',
  glyphrate: 'Velocidade de atualização dos caracteres', cyanintensity: 'Canal ciano', magentaintensity: 'Canal magenta',
  goldintensity: 'Canal dourado', brightness: 'Brilho', contrast: 'Contraste', reflections: 'Reflexos', bloom: 'Bloom',
  atmosphere: 'Atmosfera', depthoffield: 'Profundidade de campo', ambientparticles: 'Partículas ambiente',
  quantumresonance: 'Quantum Resonance', neuralcascade: 'Neural Cascade', datareconstruction: 'Data Reconstruction',
  eventfrequency: 'Frequência dos eventos especiais', microparallax: 'Micro-paralaxe do cursor',
  interactivity: 'Interação por clique', audioreactivity: 'Reatividade ao áudio', audiosensitivity: 'Sensibilidade do áudio',
  powersaving: 'Economia de energia', seed: 'Semente da composição', showstats: 'Painel de desempenho no wallpaper',
};
const HINTS = {
  cameramotion: 'Deriva cinematográfica e transições entre perspectivas',
  fibercount: '90 a 240 fibras que respiram',
  quantumresonance: 'A cada 3–6 min: os três canais convergem no nexo',
  neuralcascade: 'A cada 20–90 s: propagação pelo grafo sináptico',
  datareconstruction: 'A cada 1–3 min: blocos da matriz giram e são reescritos',
  interactivity: 'Clique em área vazia da área de trabalho: pulso local · duplo clique: Quantum Resonance',
  microparallax: 'A câmera acompanha levemente o cursor',
  audioreactivity: 'Captura o som que está tocando no computador (somente leitura local)',
  powersaving: 'Até 30 FPS, resolução interna 75 %, efeitos mais leves (no WORLD CHAMPIONSHIP só limita o FPS)',
  seed: '0 = composição nova a cada início; 1–9999 = composição reproduzível',
  showstats: 'Mostra FPS e contadores sobre o wallpaper',
};
const OPTION_LABELS = {
  cameramode: {
    cinematic: 'CINEMÁTICA — deriva lenta entre perspectivas', static: 'ESTÁTICA', frontal: 'FRONTAL — referência 1',
    perspective: 'PERSPECTIVA — referência 2', interactive: 'INTERATIVA — paralaxe do cursor', showcase: 'SHOWCASE — expressiva',
  },
  fibercount: { 0: 'Preset' },
};
const PRESET_INFO = {
  eco: 'Resolução interna 60 %, 96 fibras, efeitos leves. GPUs integradas e notebooks.',
  balanced: 'Resolução interna 80 %, 144 fibras. Equilíbrio entre qualidade e consumo.',
  ultra: 'Resolução nativa, 192 fibras, MSAA. Recomendado.',
  championship: 'Resolução nativa sem redução adaptativa, 240 fibras, tudo no máximo. Monitor abaixo de 4K: Desempenho › Resolução 4K.',
};
const ICONS = {
  visual: '<svg viewBox="0 0 24 24"><path d="M2 12s3.6-7 10-7 10 7 10 7-3.6 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/></svg>',
  flow: '<svg viewBox="0 0 24 24"><path d="M3 6c6 0 6 6 12 6h6M3 12h18M3 18c6 0 6-6 12-6"/></svg>',
  color: '<svg viewBox="0 0 24 24"><circle cx="9" cy="9" r="5"/><circle cx="15" cy="9" r="5"/><circle cx="12" cy="15" r="5"/></svg>',
  fx: '<svg viewBox="0 0 24 24"><path d="M12 3l2.2 5.8L20 11l-5.8 2.2L12 19l-2.2-5.8L4 11l5.8-2.2z"/></svg>',
  events: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="2.5"/><path d="M12 2v4M12 18v4M2 12h4M18 12h4M5 5l2.8 2.8M16.2 16.2L19 19M19 5l-2.8 2.8M7.8 16.2L5 19"/></svg>',
  interaction: '<svg viewBox="0 0 24 24"><path d="M9 3v10l3-2.5 2.2 5 2-1-2.2-5H18z"/><path d="M4 18c2 0 2-2 4-2s2 2 4 2"/></svg>',
  performance: '<svg viewBox="0 0 24 24"><path d="M4 16a8 8 0 1 1 16 0"/><path d="M12 16l4-6"/></svg>',
  system: '<svg viewBox="0 0 24 24"><rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8M12 16v4"/></svg>',
  about: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="9"/><path d="M12 11v6M12 7.5v.5"/></svg>',
};
const SECTIONS = [
  { id: 'visual', title: 'Visual', sub: 'Preset gráfico, modo visual e câmera' },
  { id: 'flow', title: 'Fluxo de informação', sub: 'Velocidade, pulsos, fibras ópticas e matriz binária', group: 'group_flow' },
  { id: 'color', title: 'Cor', sub: 'Intensidade dos canais e tom geral', group: 'group_color' },
  { id: 'fx', title: 'Efeitos cinematográficos', sub: 'Reflexos, bloom, atmosfera e profundidade de campo', group: 'group_fx' },
  { id: 'events', title: 'Eventos especiais', sub: 'Quantum Resonance, Neural Cascade e Data Reconstruction', group: 'group_events' },
  { id: 'interaction', title: 'Interação e áudio', sub: 'Cursor, cliques na área de trabalho e reatividade ao som', group: 'group_interaction' },
  { id: 'performance', title: 'Desempenho', sub: 'FPS, resolução, economia de energia e pausas automáticas', group: 'group_perf' },
  { id: 'system', title: 'Sistema', sub: 'Monitores, inicialização com o Windows e manutenção' },
  { id: 'about', title: 'Sobre', sub: 'Versão, licenças e atribuições' },
];

let S = null;        // last full state from the host
let ST = null;       // last live status
let current = 'visual';
let updaters = [];   // refresh control values after a state push
let statusHooks = [];

// ── tiny DOM helper ──
function h(tag, attrs, ...kids) {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = v;
    else if (k === 'html') el.innerHTML = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid !== null && kid !== undefined && kid !== false) el.append(kid.nodeType ? kid : document.createTextNode(String(kid)));
  return el;
}
const $ = (id) => document.getElementById(id);

function toast(text) {
  const t = $('toast');
  t.textContent = text;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 2200);
}

function schemaGroups() {
  const g = { visual: [] };
  let cur = 'visual';
  for (const p of S.schema) {
    if (p.type === 'divider') { cur = p.key; g[cur] = []; continue; }
    g[cur].push(p);
  }
  return g;
}
const prop = (key) => S.props[key];
const setProp = (key, value) => { S.props[key] = value; send({ t: 'prop', key, value }); };
const setApp = (key, value) => { S.app[key] = value; send({ t: 'app', key, value }); };

// ── controls ──
function fmt(p, v) {
  if (p.key === 'seed') return Number(v) === 0 ? 'aleatória' : String(v);
  return /\(%\)/.test(p.text || '') ? `${v} %` : String(v);
}

function slider(p) {
  const out = h('output');
  const input = h('input', { type: 'range', min: p.min, max: p.max, step: 1, 'aria-label': LABELS[p.key] || p.text });
  let dragging = false;
  let timer = 0;
  const paint = () => {
    const v = Number(input.value);
    input.style.setProperty('--fill', `${((v - p.min) / (p.max - p.min)) * 100}%`);
    out.textContent = fmt(p, v);
  };
  input.addEventListener('pointerdown', () => (dragging = true));
  input.addEventListener('change', () => { dragging = false; setProp(p.key, Number(input.value)); });
  input.addEventListener('input', () => {
    paint();
    clearTimeout(timer);
    timer = setTimeout(() => setProp(p.key, Number(input.value)), 70);
  });
  input.addEventListener('dblclick', () => { input.value = p.value; paint(); setProp(p.key, Number(p.value)); toast('Valor padrão restaurado'); });
  updaters.push(() => { if (!dragging) { input.value = prop(p.key); paint(); } });
  return h('div', { class: 'slider', title: 'Duplo clique: valor padrão' }, input, out);
}

function toggle(get, set, label) {
  const input = h('input', { type: 'checkbox', role: 'switch', 'aria-label': label });
  input.addEventListener('change', () => set(input.checked));
  updaters.push(() => { input.checked = !!get(); });
  return h('label', { class: 'toggle' }, input, h('span'));
}

function seg(options, get, set, label) {
  const wrap = h('div', { class: 'seg', role: 'radiogroup', 'aria-label': label });
  const buttons = options.map(([text, value]) => {
    const b = h('button', { type: 'button', role: 'radio', onclick: () => { set(value); refresh(); } }, text);
    b.dataset.value = String(value);
    return b;
  });
  const refresh = () => buttons.forEach((b) => {
    const on = b.dataset.value === String(get());
    b.classList.toggle('active', on);
    b.setAttribute('aria-checked', on);
  });
  wrap.append(...buttons);
  updaters.push(refresh);
  return wrap;
}

function select(options, get, set, label) {
  const el = h('select', { 'aria-label': label }, options.map(([text, value]) => h('option', { value }, text)));
  el.addEventListener('change', () => set(el.value));
  updaters.push(() => { el.value = String(get()); });
  return el;
}

function row(label, hint, control, opts = {}) {
  const r = h('div', { class: 'row' }, h('div', { class: 'label' }, h('b', {}, label), hint ? h('small', {}, hint) : null), h('div', { class: 'control' }, control));
  if (opts.condition) updaters.push(() => r.classList.toggle('disabled', !opts.condition()));
  return r;
}

function condition(p) {
  if (!p.condition) return null;
  const m = /^(\w+)\.value\s*==\s*(.+)$/.exec(p.condition.trim());
  if (!m) return null;
  const expected = JSON.parse(m[2].replace(/'/g, '"'));
  return () => prop(m[1]) === expected;
}

function propRow(p) {
  const label = LABELS[p.key] || p.text;
  let ctl;
  if (p.type === 'slider') ctl = slider(p);
  else if (p.type === 'bool') ctl = toggle(() => prop(p.key), (v) => setProp(p.key, v), label);
  else if (p.type === 'combo') {
    const opts = p.options.map(([text, value]) => [(OPTION_LABELS[p.key] || {})[value] || text, value]);
    ctl = opts.length <= 5 && opts.every(([t]) => t.length <= 12)
      ? seg(opts, () => prop(p.key), (v) => setProp(p.key, v), label)
      : select(opts, () => prop(p.key), (v) => setProp(p.key, v), label);
  }
  return row(label, HINTS[p.key], ctl, { condition: condition(p) });
}

const panel = (...rows) => h('div', { class: 'panel' }, ...rows);
const title = (t) => h('div', { class: 'section-title' }, t);

// ── sections ──
function renderVisual(c, groups) {
  const fps = h('b', {}, '—'), res = h('b', {}, '—'), preset = h('b', {}, '—'), mons = h('b', {}, '—');
  statusHooks.push(() => {
    const s = (ST && ST.surfaces) || [];
    const live = s.find((x) => x.stats);
    fps.textContent = live ? live.stats.fps.toFixed(0) : '—';
    res.textContent = live ? `${live.stats.internal[0]}×${live.stats.internal[1]}` : '—';
    preset.textContent = live ? live.stats.quality.toUpperCase() : '—';
    mons.textContent = String(s.length);
  });
  c.append(h('div', { class: 'hero' }, h('img', { src: 'hero.jpg', alt: '' }),
    h('div', { class: 'hero-text' }, h('h2', {}, 'SYNAPSE'), h('p', {}, 'Arquitetura 3D procedural renderizada em tempo real atrás dos ícones da área de trabalho.'),
      h('div', { class: 'stats' },
        h('div', { class: 'stat' }, fps, 'FPS'), h('div', { class: 'stat' }, res, 'resolução interna'),
        h('div', { class: 'stat' }, preset, 'preset ativo'), h('div', { class: 'stat' }, mons, 'monitores')))));

  const presetDef = S.schema.find((p) => p.key === 'preset');
  c.append(title('Preset gráfico'));
  const grid = h('div', { class: 'grid4' });
  for (const [label, value] of presetDef.options) {
    const card = h('button', { type: 'button', class: 'card-pick', onclick: () => { setProp('preset', value); updaters.forEach((u) => u()); } },
      value === 'championship' ? h('span', { class: 'tag' }, '4K NATIVO') : null,
      h('b', {}, value === 'championship' ? 'WORLD CHAMPIONSHIP' : label), h('small', {}, PRESET_INFO[value] || ''));
    updaters.push(() => card.classList.toggle('active', prop('preset') === value));
    grid.append(card);
  }
  c.append(grid);

  const modeDef = S.schema.find((p) => p.key === 'visualmode');
  c.append(title('Modo visual'));
  const modes = h('div', { class: 'grid4' });
  for (const [label, value] of modeDef.options) {
    const card = h('button', { type: 'button', class: 'card-pick mode', onclick: () => { setProp('visualmode', value); updaters.forEach((u) => u()); } },
      h('img', { src: `mode-${value}.jpg`, alt: '' }), h('b', {}, label));
    updaters.push(() => card.classList.toggle('active', prop('visualmode') === value));
    modes.append(card);
  }
  c.append(modes);
  c.append(title('Câmera'), panel(...groups.visual.filter((p) => p.key === 'cameramode' || p.key === 'cameramotion').map(propRow)));
}

function renderGroup(c, list, extra) {
  c.append(panel(...list.map(propRow)));
  if (extra) extra(c);
}

function renderEvents(c, groups) {
  renderGroup(c, groups.group_events);
  c.append(title('Disparar agora'), panel(h('div', { class: 'buttons' },
    h('button', { class: 'btn', type: 'button', onclick: () => { send({ t: 'action', name: 'resonance' }); toast('Quantum Resonance disparada'); } }, 'Quantum Resonance'),
    h('button', { class: 'btn', type: 'button', onclick: () => { send({ t: 'action', name: 'cascade' }); toast('Neural Cascade disparada'); } }, 'Neural Cascade'),
    h('button', { class: 'btn', type: 'button', onclick: () => { send({ t: 'action', name: 'reconstruction' }); toast('Data Reconstruction disparada'); } }, 'Data Reconstruction'))));
}

function renderInteraction(c, groups) {
  renderGroup(c, groups.group_interaction);
  const audio = h('span', {}, '—');
  statusHooks.push(() => { audio.textContent = ST ? ST.audio : '—'; });
  c.append(panel(
    h('div', { class: 'note' }, 'O wallpaper fica atrás dos ícones e nunca recebe cliques: ícones, menus e atalhos do Windows continuam funcionando normalmente. Os cliques em áreas vazias da área de trabalho são apenas observados para gerar o efeito.'),
    h('div', { class: 'note' }, 'Captura de áudio: ', audio)));
}

function renderPerformance(c, groups) {
  c.append(title('Taxa de quadros'), panel(
    row('Limite de FPS', 'Taxa máxima de quadros do wallpaper', seg([15, 30, 60, 120, 144].map((f) => [String(f), f]), () => S.app.fpsLimit, (v) => setApp('fpsLimit', v), 'Limite de FPS')),
    row('FPS em segundo plano', 'Quando outro aplicativo está em foco', seg([['Desligado', 0], ['30', 30], ['15', 15]], () => S.app.backgroundFps, (v) => setApp('backgroundFps', v), 'FPS em segundo plano'))));
  c.append(title('Resolução'), panel(
    row('Resolução de renderização', 'Nativa = resolução física do monitor. 4K = renderiza internamente em 3840 px e reduz para a tela (supersampling, mais exigente em monitores menores).',
      seg([['Nativa do monitor', 'native'], ['4K · 3840 px', '4k']], () => S.app.renderResolution, (v) => { setApp('renderResolution', v); toast('Recarregando o wallpaper…'); }, 'Resolução'))));
  c.append(title('Energia'), panel(
    ...groups.group_perf.filter((p) => p.key === 'powersaving').map(propRow),
    row('Na bateria / Economia de energia do Windows', 'No WORLD CHAMPIONSHIP só o FPS é limitado: a resolução nunca é reduzida.',
      seg([['Nada muda', 'none'], ['Economizar', 'saver'], ['Pausar', 'pause']], () => S.app.batteryPolicy, (v) => setApp('batteryPolicy', v), 'Política de bateria'))));
  c.append(title('Pausas automáticas'), panel(
    row('Aplicativo ou jogo em tela cheia', 'Pausa e libera a GPU no monitor coberto', toggle(() => S.app.pauseOnFullscreen, (v) => setApp('pauseOnFullscreen', v), 'Pausar em tela cheia')),
    row('Janela maximizada', 'Congela o quadro no monitor coberto', toggle(() => S.app.pauseOnMaximized, (v) => setApp('pauseOnMaximized', v), 'Pausar com janela maximizada')),
    row('Sessão bloqueada', 'Pausa enquanto o Windows está bloqueado', toggle(() => S.app.pauseOnLock, (v) => setApp('pauseOnLock', v), 'Pausar com sessão bloqueada'))));
  c.append(title('Composição e diagnóstico'), panel(...groups.group_perf.filter((p) => p.key !== 'powersaving').map(propRow)));

  const body = h('tbody');
  statusHooks.push(() => {
    body.innerHTML = '';
    for (const s of (ST && ST.surfaces) || []) {
      const st = s.stats;
      const state = s.hidden ? 'pausa profunda' : s.paused ? 'pausado' : s.ready ? 'ativo' : 'iniciando';
      body.append(h('tr', {},
        h('td', {}, `Monitor ${s.monitor}`), h('td', { title: s.reason || '' }, state + (s.reason ? ` · ${s.reason}` : '')),
        h('td', { class: 'mono' }, st && !s.paused && !s.hidden ? st.fps.toFixed(1) : '—'), h('td', { class: 'mono' }, s.fpsLimit),
        h('td', { class: 'mono' }, st ? `${st.output[0]}×${st.output[1]}` : '—'), h('td', { class: 'mono' }, st ? `${st.internal[0]}×${st.internal[1]}` : '—'),
        h('td', {}, st ? st.quality.toUpperCase() : '—'), h('td', { class: 'mono' }, st ? `${st.photons}/${st.photonCapacity}` : '—')));
    }
  });
  c.append(title('Agora'), panel(h('table', {}, h('thead', {}, h('tr', {}, ...['Monitor', 'Estado', 'FPS', 'Limite', 'Saída', 'Interna', 'Preset', 'Fótons'].map((t) => h('th', {}, t)))), body)));
}

function renderSystem(c) {
  const monitorOpts = [['Todos os monitores', 'all'], ...S.monitors.map((m) => [m.label, m.id])];
  const taskMgr = h('div', { class: 'note warn' }, 'A inicialização do SYNAPSE está desativada no Gerenciador de Tarefas (aba Aplicativos de inicialização). Ligue a opção acima para reativá-la.');
  updaters.push(() => { taskMgr.style.display = S.app.autoStartDisabledInTaskManager ? '' : 'none'; });
  c.append(title('Wallpaper'), panel(
    row('Ativar wallpaper', 'Desligado: a área de trabalho volta ao papel de parede do Windows', toggle(() => S.app.enabled, (v) => setApp('enabled', v), 'Ativar wallpaper')),
    row('Monitor', 'Um wallpaper independente por monitor selecionado', select(monitorOpts, () => S.app.monitor, (v) => setApp('monitor', v), 'Monitor')),
    row('Iniciar automaticamente com o Windows', 'Abre direto na bandeja, sem janelas, com as últimas configurações', toggle(() => S.app.autoStart, (v) => setApp('autoStart', v), 'Iniciar com o Windows')),
    taskMgr));
  let confirmReset = 0;
  const reset = h('button', { class: 'btn ghost danger', type: 'button', onclick: () => {
    if (Date.now() - confirmReset < 3000) { send({ t: 'action', name: 'reset' }); reset.textContent = 'Restaurar padrões'; toast('Configurações padrão restauradas'); confirmReset = 0; return; }
    confirmReset = Date.now(); reset.textContent = 'Clique de novo para confirmar';
    setTimeout(() => { reset.textContent = 'Restaurar padrões'; }, 3000);
  } }, 'Restaurar padrões');
  c.append(title('Manutenção'), panel(h('div', { class: 'buttons' },
    h('button', { class: 'btn', type: 'button', onclick: () => { send({ t: 'action', name: 'restart' }); toast('Reiniciando o wallpaper…'); } }, 'Reiniciar wallpaper'),
    reset,
    h('button', { class: 'btn ghost', type: 'button', onclick: () => send({ t: 'action', name: 'openLogs' }) }, 'Abrir pasta de logs'),
    h('button', { class: 'btn ghost', type: 'button', onclick: () => send({ t: 'action', name: 'openSettingsFolder' }) }, 'Abrir pasta de configurações'),
    h('button', { class: 'btn ghost danger', type: 'button', onclick: () => send({ t: 'action', name: 'exit' }) }, 'Sair do SYNAPSE'))));
  const i = S.info;
  const kv = h('div', { class: 'kv' },
    h('div', {}, 'Versão'), h('div', {}, i.version),
    h('div', {}, 'WebView2 Runtime'), h('div', {}, i.webview2 || '—'),
    h('div', {}, 'GPU (WebGL)'), h('div', {}, i.gpu || '—'),
    h('div', {}, 'Camada da área de trabalho'), h('div', {}, i.attachMode || '—'),
    h('div', {}, 'Executável'), h('div', {}, i.exePath),
    h('div', {}, 'Configurações'), h('div', {}, i.settingsFile),
    h('div', {}, 'Logs'), h('div', {}, i.logDir));
  c.append(title('Informações'), panel(kv, i.weRunning ? h('div', { class: 'note warn' }, 'O Wallpaper Engine está em execução. Os dois usam a mesma camada atrás dos ícones; feche um deles para evitar que um cubra o outro.') : null));
}

function renderAbout(c) {
  const lic = h('pre', { class: 'lic' }, 'Carregando…');
  fetch('THIRD_PARTY_LICENSES.md').then((r) => r.text()).then((t) => { lic.textContent = t; }).catch(() => { lic.textContent = 'Indisponível.'; });
  c.append(panel(
    h('div', { class: 'note' }, 'SYNAPSE — The Architecture of Intelligence. Wallpaper 3D procedural em tempo real (TypeScript, Three.js, WebGL 2, GLSL), executado pelo Microsoft Edge WebView2 atrás dos ícones da área de trabalho, sem Wallpaper Engine, sem vídeo e sem conexão com a internet.'),
    h('div', { class: 'note' }, `Versão ${S.info.version} · WebView2 ${S.info.webview2 || '—'}`)));
  c.append(title('Licenças e atribuições'), panel(lic));
}

function render() {
  const sec = SECTIONS.find((s) => s.id === current);
  $('title').textContent = sec.title;
  $('subtitle').textContent = sec.sub;
  document.querySelectorAll('#nav button').forEach((b) => b.classList.toggle('active', b.dataset.id === current));
  const c = $('content');
  c.innerHTML = '';
  updaters = [];
  statusHooks = [];
  const groups = schemaGroups();
  if (current === 'visual') renderVisual(c, groups);
  else if (current === 'events') renderEvents(c, groups);
  else if (current === 'interaction') renderInteraction(c, groups);
  else if (current === 'performance') renderPerformance(c, groups);
  else if (current === 'system') renderSystem(c);
  else if (current === 'about') renderAbout(c);
  else renderGroup(c, groups[sec.group] || []);
  c.scrollTop = 0;
  updaters.forEach((u) => u());
  statusHooks.forEach((u) => u());
}

function buildNav() {
  const nav = $('nav');
  for (const s of SECTIONS) {
    const b = h('button', { type: 'button', html: ICONS[s.id] + `<span>${s.title}</span>`, onclick: () => { current = s.id; render(); } });
    b.dataset.id = s.id;
    nav.append(b);
  }
}

function updateTop() {
  const btn = $('btnPause');
  btn.textContent = S.app.paused ? 'Retomar' : 'Pausar';
  btn.classList.toggle('on', S.app.paused);
  btn.disabled = !S.app.enabled;
  $('btnRestart').disabled = !S.app.enabled;
  $('ver').textContent = `v${S.info.version} · WebView2 ${S.info.webview2 || ''}`;
}

function updatePill() {
  const pill = $('pill');
  const span = pill.querySelector('span');
  pill.className = 'pill';
  if (!ST || !ST.enabled) { span.textContent = 'Desativado'; return; }
  const s = ST.surfaces || [];
  if (!s.length) { span.textContent = 'Iniciando…'; return; }
  const running = s.filter((x) => !x.paused && !x.hidden);
  if (!running.length) {
    pill.classList.add('paused');
    span.textContent = 'Pausado' + (s[0].reason ? ` · ${s[0].reason}` : '');
    pill.title = span.textContent;
    return;
  }
  pill.classList.add('on');
  const live = running.find((x) => x.stats);
  span.textContent = `Ativo · ${s.length} monitor${s.length > 1 ? 'es' : ''}` + (live ? ` · ${live.stats.fps.toFixed(0)} fps` : '');
  pill.title = span.textContent;
}

$('btnPause').addEventListener('click', () => { setApp('paused', !S.app.paused); updateTop(); });
$('btnRestart').addEventListener('click', () => { send({ t: 'action', name: 'restart' }); toast('Reiniciando o wallpaper…'); });
document.addEventListener('keydown', (e) => { if (e.key === 'Escape') send({ t: 'close' }); });
document.addEventListener('contextmenu', (e) => e.preventDefault());

if (wv) {
  wv.addEventListener('message', (ev) => {
    const m = ev.data;
    if (m.t === 'state') {
      const first = !S;
      S = m;
      if (first) { buildNav(); render(); } else updaters.forEach((u) => u());
      updateTop();
    } else if (m.t === 'status') {
      ST = m;
      updatePill();
      statusHooks.forEach((u) => u());
    }
  });
  send({ t: 'hello' });
}

// ── background: faint binary field and the three fibre colours ──
(function background() {
  const c = $('bg');
  const g = c.getContext('2d');
  const glyphs = [];
  let w = 0, hgt = 0, last = 0;
  const colors = ['#3d8bff', '#3d8bff', '#5aa8ff', '#5aa8ff', '#19c8ff', '#ff3ba8', '#ffb648'];
  function resize() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = c.clientWidth; hgt = c.clientHeight;
    c.width = Math.round(w * dpr); c.height = Math.round(hgt * dpr);
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    glyphs.length = 0;
    for (let i = 0; i < 110; i++) glyphs.push({ x: Math.random() * w, y: Math.random() * hgt, v: 6 + Math.random() * 16, s: 9 + Math.random() * 7, a: 0.04 + Math.random() * 0.1, c: colors[i % colors.length], ch: Math.random() < 0.5 ? '0' : '1' });
  }
  // Drawn once (and on resize), not animated: this window shares the WebView2 GPU process with the
  // wallpaper, and every frame it presents competes with the wallpaper's frames for the same vsync.
  function frame() {
    const t = performance.now();
    if (document.hidden) { last = t; return; }
    const dt = Math.min((t - last) / 1000, 0.1);
    last = t;
    g.clearRect(0, 0, w, hgt);
    const fibres = [['rgba(25,200,255,', 0.18], ['rgba(255,59,168,', 0.5], ['rgba(255,182,72,', 0.82]];
    fibres.forEach(([col, k], i) => {
      const y0 = hgt * (0.2 + 0.08 * i);
      const grad = g.createLinearGradient(0, 0, w * 0.75, 0);
      grad.addColorStop(0, col + '0)'); grad.addColorStop(0.5, col + '0.10)'); grad.addColorStop(1, col + '0)');
      g.strokeStyle = grad; g.lineWidth = 1.2;
      g.beginPath(); g.moveTo(0, y0);
      g.bezierCurveTo(w * 0.3, y0, w * 0.45, hgt * (0.3 + 0.05 * Math.sin(t / 4000 + k * 6)), w * 0.75, hgt * 0.32);
      g.stroke();
    });
    g.textBaseline = 'middle';
    for (const p of glyphs) {
      p.x += p.v * dt;
      if (p.x > w + 20) { p.x = -20; p.y = Math.random() * hgt; }
      if (Math.random() < 0.004) p.ch = p.ch === '0' ? '1' : '0';
      g.globalAlpha = p.a;
      g.fillStyle = p.c;
      g.font = `${p.s}px Consolas, monospace`;
      g.fillText(p.ch, p.x, p.y);
    }
    g.globalAlpha = 1;
  }
  let pending = 0;
  addEventListener('resize', () => { cancelAnimationFrame(pending); pending = requestAnimationFrame(() => { resize(); frame(); }); });
  resize();
  last = performance.now();
  frame();
})();
