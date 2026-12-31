// Tipos de la base de datos.
// Se pueden regenerar desde la base real con:  npm run db:tipos
// (mientras tanto, se mantienen a mano y deben coincidir con supabase/migrations)

export type Json = string | number | boolean | null | { [key: string]: Json | undefined } | Json[];

type Tabla<Row, Requeridos extends keyof Row = never> = {
  Row: Row;
  Insert: Partial<Row> & Pick<Row, Requeridos>;
  Update: Partial<Row>;
  Relationships: [];
};

export type Disponibilidad = "disponible" | "pocas" | "agotado";
export type EstadoProducto = "borrador" | "publicado" | "archivado";
export type Rol = "empleado" | "admin";
export type EstadoPerfil = "pendiente" | "activo" | "bloqueado";
export type TipoCodigo = "barras" | "proveedor" | "legado";

export type Producto = {
  id: string;
  sku: string;
  nombre: string;
  slug: string;
  descripcion: string | null;
  variantes: string | null;
  categoria_id: number;
  marca_id: number | null;
  proveedor_id: number | null;
  precio: number | null;
  precio_anterior: number | null;
  mostrar_precio: boolean;
  en_oferta: boolean;
  estado: EstadoProducto;
  disponibilidad: Disponibilidad;
  controla_stock: boolean;
  nuevo_hasta: string | null;
  edad_desde_meses: number | null;
  edad_hasta_meses: number | null;
  busqueda: string;
  creado: string;
  actualizado: string;
  creado_por: string | null;
  actualizado_por: string | null;
}

export type Codigo = {
  codigo: string;
  producto_id: string;
  tipo: TipoCodigo;
  proveedor_id: number | null;
  creado: string;
  creado_por: string | null;
}

export type Imagen = {
  id: string;
  producto_id: string;
  ruta_thumb: string;
  ruta_full: string;
  orden: number;
  ancho: number | null;
  alto: number | null;
  creado: string;
  creado_por: string | null;
}

export type Categoria = { id: number; nombre: string; slug: string; orden: number; activa: boolean }
export type Marca = { id: number; nombre: string; slug: string; activa: boolean; creado: string }
export type Proveedor = { id: number; nombre: string; contacto: string | null; activo: boolean; creado: string }
export type Etiqueta = { id: number; nombre: string; slug: string; visible: boolean }

export type Perfil = {
  id: string;
  email: string | null;
  nombre: string;
  avatar_url: string | null;
  rol: Rol;
  estado: EstadoPerfil;
  creado: string;
  actualizado: string;
}

export type Historial = {
  id: number;
  fecha: string;
  usuario_id: string | null;
  usuario: string;
  tabla: string;
  registro_id: string | null;
  producto_id: string | null;
  accion: "alta" | "edicion" | "baja";
  etiqueta: string | null;
  cambios: Json | null;
}

export type HistorialPrecio = {
  id: number;
  producto_id: string;
  fecha: string;
  precio_antes: number | null;
  precio_nuevo: number | null;
  ajuste_id: number | null;
  usuario_id: string | null;
}

export type ProductoPrivado = { producto_id: string; costo: number | null; notas: string | null; actualizado: string }

type FilaNota = { id: number; producto_id: string; texto: string; creado: string; creado_por: string | null; tomada_en: string | null; tomada_por: string | null; resuelta_en: string | null; resuelta_por: string | null }
/** Nota interna de un artículo, como un ticket: cualquiera del personal la toma y la resuelve. `resuelta_en` null = pendiente. */
export type NotaArticulo = Omit<FilaNota, "resuelta_por"> & { sku: string; nombre: string; ruta_thumb: string | null; escribio: string | null; tomo: string | null; resolvio: string | null }

