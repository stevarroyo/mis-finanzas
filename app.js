'use strict';

/* ---------- Datos ---------- */
const KEY = 'mis-finanzas';
const COLORES = ['#1a4fd8', '#eb001b', '#00b1ea', '#f5a524', '#2fb36b', '#7c3aed', '#e8590c', '#0f766e', '#db2777', '#475569'];

let db = cargar();
function cargar() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.cuentas)) return Object.assign({ movs: [], pagos: {}, ultima: null }, d);
  } catch (e) { /* datos dañados: se empieza de cero */ }
  return { cuentas: [], movs: [], pagos: {}, ultima: null };
}
function guardar() { localStorage.setItem(KEY, JSON.stringify(db)); }

const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const app = $('#app');
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const fmt = new Intl.NumberFormat('es-AR', { style: 'currency', currency: 'ARS', minimumFractionDigits: 0, maximumFractionDigits: 2 });
const plata = n => fmt.format(n || 0);
const cuenta = id => db.cuentas.find(c => c.id === id);

/* ---------- Fechas y períodos ----------
   Un período es 'AAAA-MM': el mes en que cierra el resumen (tarjeta) o vence la factura (servicio). */
const pad = n => String(n).padStart(2, '0');
const ymd = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const aFecha = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const hoy = () => { const d = new Date(); d.setHours(0, 0, 0, 0); return d; };
const dm = d => `${pad(d.getDate())}/${pad(d.getMonth() + 1)}`;
function sumarMes(P, n) {
  let [y, m] = P.split('-').map(Number);
  m += n - 1; y += Math.floor(m / 12); m = ((m % 12) + 12) % 12;
  return `${y}-${pad(m + 1)}`;
}
function diaDe(P, dia) {
  const [y, m] = P.split('-').map(Number);
  return new Date(y, m - 1, Math.min(dia, new Date(y, m, 0).getDate()));
}
const esTarjeta = c => c.tipo === 'tarjeta';
const corte = c => esTarjeta(c) ? c.cierre : c.venc;
function periodoDe(c, fecha) {
  const P = fecha.slice(0, 7);
  return aFecha(fecha) <= diaDe(P, corte(c)) ? P : sumarMes(P, 1);
}
const cierreDe = (c, P) => diaDe(P, corte(c));
const vencDe = (c, P) => esTarjeta(c) && c.venc <= c.cierre ? diaDe(sumarMes(P, 1), c.venc) : diaDe(P, c.venc);
const pagado = (c, P) => !!db.pagos[c.id + '|' + P];
const movsDe = (c, P) => db.movs.filter(m => m.cuentaId === c.id && (!P || m.periodo === P));
const total = (c, P) => movsDe(c, P).reduce((s, m) => s + m.monto, 0);

// El período "a pagar": el más viejo sin pagar; si no hay deuda vieja, el que está en curso.
function periodoActual(c) {
  const enCurso = periodoDe(c, ymd(hoy()));
  const viejos = [...new Set(movsDe(c).map(m => m.periodo))].filter(P => P < enCurso && !pagado(c, P)).sort();
  if (viejos.length) return viejos[0];
  let P = enCurso;
  while (pagado(c, P)) P = sumarMes(P, 1);
  return P;
}
function estado(c, P) {
  if (pagado(c, P)) return { t: 'Pagada ✓', k: 'ok' };
  const h = hoy(), v = vencDe(c, P), dias = Math.round((v - h) / 864e5);
  if (dias < 0) return { t: `Vencida el ${dm(v)}`, k: 'bad' };
  if (dias === 0) return { t: 'Vence hoy', k: 'bad' };
  if (dias <= 5) return { t: dias === 1 ? 'Vence mañana' : `Vence en ${dias} días`, k: 'warn' };
  if (esTarjeta(c) && h <= cierreDe(c, P)) return { t: `Cierra ${dm(cierreDe(c, P))} · Vence ${dm(v)}`, k: '' };
  return { t: `Vence ${dm(v)}`, k: '' };
}
function nombrePeriodo(P) {
  const [y, m] = P.split('-').map(Number);
  const s = new Date(y, m - 1, 1).toLocaleDateString('es-AR', { month: 'long', year: 'numeric' });
  return s[0].toUpperCase() + s.slice(1);
}

