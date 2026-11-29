// Vérification de `lib/destiny/plug-blocking.ts` — les options d'un sélecteur
// que le jeu refuserait.
//
// Ce que ces cas protègent :
//  - un aspect, un fragment ou un attribut d'artéfact déjà porté ailleurs sur
//    l'objet est grisé, mais jamais le plug d'origine (« emplacement vide ») :
//    un objet a autant d'emplacements vides qu'il veut ;
//  - une arme peut porter la même perk dans deux colonnes : rien n'y est grisé ;
//  - l'énergie d'armure : le socket visé libère la part de son occupant, et la
//    pièce maîtresse comme l'artifice, sans coût, ne pèsent rien. Fixtures
//    calquées sur celles de `insert.check.ts` (« Masque de Bakris ») ;
//  - le catalyseur d'une exotique, grisé tant que son objectif n'est pas
//    rempli, et l'élagage qui garde cet objectif alors que le catalyseur
//    n'est pas inséré.

import {blockedPlugs, type PlugBlockContext} from "../../src/lib/destiny/plug-blocking";
import {ARTIFACT_SOCKET_CATEGORIES, ARTIFACT_RESET_CATEGORY} from "../../src/lib/destiny/sockets";
import {ITEM_TYPE, SOCKET_CATEGORY} from "../../src/lib/destiny/display";
import type {InventoryItemDefinition} from "../../src/lib/destiny/types";

import {trimPlugObjectives} from "../../src/lib/bungie/item-components";
import {isUnfinished} from "../../src/lib/destiny/catalyst";

import {check, report} from "./assert";

const noCost = () => 0;
const list = (map: Map<number, string>) => [...map].sort((a, b) => a[0] - b[0]);

// ——————————————————————————————————————————————————————————
// Artéfact
// ——————————————————————————————————————————————————————————
const EMPTY_MOD = 777, RESET = 888;
const artifact = {
    sockets: {
        socketEntries: [
            {singleInitialItemHash: EMPTY_MOD}, {singleInitialItemHash: EMPTY_MOD},
            {singleInitialItemHash: EMPTY_MOD}, {singleInitialItemHash: EMPTY_MOD},
            {singleInitialItemHash: RESET},
        ],
        socketCategories: [
            {socketCategoryHash: ARTIFACT_SOCKET_CATEGORIES[0], socketIndexes: [0, 1]},
            {socketCategoryHash: ARTIFACT_SOCKET_CATEGORIES[1], socketIndexes: [2, 3]},
            {socketCategoryHash: ARTIFACT_RESET_CATEGORY, socketIndexes: [4]},
        ],
    },
} as unknown as InventoryItemDefinition;
const art = (sockets: number[]): PlugBlockContext => ({def: artifact, sockets, costOf: noCost});

check("artéfact : l'attribut porté dans une autre colonne est grisé",
    list(blockedPlugs(art([100, EMPTY_MOD, 300, EMPTY_MOD]), 1, [EMPTY_MOD, 100, 200, 300])),
    [[100, "duplicate"], [300, "duplicate"]]);
check("artéfact : l'emplacement vide ne l'est jamais, même porté ailleurs",
    blockedPlugs(art([100, EMPTY_MOD, EMPTY_MOD, EMPTY_MOD]), 0, [EMPTY_MOD, 100, 200]).has(EMPTY_MOD),
    false);
check("artéfact : le plug en place dans le socket visé n'est pas grisé",
    blockedPlugs(art([100, EMPTY_MOD, EMPTY_MOD, EMPTY_MOD]), 0, [EMPTY_MOD, 100]).size, 0);
check("artéfact : le socket de réinitialisation n'est pas concerné",
    blockedPlugs(art([RESET, EMPTY_MOD, EMPTY_MOD, EMPTY_MOD]), 4, [RESET]).size, 0);

// ——————————————————————————————————————————————————————————
// Doctrine : deux aspects (0, 1), trois fragments (2-4), une grenade (5)
// ——————————————————————————————————————————————————————————
const EMPTY_ASPECT = 10, EMPTY_FRAG = 20;
const subclass = {
    itemType: ITEM_TYPE.Subclass,
    sockets: {
        socketEntries: [
            {singleInitialItemHash: EMPTY_ASPECT}, {singleInitialItemHash: EMPTY_ASPECT},
            {singleInitialItemHash: EMPTY_FRAG}, {singleInitialItemHash: EMPTY_FRAG},
            {singleInitialItemHash: EMPTY_FRAG}, {singleInitialItemHash: 50},
        ],
        socketCategories: [],
    },
} as unknown as InventoryItemDefinition;
const sub = (sockets: number[]): PlugBlockContext => ({def: subclass, sockets, costOf: noCost});