export type ItemCatalogo = {
  id: string;
  sku: string;
  slug: string;
  nombre: string;
  categoria: string;
  categoria_slug: string;
  marca: string | null;
  marca_slug: string | null;
  precio: number | null;
  precio_anterior: number | null;
  en_oferta: boolean;
  es_nuevo: boolean;
  disponibilidad: Disponibilidad;
  agotado: boolean;
  edad_desde_meses: number | null;
  edad_hasta_meses: number | null;
  ruta_thumb: string | null;
  ruta_full: string | null;
  busqueda: string;
  actualizado: string;
  creado: string;
}

export type FichaProducto = ItemCatalogo & {
  descripcion: string | null;
  variantes: string | null;
  imagenes: { thumb: string; full: string; ancho: number | null; alto: number | null }[];
  etiquetas: string[];
  /** Imagen para la vista previa del link (tarjetas/…jpg); null si todavía no se hizo. */
  tarjeta: string | null;
}

export type ItemLista = {
  codigo: string;
  nombre: string;
  categoria: string | null;
  marca: string | null;
  proveedor_id: number;
  proveedor: string;
  costo: number | null;
  precio_sugerido: number | null;
  ya_cargado: boolean;
}

export type ResultadoCodigo =
  | { tipo: "producto"; producto_id: string }
  | { tipo: "lista"; item: Omit<ItemLista, "ya_cargado"> }
  | { tipo: "nada"; codigo?: string };