/* ---------- Montos ---------- */
// Formatea mientras se escribe: 12500,5 -> 12.500,5
function formatearMonto(v) {
  v = v.replace(/[^\d,]/g, '');
  const [e, ...d] = v.split(',');
  const ent = e.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  return d.length ? `${ent || '0'},${d.join('').slice(0, 2)}` : ent;
}
const leerMonto = s => { const n = parseFloat(String(s).replace(/\./g, '').replace(',', '.')); return isFinite(n) ? Math.round(n * 100) / 100 : 0; };
const montoATexto = n => formatearMonto(String(n).replace('.', ','));

/* ---------- Imagen ---------- */
const iniciales = n => (n || '').trim().split(/\s+/).slice(0, 2).map(w => w[0] || '').join('').toUpperCase() || '?';
function avatar(c, cls = '') {
  return c.foto
    ? `<div class="img ${cls}"><img src="${esc(c.foto)}" alt=""></div>`
    : `<div class="img ${cls}" style="background:${esc(c.color)}">${esc(iniciales(c.nombre))}</div>`;
}
function elegirImagen() {
  return new Promise(res => {
    const i = document.createElement('input');
    i.type = 'file'; i.accept = 'image/*';
    i.onchange = async () => {
      const f = i.files[0];
      if (!f) return res(null);
      try {
        const bmp = await createImageBitmap(f);
        const S = 192, cv = document.createElement('canvas');
        cv.width = cv.height = S;
        const x = cv.getContext('2d');
        x.fillStyle = '#fff'; x.fillRect(0, 0, S, S);
        const k = Math.min(S / bmp.width, S / bmp.height), w = bmp.width * k, h = bmp.height * k;
        x.drawImage(bmp, (S - w) / 2, (S - h) / 2, w, h);
        res(cv.toDataURL('image/jpeg', 0.85));
      } catch (e) { alert('No se pudo leer la imagen.'); res(null); }
    };
    i.click();
  });
}

/* ---------- Navegación ---------- */
const pila = [location.hash || '#/'];
function registrar(h) {
  if (pila.length > 1 && pila[pila.length - 2] === h) pila.pop();
  else if (pila[pila.length - 1] !== h) pila.push(h);
}
function reemplazar(h) {
  pila[pila.length - 1] = h;
  if (location.hash === h) route(); else location.replace(h);
}
function atras(f = '#/') { if (pila.length > 1) history.back(); else reemplazar(f); }
function toast(t) {
  const d = document.createElement('div');
  d.className = 'toast'; d.textContent = t;
  document.body.append(d);
  setTimeout(() => d.remove(), 2200);
}

function route() {
  const h = location.hash.slice(1) || '/';
  const [path, qs = ''] = h.split('?');
  const q = new URLSearchParams(qs);
  const p = path.split('/').filter(Boolean);
  window.scrollTo(0, 0);
  if (p[0] === 'cuenta' && p[1] && p[2] === 'editar') vistaFormCuenta(p[1]);
  else if (p[0] === 'cuenta' && p[1]) vistaCuenta(p[1], q);
  else if (p[0] === 'cuenta-nueva') vistaFormCuenta(null);
  else if (p[0] === 'gasto') vistaGasto(p[1], q);
  else vistaInicio();
  const a = $('#atras');
  if (a) a.onclick = () => atras(a.dataset.f || '#/');
}
window.addEventListener('hashchange', () => { registrar(location.hash || '#/'); route(); });
// Al volver a la app otro día, refresca los "vence en X días" (salvo en formularios).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !/gasto|editar|nueva/.test(location.hash)) route();
});

