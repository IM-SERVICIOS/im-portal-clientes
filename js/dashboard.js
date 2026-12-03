// =====================================================
// Dashboard - Portal de Clientes IM Servicios Contables
// =====================================================

const nombreUsuarioEl = document.getElementById('nombreUsuario');
const rolUsuarioEl = document.getElementById('rolUsuario');
const estadoCargaEl = document.getElementById('estadoCarga');
const clientesGridEl = document.getElementById('clientesGrid');
const kpiClientesActivosEl = document.getElementById('kpiClientesActivos');
const kpiDeclaracionesEl = document.getElementById('kpiDeclaraciones');
const kpiHonorariosEl = document.getElementById('kpiHonorarios');
const kpiPendientesEl = document.getElementById('kpiPendientes');
const pendienteDeclaracionesEl = document.getElementById('pendienteDeclaraciones');
const pendienteDocumentosEl = document.getElementById('pendienteDocumentos');
const avatarUsuarioEl = document.getElementById('avatarUsuario');
const kpiTotalCobradoEl = document.getElementById('kpiTotalCobrado');
const proximoVencimientoEl = document.getElementById('proximoVencimiento');
const ultimaActualizacionEl = document.getElementById('ultimaActualizacion');
const dashboardShellEl = document.getElementById('dashboardShell');
const sidebarOverlayEl = document.getElementById('sidebarOverlay');
const btnMenuMovilEl = document.getElementById('btnMenuMovil');

function formatearMoneda(valor) {
  return new Intl.NumberFormat('es-MX', {
    style: 'currency',
    currency: 'MXN'
  }).format(Number(valor) || 0);
}

function esAdmin(rol) {
  return typeof rol === 'string' && rol.trim().toLowerCase().startsWith('admin');
}

function esPagado(estatus) {
  return typeof estatus === 'string' && estatus.trim().toLowerCase() === 'pagado';
}

function esPendiente(estatus) {
  return typeof estatus === 'string' && estatus.trim().toLowerCase().includes('pend');
}

function generarIniciales(correo) {
  if (typeof correo !== 'string' || !correo.includes('@')) return '··';
  const usuario = correo.split('@')[0];
  const partes = usuario.split(/[.\\-_]+/).filter(Boolean);
  return partes.length >= 2
    ? (partes[0][0] + partes[1][0]).toUpperCase()
    : usuario.slice(0, 2).toUpperCase();
}

function crearTarjetaCliente(cliente) {
  const tarjeta = document.createElement('article');
  tarjeta.className = 'cliente-card';

  const titulo = document.createElement('h3');
  titulo.textContent = cliente.nombre || `Cliente ${cliente.id}`;
  tarjeta.appendChild(titulo);

  if (cliente.rfc) {
    const rfc = document.createElement('p');
    rfc.className = 'cliente-rfc';
    rfc.textContent = `RFC: ${cliente.rfc}`;
    tarjeta.appendChild(rfc);
  }

  const boton = document.createElement('button');
  boton.type = 'button';
  boton.textContent = 'Ver detalle';
  boton.addEventListener('click', () => {
    window.location.href = `declaraciones.html?cliente_id=${encodeURIComponent(cliente.id)}`;
  });
  tarjeta.appendChild(boton);
  return tarjeta;
}

function mostrarError(mensaje) {
  if (!estadoCargaEl) return;
  estadoCargaEl.textContent = mensaje;
  estadoCargaEl.classList.add('estado-error');
  estadoCargaEl.style.display = 'block';
}

function mostrarValor(elemento, valor) {
  if (elemento) elemento.textContent = String(valor);
}

async function cargarResumenOperativo(clientes, usuarioEsAdmin) {
  mostrarValor(kpiClientesActivosEl, clientes.length);
  if (ultimaActualizacionEl) {
    ultimaActualizacionEl.textContent = new Date().toLocaleString('es-MX', {
      day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit'
    });
  }

  if (proximoVencimientoEl) {
    const hoy = new Date();
    let mes = hoy.getMonth();
    if (hoy.getDate() > 17) mes += 1;
    if (mes > 11) mes = 0;
    const meses = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
    proximoVencimientoEl.textContent = `17 ${meses[mes]}`;
  }

  if (clientes.length === 0) {
    mostrarValor(kpiDeclaracionesEl, 0);
    if (kpiHonorariosEl) kpiHonorariosEl.textContent = formatearMoneda(0);
    mostrarValor(kpiPendientesEl, 0);
    mostrarValor(pendienteDeclaracionesEl, 0);
    mostrarValor(pendienteDocumentosEl, 0);
    if (kpiTotalCobradoEl) kpiTotalCobradoEl.textContent = formatearMoneda(0);
    return;
  }

  const idsClientes = clientes.map(cliente => cliente.id);

  const [resultadoDeclaraciones, resultadoHonorarios, resultadoDocumentos] = await Promise.all([
    supabaseClient
      .from('declaraciones')
      .select('id, estatus_sat')
      .in('cliente_id', idsClientes),
    supabaseClient
      .from('honorarios')
      .select('monto, estatus_pago')
      .in('cliente_id', idsClientes),
    supabaseClient
      .from('documentos')
      .select('id')
      .in('cliente_id', idsClientes)
  ]);

  if (resultadoDeclaraciones.error) {
    console.error('Error cargando declaraciones del resumen:', resultadoDeclaraciones.error);
    mostrarValor(kpiDeclaracionesEl, '—');
    mostrarValor(kpiPendientesEl, '—');
    mostrarValor(pendienteDeclaracionesEl, '—');
  } else {
    const declaraciones = resultadoDeclaraciones.data || [];
    const pendientes = declaraciones.filter(d => esPendiente(d.estatus_sat)).length;
    mostrarValor(kpiDeclaracionesEl, declaraciones.length);
    mostrarValor(kpiPendientesEl, pendientes);
    mostrarValor(pendienteDeclaracionesEl, pendientes);
  }

  if (resultadoHonorarios.error) {
    console.error('Error cargando honorarios del resumen:', resultadoHonorarios.error);
    if (kpiHonorariosEl) kpiHonorariosEl.textContent = '—';
    if (kpiTotalCobradoEl) kpiTotalCobradoEl.textContent = '—';
  } else {
    const honorarios = resultadoHonorarios.data || [];
    const porCobrar = honorarios
      .filter(h => !esPagado(h.estatus_pago))
      .reduce((total, h) => total + Number(h.monto || 0), 0);
    if (kpiHonorariosEl) kpiHonorariosEl.textContent = formatearMoneda(porCobrar);

    if (kpiTotalCobradoEl && usuarioEsAdmin) {
      const cobrado = honorarios
        .filter(h => esPagado(h.estatus_pago))
        .reduce((total, h) => total + Number(h.monto || 0), 0);
      kpiTotalCobradoEl.textContent = formatearMoneda(cobrado);
    }
  }

  if (resultadoDocumentos.error) {
    console.error('Error cargando documentos del resumen:', resultadoDocumentos.error);
    mostrarValor(pendienteDocumentosEl, '—');
  } else {
    mostrarValor(pendienteDocumentosEl, (resultadoDocumentos.data || []).length);
  }
}