export type Database = {
  public: {
    Tables: {
      registro: Tabla<FilaRegistro, "nivel" | "origen" | "evento" | "mensaje">;
      productos: Tabla<Producto, "nombre" | "categoria_id">;
      codigos: Tabla<Codigo, "codigo" | "producto_id" | "tipo">;
      imagenes: Tabla<Imagen, "producto_id" | "ruta_thumb" | "ruta_full">;
      categorias: Tabla<Categoria, "nombre">;
      marcas: Tabla<Marca, "nombre">;
      proveedores: Tabla<Proveedor, "nombre">;
      etiquetas: Tabla<Etiqueta, "nombre">;
      producto_etiquetas: Tabla<{ producto_id: string; etiqueta_id: number }, "producto_id" | "etiqueta_id">;
      perfiles: Tabla<Perfil, "id">;
      historial: Tabla<Historial, "usuario" | "tabla" | "accion">;
      historial_precios: Tabla<HistorialPrecio, "producto_id">;
      productos_privado: Tabla<ProductoPrivado, "producto_id">;
      notas_articulo: Tabla<FilaNota, "producto_id" | "texto">;
      config: Tabla<{ clave: string; valor: Json; descripcion: string | null }, "clave" | "valor">;
      ajustes_precio: Tabla<AjustePrecio, "descripcion" | "criterio" | "porcentaje">;
      formas_pago: Tabla<{ id: number; nombre: string; recargo: number; cuotas: number; orden: number; activa: boolean }, "nombre">;
      codigos_no_encontrados: Tabla<{ codigo: string; veces: number; ultima_vez: string }, "codigo">;
      tarjetas: Tabla<{ producto_id: string; ruta: string; firma: string; creada: string }, "producto_id" | "ruta" | "firma">;
      gift_cards: Tabla<GiftCard, "codigo" | "monto" | "vence">;
      temporadas: Tabla<import("@/lib/prediccion").Temporada, "clave" | "nombre" | "desde" | "hasta" | "pedir_desde" | "pedir_hasta">;
      temporada_reglas: Tabla<{ id: number; clave: string; categoria_id: number | null; palabra: string | null }, "clave">;
      articulo_temporada: Tabla<{ producto_id: string; clave: string; va: boolean }, "producto_id" | "clave" | "va">;
      articulo_compra: Tabla<{ producto_id: string; viene_de_a: number | null; no_pedir: boolean }, "producto_id">;
      tendencias: Tabla<{ id: number; palabra: string; nota: string | null; hasta: string; creada: string; creada_por: string | null }, "palabra">;
      marcas_fabricante: Tabla<{ proveedor_id: number; fabricante: string; marca_id: number | null; actualizado: string }, "proveedor_id" | "fabricante">;
    };
    Views: {
      v_catalogo: { Row: ItemCatalogo; Relationships: [] };
      v_producto: { Row: FichaProducto; Relationships: [] };
      v_outlet: { Row: ItemOutletWeb; Relationships: [] };
      v_web: { Row: { temporada: Json | null; aviso: Json | null }; Relationships: [] };
      v_categorias: { Row: { id: number; nombre: string; slug: string; orden: number; cantidad: number }; Relationships: [] };
      v_marcas: { Row: { slug: string; nombre: string; cantidad: number }; Relationships: [] };
    };
    Functions: {
      guardar_producto: { Args: { datos: Json }; Returns: { id: string; sku: string; fotos_quitadas: string[] } };
      es_staff: { Args: Record<string, never>; Returns: boolean };
      fotos_sin_marca: { Args: { p_limite?: number }; Returns: { total: number; rutas: string[] } };
      marcar_foto: { Args: { p_ruta: string }; Returns: number };
      unir_marcas: { Args: { p_destino: number; p_origenes: number[] }; Returns: number };
      buscar_codigo: { Args: { p_codigo: string }; Returns: ResultadoCodigo };
      buscar_en_listas: { Args: { p_texto: string; p_limite?: number }; Returns: ItemLista[] };
      cambiar_productos: { Args: { p_ids: string[]; p_cambios: Json }; Returns: number };
      vincular_proveedor: { Args: { p_proveedor: number; p_items: Json }; Returns: { vinculados: number; barras: number; marcas: number; ocupados: { codigo: string; producto_id: string; de: { id: string; sku: string; nombre: string } }[] } };
      crear_marcas: { Args: { p_nombres: string[] }; Returns: number[] };
      sin_foto_para_revisar: { Args: Record<string, never>; Returns: { id: string; codigos: string[] | null }[] };
      guardar_revision_fotos: { Args: { p_revisados: string[]; p_encontrados: Json }; Returns: number };
      fotos_disponibles: { Args: Record<string, never>; Returns: { revisado: string | null; articulos: import("@/lib/proveedores/revisarFotos").FotoDisponible[] } };
      descartar_foto_proveedor: { Args: { p_producto: string }; Returns: undefined };
      articulos_para_proveedor: { Args: { p_proveedor: number }; Returns: import("@/lib/proveedores/cruce").Nuestro[] };
      actualizar_costos: { Args: { p_items: Json }; Returns: { costos: number; precios: number } };
      precios_sugeridos: { Args: { p_costos: number[] }; Returns: (number | null)[] };
      codigos_etiqueta: { Args: { p_productos: string[] }; Returns: { producto_id: string; codigo: string; nuevo: boolean }[] };
      agregar_variantes: { Args: { p_items: Json }; Returns: number };
      resumen_panel: {
        Args: Record<string, never>;
        Returns: { publicados: number; borradores: number; archivados: number; agotados: number; sin_foto: number; sin_marca: number; hoy: number };
      };
      precio_sugerido: { Args: { p_costo: number }; Returns: number | null };
      registrar_evento: { Args: { p: Json }; Returns: undefined };
      latido: {
        Args: { p_sesion: string; p_ruta: string; p_nueva: boolean; p_movil?: boolean | null; p_origen?: string | null };
        Returns: undefined;
      };
      visitas_panel: { Args: { p_dias?: number }; Returns: VisitasPanel };
      fotos_sin_uso: { Args: { p_rutas: string[] }; Returns: string[] };
      ajustar_precios: {
        Args: { p_criterio: Json; p_porcentaje: number; p_redondeo?: number | null; p_tambien_costo?: boolean; p_aplicar?: boolean };
        Returns: ResultadoAjuste;
      };
      revertir_ajuste: { Args: { p_ajuste: number }; Returns: { revertidos: number; respetados: number } };
      posibles_repetidos: { Args: { p_nombre: string; p_excluir?: string | null; p_limite?: number }; Returns: FichaCorta[] };
      fotos_parecidas: { Args: { p_huellas: string[]; p_excluir?: string | null; p_limite?: number }; Returns: FichaCorta[] };
      guardar_huellas: { Args: { p_datos: Json }; Returns: number };
      fotos_sin_huella: { Args: { p_limite?: number }; Returns: { total: number; rutas: string[] } };
      pares_repetidos: { Args: { p_limite?: number }; Returns: { total: number; pares: ParRepetido[] } };
      descartar_repetido: { Args: { p_a: string; p_b: string }; Returns: undefined };
      unir_productos: { Args: { p_queda: string; p_sale: string }; Returns: { sku: string; archivado: string } };
      redireccion_producto: { Args: { p_sku: string }; Returns: { sku: string; slug: string } | null };
      pendientes_revision: { Args: { p_dias?: number; p_limite?: number }; Returns: { total: number; items: ItemRevision[] } };
      marcar_revisado: { Args: { p_ids: string[] }; Returns: number };
      datos_faltantes: { Args: { p_limite?: number }; Returns: Partial<Record<GrupoFaltante, { total: number; items: ItemSimple[] }>> };
      consulta_mostrador: { Args: { p_codigo: string }; Returns: ConsultaMostrador | null };
      registrar_venta: { Args: { p_forma_pago: number; p_items: Json }; Returns: { id: number; total: number } };
      cobrar: { Args: { p: Json }; Returns: { id: number; total: number; vuelto: number; gift_monto: number } };
      fiados_lista: { Args: Record<string, never>; Returns: { dias: number; personas: PersonaFiado[] } };
      fiados_avisos: { Args: Record<string, never>; Returns: { dias: number; cantidad: number; total: number } };
      fiado_cuenta: { Args: { p_persona: number }; Returns: MovimientoFiado[] };
      guardar_persona_fiado: { Args: { p: Json }; Returns: number };
      archivar_persona_fiado: { Args: { p_persona: number; p_archivar: boolean }; Returns: null };
      posponer_aviso_fiado: { Args: { p_persona: number; p_dias: number }; Returns: null };
      anotar_fiado: { Args: { p_persona: number; p_monto: number; p_detalle?: string | null }; Returns: number };
      pagar_fiado: { Args: { p_persona: number; p_monto: number; p_forma_pago: string; p_detalle?: string | null }; Returns: number };
      anular_movimiento_fiado: { Args: { p_id: number }; Returns: null };
      crear_gift_cards: { Args: { p: Json }; Returns: GiftCard[] };
      consultar_gift_card: { Args: { p_codigo: string }; Returns: GiftValida };
      anular_gift_card: { Args: { p_id: number }; Returns: null };
      anular_venta: { Args: { p_id: number }; Returns: null };
      ventas_del_dia: { Args: { p_dia?: string | null }; Returns: VentasDelDia };
      ventas_periodo: { Args: { p_desde: string; p_hasta: string }; Returns: VentasPeriodo };
      notas_lista: { Args: { p_resueltas?: boolean; p_producto?: string }; Returns: NotaArticulo[] };
      cambiar_nota: { Args: { p_id: number; p_accion: "tomar" | "soltar" | "resolver" | "reabrir" }; Returns: undefined };
      guardados_lista: { Args: { p_cerrados?: boolean }; Returns: Guardado[] };
      guardados_resumen: { Args: Record<string, never>; Returns: { abiertos: number; hoy: number; vencidos: number } };
      guardados_de_producto: { Args: { p_producto: string }; Returns: number };
      guardar_guardado: { Args: { p: Json }; Returns: number };
      actualizar_precios_guardado: { Args: { p_id: number }; Returns: null };
      cambiar_guardado: { Args: { p_id: number; p_accion: string; p_pagado?: boolean; p_fiado?: boolean }; Returns: null };
      guardar_renglones_factura: { Args: { p_factura: number; p_renglones: Json }; Returns: number };
      controles_lista: { Args: Record<string, never>; Returns: ListaControles };
      control_ver: { Args: { p_id: number }; Returns: Control | null };
      abrir_control: { Args: { p_facturas: number[] }; Returns: number };
      control_leer: { Args: { p_id: number; p_codigo: string; p_cantidad?: number }; Returns: ResultadoLectura };
      control_sumar: { Args: { p_id: number; p_clave: string; p_cantidad?: number; p_fallado?: boolean; p_nota?: string | null; p_codigo?: string | null; p_ya_contada?: boolean }; Returns: Anotado };
      control_asignar: { Args: { p_id: number; p_codigo: string; p_clave: string }; Returns: Anotado };
      control_deshacer: { Args: { p_id: number; p_lectura?: number | null }; Returns: null };
      control_datos: { Args: { p_id: number; p: Json }; Returns: null };
      cambiar_control: { Args: { p_id: number; p_accion: "terminar" | "reabrir" | "descartar" }; Returns: null };
      outlet_lista: { Args: { p_cerrados?: boolean; p_producto?: string | null }; Returns: ItemOutlet[] };
      guardar_outlet: { Args: { p: Json }; Returns: { id: number; codigo: string } };
      cambiar_outlet: { Args: { p_id: number; p_accion: "retirar" | "volver"; p_motivo?: string | null }; Returns: null };
      pedido_datos: { Args: { p_temporada?: number | null }; Returns: import("@/lib/prediccion").DatosPedido };
      en_alza: { Args: Record<string, never>; Returns: EnAlza };
      armar_pedido: { Args: { p: Json }; Returns: number };
      cambiar_pedido: { Args: { p_id: number; p_estado: EstadoPedido }; Returns: null };
      pedidos_lista: { Args: Record<string, never>; Returns: PedidoArmado[] };
      temporada_balance: { Args: { p_temporada: number }; Returns: BalanceTemporada };
      guardar_web: { Args: { p_temporada: Json; p_aviso: Json }; Returns: null };
      enviar_cartita: { Args: { p_deseos: Json }; Returns: null };
      resumen_cartitas: { Args: { p_dias?: number }; Returns: ResumenCartitas };
      cartitas_detalle: { Args: { p_dias?: number }; Returns: DetalleCartitas };
      tarjetas_pendientes: {
        Args: { p_ids?: string[] | null; p_limite?: number };
        Returns: { total: number; items: { id: string; sku: string; ruta_full: string; firma: string }[] };
      };
      guardar_tarjetas: { Args: { p_datos: Json }; Returns: string[] };
      analizar_factura: { Args: { p_proveedor: string; p_numero: string | null; p_articulos: Json }; Returns: AnalisisFactura };
      cargar_factura: { Args: { p_datos: Json }; Returns: ResultadoCargaFactura };
      buscar_catalogo: {
        Args: { p_q?: string | null; p_categoria?: string | null; p_marca?: string | null; p_filtro?: string | null; p_desde?: number; p_cantidad?: number };
        Returns: ResultadoBusqueda;
      };
    };
    Enums: Record<string, never>;
    CompositeTypes: Record<string, never>;
  };
}