/* ---------- Vistas ---------- */
function vistaInicio() {
  const items = db.cuentas.map(c => { const P = periodoActual(c); return { c, P, t: total(c, P), v: vencDe(c, P) }; })
    .sort((a, b) => a.v - b.v);
  const suma = items.reduce((s, i) => s + i.t, 0);
  app.innerHTML = `
  <header class="top">
    <div class="row"><small>Total a pagar</small><button class="icon" id="menu" aria-label="Menú">⋮</button></div>
    <h1>${plata(suma)}</h1>
    <div class="sub">En tus próximos vencimientos</div>
  </header>
  <main class="list">
    ${items.map(({ c, P, t }) => { const e = estado(c, P); return `
      <a class="acc" href="#/cuenta/${c.id}">${avatar(c)}
        <div class="info"><div class="n">${esc(c.nombre)}</div><div class="d ${e.k}">${e.t}</div></div>
        <div class="amt">${plata(t)}</div></a>`; }).join('')}
    ${db.cuentas.length ? '' : '<div class="empty">Todavía no agregaste ninguna tarjeta ni servicio.</div>'}
    <a class="add" href="#/cuenta-nueva">+ Agregar tarjeta o servicio</a>
  </main>
  ${db.cuentas.length ? '<a class="fab" href="#/gasto" aria-label="Cargar gasto">+</a>' : ''}`;
  $('#menu').onclick = menu;
}

function vistaCuenta(id, q) {
  const c = cuenta(id);
  if (!c) return reemplazar('#/');
  const P = q.get('p') || periodoActual(c);
  const ms = movsDe(c, P).sort((a, b) => b.fecha.localeCompare(a.fecha) || (b.cuota || 0) - (a.cuota || 0));
  const pg = pagado(c, P), e = estado(c, P);
  const tipoP = esTarjeta(c) ? 'Resumen' : 'Factura';
  const linea = esTarjeta(c) ? `Cierra ${dm(cierreDe(c, P))} · Vence ${dm(vencDe(c, P))}` : `Vence ${dm(vencDe(c, P))}`;
  const izq = pg || e.k ? `<span class="${e.k}">${e.t}</span>` : `<span>${ms.length} ${ms.length === 1 ? 'gasto' : 'gastos'}</span>`;
  app.innerHTML = `
  <header class="hdr">
    <button class="icon" id="atras" aria-label="Volver">←</button>${avatar(c, 'big')}
    <div class="info"><div class="title">${esc(c.nombre)}</div><div class="d">${esTarjeta(c) ? 'Tarjeta' : 'Servicio'}</div></div>
    <a class="icon" href="#/cuenta/${c.id}/editar" aria-label="Editar">✎</a>
  </header>
  <section class="sum">
    <div class="per">
      <button class="icon" data-p="${sumarMes(P, -1)}" aria-label="Anterior">‹</button>
      <div><div class="l">${tipoP} ${nombrePeriodo(P)}</div><div class="l2">${linea}</div></div>
      <button class="icon" data-p="${sumarMes(P, 1)}" aria-label="Siguiente">›</button>
    </div>
    <div class="v">${plata(total(c, P))}</div>
    <div class="r">${izq}<button class="pay ${pg ? 'on' : ''}" id="pagar">${pg ? 'Desmarcar' : 'Marcar como pagada'}</button></div>
  </section>
  <main>
    ${ms.map(m => `<a class="mov" href="#/gasto/${m.id}">
      <div><b>${esc(m.detalle || 'Gasto')}${m.cuotas > 1 ? ` (${m.cuota}/${m.cuotas})` : ''}</b><div class="dt">${dm(aFecha(m.fecha))}</div></div>
      <b>${plata(m.monto)}</b></a>`).join('') || `<div class="empty">Sin gastos en este ${tipoP.toLowerCase()}.</div>`}
  </main>
  <a class="fab" href="#/gasto?cuenta=${c.id}" aria-label="Cargar gasto">+</a>`;
  $('#pagar').onclick = () => {
    const k = c.id + '|' + P;
    if (pg) delete db.pagos[k]; else db.pagos[k] = ymd(hoy());
    guardar();
    reemplazar(`#/cuenta/${c.id}?p=${P}`);
    if (!pg) toast(`${tipoP} marcado como pagado`);
  };
  $$('[data-p]').forEach(b => b.onclick = () => reemplazar(`#/cuenta/${c.id}?p=${b.dataset.p}`));
}

