"use client";

import type {CSSProperties} from "react";
import {useDefinition} from "@/lib/manifest/use-definition";
import type {ObjectiveDefinition} from "@/lib/destiny/types";
import type {PlugObjective} from "@/lib/bungie/item-components";

/**
 * Une ligne d'objectif : la barre est le fond de la ligne et avance sous le
 * libellé, comme le niveau d'arme de `WeaponSummary`.
 *
 * Une lecture du manifeste par objectif, sans regroupement : la ligne ne vit
 * que dans l'infobulle survolée d'un catalyseur, qui en compte un à trois.
 */
function ObjectiveRow({objective}: { objective: PlugObjective }) {
    const def = useDefinition<ObjectiveDefinition>(
        "DestinyObjectiveDefinition",
        objective.objectiveHash,
    );
    const ratio =
        objective.completionValue > 0
            ? Math.min(1, objective.progress / objective.completionValue)
            : 0;
    // Le libellé vit dans `progressDescription` — `displayProperties.name`
    // est vide sur ces objectifs (voir `ObjectiveDefinition`).
    const label = def?.progressDescription?.trim();

    return (
        <div className="catalyst-progress__row">
            <span
                className="catalyst-progress__fill"
                style={{"--catalyst-pct": `${ratio * 100}%`} as CSSProperties}
                aria-hidden
            />
            <span className="catalyst-progress__label">{label}</span>
            <span className="catalyst-progress__value">
                {objective.progress.toLocaleString()}
                &nbsp;/&nbsp;
                {objective.completionValue.toLocaleString()}
            </span>
        </div>
    );
}

/**
 * Avancement d'un catalyseur d'exotique pas encore terminé, une barre par
 * objectif. Les valeurs sont données brutes (« 312 / 500 ») plutôt qu'en
 * pourcentage : c'est ainsi que le jeu annonce ce qu'il reste à faire.
 */
export function CatalystProgress({objectives}: { objectives: readonly PlugObjective[] }) {
    return (
        <div className="catalyst-progress">
            {objectives.map((objective) => (
                <ObjectiveRow key={objective.objectiveHash} objective={objective}/>
            ))}
        </div>
    );
}
