// Los servicios web de ARCA: WSAA (pedir permiso) y WSFEv1 (factura electrónica, RG 4291). Solo servidor.
import { ErrorArca, firmarCms, type Credencial } from "./firma";

export type Ambiente = "prueba" | "real";
export type Permiso = { token: string; sign: string; vence: string };
const URLS = {
  prueba: { wsaa: "https://wsaahomo.afip.gov.ar/ws/services/LoginCms", wsfe: "https://wswhomo.afip.gov.ar/wsfev1/service.asmx" },
  real: { wsaa: "https://wsaa.afip.gov.ar/ws/services/LoginCms", wsfe: "https://servicios1.afip.gov.ar/wsfev1/service.asmx" },
};
/** Las pruebas automáticas usan un ARCA simulado (e2e/arca-falso.mjs); nunca reemplaza al real. */
function direccion(a: Ambiente, cual: "wsaa" | "wsfe") {
  const simulado = a === "prueba" ? process.env.ARCA_SIMULADO_URL : undefined;
  return simulado ? `${simulado}/${cual}` : URLS[a][cual];
}

/** ARCA no contestó o contestó cualquier cosa: no se sabe si llegó a procesarlo. */
export class SinRespuesta extends Error {}
/** ARCA contestó que no, con sus códigos. */
export class RespuestaError extends Error {
  constructor(public codigos: number[], mensaje: string) { super(mensaje); }
}

const escapar = (s: string) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
const desescapar = (s: string) => s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'")
  .replace(/&#(x?)([0-9a-f]+);/gi, (_t, x: string, n: string) => String.fromCodePoint(parseInt(n, x ? 16 : 10))).replace(/&amp;/g, "&");
/** El contenido de cada <tag> (con o sin prefijo). Alcanza para estas respuestas, que no repiten nombres anidados. */
export const todos = (xml: string, tag: string) => [...xml.matchAll(new RegExp(`<(?:\\w+:)?${tag}(?:\\s[^>]*)?>([\\s\\S]*?)</(?:\\w+:)?${tag}>`, "g"))].map((m) => m[1]!);
const uno = (xml: string, tag: string) => { const v = todos(xml, tag)[0]; return v === undefined ? null : desescapar(v).trim(); };

async function soap(url: string, accion: string, cuerpo: string): Promise<string> {
  let r: Response;
  try {
    r = await fetch(url, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(20_000),
      headers: { "Content-Type": "text/xml; charset=utf-8", SOAPAction: `"${accion}"` },
      body: `<?xml version="1.0" encoding="UTF-8"?><soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/"><soapenv:Header/><soapenv:Body>${cuerpo}</soapenv:Body></soapenv:Envelope>`,
    });
    const texto = await r.text();
    const falla = uno(texto, "faultstring");
    if (falla) throw new RespuestaError([], falla);
    if (!r.ok) throw new SinRespuesta(`ARCA respondió ${r.status}`);
    return texto;
  } catch (e) {
    if (e instanceof RespuestaError || e instanceof SinRespuesta) throw e;
    throw new SinRespuesta(`No se pudo hablar con ARCA (${(e as Error).message})`);
  }
}

export async function pedirPermiso(a: Ambiente, c: Credencial, ahora = Date.now()): Promise<Permiso> {
  const f = (ms: number) => new Date(ms).toISOString().replace(/\.\d+Z$/, "Z");
  const tra = `<?xml version="1.0" encoding="UTF-8"?><loginTicketRequest version="1.0"><header><uniqueId>${Math.floor(ahora / 1000)}</uniqueId>`
    + `<generationTime>${f(ahora - 600_000)}</generationTime><expirationTime>${f(ahora + 12 * 3_600_000 - 600_000)}</expirationTime></header><service>wsfe</service></loginTicketRequest>`;
  let xml: string;
  try {
    xml = await soap(direccion(a, "wsaa"), "urn:LoginCms", `<wsaa:loginCms xmlns:wsaa="http://wsaa.view.sua.dvadac.desein.afip.gov"><wsaa:in0>${await firmarCms(tra, c, new Date(ahora))}</wsaa:in0></wsaa:loginCms>`);
  } catch (e) {
    if (!(e instanceof RespuestaError)) throw e;
    if (/ya posee un TA/i.test(e.message)) throw new ErrorArca("ARCA acaba de dar un permiso y no da otro en seguida. Probá de nuevo en 10 minutos.");
    if (/no autorizado/i.test(e.message)) throw new ErrorArca("El certificado todavía no está autorizado para «Facturación Electrónica» en ARCA (paso 3 de la guía).");
    throw new ErrorArca(`ARCA no aceptó el certificado: ${e.message}`);
  }
  const ta = uno(xml, "loginCmsReturn") ?? "";
  const token = uno(ta, "token"), sign = uno(ta, "sign"), vence = uno(ta, "expirationTime");
  if (!token || !sign || !vence || Number.isNaN(Date.parse(vence))) throw new SinRespuesta("ARCA contestó sin el permiso");
  return { token, sign, vence };
}