function vistaGasto(movId, q) {
  if (!db.cuentas.length) return reemplazar('#/cuenta-nueva');
  const m = movId ? db.movs.find(x => x.id === movId) : null;
  if (movId && !m) return reemplazar('#/');
  const enCuotas = m && m.cuotas > 1;
  let sel = m ? m.cuentaId : (q.get('cuenta') || db.ultima);
  if (!cuenta(sel)) sel = db.cuentas[0].id;

  app.innerHTML = `
  <header class="bar"><button class="icon" id="atras" aria-label="Volver">←</button><div class="title">${m ? 'Editar gasto' : 'Nuevo gasto'}</div></header>
  <div class="sec">¿Con qué cuenta?</div>
  <div class="grid" ${enCuotas ? 'data-lock' : ''}>
    ${db.cuentas.map(c => `<button type="button" class="gi ${c.id === sel ? 'sel' : ''}" data-id="${c.id}">${avatar(c)}<span>${esc(c.nombre)}</span></button>`).join('')}
  </div>
  <input class="amount" id="monto" inputmode="decimal" enterkeyhint="done" placeholder="$ 0" autocomplete="off" value="${m ? montoATexto(m.monto) : ''}">
  <label class="field">Detalle<input id="detalle" placeholder="Opcional" maxlength="60" enterkeyhint="done" value="${esc(m?.detalle || '')}"></label>
  <label class="field">Fecha<input id="fecha" type="date" value="${m ? m.fecha : ymd(hoy())}" ${enCuotas ? 'disabled' : ''}></label>
  <label class="field" id="fcuotas">Cuotas<select id="cuotas">${Array.from({ length: 24 }, (_, i) => `<option>${i + 1}</option>`).join('')}</select></label>
  <div class="hint" id="hint"></div>
  <button class="btn" id="ok">Guardar</button>
  ${m ? '<button class="btn danger" id="borrar">Eliminar</button>' : ''}`;

  const monto = $('#monto'), cuotas = $('#cuotas'), hint = $('#hint');
  const refrescar = () => {
    $('#fcuotas').hidden = !!m || !esTarjeta(cuenta(sel));
    const n = +cuotas.value, v = leerMonto(monto.value);
    if (enCuotas) hint.textContent = `Cuota ${m.cuota} de ${m.cuotas}. Solo se modifica esta cuota.`;
    else hint.textContent = !$('#fcuotas').hidden && n > 1 && v ? `${n} cuotas de ${plata(v / n)}` : '';
  };
  monto.addEventListener('input', e => {
    let v = monto.value;
    if (e.data === '.') v = v.slice(0, monto.selectionStart - 1) + ',' + v.slice(monto.selectionStart);
    monto.value = formatearMonto(v);
    refrescar();
  });
  cuotas.onchange = refrescar;
  $$('.gi').forEach(b => b.onclick = () => {
    if (enCuotas) return;
    sel = b.dataset.id;
    $$('.gi').forEach(x => x.classList.toggle('sel', x === b));
    refrescar();
    if (!m) monto.focus();
  });
  refrescar();
  if (!m && q.get('cuenta')) monto.focus();

  const guardarGasto = () => {
    const v = leerMonto(monto.value);
    if (!v) { monto.focus(); return toast('Ingresá un monto'); }
    const c = cuenta(sel), detalle = $('#detalle').value.trim(), fecha = $('#fecha').value || ymd(hoy());
    let destino;
    if (m) {
      m.monto = v; m.detalle = detalle;
      if (!enCuotas) { m.cuentaId = sel; m.fecha = fecha; m.periodo = periodoDe(c, fecha); }
      destino = m.periodo;
    } else {
      const n = esTarjeta(c) ? +cuotas.value : 1;
      const base = periodoDe(c, fecha), grupo = n > 1 ? uid() : undefined;
      let resto = v;
      for (let i = 1; i <= n; i++) {
        const parte = i < n ? Math.round(v / n * 100) / 100 : Math.round(resto * 100) / 100;
        resto -= parte;
        db.movs.push({ id: uid(), cuentaId: sel, monto: parte, detalle, fecha, periodo: sumarMes(base, i - 1), ...(n > 1 ? { grupo, cuota: i, cuotas: n } : {}) });
      }
      db.ultima = sel;
      destino = base;
    }
    guardar();
    // Vuelve a donde estaba (inicio o detalle); el aviso dice en qué resumen quedó.
    atras(`#/cuenta/${m ? m.cuentaId : sel}?p=${destino}`);
    toast(`Guardado en ${esTarjeta(c) ? 'el resumen' : 'la factura'} de ${nombrePeriodo(destino).toLowerCase()}`);
  };
  $('#ok').onclick = guardarGasto;
  [monto, $('#detalle')].forEach(i => i.addEventListener('keydown', e => { if (e.key === 'Enter') guardarGasto(); }));

  if (m) $('#borrar').onclick = () => {
    if (enCuotas) {
      if (!confirm(`Es una compra en ${m.cuotas} cuotas. ¿Eliminar todas las cuotas?`)) return;
      db.movs = db.movs.filter(x => x.grupo !== m.grupo);
    } else {
      if (!confirm('¿Eliminar este gasto?')) return;
      db.movs = db.movs.filter(x => x.id !== m.id);
    }
    guardar();
    atras(`#/cuenta/${m.cuentaId}`);
  };
}