/** Resultado de buscar_catalogo: `exactos` cuenta los que coinciden tal cual; `corregida` es la búsqueda corregida. */
export type ResultadoBusqueda = { total: number; exactos: number; items: ItemCatalogo[]; corregida: string | null };

export type AjustePrecio = {
  id: number; fecha: string; usuario_id: string | null; descripcion: string; criterio: Json;
  porcentaje: number; redondeo: number; cantidad: number; revertido: boolean;
};
export type ItemAjuste = {
  id: string; sku: string; nombre: string; estado: EstadoProducto;
  precio_antes: number | null; precio_nuevo: number | null; costo_antes: number | null; costo_nuevo: number | null;
};
export type ResultadoAjuste = { cantidad: number; redondeo: number; items: ItemAjuste[]; ajuste_id: number | null };

export type ItemSimple = { id: string; sku: string; nombre: string; ruta_thumb: string | null };
export type ItemRevision = ItemSimple & { disponibilidad: Disponibilidad; precio: number | null; ultima_vez: string };
export type GrupoFaltante = "sin_foto" | "sin_precio" | "sin_marca" | "nombre_corto" | "en_varios" | "oferta_sin_antes" | "agotado_viejo";

export type FichaCorta = {
  id: string; sku: string; nombre: string; estado: EstadoProducto; disponibilidad: Disponibilidad;
  precio: number | null; marca: string | null; ruta_thumb: string | null; codigos: string[];
};
export type ParRepetido = { a: FichaCorta; b: FichaCorta; motivos: ("nombre" | "foto")[]; puntaje: number };

