import { describe, expect, test } from "vitest";
import { SesionDyg, camposLoginDyg, codigoDyg, codigoWebDyg, formularioLatin1, leerCatalogoDyg, precioDyg } from "@/lib/proveedores/dyg";

// HTML con la misma forma que el catálogo de DyG (ScriptCase), con datos inventados.
const tarjeta = (n: number, cod: string, nombre: string, precio: string, foto: string) => `
<TD class="scGridFieldOddVert css_fot_foto_grid_line" valign="middle" HEIGHT="220px">
<span id="id_sc_field_fot_foto_${n}"><span ><a href="javascript:nm_mostra_img('/scriptcase/tmp/${foto}g.jpg', 421, 480)"><img border="0" src="/scriptcase/tmp/${foto}c.jpg"/></a></span></span>
</TD></tr><tr><TD class="scGridFieldOddVert css_descripcioncodigo_grid_line" NOWRAP>
<span id="id_sc_field_descripcioncodigo_${n}"><span >C\u00f3d.: ${cod}</span></span>
</TD></tr><tr><TD class="scGridFieldOddVert css_descripcioncatalogo_grid_line">
<a href="javascript:nm_gp_submit5('/DyG/form_dbo_ArticulosJB/', '/DyG/CatalogoArticulos/', '@SC_par@1@SC_par@x', '_self')" class="scGridFieldOddLink"> <span id="id_sc_field_descripcioncatalogo_${n}" style="background-color:;">${nombre} </span></a>
</TD></tr><tr><TD class="scGridFieldOddVert css_precioventa_grid_line" NOWRAP>
<span id="id_sc_field_precioventa_${n}"><span >P. Lista: $ ${precio}</span></span>
</TD></tr><tr><TD><span id="id_sc_field_formcantidad_${n}"><span > <form action='../AgregaArticuloCarroDyG/AgregaArticuloCarroDyG.php?Cod_Articulo=${Number(cod)}&Cantidad=0'>Cantidad:</form></span></span></TD>`;
const CATALOGO = `<html><body><table>${tarjeta(1, "014844", "CASITA DE MU\u00d1ECAS DE PRUEBA 128", "33 252,48", "sc_fot_foto_11abc")}${tarjeta(2, "050445", "BINGO 2734 DITOYS", "12 349,12", "sc_fot_foto_13abc")}</table></body></html>`;
const LOGIN = `<form name="F1" method="post" action="./"><input type="hidden" name="nm_form_submit" value="1">
<input type="hidden" name="nmgp_opcao" value=""><input type="hidden" name="script_case_init" value="1234">
<input type="hidden" name="csrf_token" value="tok-de-prueba"><input type="text" name="login" value=""><input type="password" name="pswd" value=""></form>`;

const latin1 = (t: string) => new Uint8Array([...t].map((c) => c.charCodeAt(0) & 0xff));

describe("web de DyG", () => {
  test("códigos y precios", () => {
    expect(codigoDyg("014844")).toBe("14844");
    expect(codigoWebDyg("14844")).toBe("014844");
    expect(precioDyg("P. Lista: $ 33 252,48")).toBe(33252.48);
    expect(precioDyg("P. Lista: $ 8 280,00")).toBe(8280);
  });

  test("lee el catálogo: código sin ceros, nombre, lista y la foto grande", () => {
    const a = leerCatalogoDyg(CATALOGO, "https://dyg.example");
    expect(a.map((x) => [x.codigo, x.nombre, x.precioLista, x.fotos[0], x.fuente])).toEqual([
      ["14844", "CASITA DE MUÑECAS DE PRUEBA 128", 33252.48, "https://dyg.example/scriptcase/tmp/sc_fot_foto_11abcg.jpg", "dyg"],
      ["50445", "BINGO 2734 DITOYS", 12349.12, "https://dyg.example/scriptcase/tmp/sc_fot_foto_13abcg.jpg", "dyg"],
    ]);
    expect(a[0]!.barras).toEqual([]);
  });

  test("lee un catálogo grande rápido y en orden", () => {
    const html = `<table>${Array.from({ length: 3000 }, (_, i) => tarjeta(i + 1, String(10000 + i).padStart(6, "0"), `ARTICULO ${i}`, "1 000,00", `f${i}`)).join("")}</table>`;
    const t0 = performance.now();
    const a = leerCatalogoDyg(html);
    expect(performance.now() - t0).toBeLessThan(2000);
    expect(a).toHaveLength(3000);
    expect(a[2999]).toMatchObject({ codigo: "12999", nombre: "ARTICULO 2999" });
    expect(a[2999]!.fotos[0]).toContain("/scriptcase/tmp/f2999g.jpg");
  });

  test("el formulario va en ISO-8859-1 (la Ñ como la manda el navegador)", () => {
    expect(formularioLatin1({ search_fld: "MUÑECA BEBÉ" })).toBe("search_fld=MU%D1ECA+BEB%C9");
    expect(formularioLatin1({ a: "x&y=z" })).toBe("a=x%26y%3Dz");
  });

  test("toma los campos ocultos del formulario de entrada", () => {
    expect(camposLoginDyg(LOGIN)).toMatchObject({ csrf_token: "tok-de-prueba", script_case_init: "1234", nm_form_submit: "1" });
    expect(camposLoginDyg("<html>otra cosa</html>")).toBeNull();
  });

  test("entra (manda usuario, clave y csrf con la cookie) y busca por código", async () => {
    const pedidos: { url: string; metodo: string; cuerpo: string; cookie: string | null }[] = [];
    const falso = async (url: string, init?: RequestInit) => {
      const h = new Headers(init?.headers);
      pedidos.push({ url, metodo: init?.method ?? "GET", cuerpo: String(init?.body ?? ""), cookie: h.get("Cookie") });
      const u = new URL(url);
      if (u.pathname === "/DyG/app_Login/" && (init?.method ?? "GET") === "GET") {
        return new Response(latin1(LOGIN), { headers: { "Set-Cookie": "PHPSESSID=s1; path=/; HttpOnly" } });
      }
      if (u.pathname === "/DyG/app_Login/") return new Response(null, { status: 302, headers: { Location: "/DyG/MenuIntranet/" } });
      if (u.pathname === "/DyG/MenuIntranet/") return new Response(latin1("<html>menu</html>"));
      if (u.pathname.endsWith("CatalogoArticulos.php")) {
        const q = new URLSearchParams(String(init?.body)).get("search_fld");
        return new Response(latin1(q === "014844" ? CATALOGO : "<html></html>"));
      }
      return new Response("no", { status: 404 });
    };
    const s = new SesionDyg(falso, "https://dyg.example");
    await s.entrar("usuario-prueba", "clave-prueba");
    const login = pedidos.find((p) => p.metodo === "POST" && p.url.endsWith("/DyG/app_Login/"))!;
    const campos = new URLSearchParams(login.cuerpo);
    expect(campos.get("login")).toBe("usuario-prueba");
    expect(campos.get("pswd")).toBe("clave-prueba");
    expect(campos.get("csrf_token")).toBe("tok-de-prueba");
    expect(campos.get("nmgp_opcao")).toBe("alterar");
    expect(login.cookie).toBe("PHPSESSID=s1");

    expect((await s.articulo("14844"))?.nombre).toBe("CASITA DE MUÑECAS DE PRUEBA 128");
    expect(await s.articulo("99999")).toBeNull();
    expect(pedidos.at(-1)!.cookie).toBe("PHPSESSID=s1");
  });
});
