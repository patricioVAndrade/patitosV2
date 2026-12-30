// Qué se tocó en la ficha de un artículo y todavía no se guardó, dicho para una persona:
// «Precio Venta: $ 1.500 → $ 2.000». Lo usa el aviso de «¿Salir sin guardar?».
import { moneda } from "@/lib/formato";
import type { Disponibilidad, EstadoProducto } from "@/lib/supabase/database.types";

export interface Ficha {
  nombre: string;
  variantes: string;
  descripcion: string;
  categoriaId: number;
  marcaId: number | null;
  proveedorId: number | null;
  costo: string;
  precio: string;
  precioAnterior: string;
  mostrarPrecio: boolean;
  enOferta: boolean;
  estado: EstadoProducto;
  disponibilidad: Disponibilidad;
  nuevoHasta: string;
  edadDesde: string;
  edadHasta: string;
  codigos: string[];
  /** Escrito en el casillero de códigos, sin tocar «Agregar» */
  codigoEscrito: string;
  /** Nota interna escrita, sin tocar «Agregar nota» */
  notaEscrita: string;
  etiquetas: number[];
  /** Una clave por foto, en orden */
  fotos: string[];
}
export interface Cambio { campo: string; antes?: string; ahora: string }
type Opcion = { id: number; nombre: string };
export interface NombresFicha { categorias: Opcion[]; marcas: Opcion[]; proveedores: Opcion[]; etiquetas: Opcion[]; edades: { v: string; t: string }[] }

export const VACIO = "vacío";
const WEB: Record<EstadoProducto, string> = { publicado: "visible", borrador: "oculto", archivado: "archivado" };
const STOCK: Record<Disponibilidad, string> = { disponible: "disponible", pocas: "pocas unidades", agotado: "agotado" };

const limpio = (t: string) => t.trim().replace(/\s+/g, " ");
const corto = (t: string) => (t.length > 80 ? `${t.slice(0, 80)}…` : t);
const siNo = (v: boolean) => (v ? "sí" : "no");
const cuantas = (n: number, una: string, varias: string) => `${n} ${n === 1 ? una : varias}`;
/** «1500», «1500,00» y « 1500 » son el mismo precio. */
function importe(t: string): string {
  if (!t.trim()) return "";
  const n = Number(t.replace(",", "."));
  return Number.isFinite(n) ? moneda(n) : t.trim();
}
const fecha = (t: string) => t.split("-").reverse().join("/");

export function cambiosDeFicha(antes: Ficha, ahora: Ficha, n: NombresFicha): Cambio[] {
  const r: Cambio[] = [];
  const nombreDe = (lista: Opcion[], id: number | null) => (id === null ? "" : lista.find((x) => x.id === id)?.nombre ?? "otra");
  const comparar = (campo: string, a: string, b: string) => {
    if (a !== b) r.push({ campo, antes: a ? corto(a) : undefined, ahora: b ? corto(b) : VACIO });
  };
  const listas = (campo: string, a: string[], b: string[]) => {
    const mas = b.filter((x) => !a.includes(x));
    const menos = a.filter((x) => !b.includes(x));
    if (mas.length) r.push({ campo: `${campo} para agregar`, ahora: corto(mas.join(", ")) });
    if (menos.length) r.push({ campo: `${campo} para quitar`, ahora: corto(menos.join(", ")) });
  };

  comparar("Nombre", limpio(antes.nombre).toUpperCase(), limpio(ahora.nombre).toUpperCase());
  comparar("Precio Venta", importe(antes.precio), importe(ahora.precio));
  comparar("Precio Costo", importe(antes.costo), importe(ahora.costo));
  comparar("Oferta", siNo(antes.enOferta), siNo(ahora.enOferta));
  // sin oferta no se ve ni se guarda
  if (ahora.enOferta) comparar("Precio anterior", importe(antes.precioAnterior), importe(ahora.precioAnterior));
  comparar("Mostrar precio en la web", siNo(antes.mostrarPrecio), siNo(ahora.mostrarPrecio));
  comparar("Stock", STOCK[antes.disponibilidad], STOCK[ahora.disponibilidad]);
  comparar("En la web", WEB[antes.estado], WEB[ahora.estado]);

  const nuevas = ahora.fotos.filter((f) => !antes.fotos.includes(f)).length;
  const quitadas = antes.fotos.filter((f) => !ahora.fotos.includes(f)).length;
  if (nuevas || quitadas) {
    r.push({ campo: "Fotos", ahora: [nuevas && cuantas(nuevas, "nueva", "nuevas"), quitadas && cuantas(quitadas, "quitada", "quitadas")].filter(Boolean).join(" y ") });
  } else if (antes.fotos.join("|") !== ahora.fotos.join("|")) r.push({ campo: "Fotos", ahora: "otro orden" });

  listas("Código", antes.codigos, ahora.codigos);
  if (ahora.codigoEscrito.trim()) r.push({ campo: "Código escrito sin agregar", ahora: ahora.codigoEscrito.trim() });
  if (ahora.notaEscrita.trim()) r.push({ campo: "Nota sin agregar", ahora: corto(ahora.notaEscrita.trim()) });
  comparar("Categoría", nombreDe(n.categorias, antes.categoriaId), nombreDe(n.categorias, ahora.categoriaId));
  comparar("Marca", nombreDe(n.marcas, antes.marcaId), nombreDe(n.marcas, ahora.marcaId));
  comparar("Proveedor", nombreDe(n.proveedores, antes.proveedorId), nombreDe(n.proveedores, ahora.proveedorId));
  comparar("Colores / modelos", limpio(antes.variantes), limpio(ahora.variantes));
  comparar("Descripción", antes.descripcion.trim(), ahora.descripcion.trim());
  const edad = (v: string) => (v === "" ? "" : n.edades.find((e) => e.v === v)?.t ?? `${v} meses`);
  comparar("Edad desde", edad(antes.edadDesde), edad(ahora.edadDesde));
  comparar("Edad hasta", edad(antes.edadHasta), edad(ahora.edadHasta));
  comparar("«¡Nuevo!» hasta", fecha(antes.nuevoHasta), fecha(ahora.nuevoHasta));
  const etiquetas = (ids: number[]) => ids.map((id) => nombreDe(n.etiquetas, id));
  listas("Etiqueta", etiquetas(antes.etiquetas), etiquetas(ahora.etiquetas));
  return r;
}
