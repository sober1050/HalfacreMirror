/** Only query serialization is shared; each business API owns its endpoints. */
export function withQuery(path: string, query?: URLSearchParams): string {
  return query?.size ? `${path}?${query}` : path;
}
