'use strict';

/* ---------- Datos ---------- */
const KEY = 'mis-finanzas';
const COLORES = ['#1a4fd8', '#eb001b', '#00b1ea', '#f5a524', '#2fb36b', '#7c3aed', '#e8590c', '#0f766e', '#db2777', '#475569'];

let db = cargar();
function cargar() {
  try {
    const d = JSON.parse(localStorage.getItem(KEY));
    if (d && Array.isArray(d.cuentas)) return Object.assign({ movs: [], pagos: [], ultima: null }, d);
  } catch (e) { /* datos dañados: se empieza de cero */ }
  return { cuentas: [], movs: [], pagos: [], ultima: null };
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
// Cada cuenta guarda los días habituales (c.cierre, c.venc) y, por período, las fechas exactas
// si se cargaron (c.fechas['AAAA-MM'] = { cierre, venc }), porque el banco las cambia cada mes.
function vencDe(c, P) {
  const f = c.fechas && c.fechas[P];
  if (f && f.venc) return aFecha(f.venc);
  return esTarjeta(c) && c.venc <= c.cierre ? diaDe(sumarMes(P, 1), c.venc) : diaDe(P, c.venc);
}
function cierreDe(c, P) {
  if (!esTarjeta(c)) return vencDe(c, P);
  const f = c.fechas && c.fechas[P];
  return f && f.cierre ? aFecha(f.cierre) : diaDe(P, c.cierre);
}
function periodoDe(c, fecha) {
  const d = aFecha(fecha);
  let P = sumarMes(fecha.slice(0, 7), -1);
  for (let i = 0; i < 3 && d > cierreDe(c, P); i++) P = sumarMes(P, 1);
  return P;
}
const r2 = n => Math.round(n * 100) / 100;
const movsDe = (c, P) => db.movs.filter(m => m.cuentaId === c.id && (!P || m.periodo === P));
const pagosDe = (c, P) => db.pagos.filter(p => p.cuentaId === c.id && (!P || p.periodo === P));
const gastos = (c, P) => movsDe(c, P).reduce((s, m) => s + m.monto, 0);
const pagadoEn = (c, P) => pagosDe(c, P).reduce((s, p) => s + p.monto, 0);

// Lo que queda sin pagar de un período ya vencido pasa al siguiente como "saldo anterior".
function arrastre(c, P) {
  const desde = [...movsDe(c), ...pagosDe(c)].reduce((min, x) => x.periodo < min ? x.periodo : min, P);
  const h = hoy();
  let arr = 0;
  for (let Q = desde; Q < P; Q = sumarMes(Q, 1)) {
    const saldoQ = arr + gastos(c, Q) - pagadoEn(c, Q);
    arr = vencDe(c, Q) < h ? saldoQ : 0;
  }
  return r2(arr);
}
const saldo = (c, P) => r2(arrastre(c, P) + gastos(c, P) - pagadoEn(c, P));

// El período a mostrar: el resumen cerrado que todavía no venció (si queda algo por pagar) o el que está en curso.
function periodoActual(c) {
  const enCurso = periodoDe(c, ymd(hoy())), ant = sumarMes(enCurso, -1);
  const antPagado = saldo(c, ant) <= 0 && pagadoEn(c, ant) > 0;
  return vencDe(c, ant) >= hoy() && !antPagado ? ant : enCurso;
}
function estado(c, P) {
  const s = saldo(c, P), pg = pagadoEn(c, P), h = hoy(), v = vencDe(c, P), dias = Math.round((v - h) / 864e5);
  if (s < 0) return { t: `Saldo a favor ${plata(-s)}`, k: 'ok' };
  if (s === 0 && (pg > 0 || gastos(c, P) > 0)) return { t: 'Pagado ✓', k: 'ok' };
  if (dias < 0) return s > 0 ? { t: `Vencido · ${plata(s)} pasó al siguiente`, k: 'bad' } : { t: `Venció ${dm(v)}`, k: '' };
  const parcial = pg > 0 && s > 0 ? 'Pago parcial · ' : '';
  if (dias === 0) return { t: parcial + 'Vence hoy', k: 'bad' };
  if (dias <= 5) return { t: parcial + (dias === 1 ? 'Vence mañana' : `Vence en ${dias} días`), k: 'warn' };
  if (!parcial && esTarjeta(c) && h <= cierreDe(c, P)) return { t: `Cierra ${dm(cierreDe(c, P))} · Vence ${dm(v)}`, k: '' };
  return { t: parcial + `Vence ${dm(v)}`, k: '' };
}

// Pasa los datos de la versión con "marcar como pagada" a pagos con monto.
function migrar() {
  if (Array.isArray(db.pagos)) return;
  const viejos = db.pagos || {};
  db.pagos = [];
  Object.keys(viejos).sort((a, b) => a.split('|')[1].localeCompare(b.split('|')[1])).forEach(k => {
    const [id, P] = k.split('|'), c = cuenta(id);
    if (!c) return;
    const s = saldo(c, P);
    if (s > 0) db.pagos.push({ id: uid(), cuentaId: id, periodo: P, monto: s, fecha: typeof viejos[k] === 'string' ? viejos[k] : ymd(hoy()) });
  });
  guardar();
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
function campoMonto(input, alCambiar) {
  input.addEventListener('input', e => {
    let v = input.value;
    if (e.data === '.') v = v.slice(0, input.selectionStart - 1) + ',' + v.slice(input.selectionStart);
    input.value = formatearMonto(v);
    if (alCambiar) alCambiar();
  });
}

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
  else if (p[0] === 'pago') vistaPago(p[1], q);
  else vistaInicio();
  const a = $('#atras');
  if (a) a.onclick = () => atras(a.dataset.f || '#/');
}
window.addEventListener('hashchange', () => { registrar(location.hash || '#/'); route(); });
// Al volver a la app otro día, refresca los "vence en X días" (salvo en formularios).
document.addEventListener('visibilitychange', () => {
  if (document.visibilityState === 'visible' && !/gasto|pago|editar|nueva/.test(location.hash)) route();
});

/* ---------- Vistas ---------- */
function vistaInicio() {
  const items = db.cuentas.map(c => { const P = periodoActual(c); return { c, P, t: Math.max(0, saldo(c, P)), v: vencDe(c, P) }; })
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
  const ms = movsDe(c, P), ps = pagosDe(c, P), arr = arrastre(c, P), tg = gastos(c, P), tp = pagadoEn(c, P), e = estado(c, P);
  const filas = [...ms.map(m => ({ ...m, esPago: false })), ...ps.map(p => ({ ...p, esPago: true }))]
    .sort((a, b) => b.fecha.localeCompare(a.fecha) || b.esPago - a.esPago || (b.cuota || 0) - (a.cuota || 0));
  const tipoP = esTarjeta(c) ? 'Resumen' : 'Factura';
  const linea = esTarjeta(c) ? `Cierra ${dm(cierreDe(c, P))} · Vence ${dm(vencDe(c, P))}` : `Vence ${dm(vencDe(c, P))}`;
  const izq = e.k ? `<span class="${e.k}">${e.t}</span>` : `<span>${ms.length} ${ms.length === 1 ? 'gasto' : 'gastos'}</span>`;
  const desglose = arr || tp ? [`Gastos ${plata(tg)}`, arr ? `Saldo anterior ${plata(arr)}` : '', tp ? `Pagado ${plata(tp)}` : ''].filter(Boolean).join(' · ') : '';
  app.innerHTML = `
  <header class="hdr">
    <button class="icon" id="atras" aria-label="Volver">←</button>${avatar(c, 'big')}
    <div class="info"><div class="title">${esc(c.nombre)}</div><div class="d">${esTarjeta(c) ? 'Tarjeta' : 'Servicio'}</div></div>
    <a class="icon" href="#/cuenta/${c.id}/editar" aria-label="Editar">✎</a>
  </header>
  <section class="sum">
    <div class="per">
      <button class="icon" data-p="${sumarMes(P, -1)}" aria-label="Anterior">‹</button>
      <div><div class="l">${tipoP} ${nombrePeriodo(P)}</div><button class="l2 fechas" id="fechas">${linea} ✎</button></div>
      <button class="icon" data-p="${sumarMes(P, 1)}" aria-label="Siguiente">›</button>
    </div>
    ${desglose ? `<div class="falta">Falta pagar</div>` : ''}
    <div class="v">${plata(desglose ? saldo(c, P) : tg)}</div>
    ${desglose ? `<div class="desglose">${desglose}</div>` : ''}
    <div class="r">${izq}<a class="pay" href="#/pago?cuenta=${c.id}&p=${P}">Registrar pago</a></div>
  </section>
  <main>
    ${filas.map(f => f.esPago
      ? `<a class="mov pago" href="#/pago/${f.id}"><div><b>Pago</b><div class="dt">${dm(aFecha(f.fecha))}</div></div><b>− ${plata(f.monto)}</b></a>`
      : `<a class="mov" href="#/gasto/${f.id}">
      <div><b>${esc(f.detalle || 'Gasto')}${f.cuotas > 1 ? ` (${f.cuota}/${f.cuotas})` : ''}</b><div class="dt">${dm(aFecha(f.fecha))}</div></div>
      <b>${plata(f.monto)}</b></a>`).join('')}
    ${arr ? `<div class="mov"><div><b>Saldo anterior</b><div class="dt">De ${nombrePeriodo(sumarMes(P, -1)).toLowerCase()}</div></div><b>${plata(arr)}</b></div>` : ''}
    ${filas.length || arr ? '' : `<div class="empty">Sin gastos en ${esTarjeta(c) ? "este resumen" : "esta factura"}.</div>`}
  </main>
  <a class="fab" href="#/gasto?cuenta=${c.id}&p=${P}" aria-label="Cargar gasto">+</a>`;
  $('#fechas').onclick = () => editarFechas(c, P);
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
  <label class="field" id="lper">Resumen<select id="periodo" ${enCuotas ? 'disabled' : ''}></select></label>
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
  campoMonto(monto, refrescar);
  cuotas.onchange = refrescar;
  // Resumen al que va el gasto: el que se estaba mirando, o el que corresponde por la fecha.
  let perSel = m ? m.periodo : q.get('p'), elegido = !!perSel;
  const opcionesPer = () => {
    const c = cuenta(sel), base = periodoActual(c), f = $('#fecha').value || ymd(hoy());
    if (!elegido) perSel = periodoDe(c, f);
    const ps = [...new Set([sumarMes(base, -1), base, sumarMes(base, 1), periodoDe(c, f), perSel])].sort();
    $('#periodo').innerHTML = ps.map(P => `<option value="${P}" ${P === perSel ? 'selected' : ''}>Vence ${dm(vencDe(c, P))}</option>`).join('');
    $('#lper').firstChild.textContent = esTarjeta(c) ? 'Resumen' : 'Factura';
  };
  $('#periodo').onchange = () => { perSel = $('#periodo').value; elegido = true; };
  $('#fecha').addEventListener('change', opcionesPer);
  opcionesPer();
  $$('.gi').forEach(b => b.onclick = () => {
    if (enCuotas) return;
    sel = b.dataset.id;
    $$('.gi').forEach(x => x.classList.toggle('sel', x === b));
    elegido = false;
    opcionesPer();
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
      if (!enCuotas) { m.cuentaId = sel; m.fecha = fecha; m.periodo = perSel; }
      destino = m.periodo;
    } else {
      const n = esTarjeta(c) ? +cuotas.value : 1;
      const base = perSel, grupo = n > 1 ? uid() : undefined;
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

function vistaPago(pagoId, q) {
  const pg = pagoId ? db.pagos.find(x => x.id === pagoId) : null;
  if (pagoId && !pg) return reemplazar('#/');
  const c = cuenta(pg ? pg.cuentaId : q.get('cuenta'));
  if (!c) return reemplazar('#/');
  const P = pg ? pg.periodo : (q.get('p') || periodoActual(c));
  const falta = saldo(c, P);
  app.innerHTML = `
  <header class="bar"><button class="icon" id="atras" data-f="#/cuenta/${c.id}?p=${P}" aria-label="Volver">←</button><div class="title">${pg ? 'Editar pago' : 'Registrar pago'}</div></header>
  <div class="pick">${avatar(c, 'big')}<div><div class="n">${esc(c.nombre)}</div><div class="d">${esTarjeta(c) ? 'Resumen' : 'Factura'} ${nombrePeriodo(P).toLowerCase()}</div></div></div>
  <input class="amount" id="monto" inputmode="decimal" enterkeyhint="done" placeholder="$ 0" autocomplete="off" value="${pg ? montoATexto(pg.monto) : falta > 0 ? montoATexto(falta) : ''}">
  <div class="hint">${falta > 0 ? `Falta pagar ${plata(falta)}` : 'No queda nada por pagar'}${pg ? '' : ' · Cambiá el monto si es un pago parcial'}</div>
  <label class="field">Fecha<input id="fecha" type="date" value="${pg ? pg.fecha : ymd(hoy())}"></label>
  <button class="btn" id="ok">Guardar pago</button>
  ${pg ? '<button class="btn danger" id="borrar">Eliminar</button>' : ''}`;

  const monto = $('#monto');
  campoMonto(monto);
  monto.addEventListener('focus', () => monto.select());
  const guardarPago = () => {
    const v = leerMonto(monto.value);
    if (!v) { monto.focus(); return toast('Ingresá un monto'); }
    const fecha = $('#fecha').value || ymd(hoy());
    if (pg) Object.assign(pg, { monto: v, fecha });
    else db.pagos.push({ id: uid(), cuentaId: c.id, periodo: P, monto: v, fecha });
    guardar();
    atras(`#/cuenta/${c.id}?p=${P}`);
    toast('Pago guardado');
  };
  $('#ok').onclick = guardarPago;
  monto.addEventListener('keydown', e => { if (e.key === 'Enter') guardarPago(); });
  if (pg) $('#borrar').onclick = () => {
    if (!confirm('¿Eliminar este pago?')) return;
    db.pagos = db.pagos.filter(x => x.id !== pg.id);
    guardar();
    atras(`#/cuenta/${c.id}?p=${P}`);
  };
}

function editarFechas(c, P) {
  const tarjeta = esTarjeta(c), hoja = document.createElement('div');
  hoja.className = 'sheet-bg';
  hoja.innerHTML = `<div class="sheet">
    <div class="sheet-t">Fechas ${tarjeta ? 'del resumen' : 'de la factura'} de ${nombrePeriodo(P).toLowerCase()}</div>
    ${tarjeta ? `<label class="field">Cierre<input id="fc" type="date" value="${ymd(cierreDe(c, P))}"></label>` : ''}
    <label class="field">Vencimiento<input id="fv" type="date" value="${ymd(vencDe(c, P))}"></label>
    <button class="btn" id="fok">Guardar</button>
    <button class="cancel" data-x>Cancelar</button></div>`;
  const cerrar = () => hoja.remove();
  hoja.onclick = e => { if (e.target === hoja || 'x' in e.target.dataset) cerrar(); };
  document.body.append(hoja);
  $('#fok', hoja).onclick = () => {
    const fc = tarjeta ? $('#fc', hoja).value : null, fv = $('#fv', hoja).value;
    if (!fv || (tarjeta && !fc)) return toast('Completá las fechas');
    if (tarjeta && fv <= fc) return toast('El vencimiento tiene que ser después del cierre');
    c.fechas = { ...(c.fechas || {}), [P]: tarjeta ? { cierre: fc, venc: fv } : { venc: fv } };
    guardar();
    cerrar();
    route();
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
  <label class="field" id="fcierre">Cierre<input id="cierre" type="date" value="${orig && esTarjeta(orig) ? ymd(cierreDe(orig, periodoActual(orig))) : ''}"></label>
  <label class="field">Vencimiento<input id="venc" type="date" value="${orig ? ymd(vencDe(orig, periodoActual(orig))) : ''}"></label>
  <div class="hint" id="hfechas"></div>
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
    $('#hfechas').textContent = c.tipo === 'tarjeta'
      ? 'Las del resumen que tenés que pagar ahora. Los meses siguientes usan los mismos días; si el banco las cambia, tocá las fechas en el resumen.'
      : 'La de la factura que tenés que pagar ahora. Los meses siguientes usan el mismo día.';
  };
  $('#nombre').oninput = pintar;
  $('#foto').onclick = async () => { const f = await elegirImagen(); if (f) { c.foto = f; pintar(); } };
  $('#quitar').onclick = () => { c.foto = null; pintar(); };
  $$('.sw').forEach(b => b.onclick = () => { c.color = b.dataset.col; pintar(); });
  $$('.seg button').forEach(b => b.onclick = () => { c.tipo = b.dataset.t; pintar(); });
  pintar();
  if (!orig) $('#nombre').focus();

  $('#ok').onclick = () => {
    const tarjeta = c.tipo === 'tarjeta', fc = $('#cierre').value, fv = $('#venc').value;
    c.nombre = $('#nombre').value.trim();
    if (!c.nombre) return toast('Poné un nombre');
    if (tarjeta && !fc) return toast('Elegí la fecha de cierre');
    if (!fv) return toast('Elegí la fecha de vencimiento');
    if (tarjeta && fv <= fc) return toast('El vencimiento tiene que ser después del cierre');
    c.venc = aFecha(fv).getDate();
    c.cierre = tarjeta ? aFecha(fc).getDate() : null;
    c.fechas = { ...(c.fechas || {}), [(tarjeta ? fc : fv).slice(0, 7)]: tarjeta ? { cierre: fc, venc: fv } : { venc: fv } };
    if (orig) Object.assign(orig, c); else db.cuentas.push(c);
    guardar();
    if (orig) atras(`#/cuenta/${c.id}`); else reemplazar(`#/cuenta/${c.id}`);
  };
  if (orig) $('#borrar').onclick = () => {
    if (!confirm(`¿Eliminar "${orig.nombre}" y todos sus gastos?`)) return;
    db.cuentas = db.cuentas.filter(x => x.id !== orig.id);
    db.movs = db.movs.filter(x => x.cuentaId !== orig.id);
    db.pagos = db.pagos.filter(x => x.cuentaId !== orig.id);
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
      db = Object.assign({ pagos: [], ultima: null }, d);
      migrar();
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
migrar();
route();