check("doctrine : l'aspect de l'autre emplacement est grisé",
    list(blockedPlugs(sub([11, 12, 21, EMPTY_FRAG, EMPTY_FRAG, 50]), 0, [EMPTY_ASPECT, 11, 12, 13])),
    [[12, "duplicate"]]);
check("doctrine : les fragments portés ailleurs sont grisés, l'emplacement vide non",
    list(blockedPlugs(sub([11, 12, 21, 22, EMPTY_FRAG, 50]), 4, [EMPTY_FRAG, 21, 22, 23])),
    [[21, "duplicate"], [22, "duplicate"]]);
check("doctrine : aspect vide dans l'autre emplacement → l'aspect vide reste choisissable",
    blockedPlugs(sub([11, EMPTY_ASPECT, EMPTY_FRAG, EMPTY_FRAG, EMPTY_FRAG, 50]), 0, [EMPTY_ASPECT, 11, 12]).size,
    0);

// ——————————————————————————————————————————————————————————
// Arme : la même perk dans deux colonnes n'est pas un doublon
// ——————————————————————————————————————————————————————————
const weapon = {
    sockets: {
        socketEntries: [{singleInitialItemHash: 1}, {singleInitialItemHash: 2}],
        socketCategories: [
            {socketCategoryHash: SOCKET_CATEGORY.WEAPON_PERKS, socketIndexes: [0, 1]},
        ],
    },
} as unknown as InventoryItemDefinition;
check("arme : rien n'est grisé",
    blockedPlugs({def: weapon, sockets: [500, 600], costOf: noCost}, 1, [500, 600, 601]).size, 0);

// ——————————————————————————————————————————————————————————
// Énergie d'armure
// ——————————————————————————————————————————————————————————
const EMPTY = 900, MW = 901, ARTIFICE = 902;
const MOD1 = 1, MOD3 = 3, MOD4 = 4; // hashes choisis égaux à leur coût
const armor = {
    sockets: {
        socketEntries: [
            {singleInitialItemHash: EMPTY}, {singleInitialItemHash: EMPTY},
            {singleInitialItemHash: EMPTY}, {singleInitialItemHash: EMPTY},
            {singleInitialItemHash: 950},   // 4 : cosmétique, hors catégorie
            {singleInitialItemHash: MW},    // 5 : pièce maîtresse
            {singleInitialItemHash: EMPTY}, // 6 : artifice
        ],
        socketCategories: [
            {socketCategoryHash: SOCKET_CATEGORY.ARMOR_MODS, socketIndexes: [0, 1, 2, 3, 5, 6]},
            {socketCategoryHash: SOCKET_CATEGORY.ARMOR_COSMETICS, socketIndexes: [4]},
        ],
    },
} as unknown as InventoryItemDefinition;
const cost = (h: number) => (h === MOD1 || h === MOD3 || h === MOD4 ? h : 0);
const arm = (sockets: number[], capacity = 10): PlugBlockContext =>
    ({def: armor, sockets, energyCapacity: capacity, costOf: cost});
const OPTIONS = [EMPTY, MOD1, MOD3, MOD4, ARTIFICE];

// Capacité 10, occupé 3+3+3 = 9, socket visé vide → 1 disponible
const tight = arm([MOD3, MOD3, MOD3, EMPTY, 950, MW, ARTIFICE]);
check("énergie : ne restent que les mods qui rentrent",
    list(blockedPlugs(tight, 3, OPTIONS)), [[MOD3, "energy"], [MOD4, "energy"]]);
// On remplace le mod à 3 du socket 2 : 10 - 6 = 4 disponibles, tout rentre
check("énergie : le mod remplacé libère sa part",
    blockedPlugs(tight, 2, OPTIONS).size, 0);
