// El certificado y la clave privada (secretos de Cloudflare), y la firma del pedido de acceso (CMS / PKCS#7),
// como lo hace `openssl cms -sign -nodetach`.
import { aBase64, conjunto, deBase64, dePem, entero, hijos, NULO, OID, octetos, oid, RSA, sec, tlv, unir, utf8, type Bytes } from "./der";

export type Credencial = { certificado: Bytes; clave: CryptoKey; cifrado: CryptoKey };
/** Un problema para mostrarle a la persona tal cual. */
export class ErrorArca extends Error {}

/** La clave privada en PKCS#8; la que empieza con «BEGIN RSA PRIVATE KEY» se envuelve. */
function clavePkcs8(pem: string): Bytes {
  const directa = dePem(pem, "PRIVATE KEY");
  if (directa) return directa;
  const vieja = dePem(pem, "RSA PRIVATE KEY");
  if (vieja) return sec(entero(0), sec(oid(OID.rsa), NULO), octetos(vieja));
  throw new ErrorArca("La clave privada cargada en Cloudflare no tiene el formato esperado (tiene que empezar con «-----BEGIN PRIVATE KEY-----»).");
}

const partesCertificado = (der: Uint8Array) => {
  const tbs = hijos(hijos(hijos(der)[0]!.dentro)[0]!.dentro);
  const i = tbs[0]!.etiqueta === 0xa0 ? 1 : 0; // la versión es opcional
  const fechas = hijos(tbs[i + 3]!.dentro).map((f) => {
    const t = new TextDecoder().decode(f.dentro);
    const s = f.etiqueta === 0x17 ? `20${t}` : t; // UTCTime: año de dos cifras
    return new Date(`${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}T${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}Z`);
  });
  return { serie: tbs[i]!.todo, emisor: tbs[i + 2]!.todo, vence: fechas[1]!, publica: tbs[i + 5]!.todo };
};
export const venceCertificado = (c: Credencial) => partesCertificado(c.certificado).vence;

export async function leerCredencial(certPem: string, clavePem: string): Promise<Credencial> {
  const certificado = dePem(certPem, "CERTIFICATE");
  if (!certificado) throw new ErrorArca("El certificado cargado en Cloudflare no tiene el formato esperado (tiene que empezar con «-----BEGIN CERTIFICATE-----»).");
  const pkcs8 = clavePkcs8(clavePem);
  let clave: CryptoKey, publica: CryptoKey;
  try {
    clave = await crypto.subtle.importKey("pkcs8", pkcs8, RSA, false, ["sign"]);
    publica = await crypto.subtle.importKey("spki", new Uint8Array(partesCertificado(certificado).publica), RSA, false, ["verify"]);
  } catch {
    throw new ErrorArca("El certificado o la clave privada cargados en Cloudflare están incompletos.");
  }
  const prueba = utf8("patitos");
  if (!await crypto.subtle.verify(RSA, publica, await crypto.subtle.sign(RSA, clave, prueba), prueba)) {
    throw new ErrorArca("El certificado y la clave privada no son del mismo par: hay que cargar la clave con la que se pidió ese certificado.");
  }
  // con lo mismo se cifra el permiso de ARCA que se guarda en la base
  const semilla = await crypto.subtle.digest("SHA-256", unir(utf8("patitos-arca-ticket"), pkcs8));
  const cifrado = await crypto.subtle.importKey("raw", semilla, "AES-GCM", false, ["encrypt", "decrypt"]);
  return { certificado, clave, cifrado };
}

export async function firmarCms(texto: string, c: Credencial, ahora = new Date()): Promise<string> {
  const datos = utf8(texto);
  const { serie, emisor } = partesCertificado(c.certificado);
  const sha256 = sec(oid(OID.sha256), NULO);
  const resumen = new Uint8Array(await crypto.subtle.digest("SHA-256", datos));
  const cuando = utf8(`${ahora.toISOString().replace(/[-:T]/g, "").slice(2, 14)}Z`);
  const atributos = unir(
    sec(oid(OID.tipoContenido), conjunto(oid(OID.datos))),
    sec(oid(OID.cuando), conjunto(tlv(0x17, cuando))),
    sec(oid(OID.resumen), conjunto(octetos(resumen))),
  );
  const firma = new Uint8Array(await crypto.subtle.sign(RSA, c.clave, conjunto(atributos))); // se firman como SET…
  const firmante = sec(entero(1), sec(emisor, serie), sha256, tlv(0xa0, atributos), sec(oid(OID.rsa), NULO), octetos(firma)); // …y viajan como [0]
  return aBase64(sec(oid(OID.firmado), tlv(0xa0, sec(
    entero(1), conjunto(sha256), sec(oid(OID.datos), tlv(0xa0, octetos(datos))), tlv(0xa0, c.certificado), conjunto(firmante),
  ))));
}

export async function cifrar(texto: string, c: Credencial): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  return aBase64(unir(iv, new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, c.cifrado, utf8(texto)))));
}
/** null si se cifró con otra clave (se cambió el certificado): se pide un permiso nuevo. */
export async function descifrar(texto: string, c: Credencial): Promise<string | null> {
  try {
    const b = deBase64(texto);
    return new TextDecoder().decode(await crypto.subtle.decrypt({ name: "AES-GCM", iv: b.subarray(0, 12) }, c.cifrado, b.subarray(12)));
  } catch { return null; }
}
