import { execFileSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { crearArca, crearCertificado } from "../e2e/arca-falso.mjs";
import { cuitValido, leerDocumento, urlQr } from "@/lib/arca/comun";
import { emitir } from "@/lib/arca/emitir";
import { cifrar, descifrar, leerCredencial, venceCertificado } from "@/lib/arca/firma";
import { crearPedido } from "@/lib/arca/pedidoCertificado";
import { renglonesFactura } from "@/lib/arca/pdf";
import type { Comprobante } from "@/lib/supabase/database.types";

const dir = mkdtempSync(path.join(tmpdir(), "arca-"));
const pem = crearCertificado(dir);
const CERT = readFileSync(pem.cert, "utf8"), CLAVE = readFileSync(pem.clave, "utf8");
let arca: ReturnType<typeof crearArca>;

/** La base, imitada: lo mismo que hacen las funciones comprobante_*() de la migración. */
function baseFalsa(inicial: Partial<Comprobante> = {}) {
  const fila = { id: 1, venta_id: 5, ambiente: "prueba", cuit: "20123456786", punto_venta: 3, tipo: 11, asociado: null, numero: null, importe: 5000, doc_tipo: 86,
    doc_nro: "20123456786", condicion_iva: 5, estado: "pendiente", ...inicial } as unknown as Comprobante & Record<string, unknown>;
  let ticket: string | null = null;
  const rpc = vi.fn(async (f: string, a: Record<string, never>) => {
    if (f === "comprobante_iniciar") return { data: { ...fila }, error: null };
    if (f === "comprobante_numerar") fila.numero = a.p_numero!;
    if (f === "comprobante_emitido") Object.assign(fila, { estado: "emitida", numero: a.p_numero, cae: a.p_cae, fecha: a.p_fecha });
    if (f === "comprobante_fallo") Object.assign(fila, { error: a.p_error }, a.p_rechazado ? { estado: "rechazada", numero: null } : {});
    if (f === "arca_ticket") return { data: ticket, error: null };
    if (f === "arca_guardar_ticket") ticket = a.p_cifrado === "-" ? null : a.p_cifrado!;
    return { data: f === "comprobante_emitido" ? { ...fila } : null, error: null };
  });
  return { base: { rpc } as never, fila, rpc, ticket: () => ticket };
}

beforeAll(async () => {
  arca = crearArca({ cert: pem.cert, dir });
  await new Promise<void>((ok) => arca.servidor.listen(0, "127.0.0.1", ok));
});
afterAll(() => { arca.servidor.close(); rmSync(dir, { recursive: true }); vi.unstubAllEnvs(); });
beforeEach(() => {
  vi.stubEnv("ARCA_SIMULADO_URL", `http://127.0.0.1:${(arca.servidor.address() as AddressInfo).port}`);
  vi.stubEnv("ARCA_CERTIFICADO_PRUEBA", CERT);
  vi.stubEnv("ARCA_CLAVE_PRIVADA", CLAVE);
  arca.estado.hechas.clear();
  arca.estado.pedidos.length = 0;
  arca.estado.permisos = 0;
  arca.estado.cortadas = 0;
});

describe("documento del cliente", () => {
  it("CUIL, CUIT, DNI o nada", () => {
    expect(cuitValido("20123456786")).toBe(true);
    expect(cuitValido("20123456787")).toBe(false);
    expect(leerDocumento("20-12345678-6", 5)).toEqual({ doc_tipo: 86, doc_nro: "20123456786" });
    expect(leerDocumento("20-12345678-6", 6)).toEqual({ doc_tipo: 80, doc_nro: "20123456786" });
    expect(leerDocumento("12.345.678", 5)).toEqual({ doc_tipo: 96, doc_nro: "12345678" });
    expect(leerDocumento("", 5)).toEqual({ doc_tipo: 99, doc_nro: "0" });
  });
  it.each([["20123456787", 5], ["1234", 5], ["", 1], ["12345678", 6], ["abc", 5]])("«%s» no pasa", (t, c) => {
    expect(leerDocumento(t, c)).toHaveProperty("error");
  });
});

describe("certificado y firma", () => {
  it("lee el certificado aunque se pegue sin saltos de línea, y la clave en los dos formatos", async () => {
    const vieja = execFileSync("openssl", ["rsa", "-in", pem.clave, "-traditional"], { stdio: ["ignore", "pipe", "ignore"] }).toString();
    expect(vieja).toContain("BEGIN RSA PRIVATE KEY");
    const c = await leerCredencial(CERT.replace(/\n/g, " "), vieja);
    expect(venceCertificado(c).getTime()).toBeGreaterThan(Date.now());
  });
  it("avisa si la clave no es la de ese certificado", async () => {
    const otra = await crearPedido({ cuit: "20123456786", razonSocial: "Otra", alias: "x" });
    await expect(leerCredencial(CERT, otra.clave)).rejects.toThrow(/no son del mismo par/);
    await expect(leerCredencial("cualquier cosa", CLAVE)).rejects.toThrow(/BEGIN CERTIFICATE/);
  });
  it("el permiso se guarda cifrado y con otra clave no se lee", async () => {
    const c = await leerCredencial(CERT, CLAVE);
    const t = await cifrar("secreto", c);
    expect(await descifrar(t, c)).toBe("secreto");
    expect(await descifrar("basura", c)).toBeNull();
  });
  it("el pedido de certificado es válido para openssl y lleva el CUIT", async () => {
    const p = await crearPedido({ cuit: "20123456786", razonSocial: "Ñandú Juguetes", alias: "patitos" });
    const f = path.join(dir, "p.csr");
    writeFileSync(f, p.pedido);
    const t = execFileSync("openssl", ["req", "-in", f, "-noout", "-verify", "-subject", "-nameopt", "utf8,sep_comma_plus"], { stdio: ["ignore", "pipe", "pipe"] }).toString();
    expect(t).toContain("CUIT 20123456786");
    expect(t).toContain("Ñandú Juguetes");
  });
});

describe("emitir", () => {
  it("factura C: numera sola, total en el neto, sin IVA, y reusa el permiso", async () => {
    const b = baseFalsa();
    const r = await emitir(b.base, {});
    expect(r).toMatchObject({ comprobante: { estado: "emitida", numero: 1 } });
    const xml = arca.estado.pedidos[0]!;
    for (const t of ["<CbteTipo>11<", "<DocTipo>86<", "<DocNro>20123456786<", "<ImpTotal>5000.00<", "<ImpNeto>5000.00<", "<ImpIVA>0<", "<CondicionIVAReceptorId>5<", "<Concepto>1<"]) expect(xml).toContain(t);
    expect(xml).not.toContain("<Iva>");
    expect(b.ticket()).not.toContain(arca.estado.token); // en la base, solo cifrado
    Object.assign(b.fila, { estado: "pendiente", numero: null });
    expect(await emitir(b.base, {})).toMatchObject({ comprobante: { numero: 2 } });
    expect(arca.estado.permisos).toBe(1);
  });

  it("se corta después de aprobarla: al reintentar la recupera y no la hace dos veces", async () => {
    const b = baseFalsa({ importe: 1111.11 });
    const r1 = await emitir(b.base, {});
    expect(r1).toMatchObject({ estado: 502, error: expect.stringMatching(/no sale dos veces/) });
    expect(b.fila).toMatchObject({ estado: "pendiente", numero: 1 });
    const r2 = await emitir(b.base, {});
    expect(r2).toMatchObject({ comprobante: { numero: 1, cae: [...arca.estado.hechas.values()][0]!.cae } });
    expect(arca.estado.hechas.size).toBe(1);
    expect(arca.estado.pedidos).toHaveLength(1);
  });

  it("si el número del intento anterior quedó para otra factura, pide uno nuevo", async () => {
    await emitir(baseFalsa({ importe: 700 }).base, {});
    const b = baseFalsa({ numero: 1, importe: 900 });
    expect(await emitir(b.base, {})).toMatchObject({ comprobante: { numero: 2 } });
  });

  it("rechazada: dice por qué y libera el número", async () => {
    const b = baseFalsa({ importe: 2222.22 });
    expect(await emitir(b.base, {})).toMatchObject({ estado: 422, error: expect.stringMatching(/padrones.*10015/) });
    expect(b.fila).toMatchObject({ estado: "rechazada", numero: null });
  });

  it("nota de crédito: lleva la factura que anula", async () => {
    const b = baseFalsa({ tipo: 13, asociado: { tipo: 11, punto_venta: 3, numero: 8, fecha: "2026-12-20" } } as never);
    expect(await emitir(b.base, {})).toMatchObject({ comprobante: { numero: 1 } });
    expect(arca.estado.pedidos[0]).toContain("<CbteAsoc><Tipo>11</Tipo><PtoVta>3</PtoVta><Nro>8</Nro><Cuit>20123456786</Cuit><CbteFch>20261220</CbteFch></CbteAsoc>");
  });

  it("permiso vencido: no factura, y el intento siguiente pide otro", async () => {
    const b = baseFalsa();
    await emitir(b.base, {});
    Object.assign(b.fila, { estado: "pendiente", numero: null });
    arca.estado.token = "otro";
    expect(await emitir(b.base, {})).toMatchObject({ estado: 502 });
    expect(b.fila).toMatchObject({ estado: "pendiente" });
    expect(await emitir(b.base, {})).toMatchObject({ comprobante: { numero: 2 } });
  });

  it("sin certificado o sin conexión: mensaje claro y ninguna factura", async () => {
    vi.stubEnv("ARCA_CERTIFICADO_PRUEBA", "");
    expect(await emitir(baseFalsa().base, {})).toMatchObject({ estado: 400, error: expect.stringMatching(/ARCA_CERTIFICADO_PRUEBA/) });
    vi.stubEnv("ARCA_CERTIFICADO_PRUEBA", CERT);
    vi.stubEnv("ARCA_SIMULADO_URL", "http://127.0.0.1:1");
    const b = baseFalsa();
    const r = await emitir(b.base, {});
    expect(r).toMatchObject({ estado: 502, error: expect.stringMatching(/no se hizo ninguna factura/) });
    expect(b.fila).toMatchObject({ estado: "pendiente", numero: null });
    expect(JSON.stringify([r, b.rpc.mock.calls])).not.toContain("PRIVATE KEY");
  });
});

it("los renglones cierran con lo facturado", () => {
  const items = [{ nombre: "Pelota", sku: null, precio: 1000, cantidad: 2 }];
  expect(renglonesFactura(items, 2000)).toHaveLength(1);
  expect(renglonesFactura(items, 2200).at(-1)).toMatchObject({ precio: 200 });
  expect(renglonesFactura(items, 1900).at(-1)).toMatchObject({ nombre: "Descuento", precio: -100 });
});

it("QR con los datos que pide ARCA", () => {
  const u = new URL(urlQr({ fecha: "2026-12-26", cuit: "20123456786", punto_venta: 3, tipo: 11, numero: 7, importe: 1500.5, doc_tipo: 99, doc_nro: "0", cae: "71234567890123" } as Comprobante));
  expect(u.origin + u.pathname).toBe("https://www.arca.gob.ar/fe/qr/");
  expect(JSON.parse(atob(u.searchParams.get("p")!))).toEqual({ ver: 1, fecha: "2026-12-26", cuit: 20123456786, ptoVta: 3, tipoCmp: 11, nroCmp: 7, importe: 1500.5, moneda: "PES", ctz: 1, tipoCodAut: "E", codAut: 71234567890123 });
});