// La borne est exacte : 9 - (3+3) = 3, un mod à 3 rentre pile, un mod à 4 non
check("énergie : la borne se franchit à l'unité près",
    list(blockedPlugs(arm([MOD3, MOD3, MOD1, EMPTY, 950, MW, ARTIFICE], 9), 2, OPTIONS)),
    [[MOD4, "energy"]]);
check("énergie : le cosmétique hors catégorie n'est pas concerné",
    blockedPlugs(tight, 4, [950, MOD4]).size, 0);
check("énergie : capacité inconnue, aucune vérification",
    blockedPlugs({def: armor, sockets: [MOD3, MOD3, MOD3, EMPTY, 950, MW, ARTIFICE], costOf: cost},
        3, OPTIONS).size, 0);
check("armure : deux mods identiques ne sont pas un doublon",
    blockedPlugs(arm([MOD1, EMPTY, EMPTY, EMPTY, 950, MW, ARTIFICE]), 1, [EMPTY, MOD1]).size, 0);

// ——————————————————————————————————————————————————————————
// Catalyseur d'exotique : l'API refuse son insertion tant que son objectif
// n'est pas rempli (le socket 0 offre l'emplacement vide et le catalyseur)
// ——————————————————————————————————————————————————————————
const EMPTY_CATALYST = 70, CATALYST = 71;
const exotic = {
    sockets: {socketEntries: [{singleInitialItemHash: EMPTY_CATALYST}], socketCategories: []},
} as unknown as InventoryItemDefinition;
const isCatalyst = (h: number) => h === CATALYST;
const objective = (progress: number) =>
    ({objectiveHash: 5, progress, completionValue: 500, visible: true});
const cat = (progress: number): PlugBlockContext => ({
    def: exotic, sockets: [EMPTY_CATALYST], costOf: noCost, isCatalyst,
    objectives: {[CATALYST]: [objective(progress)]},
});

check("catalyseur : objectif inachevé → grisé",
    list(blockedPlugs(cat(312), 0, [EMPTY_CATALYST, CATALYST])), [[CATALYST, "catalyst"]]);
check("catalyseur : objectif rempli → insérable",
    blockedPlugs(cat(500), 0, [EMPTY_CATALYST, CATALYST]).size, 0);
check("catalyseur : sans objectif connu, Bungie tranchera",
    blockedPlugs({def: exotic, sockets: [EMPTY_CATALYST], costOf: noCost, isCatalyst, objectives: {}},
        0, [EMPTY_CATALYST, CATALYST]).size, 0);
check("catalyseur : un autre plug à objectif inachevé n'est pas concerné",
    blockedPlugs({...cat(312), isCatalyst: () => false}, 0, [EMPTY_CATALYST, CATALYST]).size, 0);

// —— Élagage : l'objectif d'un catalyseur non inséré survit, pas ceux des options
const rawObjectives = {objectivesPerPlug: {
    [CATALYST]: [objective(312)],
    800: [{objectiveHash: 6, progress: 0, completionValue: 1, visible: true}],  // compte-frags non équipé
    801: [{objectiveHash: 7, progress: 500, completionValue: 500, visible: true}], // terminé
}};
const rawSockets = {sockets: [{plugHash: EMPTY_CATALYST, isEnabled: true, isVisible: true}]};
const rawReusable = {plugs: {0: [
    {plugItemHash: EMPTY_CATALYST, canInsert: true},
    {plugItemHash: CATALYST, canInsert: false},
    {plugItemHash: 800, canInsert: true},
    {plugItemHash: 801, canInsert: false},
]}};
const trimmed = trimPlugObjectives(rawObjectives, rawSockets, rawReusable);
check("élagage : seul le catalyseur inachevé et non insérable est gardé",
    Object.keys(trimmed), [String(CATALYST)]);
check("élagage : sans plugs réutilisables, rien que les plugs équipés",
    Object.keys(trimPlugObjectives(rawObjectives, rawSockets)), []);
check("catalyseur en cours : sa barre s'affiche",
    isUnfinished(trimmed[CATALYST]), true);
check("catalyseur terminé : plus de barre",
    isUnfinished([objective(500)]), false);

// —— Définition absente
check("définition absente : rien n'est grisé",
    blockedPlugs({def: undefined, sockets: [1, 2], costOf: noCost}, 0, [1, 2, 3]).size, 0);

process.exit(report());
