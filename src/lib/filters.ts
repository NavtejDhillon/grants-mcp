// Builders for PostgREST filter strings used inside .or(...). Values are
// double-quoted so braces, quotes and backslashes cannot reach the filter
// grammar. Free text is not sent to the database at all: see match.ts.

export function quoteValue(value: string): string {
  return `"${value.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`;
}

/** Funders with no region list, an empty one, or a nationwide tag fund anywhere. */
export function regionOr(slug: string, column = "eligible_regions"): string {
  return [
    `${column}.cs.{${quoteValue(slug)}}`,
    `${column}.cs.{national}`,
    `${column}.cs.{nationwide}`,
    `${column}.cs.{new-zealand}`,
    `${column}.eq.{}`,
    `${column}.is.null`,
  ].join(",");
}

export function orgTypeOr(value: string): string {
  return `eligible_types.cs.{${quoteValue(value)}},eligible_types.eq.{},eligible_types.is.null`;
}