/** Resultado de analizar_factura: qué pasa con cada código de la factura. */
export type ItemFacturaExiste = {
  codigo: string; estado: "existe"; producto: FichaCorta & { costo: number | null }; precio_sugerido: number | null;
};
export type ItemFacturaNuevo = {
  codigo: string; estado: "nuevo" | "parecido"; parecidos: (FichaCorta & { parecido: number })[];
  en_lista: boolean; categoria_id: number; marca_id: number | null; precio_sugerido: number | null;
  /** (de analizarConProveedor) el código es de un artículo de otro proveedor: hay que elegir si es el mismo */
  de_otro_proveedor?: { producto_id: string; proveedor: string };
};
export type ItemFactura = ItemFacturaExiste | ItemFacturaNuevo;
export type AnalisisFactura = {
  proveedor_id: number;
  ya_cargada: { fecha: string; usuario: string | null; creados: number } | null;
  items: ItemFactura[];
};
export type ResultadoCargaFactura = {
  creados: { id: string; sku: string; nombre: string }[]; vinculados: number; costos: number; barras?: number; factura_id?: number;
  /** (de la pantalla) artículos a los que se les anotaron modelos, y lo que llegó, para imprimir etiquetas */
  /** (de la pantalla) se guardaron los renglones: se puede controlar escaneando */
  controlable?: boolean;
  modelos?: number; etiquetas?: { id: string; cantidad: number }[];
  /** lo que se trajo de la web del proveedor (Coronel) */
  web?: { proveedor: string; encontrados: number; noEncontrados: string[]; barras: number; ocupados: number; fotos: number; fotosFallidas: number; marcas: number; marcasNuevas: string[] } | null;
};

