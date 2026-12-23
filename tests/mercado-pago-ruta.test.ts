import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";

const rpc = vi.fn();
vi.mock("@/lib/supabase/servidor", () => ({ supabaseServidor: async () => ({ rpc }) }));
import { GET } from "@/app/panel/mercado-pago/pagos/route";

const pedir = (q = "desde=2026-12-23&hasta=2026-12-23") => GET(new NextRequest(`http://localhost/panel/mercado-pago/pagos?${q}`));
const pago = (id: number) => ({ id, status: "approved", transaction_amount: 100, date_created: "2026-12-23T10:00:00.000-04:00", collector_id: 55512345, payment_type_id: "account_money" });
const responde = (cuerpo: unknown, status = 200) => new Response(JSON.stringify(cuerpo), { status });
const CLAVE = "APP_USR-111-122300-aaaabbbb-55512345";
let fetchFalso: ReturnType<typeof vi.fn>;

beforeEach(() => {
  rpc.mockReset().mockResolvedValue({ data: true });
  fetchFalso = vi.fn();
  vi.stubGlobal("fetch", fetchFalso);
  vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", CLAVE);
});
afterEach(() => { vi.unstubAllGlobals(); vi.unstubAllEnvs(); });

it("sin entrar con la cuenta del local no consulta nada", async () => {
  rpc.mockResolvedValue({ data: false });
  expect((await pedir()).status).toBe(401);
  expect(fetchFalso).not.toHaveBeenCalled();
});

it("sin la clave cargada avisa que falta conectar", async () => {
  vi.stubEnv("MERCADOPAGO_ACCESS_TOKEN", "");
  expect(await (await pedir()).json()).toEqual({ sinConectar: true });
});

it.each(["", "desde=hoy&hasta=hoy", "desde=2026-12-23&hasta=2026-12-20", "desde=2026-01-01&hasta=2026-12-20"])("período inválido «%s»", async (q) => {
  expect((await pedir(q)).status).toBe(400);
});

it("pide solo consultas GET, junta las páginas y no devuelve la clave", async () => {
  fetchFalso.mockImplementation(async (u: URL) => responde({ results: Array.from({ length: u.searchParams.get("offset") === "0" ? 50 : 10 }, (_, i) => pago(i + Number(u.searchParams.get("offset")))), paging: { total: 60 } }));
  const r = await pedir();
  const texto = await r.text();
  expect(JSON.parse(texto)).toMatchObject({ incompleto: false });
  expect(JSON.parse(texto).pagos).toHaveLength(60);
  expect(texto).not.toContain(CLAVE);
  expect(r.headers.get("cache-control")).toBe("no-store");
  expect(fetchFalso).toHaveBeenCalledTimes(2);
  const [url, op] = fetchFalso.mock.calls[0]!;
  expect(url.origin + url.pathname).toBe("https://api.mercadopago.com/v1/payments/search");
  expect(url.searchParams.get("begin_date")).toBe("2026-12-23T00:00:00.000-03:00");
  expect(op.method ?? "GET").toBe("GET");
});

it("clave vencida y caída de Mercado Pago: mensajes entendibles, sin la clave", async () => {
  fetchFalso.mockResolvedValue(responde({ message: "invalid token" }, 401));
  expect((await (await pedir()).json()).error).toMatch(/no aceptó la clave/);
  fetchFalso.mockResolvedValue(responde({}, 500));
  const r = await pedir();
  expect(r.status).toBe(502);
  expect(rpc).toHaveBeenLastCalledWith("registrar_evento", expect.anything());
  expect(JSON.stringify(rpc.mock.calls)).not.toContain(CLAVE);
});
