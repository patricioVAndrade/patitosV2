// =====================================================================
// «ARCA de prueba»: imita WSAA y WSFEv1 para probar la facturación sin salir a internet.
//  - La firma se controla de verdad, con `openssl cms -verify`.
//  - Numera, aprueba, rechaza y consulta como el real. Importes especiales:
//      1111.11 → la aprueba pero corta sin contestar (una vez)   ·   2222.22 → la rechaza
// Uso: node e2e/arca-falso.mjs   (o importar crearArca() desde una prueba)
// =====================================================================
import http from "node:http";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { pathToFileURL } from "node:url";

/** Un certificado inventado, firmado por sí mismo. */
export function crearCertificado(dir) {
  fs.mkdirSync(dir, { recursive: true });
  const cert = path.join(dir, "cert.pem"), clave = path.join(dir, "clave.pem");
  execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "30", "-subj", "/C=AR/O=Prueba/CN=patitos/serialNumber=CUIT 20123456786", "-keyout", clave, "-out", cert], { stdio: "ignore" });
  return { cert, clave };
}

const dato = (xml, tag) => xml.match(new RegExp(`<(?:\\w+:)?${tag}>([^<]*)</`))?.[1] ?? null;
const sobre = (c) => `<?xml version="1.0" encoding="utf-8"?><soap:Envelope xmlns:soap="http://schemas.xmlsoap.org/soap/envelope/"><soap:Body>${c}</soap:Body></soap:Envelope>`;
const falla = (m) => sobre(`<soap:Fault><faultcode>ns1:error</faultcode><faultstring>${m}</faultstring></soap:Fault>`);
const escapar = (s) => s.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");

