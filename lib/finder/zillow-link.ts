/** Zillow's search for an address: what "See on Zillow" opens, and the first page the browser button reads for a home. */
export function zillowSearchUrl(address: string): string {
  const slug = address.replace(/[#,]/g, " ").trim().replace(/\s+/g, "-");
  return `https://www.zillow.com/homes/${encodeURIComponent(slug)}_rb/`;
}
