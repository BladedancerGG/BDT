"use client";

import {createContext, useCallback, useContext, useMemo, useState} from "react";
import {useTranslations} from "next-intl";
import {useDefinition} from "@/lib/manifest/use-definition";
import type {InventoryItemDefinition} from "@/lib/destiny/types";
import type {ItemDetail} from "@/lib/bungie/item";
import {usePlugCatalog, type SocketColumn} from "@/lib/destiny/use-sockets";
import {isSearchablePlugFamily} from "@/lib/destiny/plug-families";
import {useHoverless} from "@/lib/ui/use-media-query";
import {
    armorModSocketIndexes,
    isCompletedCatalystPlug,
    isExoticCatalystPlug,
    isFixedPlug,
} from "@/lib/destiny/sockets";
import {blockedPlugs, type PlugBlock} from "@/lib/destiny/plug-blocking";
import {isMasterwork} from "@/lib/destiny/overlays";
import {normalizeText} from "@/lib/search/keywords";
import {useInsertPlanner} from "@/lib/actions/use-insert-planner";
import {usePlugActionState, type QueuedItem} from "@/lib/actions/store";
import {useSnapshotOnly} from "@/lib/bungie/shared-snapshot";
import {PlugIcon} from "./PlugIcon";

/**
 * Sélecteur d'un socket : la deuxième infobulle, ancrée à droite de la
 * première.
 *
 * Pourquoi une infobulle séparée plutôt qu'une colonne d'options comme pour les
 * attributs d'arme : un socket de mod, de revêtement ou de fragment offre des
 * dizaines de choix (712 revêtements dans le manifeste, une trentaine
 * débloqués sur un compte ordinaire) — de quoi dépasser deux fois la hauteur de
 * l'infobulle d'objet. Ils sont donc présentés en grille, dans un panneau qui
 * s'ouvre au clic sur l'emplacement.
 */

/**
 * Pool vide, stable d'un rendu à l'autre : `usePlugCatalog` se rejoue sur le
 * contenu du tableau, un littéral recréé à chaque fois relancerait sa lecture.
 */
const NO_OPTIONS: number[] = [];

/**
 * L'objet tel que l'infobulle le montre : de quoi griser les options que le jeu
 * refuserait (voir `blockedPlugs`).
 */
export interface PickerItemState {
    def: InventoryItemDefinition | undefined;
    /**
     * Attributs **montrés**, indexés par index de socket : insertions en file
     * et instantané de groupe compris. C'est contre eux que se juge un doublon
     * ou un manque d'énergie — pas contre le dernier profil rendu par Bungie,
     * qui ignorerait le choix qu'on vient de faire.
     */
    sockets: readonly number[] | undefined;
    /** Énergie totale d'une armure — voir `PlugBlockContext.energyCapacity` */
    energyCapacity?: number;
    /**
     * Objectifs des plugs, tels que les renvoie l'API : un catalyseur inachevé
     * s'y reconnaît (voir `PlugBlockContext.objectives`).
     */
    objectives?: ItemDetail["plugObjectives"];
}

/** Le socket dont le sélecteur est ouvert. */
export interface PickerTarget extends SocketColumn {
    /** Forme des icônes : carrée pour les mods et cosmétiques */
    square: boolean;
    /** Ce que contient le sélecteur, annoncé dans l'infobulle de l'emplacement */
    label?: string;
}