function vistaFormCuenta(id) {
  const orig = id ? cuenta(id) : null;
  if (id && !orig) return reemplazar('#/');
  const c = orig ? { ...orig } : { id: uid(), nombre: '', tipo: 'tarjeta', color: COLORES[db.cuentas.length % COLORES.length], foto: null, cierre: '', venc: '' };

  app.innerHTML = `
  <header class="bar"><button class="icon" id="atras" aria-label="Volver">←</button><div class="title">${orig ? 'Editar' : 'Nueva tarjeta o servicio'}</div></header>
  <div class="pick"><div id="prev"></div>
    <div class="pick-actions"><button type="button" class="chip" id="foto">Elegir imagen</button><button type="button" class="chip" id="quitar">Quitar imagen</button></div>
  </div>
  <div class="colors" id="colores">${COLORES.map(col => `<button type="button" class="sw" data-col="${col}" style="background:${col}" aria-label="Color"></button>`).join('')}</div>
  <label class="field">Nombre<input id="nombre" placeholder="Ej: Visa Galicia" maxlength="30" value="${esc(c.nombre)}"></label>
  <div class="seg"><button type="button" data-t="tarjeta">Tarjeta</button><button type="button" data-t="servicio">Servicio</button></div>
  <label class="field" id="fcierre">Día de cierre<input id="cierre" type="number" inputmode="numeric" min="1" max="31" placeholder="1 a 31" value="${c.cierre || ''}"></label>
  <label class="field">Día de vencimiento<input id="venc" type="number" inputmode="numeric" min="1" max="31" placeholder="1 a 31" value="${c.venc || ''}"></label>
  <button class="btn" id="ok">Guardar</button>
  ${orig ? `<a class="btn ghost" target="_blank" rel="noopener" href="${esc(linkCalendario(orig))}">📅 Recordatorio en Google Calendar</a>
            <button class="btn danger" id="borrar">Eliminar</button>` : ''}`;

  const pintar = () => {
    c.nombre = $('#nombre').value;
    $('#prev').innerHTML = avatar(c, 'xl');
    $('#quitar').hidden = !c.foto;
    $('#colores').hidden = !!c.foto;
    $$('.sw').forEach(b => b.classList.toggle('sel', b.dataset.col === c.color));
    $$('.seg button').forEach(b => b.classList.toggle('on', b.dataset.t === c.tipo));
    $('#fcierre').hidden = c.tipo !== 'tarjeta';
  };
  $('#nombre').oninput = pintar;
  $('#foto').onclick = async () => { const f = await elegirImagen(); if (f) { c.foto = f; pintar(); } };
  $('#quitar').onclick = () => { c.foto = null; pintar(); };
  $$('.sw').forEach(b => b.onclick = () => { c.color = b.dataset.col; pintar(); });
  $$('.seg button').forEach(b => b.onclick = () => { c.tipo = b.dataset.t; pintar(); });
  pintar();
  if (!orig) $('#nombre').focus();

  $('#ok').onclick = () => {
    const dia = s => { const n = parseInt(s, 10); return n >= 1 && n <= 31 ? n : null; };
    c.nombre = $('#nombre').value.trim();
    c.venc = dia($('#venc').value);
    c.cierre = c.tipo === 'tarjeta' ? dia($('#cierre').value) : null;
    if (!c.nombre) return toast('Poné un nombre');
    if (c.tipo === 'tarjeta' && !c.cierre) return toast('Poné el día de cierre (1 a 31)');
    if (!c.venc) return toast('Poné el día de vencimiento (1 a 31)');
    if (orig) Object.assign(orig, c); else db.cuentas.push(c);
    guardar();
    if (orig) atras(`#/cuenta/${c.id}`); else reemplazar(`#/cuenta/${c.id}`);
  };
  if (orig) $('#borrar').onclick = () => {
    if (!confirm(`¿Eliminar "${orig.nombre}" y todos sus gastos?`)) return;
    db.cuentas = db.cuentas.filter(x => x.id !== orig.id);
    db.movs = db.movs.filter(x => x.cuentaId !== orig.id);
    Object.keys(db.pagos).forEach(k => { if (k.startsWith(orig.id + '|')) delete db.pagos[k]; });
    if (db.ultima === orig.id) db.ultima = null;
    guardar();
    reemplazar('#/');
  };
}