export type DetalleCartitas = {
  total: number;
  textos: { texto: string; veces: number }[];
  articulos: { id: string; sku: string; nombre: string; disponibilidad: Disponibilidad; estado: EstadoProducto; precio: number | null; marca: string | null; categoria: string | null; veces: number }[];
};
export type ResumenCartitas = {
  total: number;
  /** Lo que escribieron (no está en el catálogo): para pedirlo al proveedor */
  textos: { texto: string; veces: number }[];
  articulos: { id: string; sku: string; nombre: string; ruta_thumb: string | null; veces: number }[];
};

/** Artículos guardados para un cliente. `precio` es el del día en que se guardó; `precio_hoy`, el actual. */
export type Guardado = {
  id: number; nombre: string; telefono: string | null; nota: string | null; hasta: string | null; pagado: boolean; fiado: boolean; fotos: string[];
  estado: "guardado" | "entregado" | "cancelado"; creado: string; cerrado_en: string | null; quien: string | null; cerro: string | null;
  items: { id: number; producto_id: string | null; sku: string | null; nombre: string; precio: number | null; precio_fecha: string; cantidad: number; precio_hoy: number | null; ruta_thumb: string | null; outlet_id: number | null }[];
};

/** Lo que ve el mostrador al escanear: precio REAL de venta (nunca el costo). */
export type ConsultaMostrador =
  | { encontrado: false; codigo: string }
  | {
      encontrado: true; codigo: string; id: string; sku: string; nombre: string; marca: string | null;
      precio: number | null; precio_anterior: number | null; en_oferta: boolean;
      disponibilidad: Disponibilidad; estado: string; ruta_thumb: string | null; ruta_full: string | null;
      /** Se escaneó una etiqueta de outlet: esa unidad, con su precio. */
      outlet: { id: number; precio: number; falla: string; quedan: number } | null;
      /** Se escaneó el artículo común y además hay unidades en outlet. */
      outlet_hay: { unidades: number; desde: number } | null;
    };