export function crearArca({ cert, dir }) {
  const estado = { hechas: new Map(), permisos: 0, pedidos: [], cortadas: 0, token: null };
  const clave = (pv, tipo, n) => `${pv}-${tipo}-${n}`;
  const ultimo = (pv, tipo) => Math.max(0, ...[...estado.hechas.values()].filter((c) => c.pv === pv && c.tipo === tipo).map((c) => c.n));

  function wsaa(xml) {
    const archivo = path.join(dir, `tra-${crypto.randomUUID()}.der`);
    fs.writeFileSync(archivo, Buffer.from(dato(xml, "in0") ?? "", "base64"));
    let tra;
    try {
      tra = execFileSync("openssl", ["cms", "-verify", "-inform", "DER", "-in", archivo, "-CAfile", cert, "-purpose", "any"], { stdio: ["ignore", "pipe", "ignore"] }).toString();
    } catch { return falla("Firma inválida o algoritmo no soportado"); } finally { fs.rmSync(archivo, { force: true }); }
    if (dato(tra, "service") !== "wsfe" || !(Date.parse(dato(tra, "generationTime")) <= Date.now()) || !(Date.parse(dato(tra, "expirationTime")) > Date.now())) return falla("El pedido no es válido");
    estado.permisos++;
    estado.token = crypto.randomUUID();
    const ta = `<?xml version="1.0"?><loginTicketResponse version="1.0"><header><expirationTime>${new Date(Date.now() + 12 * 3600e3).toISOString()}</expirationTime></header><credentials><token>${estado.token}</token><sign>firma+de/prueba==</sign></credentials></loginTicketResponse>`;
    return sobre(`<loginCmsResponse xmlns="http://wsaa.view.sua.dvadac.desein.afip.gov"><loginCmsReturn>${escapar(ta)}</loginCmsReturn></loginCmsResponse>`);
  }

  function wsfe(xml, metodo) {
    const resp = (c) => sobre(`<${metodo}Response xmlns="http://ar.gov.afip.dif.FEV1/"><${metodo}Result>${c}</${metodo}Result></${metodo}Response>`);
    const error = (code, msg) => resp(`<Errors><Err><Code>${code}</Code><Msg>${msg}</Msg></Err></Errors>`);
    if (metodo === "FEDummy") return resp("<AppServer>OK</AppServer><DbServer>OK</DbServer><AuthServer>OK</AuthServer>");
    if (dato(xml, "Token") !== estado.token) return error(600, "ValidacionDeToken: No valida el token");
    const pv = Number(dato(xml, "PtoVta")), tipo = Number(dato(xml, "CbteTipo"));
    if (metodo === "FECompUltimoAutorizado") return resp(`<PtoVta>${pv}</PtoVta><CbteTipo>${tipo}</CbteTipo><CbteNro>${ultimo(pv, tipo)}</CbteNro>`);
    if (metodo === "FECompConsultar") {
      const c = estado.hechas.get(clave(pv, tipo, Number(dato(xml, "CbteNro"))));
      if (!c) return error(602, "No existen datos en nuestros registros para los parametros ingresados.");
      return resp(`<ResultGet><DocTipo>${c.docTipo}</DocTipo><DocNro>${c.docNro}</DocNro><CbteFch>${c.fecha}</CbteFch><ImpTotal>${c.total}</ImpTotal><Resultado>A</Resultado><CodAutorizacion>${c.cae}</CodAutorizacion><EmisionTipo>CAE</EmisionTipo><FchVto>${c.vence}</FchVto></ResultGet>`);
    }
    // FECAESolicitar
    estado.pedidos.push(xml);
    const n = Number(dato(xml, "CbteDesde")), total = Number(dato(xml, "ImpTotal")), fecha = dato(xml, "CbteFch");
    const det = (resultado, resto) => resp(`<FeCabResp><Resultado>${resultado}</Resultado></FeCabResp><FeDetResp><FECAEDetResponse><CbteDesde>${n}</CbteDesde><CbteFch>${fecha}</CbteFch><Resultado>${resultado}</Resultado>${resto}</FECAEDetResponse></FeDetResp>`);
    const rechazo = (code, msg) => det("R", `<Observaciones><Obs><Code>${code}</Code><Msg>${msg}</Msg></Obs></Observaciones><CAE></CAE><CAEFchVto></CAEFchVto>`);
    if (n !== ultimo(pv, tipo) + 1) return error(10016, "El numero o fecha del comprobante no se corresponde con el proximo a autorizar.");
    if (total !== Number(dato(xml, "ImpNeto")) || Number(dato(xml, "ImpIVA")) !== 0 || /<Iva>/.test(xml)) return rechazo(10048, "Los importes no cierran");
    if (!dato(xml, "CondicionIVAReceptorId")) return rechazo(10246, "Falta la condicion frente al IVA del receptor");
    if (tipo === 13 && !/<CbteAsoc>/.test(xml)) return rechazo(10197, "Falta el comprobante asociado");
    if (total === 2222.22) return rechazo(10015, "El DocNro no se encuentra registrado en los padrones de ARCA");
    const c = { pv, tipo, n, total, fecha, docTipo: dato(xml, "DocTipo"), docNro: dato(xml, "DocNro"), cae: `7${String(Date.now()).slice(-10)}${String(n).padStart(3, "0")}`, vence: fecha };
    estado.hechas.set(clave(pv, tipo, n), c);
    if (total === 1111.11 && !estado.cortadas++) return null;
    return det("A", `<CAE>${c.cae}</CAE><CAEFchVto>${c.vence}</CAEFchVto>`);
  }

  const servidor = http.createServer((req, res) => {
    const partes = [];
    req.on("data", (d) => partes.push(d));
    req.on("end", () => {
      const xml = Buffer.concat(partes).toString();
      const accion = String(req.headers.soapaction ?? "").replace(/"/g, "").split("/").pop();
      const r = req.url === "/wsaa" ? wsaa(xml) : wsfe(xml, accion);
      if (r === null) return req.socket.destroy();
      res.writeHead(r.includes("<soap:Fault>") ? 500 : 200, { "content-type": "text/xml; charset=utf-8" });
      res.end(r);
    });
  });
  return { servidor, estado };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const dir = path.resolve("e2e/.tmp/arca");
  const { cert } = crearCertificado(dir);
  crearArca({ cert, dir }).servidor.listen(3002, "127.0.0.1", () => console.log("ARCA de prueba en http://127.0.0.1:3002"));
}
