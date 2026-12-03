(() => {
"use strict";

const $ = id => document.getElementById(id);
const LOGO = "assets/logo-im.png";

let tipo = "cotizacion";
let clientes = [];
let numeroFila = 0;

const TERM = {
  cotizacion:
    "Los importes se presentan conforme al tratamiento fiscal indicado en cada concepto. La aceptación de esta cotización implica conformidad con el alcance y condiciones descritos.",
  remision:
    "El pago de los servicios deberá realizarse conforme a las condiciones acordadas. La facturación se emitirá bajo solicitud del cliente y de acuerdo con el tratamiento fiscal aplicable."
};

const CATALOGO = [
  {nombre:"Actualización de actividad económica", precio:250},
  {nombre:"Constancia de situación fiscal", precio:0},
  {nombre:"CSF actualizada / asesoría de facturación", precio:50}
];

const CFG = ["cfgBen","cfgBanco","cfgClabe","cfgCorreo","cfgTel"];

const redondear = n => Math.round((n + Number.EPSILON) * 100) / 100;
const dinero = n => "$" + Number(n || 0).toLocaleString("es-MX", {
  minimumFractionDigits:2, maximumFractionDigits:2
});
const escapeHTML = v => String(v ?? "").replace(/[&<>"']/g, c => ({
  "&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"
}[c]));

function fechaISO(d = new Date()) {
  const copia = new Date(d);
  copia.setMinutes(copia.getMinutes() - copia.getTimezoneOffset());
  return copia.toISOString().slice(0,10);
}

function folio() {
  const prefijo = tipo === "cotizacion" ? "COT" : "SC";
  const marca = Math.random().toString(36).slice(2,7).toUpperCase();
  return `${prefijo}-BORRADOR-${new Date().getFullYear()}-${marca}`;
}

function fechaLarga(s) {
  if (!s) return "";
  const [y,m,d] = s.split("-").map(Number);
  return new Date(y,m-1,d).toLocaleDateString("es-MX", {
    day:"numeric",month:"long",year:"numeric"
  });
}

function mensaje(texto) {
  alert(texto);
}

async function validarAcceso() {
  try {
    // supabase.js declara supabaseClient como un binding global de script.
    // No necesariamente se expone como window.supabaseClient.
    if (typeof supabaseClient === "undefined" || !supabaseClient) {
      throw new Error("No se encontró el cliente Supabase del portal. Comprueba que js/supabase.js se haya cargado antes de este archivo.");
    }

    const {data:{session},error:e0} = await supabaseClient.auth.getSession();
    if (e0) throw e0;

    if (!session) {
      location.href = "index.html";
      return;
    }

    const {data:u,error} = await supabaseClient
      .from("usuarios")
      .select("id, email, rol")
      .eq("auth_user_id",session.user.id)
      .single();

    if (error || !u) {
      console.error("No se encontró el usuario del portal:", error);
      $("cargando").hidden = true;
      $("sinPermiso").hidden = false;
      return;
    }

    const rol = String(u.rol || "").trim().toLowerCase();
    if (!rol.startsWith("admin")) {
      $("cargando").hidden = true;
      $("sinPermiso").hidden = false;
      return;
    }

    const {data,error:ce} = await supabaseClient
      .from("clientes")
      .select("id,nombre")
      .eq("activo",true)
      .order("nombre");

    if (ce) throw ce;

    clientes = data || [];

    $("cliente").innerHTML =
      '<option value="">Selecciona un cliente…</option>' +
      clientes.map(c =>
        `<option value="${escapeHTML(c.id)}">${escapeHTML(c.nombre)}</option>`
      ).join("");

    $("fecha").value = fechaISO();

    const vigencia = new Date();
    vigencia.setDate(vigencia.getDate() + 15);
    $("vigencia").value = fechaISO(vigencia);

    $("folio").value = folio();
    $("terminos").value = TERM[tipo];

    agregarConcepto();
    $("cargando").hidden = true;
    $("modulo").hidden = false;

  } catch(e) {
    console.error("Error verificando acceso a Cotizaciones y Remisiones:", e);
    $("cargando").textContent = "No fue posible verificar el acceso: " + (e.message || "Error desconocido");
  }
}

function agregarConcepto(datos = {}) {
  numeroFila++;

  const tr = document.createElement("tr");
  tr.className = "fila";
  tr.dataset.id = numeroFila;

  const opciones = CATALOGO.map((c,i) =>
    `<option value="${i}">${escapeHTML(c.nombre)}</option>`
  ).join("");

  tr.innerHTML = `
    <td class="num-cell"></td>
    <td class="c-desc">
      <select class="catalogo">
        <option value="">Concepto personalizado</option>
        ${opciones}
      </select>
      <input class="desc description-input" maxlength="220"
        placeholder="Descripción del servicio"
        value="${escapeHTML(datos.txt || "")}">
    </td>
    <td>
      <input class="qty" type="number" min="0.01" step="0.01"
        inputmode="decimal" value="${datos.cant ?? 1}">
    </td>
    <td>
      <input class="uni" maxlength="12"
        placeholder="MES" value="${escapeHTML(datos.uni || "")}">
    </td>
    <td>
      <input class="price" type="number" min="0" step="0.01"
        inputmode="decimal" placeholder="0.00"
        value="${datos.precio ?? ""}">
    </td>
    <td>
      <select class="iva">
        <option value="0">0%</option>
        <option value="16">16%</option>
      </select>
    </td>
    <td class="amount-cell c-amount">$0.00</td>
    <td class="c-op">
      <button class="remove-row" type="button">Eliminar</button>
    </td>
  `;

  tr.querySelector(".iva").value = String(datos.iva ?? 0);

  tr.querySelector(".catalogo").addEventListener("change", e => {
    const item = CATALOGO[Number(e.target.value)];
    if (!item) return;

    tr.querySelector(".desc").value = item.nombre;
    tr.querySelector(".price").value = item.precio;
    calcular();
  });

  tr.querySelectorAll("input,select").forEach(el => {
    el.addEventListener("input", calcular);
    el.addEventListener("change", calcular);
  });

  tr.querySelector(".remove-row").onclick = () => {
    tr.remove();
    actualizarNumeracion();
    calcular();
  };

  $("conceptos").appendChild(tr);
  calcular();
}

function agregarGrupo() {
  const tr = document.createElement("tr");
  tr.className = "grupo";
  tr.dataset.grupo = "1";

  tr.innerHTML = `
    <td class="num-cell"></td>
    <td colspan="6">
      <input class="desc description-input" maxlength="200"
        placeholder="Nombre del grupo o periodo">
    </td>
    <td class="c-op">
      <button class="remove-row" type="button">Eliminar</button>
    </td>
  `;

  tr.querySelector(".remove-row").onclick = () => {
    tr.remove();
    actualizarNumeracion();
    calcular();
  };

  tr.querySelector(".desc").addEventListener("input", calcular);

  $("conceptos").appendChild(tr);
  calcular();
}

function obtenerFilas() {
  let grupo = 0;
  let sub = 0;

  return [...$("conceptos").children].map(tr => {
    if (tr.dataset.grupo) {
      grupo++;
      sub = 0;
      return {
        grupo:true,
        numero:String(grupo),
        texto:tr.querySelector(".desc").value.trim()
      };
    }

    sub++;

    return {
      grupo:false,
      numero:grupo ? `${grupo}.${sub}` : String(sub),
      texto:tr.querySelector(".desc").value.trim(),
      cantidad:Number(tr.querySelector(".qty").value),
      unidad:tr.querySelector(".uni").value.trim(),
      precio:Number(tr.querySelector(".price").value),
      iva:Number(tr.querySelector(".iva").value),
      tr
    };
  });
}

function actualizarNumeracion() {
  let n = 0, k = 0;

  [...$("conceptos").children].forEach(tr => {
    if (tr.dataset.grupo) {
      n++;
      k = 0;
      tr.querySelector(".num-cell").textContent = n;
    } else {
      k++;
      tr.querySelector(".num-cell").textContent = n ? `${n}.${k}` : k;
    }
  });
}

function calcular() {
  const filas = obtenerFilas();
  const descuentoPct = Math.min(100,Math.max(0,
    Number($("descuento").value) || 0
  ));
  const desglosarIVA = $("ivaModo").value === "si";

  let subtotal = 0;
  let descuento = 0;
  let baseNeta = 0;
  let ivaTotal = 0;

  filas.forEach(f => {
    if (f.grupo) return;

    f.base = redondear(f.cantidad * f.precio);
    f.descuento = redondear(f.base * descuentoPct / 100);
    f.baseNeta = redondear(f.base - f.descuento);
    f.importeIVA = desglosarIVA
      ? redondear(f.baseNeta * f.iva / 100)
      : 0;
    f.total = redondear(f.baseNeta + f.importeIVA);

    subtotal += f.base;
    descuento += f.descuento;
    baseNeta += f.baseNeta;
    ivaTotal += f.importeIVA;

    f.tr.querySelector(".amount-cell").textContent = dinero(f.total);
  });

  actualizarNumeracion();

  subtotal = redondear(subtotal);
  descuento = redondear(descuento);
  baseNeta = redondear(baseNeta);
  ivaTotal = redondear(ivaTotal);

  $("subtotal").textContent = dinero(subtotal);
  $("totalDescuento").textContent = dinero(descuento);
  $("baseNeta").textContent = dinero(baseNeta);
  $("totalIva").textContent = dinero(ivaTotal);
  $("total").textContent = dinero(baseNeta + ivaTotal) + " MXN";

  return {
    filas, subtotal, descuento, baseNeta, ivaTotal,
    total:redondear(baseNeta + ivaTotal),
    descuentoPct, desglosarIVA
  };
}

function validar() {
  const t = calcular();
  const prospecto = $("tipoDestinatario").value === "prospecto";

  if (prospecto && !$("prospectoNombre").value.trim())
    return "Escribe el nombre del prospecto.";

  if (!prospecto && !$("cliente").value)
    return "Selecciona un cliente.";

  if (!$("fecha").value)
    return "Selecciona la fecha del documento.";

  if (tipo === "cotizacion" && $("vigencia").value &&
      $("vigencia").value < $("fecha").value)
    return "La vigencia no puede ser anterior a la fecha del documento.";

  const conceptos = t.filas.filter(f => !f.grupo);

  if (!conceptos.length)
    return "Agrega al menos un concepto.";

  if (conceptos.some(f => !f.texto))
    return "Completa la descripción de todos los conceptos.";

  if (conceptos.some(f =>
    !Number.isFinite(f.cantidad) || f.cantidad <= 0 ||
    !Number.isFinite(f.precio) || f.precio < 0
  ))
    return "Revisa las cantidades y los precios.";

  if (t.filas.some(f => f.grupo && !f.texto))
    return "Completa el nombre de cada grupo.";

  return null;
}

function obtenerDatos(t) {
  const prospecto = $("tipoDestinatario").value === "prospecto";
  const cliente = prospecto
    ? $("prospectoNombre").value.trim()
    : $("cliente").selectedOptions[0]?.textContent || "";

  return {
    tipo,
    cliente,
    correo:$("correo").value.trim(),
    telefono:$("telefono").value.trim(),
    fecha:$("fecha").value,
    vigencia:$("vigencia").value,
    folio:$("folio").value,
    subtitulo:$("subtitulo").value.trim(),
    observaciones:$("observaciones").value.trim(),
    condiciones:$("condiciones").value.trim(),
    terminos:$("terminos").value.trim(),
    configuracion:Object.fromEntries(
      CFG.map(k => [k,$(k).value.trim()])
    ),
    calculo:t
  };
}

async function cargarLogo() {
  try {
    const r = await fetch(LOGO);
    if (!r.ok) return null;

    const blob = await r.blob();

    return await new Promise(resolve => {
      const fr = new FileReader();
      fr.onload = () => resolve(fr.result);
      fr.onerror = () => resolve(null);
      fr.readAsDataURL(blob);
    });
  } catch {
    return null;
  }
}

function dibujarLogo(doc,logo,x,y,w) {
  if (logo) {
    try {
      const p = doc.getImageProperties(logo);
      doc.addImage(logo,p.fileType || "PNG",x,y,w,w*p.height/p.width);
      return;
    } catch(e) {
      console.warn("No fue posible insertar el logo.",e);
    }
  }

  doc.setFont("helvetica","bold");
  doc.setFontSize(30);
  doc.setTextColor(20,43,74);
  doc.text("IM",x+w,y+12,{align:"right"});
  doc.setFontSize(7);
  doc.text("SERVICIOS CONTABLES",x+w,y+18,{align:"right"});
}

function piePagina(doc,d) {
  const total = doc.internal.getNumberOfPages();

  for (let i=1;i<=total;i++) {
    doc.setPage(i);
    const h = doc.internal.pageSize.getHeight();
    const w = doc.internal.pageSize.getWidth();

    doc.setFont("helvetica","normal");
    doc.setFontSize(8);
    doc.setTextColor(110,120,135);

    doc.text(
      `${d.folio} · Página ${i} de ${total}`,
      w-12,h-7,{align:"right"}
    );

    if (d.folio.includes("BORRADOR")) {
      doc.setTextColor(170,40,40);
      doc.text("BORRADOR · SIN FOLIO OFICIAL",12,h-7);
    }
  }
}

function construirTabla(doc,d,logo,remision) {
  const t = d.calculo;
  const w = doc.internal.pageSize.getWidth();
  const navy = [26,10,70];

  if (remision) {
    doc.setFillColor(247,245,241);
    doc.rect(0,0,w,doc.internal.pageSize.getHeight(),"F");
    doc.setFillColor(0,13,51);
    doc.rect(0,0,14,doc.internal.pageSize.getHeight(),"F");
    doc.setTextColor(0,13,51);
    doc.setFont("helvetica","bold");
    doc.setFontSize(27);
    doc.text("REMISIÓN",25,30);
    dibujarLogo(doc,logo,150,12,45);
  } else {
    doc.setTextColor(...navy);
    doc.setFont("helvetica","bold");
    doc.setFontSize(21);
    doc.text("COTIZACIÓN",15,28);
    dibujarLogo(doc,logo,150,12,45);
  }

  let y = 48;

  doc.setFont("helvetica","bold");
  doc.setFontSize(10);
  doc.setTextColor(40,50,65);
  doc.text("Cliente:",15,y);
  doc.setFont("helvetica","normal");
  doc.text(doc.splitTextToSize(d.cliente,110),38,y);

  y += 7;
  doc.setFont("helvetica","bold");
  doc.text("Fecha:",15,y);
  doc.setFont("helvetica","normal");
  doc.text(fechaLarga(d.fecha),38,y);

  if (d.telefono) {
    y += 7;
    doc.setFont("helvetica","bold");
    doc.text("Teléfono:",15,y);
    doc.setFont("helvetica","normal");
    doc.text(d.telefono,38,y);
  }

  if (d.correo) {
    y += 7;
    doc.setFont("helvetica","bold");
    doc.text("Correo:",15,y);
    doc.setFont("helvetica","normal");
    doc.text(d.correo,38,y);
  }

  if (d.subtitulo) {
    y += 7;
    doc.setFont("helvetica","bold");
    doc.text(d.subtitulo,15,y);
  }

  y += 8;
  doc.setFont("helvetica","bold");
  doc.setFontSize(9);
  doc.text("Folio: " + d.folio,w-15,y,{align:"right"});

  if (!remision && d.vigencia) {
    doc.text("Vigencia: " + fechaLarga(d.vigencia),w-15,y+6,{align:"right"});
    y += 6;
  }

  const body = [];

  t.filas.forEach(f => {
    if (f.grupo) {
      body.push([{
        content:f.numero + " · " + f.texto,
        colSpan:7,
        styles:{
          fillColor:[235,241,249],
          textColor:[26,55,90],
          fontStyle:"bold",
          halign:"left"
        }
      }]);
      return;
    }

    body.push([
      f.numero,
      f.texto,
      String(f.cantidad),
      f.unidad || "—",
      dinero(f.precio),
      t.desglosarIVA ? `${f.iva}% (${dinero(f.importeIVA)})` : "—",
      dinero(f.total)
    ]);
  });

  doc.autoTable({
    startY:y+5,
    margin:{left:remision?23:12,right:12,bottom:32},
    head:[["#","Descripción","Cant.","Unidad","Precio unitario","IVA","Total"]],
    body,
    theme:"grid",
    styles:{
      font:"helvetica",
      fontSize:8,
      cellPadding:2.5,
      overflow:"linebreak",
      valign:"middle",
      textColor:[35,43,55],
      lineColor:[190,200,215],
      lineWidth:.15
    },
    headStyles:{
      fillColor:navy,
      textColor:[255,255,255],
      fontStyle:"bold"
    },
    columnStyles:{
      0:{cellWidth:9,halign:"center"},
      1:{cellWidth:remision?48:52},
      2:{cellWidth:13,halign:"center"},
      3:{cellWidth:15,halign:"center"},
      4:{cellWidth:30,halign:"right"},
      5:{cellWidth:29,halign:"right"},
      6:{cellWidth:26,halign:"right"}
    },
    didDrawPage:() => {
      if (remision) {
        doc.setFillColor(0,13,51);
        doc.rect(0,0,14,doc.internal.pageSize.getHeight(),"F");
      }
    }
  });

  let fy = doc.lastAutoTable.finalY + 9;
  const h = doc.internal.pageSize.getHeight();

  if (fy > h-65) {
    doc.addPage();
    fy = 22;
  }

  const resumen = [
    ["Subtotal",dinero(t.subtotal)],
    ["Descuento", "-" + dinero(t.descuento)],
    ["Base después del descuento",dinero(t.baseNeta)]
  ];

  if (t.desglosarIVA) resumen.push(["IVA",dinero(t.ivaTotal)]);
  resumen.push(["TOTAL",dinero(t.total) + " MXN"]);

  const rx = w-82;
  resumen.forEach((r,i) => {
    doc.setFont("helvetica",i===resumen.length-1?"bold":"normal");
    doc.setFontSize(i===resumen.length-1?11:8.5);
    doc.setTextColor(i===resumen.length-1?26:45,50,65);
    doc.text(r[0],rx,fy);
    doc.text(r[1],w-13,fy,{align:"right"});
    fy += i===resumen.length-1?9:6;
  });

  fy += 5;
  const textos = [d.condiciones,d.observaciones,d.terminos].filter(Boolean);

  if (textos.length) {
    const lineas = doc.splitTextToSize(textos.join("\n\n"),w-30);
    const alto = lineas.length*4;

    if (fy+alto > h-30) {
      doc.addPage();
      fy = 22;
    }

    doc.setFont("helvetica","bold");
    doc.setFontSize(9);
    doc.setTextColor(26,55,90);
    doc.text("Términos y condiciones",15,fy);

    doc.setFont("helvetica","normal");
    doc.setFontSize(8);
    doc.setTextColor(45,50,60);
    doc.text(lineas,15,fy+6);
    fy += alto+13;
  }

  const c = d.configuracion;
  const pago = [
    c.cfgBen ? "Beneficiario: "+c.cfgBen : "",
    c.cfgBanco ? "Banco: "+c.cfgBanco : "",
    c.cfgClabe ? "CLABE: "+c.cfgClabe : ""
  ].filter(Boolean);
  const contacto = [c.cfgCorreo,c.cfgTel].filter(Boolean);

  if (pago.length || contacto.length) {
    if (fy > h-40) {
      doc.addPage();
      fy = 22;
    }

    doc.setDrawColor(...navy);
    doc.line(15,fy,w-12,fy);
    fy += 7;
    doc.setFont("helvetica","bold");
    doc.setFontSize(9);
    doc.text("Información de pago",15,fy);
    doc.text("Contacto",115,fy);
    doc.setFont("helvetica","normal");
    doc.setFontSize(8);
    if (pago.length) doc.text(pago,15,fy+6);
    if (contacto.length) doc.text(contacto,115,fy+6);
  }

  piePagina(doc,d);
}

async function generarPDF() {
  const error = validar();
  if (error) {
    mensaje(error);
    return;
  }

  if (!window.jspdf?.jsPDF) {
    mensaje("No se cargó jsPDF. Revisa tu conexión a internet.");
    return;
  }

  const boton = $("vistaPrevia");
  boton.disabled = true;
  boton.textContent = "Generando PDF…";

  try {
    const calculo = calcular();
    const datos = obtenerDatos(calculo);
    const logo = await cargarLogo();
    const doc = new window.jspdf.jsPDF({orientation:"portrait",unit:"mm",format:"letter"});
    construirTabla(doc,datos,logo,tipo==="remision");

    const nombre = `${datos.folio}.pdf`;
    const blob = doc.output("blob");
    const url = URL.createObjectURL(blob);
    const resultado = $("resultadoPdf");
    resultado.hidden = false;
    resultado.innerHTML = `
      <strong>PDF generado correctamente</strong>
      <p>${doc.getNumberOfPages()} página(s). No se guardó en el portal.</p>
      <div class="btn-row">
        <a class="button button-primary" href="${url}" target="_blank" rel="noopener" download="${escapeHTML(nombre)}">Abrir / descargar PDF</a>
        <button class="button button-outline" id="compartirPDF" type="button">Compartir PDF</button>
      </div>
    `;

    $("compartirPDF").onclick = async () => {
      const archivo = new File([blob],nombre,{type:"application/pdf"});
      if (navigator.canShare?.({files:[archivo]})) {
        try {
          await navigator.share({files:[archivo],title:nombre});
        } catch(e) {
          if (e.name !== "AbortError") console.error(e);
        }
      } else {
        window.open(url,"_blank");
      }
    };

    resultado.scrollIntoView({behavior:"smooth",block:"center"});
  } catch(e) {
    console.error(e);
    mensaje("No se pudo generar el PDF: " + e.message);
  } finally {
    boton.disabled = false;
    boton.textContent = "Generar PDF";
  }
}

function cambiarTipo(nuevo) {
  tipo = nuevo;
  document.querySelectorAll(".tab").forEach(b => b.classList.toggle("active",b.dataset.tipo===tipo));
  $("tituloDocumento").textContent = tipo==="cotizacion" ? "Cotización" : "Remisión";
  $("vigenciaWrap").hidden = tipo!=="cotizacion";
  $("folio").value = folio();
  $("terminos").value = TERM[tipo];
}

function cambiarDestinatario() {
  const prospecto = $("tipoDestinatario").value==="prospecto";
  $("clienteWrap").hidden = prospecto;
  $("prospectoNombreWrap").hidden = !prospecto;
}

function limpiar() {
  if (!confirm("¿Limpiar el documento actual?")) return;
  $("documentoForm").reset();
  $("conceptos").innerHTML = "";
  $("resultadoPdf").hidden = true;
  $("fecha").value = fechaISO();
  $("folio").value = folio();
  $("terminos").value = TERM[tipo];
  agregarConcepto();
  cambiarDestinatario();
  calcular();
}

document.querySelectorAll(".tab").forEach(b => b.addEventListener("click",() => cambiarTipo(b.dataset.tipo)));
$("tipoDestinatario").addEventListener("change",cambiarDestinatario);
$("agregarConcepto").addEventListener("click",() => agregarConcepto());
$("agregarGrupo").addEventListener("click",agregarGrupo);
$("descuento").addEventListener("input",calcular);
$("ivaModo").addEventListener("change",calcular);
$("vistaPrevia").addEventListener("click",generarPDF);
$("limpiar").addEventListener("click",limpiar);
$("btnVolver").addEventListener("click",() => { location.href = "dashboard.html"; });

validarAcceso();

})();