interface SocketPickerValue {
    /**
     * L'objet tel qu'il part en file d'actions. `undefined` pour un objet non
     * instancié : rien n'y est équipable, aucun sélecteur ne s'ouvre.
     */
    item?: QueuedItem;
    target?: PickerTarget;
    toggle: (target: PickerTarget) => void;
    /**
     * Index des sockets verrouillés (fragments non déverrouillés…).
     *
     * En lecture seule : le contexte ne fait que transmettre. C'est ce qui
     * permet d'y passer l'ensemble déduit d'un **instantané** de groupe, calculé
     * une fois et mémoïsé — voir `useSnapshotLocks`.
     */
    disabled: ReadonlySet<number>;
    /**
     * Attribut attendu dans chaque socket, par index : les insertions en file
     * s'affichent comme équipées sans attendre la réponse de Bungie.
     */
    pending: Map<number, number>;
    /**
     * Détourne le choix : au lieu de partir en file vers Bungie, il est écrit
     * là où l'appelant l'indique.
     *
     * Un seul usage, et il ne pouvait pas se passer de ce détour : l'édition
     * d'un emplacement de **groupe**. Rien n'y est équipé — c'est un instantané
     * qui vit dans le stockage local — et le sélecteur devait pourtant rester le
     * même, jusqu'à sa recherche et à l'ordre de sa grille. Absent, on retombe
     * sur l'insertion réelle, celle de l'équipement porté.
     */
    onPick?: (socketIndex: number, plugHash: number) => void;
    /**
     * Rien n'est modifiable : aucun sélecteur ne s'ouvre, aucun choix ne
     * s'écrit.
     *
     * Personne ne le pose : il est ajouté par `useSocketPicker` sur une page qui
     * ne tient que d'un instantané — voir `useSnapshotOnly`.
     */
    readOnly?: boolean;
    /**
     * De quoi griser les options refusées. Absent, rien n'est grisé : c'est
     * Bungie qui tranchera au moment de l'insertion.
     */
    itemState?: PickerItemState;
}

const SocketPickerContext = createContext<SocketPickerValue>({
    toggle: () => {
    },
    disabled: new Set<number>(),
    pending: new Map<number, number>(),
});

export const SocketPickerProvider = SocketPickerContext.Provider;

/**
 * Le contexte du sélecteur, forcé en **lecture seule** sur une page partagée.
 *
 * La règle est posée ici et non chez chaque fournisseur, pour la raison exacte
 * qui a fait naître `usePlugWriter` : trois surfaces écrivent un attribut, et
 * deux ont tour à tour oublié de répéter une règle de ce genre. Ce hook est le
 * seul point par lequel toutes passent — l'ouverture du sélecteur (`PlugSlot`)
 * comme l'écriture (`usePlugWriter`).
 */
export function useSocketPicker(): SocketPickerValue {
    const value = useContext(SocketPickerContext);
    const snapshotOnly = useSnapshotOnly();

    // Mémoïsé : l'objet sert de valeur de retour à des composants qui le
    // destructurent, mais une identité neuve à chaque rendu se paierait dans
    // tout consommateur qui en ferait une dépendance.
    return useMemo(
        () => (snapshotOnly ? {...value, readOnly: true} : value),
        [value, snapshotOnly],
    );
}

/**
 * Où va un choix d'attribut, résolu une fois pour tous les appelants.
 *
 * Trois surfaces écrivent un attribut : la grille du sélecteur, le bouton de
 * réinitialisation d'un artéfact, et les colonnes d'attributs d'arme de
 * l'infobulle — celles-ci ne passant justement pas par le sélecteur. Chacune
 * devait se souvenir d'interroger `onPick` avant d'appeler l'insertion réelle,
 * et **deux l'ont oublié tour à tour** : l'édition d'un instantané de groupe
 * partait alors chez Bungie. La règle est donc écrite ici, une seule fois.
 *
 * Renvoie `undefined` quand il n'y a rien où écrire — ni instantané, ni objet
 * instancié. C'est aussi ce qui décide si l'icône se clique.
 */
export function usePlugWriter(
    item: QueuedItem | undefined,
): ((socketIndex: number, plugHash: number) => void) | undefined {
    const {onPick, readOnly} = useSocketPicker();
    const insert = useInsertPlanner();

    const write = useCallback(
        (socketIndex: number, plugHash: number) => {
            // L'instantané d'abord : présent, rien ne doit atteindre Bungie.
            if (onPick) {
                onPick(socketIndex, plugHash);
                return;
            }
            if (item) insert(item, socketIndex, plugHash);
        },
        [onPick, insert, item],
    );

    // Lecture seule : ni instantané à écrire, ni compte pour équiper. Rendre
    // `undefined` suffit à rendre les icônes inertes — c'est ce qui décide si
    // elles se cliquent.
    if (readOnly) return undefined;
    return onPick || item ? write : undefined;
}

