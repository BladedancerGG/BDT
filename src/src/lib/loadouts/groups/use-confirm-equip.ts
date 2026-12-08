"use client";

import {useCallback} from "react";
import {useTranslations} from "next-intl";
import {useSettings} from "@/lib/settings/store";
import {planRequestCount} from "./equip";
import type {GroupLoadout, LoadoutGroup} from "./types";
import {useEquipGroup} from "./use-equip-group";

/**
 * Équiper un groupe, après l'avoir chiffré à l'utilisateur.
 *
 * Un hook et non un geste recopié dans chaque vue : l'engagement se prend
 * depuis la carte du groupe comme depuis son éditeur, et le résumé doit y être
 * le même — la séquence vide, équipe, pose les attributs et écrase, soit des
 * dizaines de requêtes sur une API dont Bungie limite le débit, et qui remplace
 * ce que le personnage porte.
 *
 * Renvoie `false` quand rien n'a été engagé : profil absent, ou refus.
 *
 * **Asynchrone** depuis que le plan l'est : les attributs qu'une arme n'offre
 * plus se remplacent par leur version améliorée, ce que seul le manifeste dit.
 * Voir `buildPlugResolver`.
 */
export function useConfirmEquipGroup(characterId: string | null) {
    const t = useTranslations("groups");
    const {plan, equip} = useEquipGroup(characterId);
    const sweep = useSettings((s) => s.vaultUnlistedGear);

    return useCallback(
        async (group: LoadoutGroup): Promise<boolean> => {
            const result = await plan(group, {sweep});
            if (!result) return false;

            const vaulted = result.vault
                ? result.vault.before.length + result.vault.after.length
                : 0;

            // Tout est déjà en jeu : une confirmation annonçant zéro requête
            // n'aurait rien à faire accepter.
            if (
                result.slots.length === 0 &&
                result.clear.length === 0 &&
                vaulted === 0 &&
                result.unchanged.length > 0
            ) {
                window.alert(t("equipUpToDate", {name: group.name}));
                return false;
            }

            const message = [
                t("equipConfirm", {name: group.name}),
                t("equipSummary", {
                    slots: result.slots.length,
                    cleared: result.clear.length,
                    requests: planRequestCount(result),
                }),
                result.unchanged.length > 0
                    ? t("equipUnchanged", {count: result.unchanged.length})
                    : null,
                vaulted > 0 ? t("equipVault", {count: vaulted}) : null,
                result.skipped.length > 0
                    ? t("equipSkipped", {count: result.skipped.length})
                    : null,
            ]
                .filter(Boolean)
                .join("\n\n");

            if (!window.confirm(message)) return false;
            equip(result);
            return true;
        },
        [plan, equip, sweep, t],
    );
}

/**
 * Recréer en jeu un seul emplacement d'un groupe, après l'avoir chiffré.
 *
 * Même séquence que l'équipement du groupe, restreinte à l'emplacement visé :
 * ses objets sont équipés, leurs attributs posés, puis l'emplacement `target`
 * du jeu est écrasé. Les autres emplacements du jeu ne sont pas touchés.
 *
 * Renvoie `false` quand rien n'a été engagé : profil absent, emplacement
 * inéquipable, ou refus.
 */
export function useConfirmCreateInGame(characterId: string | null) {
    const t = useTranslations("groups");
    const {planSlot, equip} = useEquipGroup(characterId);

    return useCallback(
        async (
            loadout: GroupLoadout,
            target: number,
            /** Nom de l'emplacement du jeu écrasé, s'il est occupé */
            overwritten?: string,
        ): Promise<boolean> => {
            const result = await planSlot(loadout, target);
            if (!result) return false;

            // Objets disparus ou apparence incomplète : la séquence
            // n'enregistrerait que la panoplie du moment, pas l'emplacement.
            if (result.slots.length === 0) {
                window.alert(t("createInGameSkipped"));
                return false;
            }

            const message = [
                t("createInGameConfirm", {number: target + 1}),
                overwritten
                    ? t("createInGameOverwrite", {name: overwritten})
                    : null,
                t("createInGameSummary", {requests: planRequestCount(result)}),
            ]
                .filter(Boolean)
                .join("\n\n");

            if (!window.confirm(message)) return false;
            equip(result);
            return true;
        },
        [planSlot, equip, t],
    );
}

/**
 * Équiper les objets d'un seul emplacement d'un groupe, après l'avoir chiffré.
 *
 * La séquence de `useConfirmCreateInGame` **sans son écrasement** : les objets
 * sont équipés et leurs attributs posés, et aucun emplacement du jeu n'est
 * touché. C'est le geste de qui veut porter un équipement du groupe sans
 * sacrifier pour lui l'un de ses emplacements en jeu.
 *
 * Renvoie `false` quand rien n'a été engagé : profil absent, objets disparus,
 * ou refus.
 */
export function useConfirmEquipItems(characterId: string | null) {
    const t = useTranslations("groups");
    const {planItems, equip} = useEquipGroup(characterId);

    return useCallback(
        async (loadout: GroupLoadout): Promise<boolean> => {
            const result = await planItems(loadout);
            if (!result) return false;

            if (result.slots.length === 0) {
                window.alert(t("equipItemsSkipped"));
                return false;
            }

            const message = [
                t("equipItemsConfirm"),
                // Sans écrasement à compter : `planRequestCount` en ajouterait un.
                t("createInGameSummary", {requests: result.changes}),
            ].join("\n\n");

            if (!window.confirm(message)) return false;
            equip(result, {snapshot: false});
            return true;
        },
        [planItems, equip, t],
    );
}