/** Controlar boleta: un artículo de la factura con lo que ya se contó. `llego` incluye los fallados. */
export type ItemControl = {
  clave: string; producto_id: string | null; renglon_id: number | null; codigo: string | null; nombre: string; sku: string | null; ruta_thumb: string | null;
  con_barras: boolean; pedida: number; llego: number; fallados: number; falla: string | null; costo: number | null;
  facturas: { numero: string | null; cantidad: number }[]; ultima: number | null;
};
export type DeMas = { clave: string; producto_id: string; nombre: string; sku: string; ruta_thumb: string | null; llego: number; fallados: number; falla: string | null };
export type Lectura = { id: number; clave: string; codigo: string | null; nombre: string; cantidad: number; fallado: boolean; ya_contada: boolean; fecha: string; quien: string | null };
export type Control = {
  id: number; proveedor: string; recibido: string; bultos_dice: number | null; bultos: number | null; nota: string | null; fotos: string[];
  creado: string; abrio: string | null; cerrado_en: string | null; cerro: string | null; primera: string | null; ultima: string | null; contaron: string[];
  facturas: { id: number; numero: string | null; fecha: string }[]; items: ItemControl[]; de_mas: DeMas[]; lecturas: Lectura[];
};
export type Anotado = { resultado: "falta" | "completo" | "de_mas" | "no_figura"; clave: string; nombre: string; pedida: number; llego: number };
export type ResultadoLectura = Anotado | { resultado: "desconocido"; codigo: string };
export type ListaControles = {
  sin_controlar: { id: number; proveedor_id: number; proveedor: string; numero: string | null; fecha: string; articulos: number; unidades: number }[];
  controles: {
    id: number; proveedor: string; recibido: string; creado: string; cerrado_en: string | null; facturas: (string | null)[];
    pedidas: number; llegaron: number; faltan: number; fallados: number; de_mas: number;
  }[];
};

export type FotoOutlet = { thumb: string; full: string };
/** Unidades con falla que se venden más baratas, con su propio código y etiqueta. */
export type ItemOutlet = {
  id: number; codigo: string; producto_id: string; sku: string; nombre: string; precio_normal: number | null; publicado: boolean; ruta_thumb: string | null;
  falla: string; precio: number; cantidad: number; vendidas: number; fotos: FotoOutlet[]; en_web: boolean; creado: string; quien: string | null;
  retirado_en: string | null; motivo: string | null;
};
/** Lo que ve el cliente en la sección Outlet. */
export type ItemOutletWeb = {
  id: number; sku: string; slug: string; nombre: string; marca: string | null; categoria: string; categoria_slug: string;
  precio: number; precio_normal: number | null; falla: string; fotos: FotoOutlet[]; ruta_thumb: string | null; quedan: number; creado: string;
};