export type Sesion = { ambiente: Ambiente; cuit: string; permiso: Permiso };
async function wsfe(s: Sesion, metodo: string, cuerpo: string): Promise<string> {
  const xml = await soap(direccion(s.ambiente, "wsfe"), `http://ar.gov.afip.dif.FEV1/${metodo}`,
    `<${metodo} xmlns="http://ar.gov.afip.dif.FEV1/"><Auth><Token>${escapar(s.permiso.token)}</Token><Sign>${escapar(s.permiso.sign)}</Sign><Cuit>${s.cuit}</Cuit></Auth>${cuerpo}</${metodo}>`);
  const r = todos(xml, `${metodo}Result`)[0];
  if (r === undefined) throw new SinRespuesta("ARCA contestó algo que no se entiende");
  const errores = todos(r, "Err");
  if (errores.length) throw new RespuestaError(errores.map((e) => Number(uno(e, "Code"))), errores.map((e) => `${uno(e, "Msg")} (${uno(e, "Code")})`).join(" · "));
  return r;
}

/** «OK» en los tres servidores de ARCA (no hace falta el certificado). */
export async function estadoArca(a: Ambiente): Promise<boolean> {
  const xml = await soap(direccion(a, "wsfe"), "http://ar.gov.afip.dif.FEV1/FEDummy", '<FEDummy xmlns="http://ar.gov.afip.dif.FEV1/"/>');
  return ["AppServer", "DbServer", "AuthServer"].every((t) => uno(xml, t) === "OK");
}

export async function ultimoNumero(s: Sesion, puntoVenta: number, tipo: number): Promise<number> {
  const n = Number(uno(await wsfe(s, "FECompUltimoAutorizado", `<PtoVta>${puntoVenta}</PtoVta><CbteTipo>${tipo}</CbteTipo>`), "CbteNro") ?? NaN);
  if (!Number.isInteger(n)) throw new SinRespuesta("ARCA no dijo cuál fue el último número");
  return n;
}

const fechaIso = (f: string | null) => (f && /^\d{8}$/.test(f) ? `${f.slice(0, 4)}-${f.slice(4, 6)}-${f.slice(6)}` : null);
export type Autorizado = { numero: number; fecha: string; cae: string; cae_vence: string };

/** Un comprobante ya hecho, o null si ARCA no lo tiene. */
export async function consultar(s: Sesion, puntoVenta: number, tipo: number, numero: number): Promise<(Autorizado & { importe: number; doc_nro: string }) | null> {
  let r: string;
  try {
    r = await wsfe(s, "FECompConsultar", `<FeCompConsReq><CbteTipo>${tipo}</CbteTipo><CbteNro>${numero}</CbteNro><PtoVta>${puntoVenta}</PtoVta></FeCompConsReq>`);
  } catch (e) {
    if (e instanceof RespuestaError && e.codigos.includes(602)) return null; // «sin resultados»
    throw e;
  }
  const cae = uno(r, "CodAutorizacion"), fecha = fechaIso(uno(r, "CbteFch")), vence = fechaIso(uno(r, "FchVto"));
  if (!cae || !fecha || !vence) throw new SinRespuesta("ARCA contestó la consulta incompleta");
  return { numero, cae, fecha, cae_vence: vence, importe: Number(uno(r, "ImpTotal")), doc_nro: String(Number(uno(r, "DocNro") ?? 0)) };
}

export type Pedido = {
  punto_venta: number; tipo: number; numero: number; fecha: string; importe: number; doc_tipo: number; doc_nro: string; condicion_iva: number;
  asociado: { tipo: number; punto_venta: number; numero: number; fecha: string } | null;
};
/** Pide el CAE. En la factura C el total va entero en el neto y no lleva IVA. */
export async function solicitar(s: Sesion, p: Pedido): Promise<Autorizado> {
  const f = p.fecha.replace(/-/g, ""), total = p.importe.toFixed(2);
  const a = p.asociado;
  const r = await wsfe(s, "FECAESolicitar",
    `<FeCAEReq><FeCabReq><CantReg>1</CantReg><PtoVta>${p.punto_venta}</PtoVta><CbteTipo>${p.tipo}</CbteTipo></FeCabReq><FeDetReq><FECAEDetRequest>`
    + `<Concepto>1</Concepto><DocTipo>${p.doc_tipo}</DocTipo><DocNro>${p.doc_nro}</DocNro><CbteDesde>${p.numero}</CbteDesde><CbteHasta>${p.numero}</CbteHasta><CbteFch>${f}</CbteFch>`
    + `<ImpTotal>${total}</ImpTotal><ImpTotConc>0</ImpTotConc><ImpNeto>${total}</ImpNeto><ImpOpEx>0</ImpOpEx><ImpTrib>0</ImpTrib><ImpIVA>0</ImpIVA>`
    + `<MonId>PES</MonId><MonCotiz>1</MonCotiz><CondicionIVAReceptorId>${p.condicion_iva}</CondicionIVAReceptorId>`
    + (a ? `<CbtesAsoc><CbteAsoc><Tipo>${a.tipo}</Tipo><PtoVta>${a.punto_venta}</PtoVta><Nro>${a.numero}</Nro><Cuit>${s.cuit}</Cuit><CbteFch>${a.fecha.replace(/-/g, "")}</CbteFch></CbteAsoc></CbtesAsoc>` : "")
    + "</FECAEDetRequest></FeDetReq></FeCAEReq>");
  const det = todos(r, "FECAEDetResponse")[0] ?? "";
  const cae = uno(det, "CAE"), vence = fechaIso(uno(det, "CAEFchVto")), resultado = uno(det, "Resultado");
  if (resultado === "A" && cae && vence) return { numero: p.numero, fecha: p.fecha, cae, cae_vence: vence };
  if (resultado === "R") throw new RespuestaError([], todos(det, "Obs").map((o) => `${uno(o, "Msg")} (${uno(o, "Code")})`).join(" · ") || "sin explicación");
  throw new SinRespuesta("ARCA contestó sin aprobar ni rechazar");
}
