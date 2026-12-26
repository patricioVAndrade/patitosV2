// La clave privada y el pedido de certificado (CSR) que pide ARCA, hechos en el navegador: la clave no
// viaja a ningún lado, se descarga directo a la computadora de quien la crea.
import { aPem, bits, conjunto, entero, NULO, OID, oid, RSA, sec, tlv, unir, utf8 } from "./der";

export async function crearPedido(d: { cuit: string; razonSocial: string; alias: string }): Promise<{ clave: string; pedido: string }> {
  const par = await crypto.subtle.generateKey({ ...RSA, modulusLength: 2048, publicExponent: new Uint8Array([1, 0, 1]) }, true, ["sign", "verify"]);
  const publica = new Uint8Array(await crypto.subtle.exportKey("spki", par.publicKey));
  const dato = (id: string, etiqueta: number, v: string) => conjunto(sec(oid(id), tlv(etiqueta, utf8(v))));
  const info = sec(
    entero(0),
    sec(dato("2.5.4.6", 0x13, "AR"), dato("2.5.4.10", 0x0c, d.razonSocial), dato("2.5.4.3", 0x0c, d.alias), dato("2.5.4.5", 0x13, `CUIT ${d.cuit}`)),
    publica,
    tlv(0xa0),
  );
  const firma = new Uint8Array(await crypto.subtle.sign(RSA, par.privateKey, info));
  return {
    clave: aPem(new Uint8Array(await crypto.subtle.exportKey("pkcs8", par.privateKey)), "PRIVATE KEY"),
    pedido: aPem(sec(unir(info), sec(oid(OID.sha256rsa), NULO), bits(firma)), "CERTIFICATE REQUEST"),
  };
}