export type DeProveedor = { proveedor: string; codigo: string; nombre: string; costo: number | null };
export type EnAlza = {
  /** v14/w14: ventas y visitas de los últimos 14 días; v56/w56: de las 8 semanas anteriores */
  crecen: { id: string; sku: string; nombre: string; disponibilidad: Disponibilidad; ruta_thumb: string | null; v14: number; v56: number; w14: number; w56: number }[];
  tendencias: { id: number; palabra: string; nota: string | null; hasta: string; vigente: boolean; tenemos: number; proveedores: DeProveedor[] }[];
  piden: { texto: string; veces: number; proveedores: DeProveedor[] }[];
  no_encontrados: number;
};
export type EstadoPedido = "armado" | "pedido" | "recibido" | "cancelado";
export type PedidoArmado = {
  id: number; proveedor: string | null; temporada: string | null; estado: EstadoPedido; creado: string; quien: string | null;
  items: { nombre: string; codigo: string | null; costo: number | null; hay: number | null; sugerido: number; cantidad: number }[];
};
export type BalanceTemporada = {
  articulos: number; esperado: number; vendido: number;
  categorias: { categoria: string; esperado: number; vendido: number }[]; corridos: { nombre: string; esperado: number; vendido: number }[];
};

export type VentaDelDia = {
  id: number; fecha: string; forma_pago: string; recargo: number; cuotas: number; subtotal: number; total: number;
  anulada: boolean; quien: string | null;
  items: { nombre: string; sku: string | null; precio: number; cantidad: number }[];
  persona: string | null;      // a quién se le fió
  gift_card: string | null; gift_monto: number; gift_vuelto: number;
};
export type PorForma = { forma_pago: string; cantidad: number; total: number };
export type PersonaFiado = {
  id: number; nombre: string; telefono: string | null; nota: string | null; archivada: boolean;
  avisar_desde: string | null; saldo: number; desde: string | null; ultimo: string | null;
};
export type MovimientoFiado = {
  id: number; fecha: string; tipo: "fiado" | "pago"; monto: number; detalle: string | null; forma_pago: string | null;
  venta_id: number | null; anulado: boolean; quien: string | null;
};
export type GiftCard = {
  id: number; codigo: string; para: string | null; de: string | null; monto: number; vence: string; diseno: string;
  forma_pago: string | null; cobrado: number; creado: string; creado_por: string | null;
  usada_en: string | null; usada_por: string | null; anulada_en: string | null; anulada_por: string | null;
};
export type GiftValida = { codigo: string; monto: number; vence: string; para: string | null; de: string | null };
export type VentasPeriodo = {
  /** Lo que entró de verdad: sin lo fiado, con los pagos de fiados y las gift cards vendidas, menos lo devuelto. */
  caja: { total: number; ventas: number; vueltos: number };
  pagos_fiados: PorForma[]; gift_vendidas: PorForma[];
  desde: string; hasta: string; cantidad: number; total: number; unidades: number;
  por_forma: { forma_pago: string; cantidad: number; total: number }[];
  por_dia: { dia: string; cantidad: number; total: number }[];
  articulos: { nombre: string; sku: string; cantidad: number; total: number }[];
  ventas: VentaDelDia[];
};
export type VentasDelDia = {
  dia: string; cantidad: number; total: number;
  por_forma: { forma_pago: string; cantidad: number; total: number }[];
  ventas: VentaDelDia[];
};

export type PaginaVista = { ruta: string; nombre: string; n: number };
export type VisitasPanel = {
  ahora: number;
  ahora_paginas: PaginaVista[];
  hoy: { visitantes: number; paginas: number; celular: number };
  dias: { dia: string; visitantes: number; paginas: number }[];
  mas_vistos: PaginaVista[];
  paginas: PaginaVista[];
  origenes: { origen: string; n: number }[];
};

/** Un evento del registro (errores, avisos y lo que pasa solo). */
export type FilaRegistro = {
  id: number; fecha: string; nivel: "error" | "aviso" | "info"; origen: "panel" | "tienda" | "servidor" | "automatico";
  evento: string; mensaje: string; pantalla: string | null; usuario_id: string | null; usuario: string | null;
  dispositivo: string | null; version: string | null; detalle: Json | null;
};
