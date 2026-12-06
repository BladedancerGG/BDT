// Vérification de `lib/search/sources.ts` — le filtre `source:` de la recherche.
//
// Ce que ces cas protègent :
//  - une source répond par la collection de l'objet (`sourceHash`) comme par
//    la liste d'objets nommés que DIM tient pour ceux qui n'en ont pas ;
//  - les alias de DIM (`vog`, `gos`…) désignent la même source, et la casse
//    comme la ponctuation tapées n'y changent rien ;
//  - une source inconnue est refusée (`null`), jamais traitée comme « rien
//    ne correspond » : la requête entière doit alors passer pour fautive ;
//  - l'autocomplétion propose noms et alias.
//
// Hashes relevés sur le manifeste 245114 : Fatebringer (2171478765) vient de
// « Source : raid "Caveau de verre" » (2065138144), que DIM range à la fois
// sous `raid` et `vaultofglass`.

import {compileSource, SOURCE_KEYWORDS} from "../../src/lib/search/sources";

import {check, report, section} from "./assert";

const FATEBRINGER = {itemHash: 2171478765, sourceHash: 2065138144};
// Brass Attacks : nommé par DIM sous `battlegrounds`, collection ignorée ici
const BRASS_ATTACKS = {itemHash: 1291040554};
const NO_SOURCE = {itemHash: 1};

const run = (value: string, subject: {itemHash: number; sourceHash?: number}) =>
    compileSource(value)?.(subject) ?? null;

section("Par la collection");
check("raid ⊃ Caveau de verre", run("raid", FATEBRINGER), true);
check("vaultofglass", run("vaultofglass", FATEBRINGER), true);
check("pas un donjon", run("dungeon", FATEBRINGER), false);
check("objet sans collection", run("raid", NO_SOURCE), false);

section("Par la liste d'objets");
check("battlegrounds, sans sourceHash", run("battlegrounds", BRASS_ATTACKS), true);
check("hors de la liste", run("raid", BRASS_ATTACKS), false);

section("Alias et normalisation");
check("alias vog", run("vog", FATEBRINGER), true);
check("casse ignorée", run("VoG", FATEBRINGER), true);
check("ponctuation ignorée", run("vault-of-glass", FATEBRINGER), true);
check("clé numérique 30th", compileSource("30th") !== null, true);

section("Refus");
check("source inconnue", compileSource("nimportequoi"), null);
check("valeur vide", compileSource(""), null);

section("Autocomplétion");
check("noms et alias proposés",
    ["raid", "vaultofglass", "vog", "gos", "gardenofsalvation"].every((k) => SOURCE_KEYWORDS.includes(k)),
    true);
check("sans doublon", new Set(SOURCE_KEYWORDS).size, SOURCE_KEYWORDS.length);

process.exit(report());
