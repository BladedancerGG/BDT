// Génère src/lib/search/sources.generated.ts à partir de la table des sources
// de Destiny Item Manager (dépôt d2-additional-info, licence MIT).
//
//   docker compose exec app node scripts/extract-dim-sources.mjs [ref]
//
// `ref` désigne une branche, une étiquette ou un commit du dépôt (`master` par
// défaut). À relancer quand DIM met sa table à jour — typiquement à chaque
// saison ou épisode, quand de nouvelles activités apparaissent.
//
// Pourquoi recopier une table plutôt que la déduire du manifeste : celui-ci ne
// rattache un objet qu'à une **source** précise (`sourceHash` de sa
// collection : « Source : raid "Caveau de verre" »), jamais à une famille
// (`raid`, `dungeon`…), et le seul texte qui la nomme est traduit. Le
// regroupement est tenu à la main par DIM ; c'est lui que les joueurs
// connaissent sous `source:raid`.
//
// Le fichier téléchargé est du TypeScript : il n'est **pas** exécuté, mais lu
// ligne à ligne, et toute ligne d'une forme inattendue arrête le script plutôt
// que d'être ignorée — une source perdue sans bruit filtrerait faux.

import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const OUT = "src/lib/search/sources.generated.ts";

const ref = process.argv[2] ?? "master";
const URL_ =
  `https://raw.githubusercontent.com/DestinyItemManager/d2-additional-info/` +
  `${encodeURIComponent(ref)}/output/source-info-v2.ts`;

// —— Lecture ————————————————————————————————————————————————————

/** Champs d'une entrée que l'on garde ; `enteredDCV` (contenu retiré) ne filtre rien. */
const HASH_FIELDS = new Set(["sourceHashes", "itemHashes"]);
const IGNORED_FIELDS = new Set(["enteredDCV"]);

function fail(lineNo, line, why) {
  throw new Error(`ligne ${lineNo} : ${why}\n  ${line}`);
}

function parse(text) {
  const lines = text.split("\n");
  const sources = new Map();

  // Le corps commence après `} = {` (fin de l'annotation de type) et finit au
  // `};` qui précède `export default`.
  const start = lines.findIndex((line) => line.trim() === "} = {");
  if (start === -1) throw new Error("début de la table introuvable");

  let current = null; // { key, sourceHashes, itemHashes, aliases }
  let list = null; // { field, values }

  for (let i = start + 1; i < lines.length; i++) {
    const lineNo = i + 1;
    const raw = lines[i];
    const line = raw.trim();
    if (line === "") continue;

    if (list) {
      if (line === "],") {
        current[list.field] = list.values;
        list = null;
        continue;
      }
      const hash = /^(\d+),(?:\s*\/\/\s*(.*))?$/.exec(line);
      if (!hash) fail(lineNo, raw, "hash attendu");
      list.values.push({ hash: Number(hash[1]), label: hash[2] ?? "" });
      continue;
    }

    if (!current) {
      if (line === "};") return sources;
      const key = /^(?:'([^']+)'|([A-Za-z0-9_]+)):\s*\{$/.exec(line);
      if (!key) fail(lineNo, raw, "clé de source attendue");
      current = {
        key: key[1] ?? key[2],
        sourceHashes: [],
        itemHashes: [],
        aliases: [],
      };
      continue;
    }

    if (line === "},") {
      if (sources.has(current.key)) fail(lineNo, raw, `clé en double : ${current.key}`);
      sources.set(current.key, current);
      current = null;
      continue;
    }

    const open = /^([A-Za-z]+):\s*\[$/.exec(line);
    if (open && HASH_FIELDS.has(open[1])) {
      list = { field: open[1], values: [] };
      continue;
    }

    const aliases = /^aliases:\s*\[(.*)\],$/.exec(line);
    if (aliases) {
      current.aliases = [...aliases[1].matchAll(/'([^']+)'/g)].map((m) => m[1]);
      continue;
    }

    const scalar = /^([A-Za-z]+):\s*[^[{]+,$/.exec(line);
    if (scalar && IGNORED_FIELDS.has(scalar[1])) continue;

    fail(lineNo, raw, "champ inconnu");
  }

  throw new Error("fin de la table introuvable");
}

// —— Écriture ————————————————————————————————————————————————————

function quoteKey(key) {
  return /^[A-Za-z_][A-Za-z0-9_]*$/.test(key) ? key : JSON.stringify(key);
}

function hashList(field, values) {
  if (values.length === 0) return [];
  return [
    `    ${field}: [`,
    ...values.map(({ hash, label }) => `      ${hash},${label ? ` // ${label}` : ""}`),
    "    ],",
  ];
}

function render(sources) {
  const keys = [...sources.keys()].sort();
  const aliasCount = keys.reduce((n, key) => n + sources.get(key).aliases.length, 0);

  const body = keys.flatMap((key) => {
    const s = sources.get(key);
    return [
      `  ${quoteKey(key)}: {`,
      ...hashList("sourceHashes", s.sourceHashes),
      ...hashList("itemHashes", s.itemHashes),
      ...(s.aliases.length > 0
        ? [`    aliases: [${s.aliases.map((a) => JSON.stringify(a)).join(", ")}],`]
        : []),
      "  },",
    ];
  });

  return [
    "// Généré par scripts/extract-dim-sources.mjs — ne pas modifier à la main.",
    "//",
    "// Table des sources de Destiny Item Manager (d2-additional-info, licence MIT),",
    `// référence « ${ref} », relevée le ${new Date().toISOString().slice(0, 10)}.`,
    `// ${keys.length} sources, ${aliasCount} alias.`,
    "//",
    "// Une source réunit des `sourceHash` de DestinyCollectibleDefinition et, pour",
    "// les objets sans collection ou mal rattachés, des hashes d'objets.",
    "",
    "export interface DimSource {",
    "  sourceHashes?: readonly number[];",
    "  itemHashes?: readonly number[];",
    "  /** Autres noms de la même source : `source:gos` vaut `source:gardenofsalvation` */",
    "  aliases?: readonly string[];",
    "}",
    "",
    "export const DIM_SOURCES: Readonly<Record<string, DimSource>> = {",
    ...body,
    "};",
    "",
  ].join("\n");
}

// —— Programme ————————————————————————————————————————————————————

const res = await fetch(URL_);
if (!res.ok) throw new Error(`${URL_} : HTTP ${res.status}`);
const sources = parse(await res.text());
if (sources.size === 0) throw new Error("table vide");

fs.writeFileSync(path.join(ROOT, OUT), render(sources));
console.log(`${OUT} : ${sources.size} sources`);
