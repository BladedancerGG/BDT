// `source:raid`, `source:vog`, `source:trials`… — d'où vient un objet.
//
// Module pur : il ne lit que la table générée depuis DIM et rend un prédicat
// sur deux nombres. La lecture du manifeste (objet → collection → `sourceHash`)
// est faite par `provider.tsx`, et seulement quand la requête le demande.
//
// La donnée du jeu ne nomme qu'une source précise, et dans la langue du
// manifeste ; le regroupement en familles (`raid`, `dungeon`, `ironbanner`…)
// est celui que DIM tient à la main — voir `scripts/extract-dim-sources.mjs`.

import { DIM_SOURCES } from "./sources.generated";
import { normalizeKeyword } from "./keywords";

/** Ce qu'il faut savoir d'un objet pour répondre à `source:`. */
export interface SourceSubject {
  itemHash: number;
  /** `sourceHash` de sa collection ; absent si l'objet n'en a pas */
  sourceHash?: number;
}

export type SourceTest = (subject: SourceSubject) => boolean;

interface SourceSets {
  sourceHashes: ReadonlySet<number>;
  itemHashes: ReadonlySet<number>;
}

/**
 * Mot-clé normalisé → hashes, alias compris.
 *
 * Les noms principaux passent avant les alias : un alias qui reprendrait le
 * nom d'une autre source ne doit pas la masquer. Aucun cas aujourd'hui, mais
 * la table change à chaque saison sans qu'on la relise.
 */
const SOURCES: ReadonlyMap<string, SourceSets> = (() => {
  const map = new Map<string, SourceSets>();
  const entries = Object.entries(DIM_SOURCES);

  for (const [key, source] of entries) {
    map.set(normalizeKeyword(key), {
      sourceHashes: new Set(source.sourceHashes ?? []),
      itemHashes: new Set(source.itemHashes ?? []),
    });
  }
  for (const [key, source] of entries) {
    const sets = map.get(normalizeKeyword(key));
    for (const alias of source.aliases ?? []) {
      const normalized = normalizeKeyword(alias);
      if (sets && !map.has(normalized)) map.set(normalized, sets);
    }
  }
  return map;
})();

/**
 * Toutes les valeurs qu'accepte `source:`, alias compris.
 *
 * Exportée pour l'autocomplétion, qui propose ainsi exactement ce que le
 * filtre comprend.
 */
export const SOURCE_KEYWORDS: readonly string[] = [...SOURCES.keys()].sort();

/**
 * Prédicat de `source:<valeur>`, ou `null` si la source est inconnue.
 *
 * Un objet répond s'il est nommé par la source, ou si sa collection y est
 * rattachée — les deux listes de DIM se complètent, la première rattrapant les
 * objets sans collection ou rangés sous une source trop générale.
 */
export function compileSource(value: string): SourceTest | null {
  const sets = SOURCES.get(normalizeKeyword(value));
  if (!sets) return null;

  return ({ itemHash, sourceHash }) =>
    sets.itemHashes.has(itemHash) ||
    (sourceHash !== undefined && sets.sourceHashes.has(sourceHash));
}