// Evento mensual en Google Calendar el día del vencimiento.
function linkCalendario(c) {
  const P = periodoActual(c);
  let v = vencDe(c, P);
  if (v < hoy()) v = vencDe(c, sumarMes(P, 1));
  const sig = new Date(v); sig.setDate(sig.getDate() + 1);
  const f = d => `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({
    action: 'TEMPLATE', text: `Vence ${c.nombre}`, dates: `${f(v)}/${f(sig)}`, recur: 'RRULE:FREQ=MONTHLY', details: 'Recordatorio de Mis Finanzas',
  });
}

/* ---------- Copia de seguridad ---------- */
function menu() {
  const d = document.createElement('div');
  d.className = 'sheet-bg';
  d.innerHTML = `<div class="sheet">
    <button data-a="exp">Guardar copia de seguridad</button>
    <button data-a="imp">Restaurar una copia</button>
    <button data-a="x" class="cancel">Cancelar</button></div>`;
  d.onclick = e => {
    const a = e.target.dataset.a;
    if (e.target === d || a) d.remove();
    if (a === 'exp') exportar();
    if (a === 'imp') importar();
  };
  document.body.append(d);
}
function exportar() {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([JSON.stringify(db)], { type: 'application/json' }));
  a.download = `mis-finanzas-${ymd(hoy())}.json`;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}
function importar() {
  const i = document.createElement('input');
  i.type = 'file'; i.accept = 'application/json,.json';
  i.onchange = async () => {
    try {
      const d = JSON.parse(await i.files[0].text());
      if (!Array.isArray(d.cuentas) || !Array.isArray(d.movs)) throw new Error();
      if (!confirm('Esto reemplaza todos los datos actuales por los de la copia. ¿Continuar?')) return;
      db = Object.assign({ pagos: {}, ultima: null }, d);
      guardar();
      reemplazar('#/');
      toast('Copia restaurada');
    } catch (e) { alert('El archivo no es una copia válida.'); }
  };
  i.click();
}

/* ---------- Inicio ---------- */
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js');
if (navigator.storage && navigator.storage.persist) navigator.storage.persist();
route();