/**
 * État de file neutre.
 *
 * L'écriture dans un instantané est locale et immédiate : il n'y a ni attente ni
 * refus à montrer, et ceux d'une insertion réelle en cours sur le même objet
 * n'auraient rien à voir avec ce qu'on édite.
 */
export const NEUTRAL_PLUG_QUEUE = {
    pending: new Map<number, number>(),
    error: undefined,
    failure: undefined,
} as const;

/**
 * L'état de file à montrer, neutralisé en édition d'instantané.
 *
 * Réservé aux **descendants** d'un `SocketPickerProvider` : un composant qui
 * fournit lui-même le contexte lirait celui de son parent, et non le sien.
 */
export function usePlugQueueState(itemInstanceId: string | undefined) {
    const {onPick} = useSocketPicker();
    const queued = usePlugActionState(itemInstanceId);
    return onPick ? NEUTRAL_PLUG_QUEUE : queued;
}

/**
 * Un emplacement dans une rangée de l'infobulle : le plug équipé, cliquable
 * pour ouvrir le sélecteur du socket.
 *
 * Sans objet instancié, sans autre option que celle en place ou sur un socket
 * verrouillé, il n'y a rien à choisir : l'icône redevient une simple icône.
 *
 * Le libellé annoncé (« Voir les Revêtements ») vient du type du plug équipé,
 * déjà localisé par le manifeste. Les emplacements **vides** n'en ont pas —
 * « Emplacement d'aspect vide » a un `itemTypeDisplayName` à blanc, et ce sont
 * précisément ceux qu'on veut remplir : d'où le repli sur le nom de la rangée.
 */
export function PlugSlot({
                             column,
                             square = true,
                             label,
                             state,
                             markEnhanced = false,
                             surface = false,
                         }: {
    column: SocketColumn;
    square?: boolean;
    label?: string;
    /**
     * Mise en avant de l'icône. Les rangées de l'infobulle n'en veulent pas —
     * le fond ressortirait par les coins transparents d'un mod ; les attributs
     * ronds du mode « équipements », si.
     */
    state?: "equipped" | "available";
    /** Voir `PlugIcon` — réservé aux attributs d'arme */
    markEnhanced?: boolean;
    /** Voir `PlugIcon` — support sous les icônes en simple tracé */
    surface?: boolean;
}) {
    const {item, target, toggle, disabled, pending, readOnly, itemState} =
        useSocketPicker();
    // L'attribut en file prend la place de celui rendu par l'API : l'emplacement
    // montre ce que l'utilisateur vient de choisir, pas ce qu'il remplace.
    const pendingHash = pending.get(column.socketIndex);
    const shownHash = pendingHash ?? column.equippedHash;
    const def = useDefinition<InventoryItemDefinition>(
        "DestinyInventoryItemDefinition",
        shownHash ?? null,
    );

    // Catalyseur d'exotique terminé : cadre de pièce maîtresse sur l'icône et
    // perks détaillées dans son infobulle. L'état vient de l'arme du contexte —
    // c'est elle que la rangée décrit, et c'est elle qui dit si le catalyseur
    // est achevé (voir `isCompletedCatalystPlug`).
    const masterwork = isCompletedCatalystPlug(def, isMasterwork(item?.state));

    // Un catalyseur achevé ne se retire pas — le jeu comme l'API le refusent.
    // Reste à distinguer les deux emplacements qui se ressemblent : celui d'un
    // catalyseur ordinaire n'offre que l'emplacement vide en face de lui (donc
    // rien qu'un retrait, et le sélecteur n'a rien à proposer), tandis que les
    // « refontes » d'une Révision Zéro ou d'une Osteo Striga en alignent
    // plusieurs, qui, elles, s'échangent librement. C'est la présence d'un
    // AUTRE catalyseur dans le pool qui les sépare.
    //
    // Les définitions ne sont lues que dans ce cas : un emplacement de
    // revêtement propose plusieurs centaines d'options, qu'il n'y a aucune
    // raison de charger ici.
    const {defs: options} = usePlugCatalog(
        masterwork ? column.options : NO_OPTIONS,
    );
    const removalOnly =
        masterwork &&
        !column.options.some(
            (hash) =>
                hash !== shownHash && isExoticCatalystPlug(options.get(hash)),
        );

    if (!shownHash) return null;

    const browsable =
        Boolean(item) &&
        // Un partage se regarde : ouvrir le sélecteur n'aurait proposé que des
        // options qu'on ne peut pas équiper.
        !readOnly &&
        column.options.length > 1 &&
        !disabled.has(column.socketIndex) &&
        // Pièce maîtresse et mémento se paient : l'API refuserait
        !isFixedPlug(def) &&
        !removalOnly;
    const browseLabel = def?.itemTypeDisplayName || label;

    return (
        <PlugIcon
            hash={shownHash}
            square={square}
            state={state}
            markEnhanced={markEnhanced}
            surface={surface}
            masterwork={masterwork}
            onBrowse={
                browsable
                    ? () => toggle({...column, square, label: browseLabel})
                    : undefined
            }
            browseLabel={browseLabel}
            selected={target?.socketIndex === column.socketIndex}
            busy={pendingHash !== undefined}
            // Le plug « à compléter » d'un catalyseur de l'an 1 est celui en
            // place : c'est son infobulle qui montre la progression.
            objectives={itemState?.objectives?.[shownHash]}
            // Un attribut d'arme (seuls ils sont marqués) : refonte comprise,
            // pas de perks détaillées — voir `PlugTooltip`.
            catalystPerks={!markEnhanced}
        />
    );
}

