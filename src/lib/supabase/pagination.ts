/**
 * PostgREST/Supabase limita cada respuesta a un máximo de filas (1,000 por
 * defecto en Supabase) aunque no se use `.limit()`. Para leer tablas grandes
 * hay que pedir páginas con `.range(from, to)` hasta recibir una página vacía.
 */
export const SUPABASE_PAGE_SIZE = 1000;

export type PageErrorLike = {
  code?: string | null;
  message?: string | null;
};

export type PageResult<T, E = PageErrorLike> = {
  data: T[] | null;
  error: E | null;
};

export type PageFetcher<T, E = PageErrorLike> = (
  from: number,
  to: number,
) => PromiseLike<PageResult<T, E>>;

/**
 * PostgREST responde 416 (`PGRST103`) cuando el offset queda más allá del
 * total de filas. En una paginación que avanza según lo recibido eso solo
 * puede pasar si el conjunto cambió entre páginas (p. ej. se borraron filas),
 * así que significa que ya no queda nada por leer.
 */
function isRangePastEndError(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    (error as PageErrorLike).code === "PGRST103"
  );
}

/**
 * Descarga todas las filas de una consulta PostgREST paginando con
 * `.range(from, to)` (0-based, ambos extremos inclusive).
 *
 * `fetchPage` debe construir una consulta NUEVA en cada llamada (con el mismo
 * `ORDER BY` total y único) y aplicar el rango recibido. El orden determinista
 * es responsabilidad del llamador: sin él, PostgREST no garantiza que las
 * páginas no se salten ni repitan filas.
 *
 * El siguiente `from` avanza según las filas realmente recibidas, no según el
 * tamaño pedido: si el servidor impone un límite menor que `pageSize` la
 * paginación sigue funcionando. Se termina cuando una página vuelve vacía.
 */
export async function fetchAllRows<T, E = PageErrorLike>(
  fetchPage: PageFetcher<T, E>,
  pageSize: number = SUPABASE_PAGE_SIZE,
): Promise<PageResult<T, E>> {
  if (!Number.isInteger(pageSize) || pageSize <= 0) {
    throw new RangeError("pageSize debe ser un entero positivo");
  }

  const rows: T[] = [];
  let from = 0;

  for (;;) {
    const { data, error } = await fetchPage(from, from + pageSize - 1);
    if (error) {
      if (from > 0 && isRangePastEndError(error)) break;
      return { data: null, error };
    }

    const page = data ?? [];
    if (page.length === 0) break;

    rows.push(...page);
    from += page.length;
  }

  return { data: rows, error: null };
}