async function obtenerClientes(usuario) {
  if (esAdmin(usuario.rol)) {
    // id, nombre y activo son las columnas confirmadas por la consulta
    // de diagnóstico. No pedir columnas opcionales que podrían no existir.
    const { data, error } = await supabaseClient
      .from('clientes')
      .select('id, nombre, activo')
      .eq('activo', true)
      .order('nombre');

    if (error) throw new Error(`No se pudieron cargar clientes: ${error.message}`);
    return data || [];
  }

  const { data, error } = await supabaseClient
    .from('vw_usuarios_clientes')
    .select('cliente_id, cliente_nombre, cliente_rfc')
    .eq('usuario_id', usuario.id);

  if (error) throw new Error(`No se pudieron cargar clientes asignados: ${error.message}`);
  return (data || [])
    .filter(cliente => cliente.cliente_id !== null)
    .map(cliente => ({
      id: cliente.cliente_id,
      nombre: cliente.cliente_nombre,
      rfc: cliente.cliente_rfc || null
    }));
}

async function cargarDashboard() {
  const { data: sesionData, error: errorSesion } = await supabaseClient.auth.getSession();
  if (errorSesion) throw errorSesion;

  const session = sesionData && sesionData.session;
  if (!session) {
    window.location.href = 'index.html';
    return;
  }

  const { data: usuario, error: errorUsuario } = await supabaseClient
    .from('usuarios')
    .select('id, email, rol')
    .eq('auth_user_id', session.user.id)
    .single();

  if (errorUsuario || !usuario) {
    throw new Error(errorUsuario ? errorUsuario.message : 'No se encontró el usuario autenticado.');
  }

  if (nombreUsuarioEl) nombreUsuarioEl.textContent = usuario.email || '';
  if (rolUsuarioEl) rolUsuarioEl.textContent = usuario.rol || '';
  if (avatarUsuarioEl) avatarUsuarioEl.textContent = generarIniciales(usuario.email);

  const usuarioEsAdmin = esAdmin(usuario.rol);
  if (dashboardShellEl) dashboardShellEl.classList.toggle('es-admin', usuarioEsAdmin);

  const clientes = await obtenerClientes(usuario);
  console.info(`Dashboard: ${clientes.length} cliente(s) cargado(s).`);

  if (clientesGridEl) {
    clientesGridEl.replaceChildren();
    if (clientes.length === 0) {
      const vacio = document.createElement('p');
      vacio.className = 'estado-vacio';
      vacio.textContent = 'No hay clientes activos disponibles para esta cuenta.';
      clientesGridEl.appendChild(vacio);
    } else {
      clientes.forEach(cliente => clientesGridEl.appendChild(crearTarjetaCliente(cliente)));
    }
  }

  if (estadoCargaEl) estadoCargaEl.style.display = 'none';
  await cargarResumenOperativo(clientes, usuarioEsAdmin);
}

const btnCerrarSesionEl = document.getElementById('btnCerrarSesion');
if (btnCerrarSesionEl) {
  btnCerrarSesionEl.addEventListener('click', async () => {
    await supabaseClient.auth.signOut();
    window.location.href = 'index.html';
  });
}

if (btnMenuMovilEl && dashboardShellEl) {
  btnMenuMovilEl.addEventListener('click', () => dashboardShellEl.classList.toggle('menu-abierto'));
}
if (sidebarOverlayEl && dashboardShellEl) {
  sidebarOverlayEl.addEventListener('click', () => dashboardShellEl.classList.remove('menu-abierto'));
}

cargarDashboard().catch(error => {
  console.error('Error al cargar dashboard:', error);
  mostrarError(`No se pudo cargar el dashboard: ${error.message || 'error desconocido'}`);
});