/**
 * Une icône qui équipe directement son plug, sans passer par un sélecteur.
 *
 * Un seul usage : la réinitialisation d'un artéfact. Son socket n'offre que
 * deux plugs — l'emplacement vide et la remise à zéro — et c'est cette dernière
 * qu'on veut voir et cliquer, pas un emplacement vide à déplier.
 */
export function PlugButton({
                               socketIndex,
                               hash,
                               square = true,
                           }: {
    socketIndex: number;
    hash: number;
    square?: boolean;
}) {
    const {item, pending} = useSocketPicker();
    const write = usePlugWriter(item);

    return (
        <PlugIcon
            hash={hash}
            square={square}
            onEquip={write ? () => write(socketIndex, hash) : undefined}
            busy={pending.get(socketIndex) === hash}
        />
    );
}

/**
 * Contenu du sélecteur : toutes les options équipables du socket, en grille.
 *
 * Le refus de Bungie s'affiche ici plutôt que dans l'infobulle d'objet : c'est
 * dans ce panneau qu'on vient de cliquer.
 */
export function SocketPicker({
                                 target,
                                 error,
                                 failure,
                             }: {
    target: PickerTarget;
    error?: string;
    failure?: string;
}) {
    const t = useTranslations("actions");
    const tItem = useTranslations("item");
    const {item, pending, itemState} = useSocketPicker();
    const write = usePlugWriter(item);
    // Une seule lecture du manifeste pour toute la grille, recherche comprise
    const {defs, search} = usePlugCatalog(target.options);

    // Les mods des AUTRES emplacements : leur coût décide de l'énergie qui
    // reste. Lus seulement pour un socket de mod d'armure — une poignée de
    // hashes, sans perk à suivre (un mod porte sa propre description).
    const modHashes = useMemo(() => {
        const sockets = itemState?.sockets;
        if (!sockets || itemState?.energyCapacity === undefined) return NO_OPTIONS;
        const indexes = armorModSocketIndexes(itemState.def);
        if (!indexes.includes(target.socketIndex)) return NO_OPTIONS;
        return indexes
            .filter((index) => index !== target.socketIndex && sockets[index] > 0)
            .map((index) => sockets[index]);
    }, [itemState, target.socketIndex]);
    const {defs: modDefs} = usePlugCatalog(modHashes);

    // Options que le jeu refuserait : grisées et inertes, plutôt que proposées
    // pour un refus de Bungie quelques secondes plus tard.
    const blocked = useMemo(() => {
        if (!itemState?.sockets) return new Map<number, PlugBlock>();
        return blockedPlugs(
            {
                def: itemState.def,
                sockets: itemState.sockets,
                energyCapacity: itemState.energyCapacity,
                costOf: (hash) =>
                    (defs.get(hash) ?? modDefs.get(hash))?.plug?.energyCost?.energyCost ?? 0,
                objectives: itemState.objectives,
                isCatalyst: (hash) => isExoticCatalystPlug(defs.get(hash)),
            },
            target.socketIndex,
            target.options,
        );
    }, [itemState, target.socketIndex, target.options, defs, modDefs]);

    const [query, setQuery] = useState("");

    // Le champ de recherche n'a de sens que devant des centaines d'options :
    // revêtements, interactions, projections de Spectre, effets de
    // téléportation et ornements d'armure (voir `isSearchablePlugFamily`).
    // Ailleurs il repoussait la grille pour rien.
    const searchable = useMemo(
        () =>
            target.options.some((hash) =>
                isSearchablePlugFamily(defs.get(hash)?.plug?.plugCategoryIdentifier),
            ),
        [target.options, defs],
    );

    // Au doigt, donner le curseur au champ fait monter le clavier par-dessus la
    // grille qu'on vient d'ouvrir. À la souris il n'en coûte rien, et la frappe
    // peut commencer sans second clic.
    const hoverless = useHoverless();

    // Le plug d'origine ouvre la grille : c'est lui qui vide l'emplacement — mod
    // retiré, revêtement d'origine rendu à l'objet. Vient ensuite ce qui est en
    // place, puis le reste dans l'ordre du jeu.
    const ordered = useMemo(() => {
        // Dédoublonné : un emplacement laissé à son plug d'origine a le même
        // hash des deux côtés, et la grille l'aurait affiché deux fois.
        const first = new Set(
            [target.initialHash, target.equippedHash].filter(
                (hash): hash is number =>
                    hash !== undefined && target.options.includes(hash),
            ),
        );
        return [...first, ...target.options.filter((hash) => !first.has(hash))];
    }, [target.initialHash, target.equippedHash, target.options]);

    // La recherche ne porte que sur le nom et la description — ni le type, ni
    // la famille du plug : ce sont les deux seuls textes que l'utilisateur voit.
    const needle = normalizeText(query.trim());
    const options = needle
        ? ordered.filter((hash) => search.get(hash)?.includes(needle))
        : ordered;

    // L'attribut en file fait référence : c'est lui qui est marqué « équipé », et
    // c'est à lui qu'on compare le clic suivant. Les choix s'enchaînent sans
    // attendre la réponse — la file, elle, reste sérialisée à une requête.
    const equippedHash = pending.get(target.socketIndex) ?? target.equippedHash;

    return (
        <div className="socket-picker">
            {searchable && (
                <input
                    type="search"
                    className="socket-picker__search"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder={tItem("searchPlugs")}
                    aria-label={tItem("searchPlugs")}
                    // Le panneau s'ouvre au clic sur l'emplacement : à la souris
                    // le curseur est déjà là, la frappe peut commencer sans
                    // second clic. Au doigt, ce serait le clavier qui monterait.
                    autoFocus={!hoverless}
                />
            )}

            <div className="socket-picker__grid">
                {options.map((hash) => {
                    const block = blocked.get(hash);
                    return (
                        <PlugIcon
                            key={hash}
                            hash={hash}
                            def={defs.get(hash)}
                            square={target.square}
                            state={hash === equippedHash ? "equipped" : "available"}
                            onEquip={
                                write && hash !== equippedHash && !block
                                    ? () => write(target.socketIndex, hash)
                                    : undefined
                            }
                            blocked={block}
                            busy={pending.get(target.socketIndex) === hash}
                            objectives={itemState?.objectives?.[hash]}
                        />
                    );
                })}
            </div>

            {(error || failure) && (
                <p className="socket-picker__error">
                    {failure ? t(`failure.${failure}`) : error}
                </p>
            )}
        </div>
    );
}
