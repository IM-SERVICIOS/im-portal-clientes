(() => {
  "use strict";

  const $ = id => document.getElementById(id);
  const BUCKET = "cotizaciones";
  const TERMINOS = {
    cotizacion: "Los importes se presentan conforme al tratamiento fiscal indicado en cada concepto. La aceptación de esta cotización implica conformidad con el alcance y condiciones descritos.",
    remision: "El pago de los servicios deberá realizarse conforme a las condiciones acordadas. La facturación se emitirá bajo solicitud del cliente y de acuerdo con el tratamiento fiscal aplicable."
  };
  const CATALOGO = [
    { nombre: "Actualización de actividad económica", precio: 250 },
    { nombre: "Constancia de situación fiscal", precio: 0 },
    { nombre: "CSF actualizada / asesoría de facturación", precio: 50 }
  ];
  const CFG = ["cfgBen", "cfgBanco", "cfgClabe", "cfgCorreo", "cfgTel"];
  let tipo = "cotizacion";
  let clientes = [];
  let usuarioActual = null;

  const redondear = n => Math.round((n + Number.EPSILON) * 100) / 100;
  const dinero = n => "$" + Number(n || 0).toLocaleString("es-MX", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
  const escapeHTML = value => String(value ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

  function fechaISO(date = new Date()) {
    const local = new Date(date);
    local.setMinutes(local.getMinutes() - local.getTimezoneOffset());
    return local.toISOString().slice(0, 10);
  }

  function crearFolio() {
    const prefijo = tipo === "cotizacion" ? "COT" : "REM";
    const sufijo = (crypto.randomUUID ? crypto.randomUUID().replace(/-/g, "") : Math.random().toString(36).slice(2) + Date.now().toString(36)).slice(0, 8).toUpperCase();
    return `${prefijo}-${new Date().getFullYear()}-${sufijo}`;
  }

  function mostrarResultado(html, error = false) {
    const contenedor = $("resultadoPdf");
    contenedor.hidden = false;
    contenedor.classList.toggle("notice-error", error);
    contenedor.innerHTML = html;
  }

  async function validarAcceso() {
    try {
      if (typeof supabaseClient === "undefined" || !supabaseClient) {
        throw new Error("No se encontró el cliente Supabase. Verifica que js/supabase.js cargue correctamente.");
      }
      const { data: { session }, error: errorSesion } = await supabaseClient.auth.getSession();
      if (errorSesion) throw errorSesion;
      if (!session) {
        location.href = "index.html";
        return;
      }

      const { data: usuario, error: errorUsuario } = await supabaseClient
        .from("usuarios").select("id,email,rol").eq("auth_user_id", session.user.id).single();
      if (errorUsuario || !usuario) throw new Error("No se encontró el usuario del portal. Verifica su registro y permisos.");
      if (!String(usuario.rol || "").trim().toLowerCase().startsWith("admin")) {
        $("cargando").hidden = true;
        $("sinPermiso").hidden = false;
        return;
      }
      usuarioActual = { ...usuario, authId: session.user.id };

      const { data, error } = await supabaseClient.from("clientes").select("id,nombre").eq("activo", true).order("nombre");
      if (error) throw new Error(`No se pudieron cargar los clientes: ${error.message}`);
      clientes = data || [];
      $("cliente").innerHTML = '<option value="">Selecciona un cliente…</option>' + clientes.map(c => `<option value="${escapeHTML(c.id)}">${escapeHTML(c.nombre)}</option>`).join("");

      $("fecha").value = fechaISO();
      const vigencia = new Date();
      vigencia.setDate(vigencia.getDate() + 15);
      $("vigencia").value = fechaISO(vigencia);
      $("folio").value = crearFolio();
      $("terminos").value = TERMINOS[tipo];
      agregarConcepto();
      $("cargando").hidden = true;
      $("modulo").hidden = false;
    } catch (error) {
      console.error("Error de inicio del módulo de cotizaciones:", error);
      $("cargando").textContent = `No fue posible verificar el acceso: ${error.message || "Error desconocido"}`;
    }
  }

  function agregarConcepto(datos = {}) {
    const tr = document.createElement("tr");
    tr.className = "fila";
    const catalogo = CATALOGO.map((item, index) => `<option value="${index}">${escapeHTML(item.nombre)}</option>`).join("");
    tr.innerHTML = `<td class="num-cell"></td>
      <td class="c-desc"><select class="catalogo"><option value="">Concepto personalizado</option>${catalogo}</select><input class="desc description-input" maxlength="220" placeholder="Descripción del servicio" value="${escapeHTML(datos.txt || "")}"></td>
      <td><input class="qty" type="number" min="0.01" step="0.01" inputmode="decimal" value="${datos.cant ?? 1}"></td>
      <td><input class="uni" maxlength="12" placeholder="MES" value="${escapeHTML(datos.uni || "")}"></td>
      <td><input class="price" type="number" min="0" step="0.01" inputmode="decimal" placeholder="0.00" value="${datos.precio ?? ""}"></td>
      <td><select class="iva"><option value="0">0%</option><option value="16">16%</option></select></td>
      <td class="amount-cell c-amount">$0.00</td><td class="c-op"><button class="remove-row" type="button">Eliminar</button></td>`;
    tr.querySelector(".iva").value = String(datos.iva ?? 0);
    tr.querySelector(".catalogo").addEventListener("change", event => {
      const item = CATALOGO[Number(event.target.value)];
      if (!item) return;
      tr.querySelector(".desc").value = item.nombre;
      tr.querySelector(".price").value = item.precio;
      calcular();
    });
    tr.querySelectorAll("input,select").forEach(field => {
      field.addEventListener("input", calcular);
      field.addEventListener("change", calcular);
    });
    tr.querySelector(".remove-row").addEventListener("click", () => { tr.remove(); calcular(); });
    $("conceptos").appendChild(tr);
    calcular();
  }

  function agregarGrupo() {
    const tr = document.createElement("tr");
    tr.className = "grupo";
    tr.dataset.grupo = "1";
    tr.innerHTML = `<td class="num-cell"></td><td colspan="6"><input class="desc description-input" maxlength="200" placeholder="Nombre del grupo o periodo"></td><td class="c-op"><button class="remove-row" type="button">Eliminar</button></td>`;
    tr.querySelector(".remove-row").addEventListener("click", () => { tr.remove(); calcular(); });
    tr.querySelector(".desc").addEventListener("input", calcular);
    $("conceptos").appendChild(tr);
    calcular();
  }

  function filasFormulario() {
    let grupo = 0;
    let numeroConcepto = 0;
    return [...$("conceptos").children].map(tr => {
      if (tr.dataset.grupo) {
        grupo++;
        numeroConcepto = 0;
        return { grupo: true, numero: String(grupo), texto: tr.querySelector(".desc").value.trim() };
      }
      numeroConcepto++;
      return {
        grupo: false,
        numero: grupo ? `${grupo}.${numeroConcepto}` : String(numeroConcepto),
        texto: tr.querySelector(".desc").value.trim(),
        cantidad: Number(tr.querySelector(".qty").value),
        unidad: tr.querySelector(".uni").value.trim(),
        precio: Number(tr.querySelector(".price").value),
        iva: Number(tr.querySelector(".iva").value),
        tr
      };
    });
  }

  function actualizarNumeracion(filas) {
    filas.forEach((f, index) => {
      const tr = $("conceptos").children[index];
      tr.querySelector(".num-cell").textContent = f.numero;
    });
  }

  function calcular() {
    const filas = filasFormulario();
    const descuentoPct = Math.min(100, Math.max(0, Number($("descuento").value) || 0));
    const desglosarIVA = $("ivaModo").value === "si";
    let subtotal = 0, descuento = 0, baseNeta = 0, ivaTotal = 0;
    filas.forEach(f => {
      if (f.grupo) return;
      f.base = redondear(f.cantidad * f.precio);
      f.descuento = redondear(f.base * descuentoPct / 100);
      f.baseNeta = redondear(f.base - f.descuento);
      f.importeIVA = desglosarIVA ? redondear(f.baseNeta * f.iva / 100) : 0;
      f.total = redondear(f.baseNeta + f.importeIVA);
      subtotal += f.base;
      descuento += f.descuento;
      baseNeta += f.baseNeta;
      ivaTotal += f.importeIVA;
      f.tr.querySelector(".amount-cell").textContent = dinero(f.total);
    });
    actualizarNumeracion(filas);
    subtotal = redondear(subtotal);
    descuento = redondear(descuento);
    baseNeta = redondear(baseNeta);
    ivaTotal = redondear(ivaTotal);
    $("subtotal").textContent = dinero(subtotal);
    $("totalDescuento").textContent = dinero(descuento);
    $("baseNeta").textContent = dinero(baseNeta);
    $("totalIva").textContent = dinero(ivaTotal);
    $("total").textContent = `${dinero(baseNeta + ivaTotal)} MXN`;
    return { filas, subtotal, descuento, baseNeta, ivaTotal, total: redondear(baseNeta + ivaTotal), descuentoPct, desglosarIVA };
  }

  function obtenerDatos(calculo) {
    const esProspecto = $("tipoDestinatario").value === "prospecto";
    const cliente = clientes.find(c => String(c.id) === $("cliente").value);
    return {
      tipo,
      destinatario_tipo: esProspecto ? "prospecto" : "cliente",
      cliente_id: esProspecto ? null : (cliente ? cliente.id : null),
      destinatario: esProspecto ? $("prospectoNombre").value.trim() : (cliente?.nombre || ""),
      correo: $("correo").value.trim(),
      telefono: $("telefono").value.trim(),
      fecha: $("fecha").value,
      vigencia: tipo === "cotizacion" ? ($("vigencia").value || null) : null,
      folio: $("folio").value,
      subtitulo: $("subtitulo").value.trim(),
      observaciones: $("observaciones").value.trim(),
      condiciones: $("condiciones").value.trim(),
      terminos: $("terminos").value.trim(),
      configuracion: Object.fromEntries(CFG.map(id => [id, $(id).value.trim()])),
      calculo: {
        ...calculo,
        filas: calculo.filas.map(({ tr, ...fila }) => fila)
      }
    };
  }

  function validar(datos) {
    if (datos.destinatario_tipo === "prospecto" && !datos.destinatario) return "Escribe el nombre del prospecto.";
    if (datos.destinatario_tipo === "cliente" && !datos.cliente_id) return "Selecciona un cliente.";
    if (!datos.fecha) return "Selecciona la fecha del documento.";
    if (tipo === "cotizacion" && datos.vigencia && datos.vigencia < datos.fecha) return "La vigencia no puede ser anterior a la fecha del documento.";
    const conceptos = datos.calculo.filas.filter(f => !f.grupo);
    if (!conceptos.length) return "Agrega al menos un concepto.";
    if (conceptos.some(f => !f.texto)) return "Completa la descripción de todos los conceptos.";
    if (conceptos.some(f => !Number.isFinite(f.cantidad) || f.cantidad <= 0 || !Number.isFinite(f.precio) || f.precio < 0)) return "Revisa las cantidades y los precios.";
    if (datos.calculo.filas.some(f => f.grupo && !f.texto)) return "Completa el nombre de cada grupo.";
    return null;
  }

  function fechaLarga(iso) {
    if (!iso) return "";
    const [year, month, day] = iso.split("-").map(Number);
    return new Date(year, month - 1, day).toLocaleDateString("es-MX", { day: "numeric", month: "long", year: "numeric" });
  }

  async function cargarLogo() {
    try {
      const response = await fetch("assets/logo-im.png");
      if (!response.ok) return null;
      const blob = await response.blob();
      return await new Promise(resolve => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => resolve(null);
        reader.readAsDataURL(blob);
      });
    } catch { return null; }
  }

  function generarDocumentoPDF(datos, logo) {
    if (!window.jspdf?.jsPDF) throw new Error("No se cargó jsPDF. Comprueba tu conexión.");
    const doc = new window.jspdf.jsPDF({ orientation: "portrait", unit: "mm", format: "letter" });
    const remision = datos.tipo === "remision";
    const pageWidth = doc.internal.pageSize.getWidth();
    const navy = [26, 10, 70];

    if (remision) {
      doc.setFillColor(247, 245, 241);
      doc.rect(0, 0, pageWidth, doc.internal.pageSize.getHeight(), "F");
      doc.setFillColor(0, 13, 51);
      doc.rect(0, 0, 14, doc.internal.pageSize.getHeight(), "F");
    }
    doc.setTextColor(...navy);
    doc.setFont("helvetica", "bold");
    doc.setFontSize(remision ? 27 : 21);
    doc.text(remision ? "REMISIÓN" : "COTIZACIÓN", remision ? 25 : 15, 28);
    if (logo) {
      try {
        const props = doc.getImageProperties(logo);
        doc.addImage(logo, props.fileType || "PNG", 150, 12, 45, 45 * props.height / props.width);
      } catch (error) { console.warn("No se pudo insertar el logo en el PDF", error); }
    }

    let y = 46;
    const etiqueta = (label, value) => {
      if (!value) return;
      doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.text(`${label}:`, 15, y);
      doc.setFont("helvetica", "normal"); doc.text(doc.splitTextToSize(String(value), 145), 40, y);
      y += 6;
    };
    etiqueta("Destinatario", datos.destinatario);
    etiqueta("Fecha", fechaLarga(datos.fecha));
    etiqueta("Teléfono", datos.telefono);
    etiqueta("Correo", datos.correo);
    etiqueta("Subtítulo", datos.subtitulo);
    doc.setFont("helvetica", "bold"); doc.setFontSize(9);
    doc.text(`Folio: ${datos.folio}`, pageWidth - 15, y + 2, { align: "right" });
    if (!remision && datos.vigencia) doc.text(`Vigencia: ${fechaLarga(datos.vigencia)}`, pageWidth - 15, y + 8, { align: "right" });

    const body = datos.calculo.filas.map(f => f.grupo
      ? [{ content: `${f.numero} · ${f.texto}`, colSpan: 7, styles: { fillColor: [235, 241, 249], textColor: [26, 55, 90], fontStyle: "bold" } }]
      : [f.numero, f.texto, String(f.cantidad), f.unidad || "—", dinero(f.precio), datos.calculo.desglosarIVA ? `${f.iva}% (${dinero(f.importeIVA)})` : "—", dinero(f.total)]);
    if (typeof doc.autoTable !== "function") throw new Error("No se cargó jsPDF-AutoTable.");
    doc.autoTable({
      startY: y + 11,
      margin: { left: remision ? 23 : 12, right: 12, bottom: 30 },
      head: [["#", "Descripción", "Cant.", "Unidad", "Precio unitario", "IVA", "Total"]],
      body,
      theme: "grid",
      styles: { font: "helvetica", fontSize: 8, cellPadding: 2.5, overflow: "linebreak", valign: "middle", textColor: [35, 43, 55], lineColor: [190, 200, 215], lineWidth: 0.15 },
      headStyles: { fillColor: navy, textColor: [255, 255, 255], fontStyle: "bold" },
      columnStyles: { 0: { cellWidth: 9, halign: "center" }, 1: { cellWidth: remision ? 48 : 52 }, 2: { cellWidth: 13, halign: "center" }, 3: { cellWidth: 15, halign: "center" }, 4: { cellWidth: 30, halign: "right" }, 5: { cellWidth: 29, halign: "right" }, 6: { cellWidth: 26, halign: "right" } },
      didDrawPage: () => { if (remision) { doc.setFillColor(0, 13, 51); doc.rect(0, 0, 14, doc.internal.pageSize.getHeight(), "F"); } }
    });

    let footerY = doc.lastAutoTable.finalY + 9;
    if (footerY > doc.internal.pageSize.getHeight() - 70) { doc.addPage(); footerY = 22; }
    const resumen = [["Subtotal", dinero(datos.calculo.subtotal)], ["Descuento", `-${dinero(datos.calculo.descuento)}`], ["Base después del descuento", dinero(datos.calculo.baseNeta)]];
    if (datos.calculo.desglosarIVA) resumen.push(["IVA", dinero(datos.calculo.ivaTotal)]);
    resumen.push(["TOTAL", `${dinero(datos.calculo.total)} MXN`]);
    resumen.forEach((item, index) => {
      doc.setFont("helvetica", index === resumen.length - 1 ? "bold" : "normal");
      doc.setFontSize(index === resumen.length - 1 ? 11 : 8.5);
      doc.text(item[0], pageWidth - 82, footerY);
      doc.text(item[1], pageWidth - 13, footerY, { align: "right" });
      footerY += index === resumen.length - 1 ? 9 : 6;
    });
    const textoFinal = [datos.condiciones, datos.observaciones, datos.terminos].filter(Boolean).join("\n\n");
    if (textoFinal) {
      footerY += 7;
      if (footerY > doc.internal.pageSize.getHeight() - 35) { doc.addPage(); footerY = 22; }
      doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.text("Términos y condiciones", 15, footerY);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8);
      doc.text(doc.splitTextToSize(textoFinal, pageWidth - 30), 15, footerY + 6);
      footerY += 12;
    }
    const pago = [datos.configuracion.cfgBen && `Beneficiario: ${datos.configuracion.cfgBen}`, datos.configuracion.cfgBanco && `Banco: ${datos.configuracion.cfgBanco}`, datos.configuracion.cfgClabe && `CLABE: ${datos.configuracion.cfgClabe}`].filter(Boolean);
    const contacto = [datos.configuracion.cfgCorreo, datos.configuracion.cfgTel].filter(Boolean);
    if (pago.length || contacto.length) {
      if (footerY > doc.internal.pageSize.getHeight() - 35) { doc.addPage(); footerY = 22; }
      doc.setDrawColor(...navy); doc.line(15, footerY, pageWidth - 12, footerY); footerY += 7;
      doc.setFont("helvetica", "bold"); doc.setFontSize(9); doc.text("Información de pago", 15, footerY); doc.text("Contacto", 115, footerY);
      doc.setFont("helvetica", "normal"); doc.setFontSize(8);
      if (pago.length) doc.text(pago, 15, footerY + 6);
      if (contacto.length) doc.text(contacto, 115, footerY + 6);
    }
    const pages = doc.internal.getNumberOfPages();
    for (let page = 1; page <= pages; page++) {
      doc.setPage(page); doc.setFont("helvetica", "normal"); doc.setFontSize(8); doc.setTextColor(110, 120, 135);
      doc.text(`${datos.folio} · Página ${page} de ${pages}`, pageWidth - 12, doc.internal.pageSize.getHeight() - 7, { align: "right" });
    }
    return doc;
  }

  async function guardarDocumento(datos, blob) {
    const ruta = `${usuarioActual.authId}/${datos.tipo}/${datos.folio}.pdf`;
    const { error: errorStorage } = await supabaseClient.storage.from(BUCKET).upload(ruta, blob, { contentType: "application/pdf", upsert: false });
    if (errorStorage) throw new Error(`No se pudo guardar el PDF en Storage: ${errorStorage.message}. Verifica que se haya ejecutado sql/setup_cotizaciones_remisiones.sql.`);

    const fila = {
      folio: datos.folio,
      tipo: datos.tipo,
      destinatario_tipo: datos.destinatario_tipo,
      cliente_id: datos.cliente_id,
      destinatario: datos.destinatario,
      correo: datos.correo || null,
      telefono: datos.telefono || null,
      fecha: datos.fecha,
      vigencia: datos.vigencia,
      subtitulo: datos.subtitulo || null,
      observaciones: datos.observaciones || null,
      condiciones: datos.condiciones || null,
      terminos: datos.terminos || null,
      conceptos: datos.calculo.filas,
      configuracion_pago: datos.configuracion,
      subtotal: datos.calculo.subtotal,
      descuento_porcentaje: datos.calculo.descuentoPct,
      descuento: datos.calculo.descuento,
      iva: datos.calculo.ivaTotal,
      total: datos.calculo.total,
      pdf_path: ruta,
      creado_por: usuarioActual.authId
    };
    const { error: errorRegistro } = await supabaseClient.from("cotizaciones_remisiones").insert(fila);
    if (errorRegistro) {
      await supabaseClient.storage.from(BUCKET).remove([ruta]);
      throw new Error(`El PDF no se pudo registrar: ${errorRegistro.message}. Comprueba la configuración SQL y las políticas RLS.`);
    }
    return ruta;
  }

  async function generarGuardarPDF() {
    const boton = $("vistaPrevia");
    boton.disabled = true;
    boton.textContent = "Generando y guardando…";
    $("resultadoPdf").hidden = true;
    try {
      const calculo = calcular();
      const datos = obtenerDatos(calculo);
      const errorValidacion = validar(datos);
      if (errorValidacion) throw new Error(errorValidacion);
      const logo = await cargarLogo();
      const pdf = generarDocumentoPDF(datos, logo);
      const blob = pdf.output("blob");
      const ruta = await guardarDocumento(datos, blob);
      const url = URL.createObjectURL(blob);
      const nombre = `${datos.folio}.pdf`;
      mostrarResultado(`<strong>Documento guardado correctamente</strong><p>Folio ${escapeHTML(datos.folio)}. PDF almacenado en el portal.</p><div class="btn-row"><a class="button button-primary" href="${url}" target="_blank" rel="noopener" download="${escapeHTML(nombre)}">Descargar PDF</a><a class="button button-outline" href="${escapeHTML(`${supabaseClient.storage.from(BUCKET).getPublicUrl(ruta).data.publicUrl}`)}" target="_blank" rel="noopener" hidden>Archivo</a></div>`);
      $("folio").value = crearFolio();
    } catch (error) {
      console.error("Error al generar/guardar cotización o remisión:", error);
      mostrarResultado(`<strong>No se pudo completar el documento</strong><p>${escapeHTML(error.message || "Error desconocido")}</p>`, true);
    } finally {
      boton.disabled = false;
      boton.textContent = "Generar, guardar y descargar PDF";
    }
  }

  function cambiarTipo(nuevoTipo) {
    tipo = nuevoTipo;
    document.querySelectorAll(".tab").forEach(button => button.classList.toggle("active", button.dataset.tipo === tipo));
    $("tituloDocumento").textContent = tipo === "cotizacion" ? "Cotización" : "Remisión";
    $("vigenciaWrap").hidden = tipo !== "cotizacion";
    $("folio").value = crearFolio();
    $("terminos").value = TERMINOS[tipo];
  }

  function cambiarDestinatario() {
    const esProspecto = $("tipoDestinatario").value === "prospecto";
    $("clienteWrap").hidden = esProspecto;
    $("prospectoNombreWrap").hidden = !esProspecto;
  }

  function limpiar() {
    if (!confirm("¿Limpiar el documento actual?")) return;
    $("documentoForm").reset();
    $("conceptos").replaceChildren();
    $("resultadoPdf").hidden = true;
    $("fecha").value = fechaISO();
    const vigencia = new Date(); vigencia.setDate(vigencia.getDate() + 15);
    $("vigencia").value = fechaISO(vigencia);
    $("folio").value = crearFolio();
    $("terminos").value = TERMINOS[tipo];
    agregarConcepto();
    cambiarDestinatario();
    calcular();
  }

  document.querySelectorAll(".tab").forEach(button => button.addEventListener("click", () => cambiarTipo(button.dataset.tipo)));
  $("tipoDestinatario").addEventListener("change", cambiarDestinatario);
  $("agregarConcepto").addEventListener("click", () => agregarConcepto());
  $("agregarGrupo").addEventListener("click", agregarGrupo);
  $("descuento").addEventListener("input", calcular);
  $("ivaModo").addEventListener("change", calcular);
  $("vistaPrevia").addEventListener("click", generarGuardarPDF);
  $("limpiar").addEventListener("click", limpiar);
  $("btnVolver").addEventListener("click", () => { location.href = "dashboard.html"; });
  validarAcceso();
})();
