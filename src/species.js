const wikiCache = new Map();
const taxonCache = new Map();

let catalogPromise;

export function loadCatalog() {
  if (!catalogPromise) {
    catalogPromise = Promise.all([
      fetch("/data/birdnet-labels.json").then((r) => r.json()),
      fetch("/data/birdnet-info.json").then((r) => r.json()),
      fetch("/data/bird-photo-labels.json").then((r) => r.json()),
      fetch("/data/geomodel-labels.txt").then((r) => r.text()),
    ]).then(([labels, info, photo, geoText]) => {
      const byScientific = new Map();
      labels.species.forEach((row, index) => {
        byScientific.set(row[0].toLowerCase(), {
          index,
          scientific: row[0],
          common: row[1],
          group: row[2],
          ebird: row[4] || "",
          geoIndex: labels.geoIndex[index],
          inatId: info[index]?.[0] || null,
        });
      });
      return {
        labels,
        info,
        photoLabels: photo.labels,
        backgroundIndex: photo.background_class_index ?? 964,
        byScientific,
        geoCount: geoText.trim().split("\n").length,
      };
    });
  }
  return catalogPromise;
}

export function speciesByScientific(catalog, scientific) {
  return catalog.byScientific.get(String(scientific || "").toLowerCase()) || null;
}

export async function enrichSpecies(species) {
  const [wiki, taxon] = await Promise.all([
    lookupWiki(species.common, species.scientific),
    species.inatId ? lookupTaxon(species.inatId) : Promise.resolve(null),
  ]);
  return {
    ...species,
    description:
      wiki?.extract ||
      taxon?.wikipedia_summary?.replace(/<[^>]+>/g, "") ||
      `${species.common} (${species.scientific}) is a bird species. A short field description was not available for this result.`,
    photoUrl: taxon?.default_photo?.medium_url || wiki?.thumbnail || "",
    photoCredit: taxon?.default_photo?.attribution || wiki?.credit || "",
    wikiUrl: wiki?.url || taxon?.wikipedia_url || "",
  };
}

async function lookupWiki(common, scientific) {
  const key = (common || scientific || "").toLowerCase();
  if (!key) return null;
  if (wikiCache.has(key)) return wikiCache.get(key);
  const titles = [common, scientific].filter(Boolean);
  for (const title of titles) {
    try {
      const res = await fetch(`https://en.wikipedia.org/api/rest_v1/page/summary/${encodeURIComponent(title)}`);
      if (!res.ok) continue;
      const data = await res.json();
      if (data.type === "disambiguation") continue;
      const found = {
        extract: data.extract || "",
        thumbnail: data.thumbnail?.source || data.originalimage?.source || "",
        url: data.content_urls?.desktop?.page || "",
        credit: "Wikipedia",
      };
      wikiCache.set(key, found);
      return found;
    } catch {
      // Keep going; a missing description should not block identification.
    }
  }
  wikiCache.set(key, null);
  return null;
}

async function lookupTaxon(id) {
  if (taxonCache.has(id)) return taxonCache.get(id);
  try {
    const res = await fetch(`https://api.inaturalist.org/v1/taxa/${id}`);
    if (!res.ok) throw new Error("taxon lookup failed");
    const data = await res.json();
    const taxon = data.results?.[0] || null;
    taxonCache.set(id, taxon);
    return taxon;
  } catch {
    taxonCache.set(id, null);
    return null;
  }
}

export function placeholderArt(common) {
  const label = encodeURIComponent(common || "Bird");
  return `data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 320 210'><rect width='320' height='210' fill='%23dfe8df'/><text x='160' y='112' text-anchor='middle' font-family='Georgia' font-size='22' fill='%231e4634'>${label}</text></svg>`;
}
