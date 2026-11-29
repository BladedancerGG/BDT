// Les options d'un sélecteur de socket que le jeu refuserait, et pourquoi.
//
// Un module **pur**, comme `insert-plan.ts` : il reçoit la définition de
// l'objet, ses attributs tels qu'ils sont *montrés* (insertions en attente ou
// instantané de groupe compris), et rend les options à griser.
//
// Pas de directive "use client" : rien de réactif ici.

import type {PlugObjective} from "../bungie/item-components";
import type {InventoryItemDefinition} from "./types";
import {isUnfinished} from "./catalyst";
import {
    armorModSocketIndexes,
    artifactSocketIndexes,
    socketInitialPlug,
} from "./sockets";
import {isSubclass} from "./subclass";

/**
 * Motif du refus : déjà porté ailleurs sur l'objet, énergie insuffisante, ou
 * catalyseur dont l'objectif n'est pas rempli.
 */
export type PlugBlock = "duplicate" | "energy" | "catalyst";

/** Ce que le calcul ne peut pas deviner : l'état de l'objet et le manifeste. */
export interface PlugBlockContext {
    def: InventoryItemDefinition | undefined;
    /** Attributs montrés, indexés par index de socket */
    sockets: readonly number[];
    /**
     * Énergie **totale** de l'armure, absente sur tout le reste — la capacité et
     * non l'énergie libre, pour la raison déjà donnée par
     * `InsertContext.energyCapacity` : `energyUsed` n'est corrigé qu'au
     * rechargement du profil, et décrirait l'objet d'avant l'insertion en file.
     */
    energyCapacity?: number;
    /** Coût en énergie d'un attribut. Zéro s'il n'en a pas — voir `plug-energy.ts` */
    costOf: (plugHash: number) => number;
    /** Objectifs des plugs de l'objet — voir `ItemDetail.plugObjectives` */
    objectives?: Readonly<Record<string, readonly PlugObjective[]>>;
    /** Ce plug est-il un catalyseur d'exotique ? Voir `isExoticCatalystPlug` */
    isCatalyst?: (plugHash: number) => boolean;
}

/**
 * Les options du socket `socketIndex` à griser, avec leur motif.
 *
 *  - **Doublon** — doctrines et artéfacts seulement : un aspect, un fragment ou
 *    un attribut d'artéfact ne s'équipe pas deux fois sur le même objet.
 *    Ailleurs, deux sockets qui accepteraient le même plug tirent de pools
 *    distincts, et rien n'interdit le doublon (voir `artifactDuplicateSocket`).
 *    Sur une doctrine, tous les sockets sont comparés : les pools de deux
 *    natures (aspects, fragments, grenades…) ne se recouvrent pas, la
 *    comparaison large revient donc à comparer les sockets de même nature, sans
 *    avoir à lire la famille de chaque plug.
 *  - **Énergie** — mods d'armure : le coût dépasse ce que laissent les autres
 *    mods. Le socket visé n'entre pas dans la consommation : son occupant
 *    libère sa part en étant remplacé.
 *  - **Catalyseur** — exotiques : tant que son objectif n'est pas rempli,
 *    l'API refuse de l'insérer (le jeu aussi). Seul l'objectif en décide, pas
 *    l'état de pièce maîtresse de l'arme : sur un catalyseur de l'an 1, c'est
 *    un autre plug qui porte la progression, et le catalyseur, lui, s'insère.
 *
 * **Le plug d'origine du socket n'est jamais grisé** : c'est lui qui vide
 * l'emplacement, et un objet peut avoir autant d'emplacements vides qu'il veut
 * (« Emplacement d'aspect vide », « Mod d'artéfact vide »…). Il ne coûte
 * d'ailleurs rien.
 *
 * Le plug en place dans le socket n'est pas grisé non plus : il est déjà
 * équipé, le sélecteur le marque comme tel.
 */
export function blockedPlugs(
    ctx: PlugBlockContext,
    socketIndex: number,
    options: readonly number[],
): Map<number, PlugBlock> {
    const {def, sockets, energyCapacity, costOf} = ctx;
    const blocked = new Map<number, PlugBlock>();
    const initial = socketInitialPlug(def, socketIndex);
    const current = sockets[socketIndex];
    const candidates = options.filter(
        (hash) => hash !== initial && hash !== current,
    );

    // —— Doublons ——
    const artifact = artifactSocketIndexes(def);
    const siblings = isSubclass(def)
        ? sockets.map((_, index) => index)
        : artifact.includes(socketIndex)
            ? artifact
            : [];
    const elsewhere = new Set(
        siblings
            .filter((index) => index !== socketIndex)
            .map((index) => sockets[index])
            .filter((hash): hash is number => Boolean(hash)),
    );
    for (const hash of candidates) {
        if (elsewhere.has(hash)) blocked.set(hash, "duplicate");
    }

    // —— Énergie d'armure ——
    // Pas une armure, ou capacité inconnue : rien à vérifier. Armes, doctrines
    // et artéfacts ne consomment aucune énergie.
    const mods = armorModSocketIndexes(def);
    if (energyCapacity !== undefined && mods.includes(socketIndex)) {
        const used = mods
            .filter((index) => index !== socketIndex)
            .reduce((total, index) => total + costOf(sockets[index] ?? 0), 0);
        const available = energyCapacity - used;
        for (const hash of candidates) {
            if (!blocked.has(hash) && costOf(hash) > available) {
                blocked.set(hash, "energy");
            }
        }
    }

    // —— Catalyseur inachevé ——
    const {objectives, isCatalyst} = ctx;
    if (objectives && isCatalyst) {
        for (const hash of candidates) {
            if (!blocked.has(hash) && isCatalyst(hash) && isUnfinished(objectives[hash])) {
                blocked.set(hash, "catalyst");
            }
        }
    }

    return blocked;
}
