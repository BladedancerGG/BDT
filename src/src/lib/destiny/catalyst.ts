// Catalyseur d'exotique pas encore terminé : de quoi griser son insertion
// (`plug-blocking.ts`) et montrer où en est son objectif (`PlugTooltip`).
//
// Module **pur** : il ne lit que des définitions et les objectifs de plugs déjà
// élagués (`ItemDetail.plugObjectives`).
//
// Pas de directive "use client" : rien de réactif ici.

import type {PlugObjective} from "../bungie/item-components";
import type {InventoryItemDefinition} from "./types";
import {isExoticCatalystPlug} from "./sockets";

/** Étiquette du plug « Améliorer la pièce maîtresse » d'un catalyseur de l'an 1. */
const YEAR_ONE_CATALYST_LABEL = "masterwork_interactable";

/**
 * Ce plug porte-t-il la progression d'un catalyseur ?
 *
 * Deux générations, deux porteurs : depuis l'an 2, c'est le catalyseur
 * lui-même, que l'API refuse d'insérer tant que son objectif n'est pas
 * rempli ; pour l'an 1, c'est le plug « à compléter » déjà inséré à sa place,
 * étiqueté `masterwork_interactable` — et qu'`isExoticCatalystPlug` écarte
 * justement.
 */
export function isCatalystProgressPlug(
    def: InventoryItemDefinition | undefined,
): boolean {
    return (
        isExoticCatalystPlug(def) ||
        def?.plug?.uiPlugLabel === YEAR_ONE_CATALYST_LABEL
    );
}

/** Un objectif au moins reste à remplir. */
export function isUnfinished(
    objectives: readonly PlugObjective[] | undefined,
): boolean {
    return Boolean(
        objectives?.some((objective) => objective.progress < objective.completionValue),
    );
}

