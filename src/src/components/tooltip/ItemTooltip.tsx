"use client";

import {useMemo, useState, type CSSProperties} from "react";
import {useTranslations} from "next-intl";
import {
    useFloating,
    offset,
    flip,
    shift,
    size,
    autoUpdate,
    FloatingPortal,
} from "@floating-ui/react";
import {useLiveQuery} from "dexie-react-hooks";
import {manifestDb} from "@/lib/manifest/db";
import {useDefinition} from "@/lib/manifest/use-definition";
import {useSheetLayout} from "@/lib/ui/use-media-query";
import {useItemData} from "@/lib/bungie/use-item-data";
import {
    useSocketColumns,
    useSocketColumnsState,
    useSocketOptions,
    useTrackerPlugs,
} from "@/lib/destiny/use-sockets";
import {
    usePlugAvailability,
    type PlugAvailability,
} from "@/lib/destiny/use-plug-availability";
import type {
    InventoryItemDefinition,
    SocketCategoryDefinition,
} from "@/lib/destiny/types";
import type {ItemDetail} from "@/lib/bungie/item";
import {
    TIER,
    tierColor,
    damageColor,
    BUCKET,
    ITEM_TYPE,
    ITEM_SUBTYPE,
    SOCKET_CATEGORY,
    WEAPON_STAT,
} from "@/lib/destiny/display";
import {
    orderStats,
    ARMOR_STAT_MAX,
    WEAPON_STAT_ORDER,
    SWORD_STAT_ORDER,
    ARMOR_STAT_ORDER,
} from "@/lib/destiny/stat-order";
import {
    ARTIFACT_RESET_CATEGORY,
    ARTIFACT_SOCKET_CATEGORIES,
} from "@/lib/destiny/sockets";
import {gearRow, type GearRow} from "@/lib/destiny/gear";
import {INVENTORY_BUCKETS} from "@/lib/destiny/buckets";
import {usePlugDescription} from "@/lib/destiny/use-plug-description";
import {useFragmentLocks} from "@/lib/destiny/use-fragment-locks";
import {subclassDamageType, isSubclass} from "@/lib/destiny/subclass";
import {useItemProgress} from "@/lib/destiny/use-item-progress";
import {useStatBreakdown} from "@/lib/destiny/use-stat-breakdown";
import {useArmorPerks} from "@/lib/destiny/use-armor-perks";
import {usePlugActionState, type QueuedItem} from "@/lib/actions/store";
import {useSnapshotEdit} from "@/lib/loadouts/groups/snapshot-edit";
import {PlugIcon} from "./PlugIcon";
import {StatBar} from "./StatBar";
import {useSharedDefinition} from "@/lib/destiny/item-defs";
import {TooltipSkeleton} from "./TooltipSkeleton";
import {SubclassSockets} from "./SubclassSockets";
import {SetBonus} from "./SetBonus";
import {TooltipHeader} from "./TooltipHeader";
import {ItemActions} from "./ItemActions";
import {WeaponSummary} from "./WeaponSummary";
import {WeaponArchetype} from "./WeaponArchetype";
import {ArmorArchetype} from "./ArmorArchetype";
import {ArmorIntrinsic} from "./ArmorIntrinsic";
import {
    PlugButton,
    PlugSlot,
    SocketPicker,
    SocketPickerProvider,
    NEUTRAL_PLUG_QUEUE,
    usePlugQueueState,
    usePlugWriter,
    useSocketPicker,
    type PickerTarget,
} from "./SocketPicker";

/**
 * Palier d'équipement qui ouvre le socket d'ajustement, et donc le repère de
 * statistique ajustée.
 */
const TUNED_GEAR_TIER = 5;

// Rangées d'emplacements de l'infobulle. Les constantes vivent hors du rendu :
// elles servent de dépendance à un `useMemo`, un tableau recréé à chaque rendu
// le relancerait sans fin.
//
// Une arme n'a qu'une rangée : mods et cosmétiques (revêtement, ornement, effet
// de frag) y tiennent côte à côte, comme en jeu. Une armure garde les siennes
// séparées — ses quatre mods et ses deux cosmétiques ne tiendraient pas sur une
// seule ligne.
const WEAPON_SOCKET_ROW = [
    SOCKET_CATEGORY.WEAPON_MODS,
    SOCKET_CATEGORY.WEAPON_COSMETICS,
] as const;
const WEAPON_PERK_ROW = [SOCKET_CATEGORY.WEAPON_PERKS] as const;
const ARMOR_MOD_ROW = [SOCKET_CATEGORY.ARMOR_MODS] as const;
const ARMOR_COSMETIC_ROW = [SOCKET_CATEGORY.ARMOR_COSMETICS] as const;

/**
 * Coques de Spectre, vaisseaux et passereaux : tous leurs emplacements sur une
 * seule rangée.
 *
 * Les catégories sont réunies plutôt que traitées à part parce qu'aucun objet
 * n'en porte plus de trois — un même objet ne verra jamais la rangée déborder,
 * et il n'y a qu'une lecture pour toutes. L'ordre est celui des index de
 * sockets, donc celui du jeu : revêtement, projection, puis les mods.
 */
const GEAR_SOCKET_ROW = [
    SOCKET_CATEGORY.GHOST_COSMETICS,
    SOCKET_CATEGORY.GHOST_PERKS,
    SOCKET_CATEGORY.GHOST_MODS,
    SOCKET_CATEGORY.GHOST_TIER,
    SOCKET_CATEGORY.SHIP_MODS,
    SOCKET_CATEGORY.SPARROW_MODS,
    SOCKET_CATEGORY.VEHICLE_PERKS,
] as const;

/**
 * Les quatre emplacements de la collection d'interactions.
 *
 * Sur sa propre rangée : c'est le seul contenu de cet objet, et ses quatre
 * emplacements tirent du même pool de 824 interactions.
 */
const EMOTE_ROW = [SOCKET_CATEGORY.EMOTES] as const;

/** Repli de `PerkColumns`, qui désigne ses emplacements par leurs index. */
const NO_CATEGORIES: readonly number[] = [];

/**
 * Attributs d'un artéfact.
 *
 * Leurs catégories de sockets n'ont aucun nom dans le manifeste : on regroupe
 * donc tout sous un libellé traduit. Les emplacements vides sont conservés,
 * contrairement à avant : ce sont eux qu'on vient remplir.
 *
 * La réinitialisation — qui déséquipe d'un coup tous les attributs — vit dans
 * un socket à part, sur sa propre ligne (voir ARTIFACT_RESET_CATEGORY).
 */
function ArtifactPerks({
                           def,
                           detail,
                           available,
                       }: {
    def: InventoryItemDefinition;
    detail: ItemDetail | undefined;
    available: PlugAvailability;
}) {
    const t = useTranslations("item");
    // Les quatre catégories sont des rangées du même bloc : leurs index de
    // sockets sont concaténés dans l'ordre du jeu.
    const indexes = useMemo(
        () =>
            ARTIFACT_SOCKET_CATEGORIES.flatMap(
                (categoryHash) =>
                    def.sockets?.socketCategories?.find(
                        (c) => c.socketCategoryHash === categoryHash,
                    )?.socketIndexes ?? [],
            ),
        [def],
    );
    const columns = useSocketOptions(def, detail, indexes, available);
    const reset = useSocketColumns(
        def,
        detail,
        ARTIFACT_RESET_CATEGORY,
        available,
    );

    if (columns.length === 0) return null;

    return (
        <>
            <div className="socket-section">
                <div className="socket-section__row">
                    {columns.map((column) => (
                        <PlugSlot
                            key={column.socketIndex}
                            column={column}
                            label={t("artifactPerks")}
                        />
                    ))}
                </div>
            </div>

            {reset.map((column) => {
                // Le socket porte deux plugs : l'emplacement vide (en place) et
                // la remise à zéro. C'est celle-ci qu'on affiche, cliquable.
                const resetHash = column.options.find(
                    (hash) => hash !== column.equippedHash,
                );
                if (!resetHash) return null;
                return (
                    <div key={column.socketIndex} className="socket-section">
                        <div className="socket-section__row">
                            <PlugButton
                                socketIndex={column.socketIndex}
                                hash={resetHash}
                            />
                        </div>
                    </div>
                );
            })}
        </>
    );
}

/**
 * Index des sockets de ces catégories, dans l'ordre du manifeste.
 *
 * Le tableau sert de dépendance à des lectures groupées : il est mémoïsé sur la
 * définition et sur la liste de catégories, elles-mêmes des constantes de
 * module. Voir l'en-tête des rangées.
 */
function useCategoryIndexes(
    def: InventoryItemDefinition | undefined,
    categoryHashes: readonly number[],
): number[] {
    return useMemo(
        () =>
            categoryHashes.flatMap(
                (categoryHash) =>
                    def?.sockets?.socketCategories?.find(
                        (c) => c.socketCategoryHash === categoryHash,
                    )?.socketIndexes ?? [],
            ),
        [def, categoryHashes],
    );
}

/** Nom d'une catégorie de sockets ("Perks d'arme", "Mods d'armure"…). */
function useCategoryName(categoryHash: number): string {
    const def = useDefinition<SocketCategoryDefinition>(
        "DestinySocketCategoryDefinition",
        categoryHash,
    );
    return def?.displayProperties?.name ?? "";
}

/**
 * Perks affichés en colonnes : une colonne par socket, avec TOUTES les options
 * équipables ; celle en place est mise en avant.
 *
 * Une colonne qui n'offre qu'un seul choix ne se clique pas : il n'y a rien à
 * changer. Les sockets verrouillés non plus.
 *
 * **Ces colonnes ne passent pas par le sélecteur flottant** — c'est tout leur
 * intérêt, un attribut d'arme n'offrant que deux ou trois choix qui tiennent
 * côte à côte. Elles portent donc leur propre insertion, et c'est le piège :
 * elles doivent redemander au contexte du sélecteur où va le choix, sans quoi
 * l'édition d'un instantané de groupe partait bel et bien chez Bungie ici,
 * alors que mods, revêtements et ornements — eux passés par le sélecteur —
 * étaient correctement détournés.
 */
function PerkColumns({
                         def,
                         detail,
                         item,
                         categoryHashes = NO_CATEGORIES,
                         indexes,
                     }: {
    def: InventoryItemDefinition;
    detail: ItemDetail | undefined;
    /** L'arme telle qu'elle part en file — ses habillages compris, pour que la
        carte du panneau puisse redessiner sa vignette. */
    item?: QueuedItem;
    categoryHashes?: readonly number[];
    /**
     * Emplacements désignés un à un, quand une catégorie ne les décrit pas.
     * C'est le cas des véhicules et des coques : leurs attributs et leurs
     * décors partagent les mêmes catégories — voir `lib/destiny/gear.ts`.
     */
    indexes?: number[];
}) {
    const t = useTranslations("actions");
    const fromCategories = useCategoryIndexes(def, categoryHashes);
    const all = useSocketOptions(def, detail, indexes ?? fromCategories);
    // Où va le choix, et l'état à montrer : les deux sont résolus par le
    // contexte du sélecteur, que ces colonnes contournent par ailleurs.
    const write = usePlugWriter(item);
    const {pending, error, failure} = usePlugQueueState(item?.itemInstanceId);
    // Les verrous viennent du contexte et non de `detail` : c'est lui qui sait
    // s'ils décrivent l'objet du moment ou l'instantané qu'on modifie. Une
    // seconde source ici aurait divergé de la première au premier changement.
    const {disabled} = useSocketPicker();

    // Le compte-frags occupe une colonne de cette catégorie sans être un
    // attribut : le compte est déjà repris dans le résumé de l'arme, l'icône
    // n'ajoute rien.
    const trackers = useTrackerPlugs(
        all.map((c) => c.equippedHash ?? c.options[0]).filter(Boolean) as number[],
    );
    const columns = all.filter(
        (c) => !trackers.has(c.equippedHash ?? c.options[0]),
    );

    if (columns.length === 0) return null;

    return (
        <div className="socket-section">
            {/*<span className="socket-section__title">{title}</span>*/}
            <div className="socket-section__columns">
                {columns.map((column) => {
                    // Rien n'est figé pendant l'attente : les colonnes restent
                    // cliquables et les choix s'empilent dans la file, qui les
                    // envoie l'un après l'autre — Bungie limite le débit des
                    // écritures sur un même compte, pas les clics.
                    const changeable =
                        Boolean(write) &&
                        column.options.length > 1 &&
                        !disabled.has(column.socketIndex);

                    // L'attribut en file prime sur celui rendu par l'API : il
                    // sert d'« équipé » à l'affichage comme à la comparaison,
                    // sans quoi un second clic dans la même colonne reproposerait
                    // ce qui vient d'être demandé.
                    const equippedHash =
                        pending.get(column.socketIndex) ?? column.equippedHash;

                    return (
                        <div key={column.socketIndex} className="socket-column">
                            {column.options.map((hash) => (
                                <PlugIcon
                                    key={hash}
                                    hash={hash}
                                    state={hash === equippedHash ? "equipped" : "available"}
                                    // Seules ces colonnes contiennent des attributs
                                    // améliorés ; ailleurs le marquage n'a pas de sens.
                                    markEnhanced
                                    // Une refonte (« Refit ») est ici une perk parmi
                                    // d'autres — voir `PlugTooltip`.
                                    catalystPerks={false}
                                    onEquip={
                                        write && changeable && hash !== equippedHash
                                            ? () => write(column.socketIndex, hash)
                                            : undefined
                                    }
                                    busy={pending.get(column.socketIndex) === hash}
                                />
                            ))}
                        </div>
                    );
                })}
            </div>

            {/* Le refus est aussi dans le panneau des actions, mais c'est ici
                qu'on vient de cliquer : le motif doit être sous les yeux. Le
                plus fréquent — « ce changement n'est pas gratuit » — vient de
                Bungie, déjà localisé. */}
            {(error || failure) && (
                <p className="socket-section__error">
                    {failure ? t(`failure.${failure}`) : error}
                </p>
            )}
        </div>
    );
}

/**
 * Sockets affichés en simple ligne (mods, cosmétiques) : le plug équipé de
 * chacun, cliquable pour ouvrir le sélecteur de son socket.
 *
 * Plusieurs catégories peuvent partager la rangée — sur une arme, les mods et
 * les cosmétiques (revêtement, ornement, effet de frag) tiennent sur la même,
 * comme en jeu. Le regroupement se fait sur les index de sockets, donc sans
 * ajouter de lecture : le nombre de hooks ne dépend pas du nombre de
 * catégories.
 */
function PlugRow({
                     def,
                     detail,
                     available,
                     categoryHashes,
                     indexes,
                     square = true,
                 }: {
    def: InventoryItemDefinition;
    detail: ItemDetail | undefined;
    available: PlugAvailability;
    categoryHashes: readonly number[];
    /** Emplacements désignés un à un — voir `PerkColumns.indexes` */
    indexes?: number[];
    square?: boolean;
}) {
    const fromCategories = useCategoryIndexes(def, categoryHashes);
    const columns = useSocketOptions(
        def,
        detail,
        indexes ?? fromCategories,
        available,
    );
    // Nom de repli quand le plug équipé n'a pas de type affichable : celui de
    // la première catégorie, la plus représentative de la rangée.
    const title = useCategoryName(categoryHashes[0]);

    // Même écart que dans les colonnes d'attributs : certaines armes portent
    // leur compteur dans une catégorie affichée en rangée.
    const trackers = useTrackerPlugs(
        columns.map((c) => c.equippedHash).filter(Boolean) as number[],
    );
    const equipped = columns.filter(
        (c) => c.equippedHash && !trackers.has(c.equippedHash),
    );

    if (equipped.length === 0) return null;

    return (
        <div className="socket-section">
            {/*<span className="socket-section__title">{title}</span>*/}
            <div className="socket-section__row">
                {equipped.map((column) => (
                    <PlugSlot
                        key={column.socketIndex}
                        column={column}
                        square={square}
                        label={title}
                    />
                ))}
            </div>
        </div>
    );
}

/**
 * Emplacements d'une coque de Spectre, d'un vaisseau ou d'un passereau, en
 * trois rangées.
 *
 * Le découpage vient de la **famille** du plug d'origine de chaque socket et
 * non de sa catégorie — voir `lib/destiny/gear.ts`, qui explique pourquoi le
 * klaxon d'un passereau partage la catégorie de son revêtement :
 *
 *   1. les attributs (moteur, mod de passereau, mod de vaisseau, module de
 *      Spectre) : ils ne se changent pas, on les montre comme les attributs
 *      d'une arme ;
 *   2. les mods de Spectre et le palier, qui, eux, s'échangent ;
 *   3. les décors : revêtement, projection, effet d'apparition, klaxon.
 */
function GearSockets({
                         def,
                         detail,
                         available,
                         item,
                     }: {
    def: InventoryItemDefinition;
    detail: ItemDetail | undefined;
    available: PlugAvailability;
    item?: QueuedItem;
}) {
    const indexes = useCategoryIndexes(def, GEAR_SOCKET_ROW);

    // Une seule lecture groupée pour tous les emplacements : la famille se lit
    // sur le plug d'ORIGINE, qu'il faut donc aller chercher dans le manifeste.
    const rows = useLiveQuery(
        async () => {
            const hashes = indexes.map(
                (index) => def.sockets?.socketEntries[index]?.singleInitialItemHash ?? 0,
            );
            const plugRows = await manifestDb.definitions.bulkGet(
                hashes.map(
                    (hash) =>
                        ["DestinyInventoryItemDefinition", hash] as [string, number],
                ),
            );

            const out: Record<GearRow, number[]> = {perk: [], cosmetic: [], mod: []};
            indexes.forEach((index, i) => {
                const plugDef = plugRows[i]?.data as InventoryItemDefinition | undefined;
                out[gearRow(plugDef)].push(index);
            });
            return out;
        },
        // Le tableau est recréé à chaque rendu : la dépendance porte sur son
        // contenu, comme partout ailleurs dans le projet.
        [def, indexes.join(",")],
    );

    if (!rows) return null;

    return (
        <>
            <PerkColumns
                def={def}
                detail={detail}
                item={item}
                indexes={rows.perk}
            />
            <PlugRow
                def={def}
                detail={detail}
                available={available}
                categoryHashes={GEAR_SOCKET_ROW}
                indexes={rows.mod}
            />
            <PlugRow
                def={def}
                detail={detail}
                available={available}
                categoryHashes={GEAR_SOCKET_ROW}
                indexes={rows.cosmetic}
            />
        </>
    );
}

export function ItemTooltip({
                                itemHash,
                                itemInstanceId,
                                state,
                                versionNumber,
                                gearTier,
                                onClose,
                            }: {
    itemHash: number;
    itemInstanceId?: string;
    state?: number;
    versionNumber?: number;
    gearTier?: number;
    /** Referme l'infobulle — voir `ItemActions.onDone`. */
    onClose?: () => void;
}) {
    const t = useTranslations("item");
    const tCommon = useTranslations("common");
    // —— La définition vient du LOT, pas d'une requête à elle ————
    //
    // Le lot partagé (ItemDefsProvider) porte déjà la définition de tout ce que
    // l'arbre affiche : la lire là est synchrone. Une requête Dexie par
    // infobulle, elle, faisait paraître un « Chargement… » d'une ligne, puis
    // l'infobulle entière — soit un saut de plusieurs centaines de pixels à
    // chaque ouverture, et un replacement de l'ancrage dans la foulée.
    //
    // La lecture à l'unité ne subsiste que pour ce que le lot n'a pas : un objet
    // hors profil, comme ceux d'un partage public.
    const shared = useSharedDefinition(itemHash);
    const fetched = useDefinition<InventoryItemDefinition>(
        "DestinyInventoryItemDefinition",
        shared ? null : itemHash,
    );
    const def = shared ?? fetched;
    // Servi depuis le préchargement du profil dans le cas normal — donc sans
    // attente. Le squelette ne s'affiche que pour un objet absent du profil,
    // qu'il faut alors aller chercher à l'unité.
    const {detail: liveDetail, pending: awaitingDetail} = useItemData(itemInstanceId);

    /**
     * L'infobulle sert-elle à modifier un **instantané** de groupe ?
     *
     * Le contexte traverse le portail qui la monte : c'est la ligne de
     * l'éditeur qui l'a ouverte, et son emplacement de groupe qui fait foi.
     */
    const snapshotEdit = useSnapshotEdit(itemInstanceId, liveDetail, def);

    /**
     * Le détail de l'objet, avec les attributs de l'instantané substitués.
     *
     * **Un seul point à toucher**, et c'est ce qui rend la greffe tenable :
     * `buildColumns`, chaque rangée et le sélecteur lisent tous le plug en place
     * dans `detail.sockets`. Les remplacer ici fait lire l'instantané à tout
     * l'arbre d'un coup, au lieu d'une dérogation par consommateur. Le reste du
     * détail — statistiques, énergie, sockets masqués — reste celui de l'objet :
     * c'est bien lui qui porte l'instantané.
     */
    const detail = useMemo(
        () =>
            snapshotEdit && liveDetail
                ? {
                    ...liveDetail,
                    sockets: snapshotEdit.sockets,
                    // Les totaux, eux, restent ceux des attributs réellement
                    // en place : c'est de là que part la décomposition.
                    statSockets: liveDetail.statSockets ?? liveDetail.sockets,
                }
                : liveDetail,
        [snapshotEdit, liveDetail],
    );
    // L'attente sert au squelette : toutes les lectures de sockets partent du
    // même rendu et reviennent de la même transaction Dexie, celle-ci dit donc
    // l'état des autres.
    const {columns: intrinsic, pending: awaitingSockets} = useSocketColumnsState(
        def,
        detail,
        SOCKET_CATEGORY.INTRINSIC,
    );
    // Niveau d'arme façonnée et compte-frags (composant 309)
    const progress = useItemProgress(detail);
    // Archétype d'armure et, sur une exotique, l'attribut qui la définit
    const armorPerks = useArmorPerks(detail);
    // Mods, revêtements, ornements, aspects… débloqués sur le compte : sans
    // eux, aucun moyen de savoir ce qui est équipable dans un emplacement.
    const available = usePlugAvailability(itemInstanceId);

    // Engrammes, objets à usage unique, modificateurs : rien d'autre ne dit à
    // quoi ils servent. Les mods n'ont souvent pas de description propre — leur
    // effet vit dans leurs perks —, d'où la cascade de `usePlugDescription`
    // plutôt qu'une simple lecture de `displayProperties`.
    const isInventoryItem = INVENTORY_BUCKETS.includes(
        def?.inventory?.bucketTypeHash ?? 0,
    );
    const description = usePlugDescription(isInventoryItem ? def : undefined);

    // L'objet tel qu'il part en file d'actions. Les habillages en font partie :
    // la carte du panneau est montée hors de la grille et ne peut pas les
    // retrouver seule.
    const queued: QueuedItem | undefined = useMemo(
        () =>
            itemInstanceId
                ? {itemHash, itemInstanceId, state, versionNumber, gearTier}
                : undefined,
        [itemHash, itemInstanceId, state, versionNumber, gearTier],
    );

    // Socket dont le sélecteur est ouvert. Il vit ici et non dans chaque
    // rangée : un seul panneau à la fois, et c'est l'infobulle entière qui lui
    // sert d'ancre.
    const [picker, setPicker] = useState<PickerTarget | undefined>();
    const queueState = usePlugActionState(itemInstanceId);
    // En édition d'instantané l'écriture est locale et immédiate : il n'y a ni
    // attente ni refus à montrer, et ceux d'une insertion réelle en cours sur le
    // même objet n'auraient rien à voir avec ce qu'on édite.
    const {pending, error, failure} = snapshotEdit ? NEUTRAL_PLUG_QUEUE : queueState;

    /**
     * Les attributs tels que l'infobulle les **montre**, insertion en attente
     * comprise.
     *
     * C'est cette liste-là qui décide des emplacements de fragments ouverts :
     * changer un aspect doit les ouvrir ou les fermer sur-le-champ, alors que
     * `detail.disabledSockets` décrit le dernier profil rendu par Bungie et ne
     * bougera qu'une fois la file d'actions vidée.
     */
    const shownSockets = useMemo(() => {
        const sockets = detail?.sockets;
        if (!sockets || pending.size === 0) return sockets;
        const next = [...sockets];
        for (const [socketIndex, plugHash] of pending) next[socketIndex] = plugHash;
        return next;
    }, [detail?.sockets, pending]);
    const liveLocks = useFragmentLocks(def, shownSockets);

    // Ce que le sélecteur juge pour griser ses options : les attributs montrés
    // — un aspect qu'on vient de choisir doit griser son double sur-le-champ.
    const energyCapacity = detail?.instance?.energy?.energyCapacity;
    const plugObjectives = detail?.plugObjectives;
    const pickerItemState = useMemo(
        () => ({def, sockets: shownSockets, energyCapacity, objectives: plugObjectives}),
        [def, shownSockets, energyCapacity, plugObjectives],
    );

    // Statistiques décomposées (base, attributs et mods, pièce maîtresse) et
    // recalculées sur les attributs montrés : elles suivent un changement sans
    // attendre Bungie. Armes et armures seulement — une doctrine n'expose que
    // des écarts.
    const breakdownWeapon = def?.itemType === ITEM_TYPE.Weapon;
    const breakdownEnabled = breakdownWeapon || def?.itemType === ITEM_TYPE.Armor;
    const breakdownStats = useMemo(
        () => (breakdownEnabled ? Object.keys(detail?.stats ?? {}).map(Number) : []),
        [breakdownEnabled, detail?.stats],
    );
    const statBreakdown = useStatBreakdown({
        def,
        detail,
        shownSockets,
        statHashes: breakdownStats,
        weapon: breakdownWeapon,
        state,
        gearTier: detail?.instance?.gearTier ?? gearTier,
        weaponLevel: progress.weaponLevel,
    });

    // Le panneau s'ancre à l'infobulle, pas à l'icône cliquée : il la longe sur
    // toute sa hauteur, comme dans la maquette. `size` la lui impose comme
    // plafond — au-delà, il défile.
    // En feuille basse, le sélecteur ne flotte plus : il n'y a pas de place à
    // côté de l'infobulle, elle occupe déjà toute la largeur. Il s'empile donc
    // à sa suite, dans son propre défilement.
    const sheet = useSheetLayout();

    const {refs, floatingStyles} = useFloating({
        open: Boolean(picker),
        placement: "right-end",
        middleware: [
            offset(8),
            flip({fallbackPlacements: ["left-end"]}),
            shift({padding: 8}),
            size({
                padding: 8,
                apply({availableHeight, rects, elements}) {
                    // Une variable CSS, pas un `max-height` sur le calque : le
                    // calque n'a pas de débordement à lui, c'est le panneau
                    // qu'il contient qui doit être borné — sinon rien ne le
                    // retient et sa grille ne défile pas.
                    elements.floating.style.setProperty(
                        "--picker-max-height",
                        `${Math.min(availableHeight, rects.reference.height)}px`,
                    );
                },
            }),
        ],
        whileElementsMounted: sheet ? undefined : autoUpdate,
    });

    // Reste le cas où la définition n'est pas encore là — un objet hors lot.
    // L'infobulle garde alors sa forme : même largeur, un en-tête et un corps
    // au squelette. Une ligne de texte à la place, c'était la boîte d'un
    // centimètre qui devenait une infobulle pleine sous le curseur.
    if (!def) {
        return (
            <div className="item-tooltip item-tooltip--loading">
                <span className="visually-hidden">{tCommon("loading")}</span>
                <div className="item-tooltip__body">
                    <TooltipSkeleton kind="other"/>
                </div>
            </div>
        );
    }

    // Le squelette tient tant que le CORPS n'a rien à montrer, et pas seulement
    // pendant la requête qui va chercher le détail. Entre le premier rendu de
    // l'infobulle et l'arrivée du détail — même préchargé — il y a une image où
    // le corps est vide : mesuré, un en-tête seul de 80 px, puis 428 d'un coup
    // une frame plus tard, et l'ancrage qui se replace dans la foulée.
    //
    // Un objet sans instance (une pile de matériaux) n'a pas de détail à
    // attendre : il n'y a rien à couvrir.
    // Un objet sans emplacement — matériau, clé, monnaie — n'a pas de corps à
    // attendre : l'infobulle s'y réduit à son en-tête, et la lecture des
    // sockets, qui ne rendra rien, n'a pas à la faire patienter.
    const hasSockets = Boolean(def.sockets?.socketEntries?.length);
    const awaitingBody =
        awaitingDetail ||
        (Boolean(itemInstanceId) && !detail) ||
        (hasSockets && awaitingSockets);

    const isWeapon = def.itemType === ITEM_TYPE.Weapon;
    const isArmor = def.itemType === ITEM_TYPE.Armor;

    const power = detail?.instance?.primaryStat?.value;
    // Les doctrines portent leur élément dans talentGrid.hudDamageType, pas dans
    // defaultDamageType (toujours 0 chez elles).
    const subclassElement = subclassDamageType(def);
    const damage =
        subclassElement ?? detail?.instance?.damageType ?? def.defaultDamageType;
    const archetypeHash = intrinsic[0]?.equippedHash;

    // Stats : armure = toujours affichées ; arme = uniquement une fois épinglé.
    // L'ordre suit celui du jeu et dépend du type d'objet — les épées ont leur
    // propre jeu de statistiques.
    const isSword = def.itemSubType === ITEM_SUBTYPE.Sword;
    // Une doctrine expose les mêmes statistiques qu'une armure : ce sont les
    // écarts apportés par ses fragments, déjà totalisés par l'API.
    const isSubclassItem = isSubclass(def);
    const statOrder =
        isArmor || isSubclassItem
            ? ARMOR_STAT_ORDER
            : isSword
                ? SWORD_STAT_ORDER
                : WEAPON_STAT_ORDER;
    const statEntries = orderStats(detail?.stats ?? {}, statOrder).map((stat) => ({
        ...stat,
        value: statBreakdown[stat.statHash]?.total ?? stat.value,
    }));
    // Tout est affiché d'emblée : l'infobulle ne s'ouvre plus qu'au clic, donc
    // elle est toujours volontaire — plus de version « survol » abrégée.
    const showStats = isArmor || isSubclassItem || isWeapon;
    // Les stats d'arme sont sur 100, celles d'armure sur ARMOR_STAT_MAX : une
    // échelle fixe, pour que deux pièces se comparent d'une infobulle à l'autre.
    // Pour le reste (doctrines), échelle relative — les valeurs sans barre
    // (cadence, chargeur…) en sont exclues, sinon une cadence de 900 écraserait
    // toutes les autres barres.
    const statMax = isWeapon
        ? 100
        : isArmor
            ? ARMOR_STAT_MAX
            : statEntries.reduce(
                (max, stat) => (stat.withBar ? Math.max(max, stat.value) : max),
                1,
            );

    // Le repère de statistique ajustée ne concerne que les armures légendaires
    // de palier 5 : ailleurs il n'y a pas de socket d'ajustement, et la colonne
    // ne doit pas être réservée pour rien.
    const showTuned =
        isArmor &&
        def.inventory?.tierType === TIER.Legendary &&
        gearTier === TUNED_GEAR_TIER &&
        armorPerks.tunedStatHash !== undefined;

    const rpm =
        statBreakdown[WEAPON_STAT.RPM]?.total ?? detail?.stats?.[WEAPON_STAT.RPM];
    const impact =
        statBreakdown[WEAPON_STAT.IMPACT]?.total ?? detail?.stats?.[WEAPON_STAT.IMPACT];
    const energy = detail?.instance?.energy;

    // Un artéfact n'est identifiable que par son emplacement : son `itemType`
    // vaut 0 (voir CLAUDE.md). Ni lui ni une doctrine n'ont de puissance à
    // afficher — la valeur que renvoie l'API n'a pas de sens pour eux.
    const isArtifact = def.inventory?.bucketTypeHash === BUCKET.Artifact;
    const showPower = !isSubclassItem && !isArtifact;

    // Le sélecteur garde son socket, pas l'état du socket : après une
    // insertion réussie, le plug en place a changé et il doit le refléter.
    const target: PickerTarget | undefined = picker && {
        ...picker,
        equippedHash: detail?.sockets?.[picker.socketIndex] || picker.equippedHash,
    };

    return (
        <SocketPickerProvider
            value={{
                item: queued,
                target,
                toggle: (next) =>
                    setPicker((current) =>
                        current?.socketIndex === next.socketIndex ? undefined : next,
                    ),
                // Trois sources, une seule vraie à la fois : l'instantané
                // qu'on modifie, les aspects montrés pour une doctrine portée
                // (voir `useFragmentLocks`), et l'API pour tout le reste.
                disabled:
                    snapshotEdit?.locked ??
                    (isSubclassItem
                        ? liveLocks
                        : new Set(detail?.disabledSockets ?? [])),
                pending,
                onPick: snapshotEdit?.onPick,
                itemState: pickerItemState,
            }}
        >
        <div
            // setReference est un callback ref stable de Floating UI
            ref={refs.setReference}
            className="item-tooltip"
            style={
                {
                    // Pour une doctrine élémentaire, l'accent et le fond de l'en-tête
                    // suivent la couleur de son élément plutôt que sa rareté.
                    "--tier-color":
                        subclassElement !== undefined
                            ? damageColor(subclassElement)
                            : tierColor(def.inventory?.tierType),
                    "--damage-color": damageColor(damage),
                } as CSSProperties
            }
        >
            {/* Nom, type et rareté, avec filigrane et palier d'équipement à droite.
                La vignette n'y figure plus : l'infobulle est ancrée à l'icône de
                l'objet, qui reste sous les yeux. */}
            <TooltipHeader
                def={def}
                state={state}
                versionNumber={versionNumber}
                gearTier={gearTier}
            />

            <div className="item-tooltip__body">
                {awaitingBody ? (
                    <TooltipSkeleton
                        kind={isWeapon ? "weapon" : isArmor ? "armor" : "other"}
                        reserve={hasSockets}
                    />
                ) : (
                    <>
                        {description && (
                            <p className="item-tooltip__description">{description}</p>
                        )}

                        {/* Puissance et élément, munitions, niveau d'arme, compte-frags */}
                        {isWeapon && (
                            <WeaponSummary
                                damageType={damage}
                                power={power}
                                ammoType={def.equippingBlock?.ammoType}
                                progress={progress}
                            />
                        )}

                        {/* Hors des armes : puissance, et pour une armure son
                            archétype — à la place qu'occupent les munitions sur
                            une arme. */}
                        {!isWeapon &&
                            ((showPower && power != null) || armorPerks.archetypeHash) && (
                            <div className="item-tooltip__power">
                                {showPower && power != null && (
                                    <span className="item-tooltip__power-value">{power}</span>
                                )}
                                {armorPerks.archetypeHash && (
                                    <ArmorArchetype hash={armorPerks.archetypeHash}/>
                                )}
                            </div>
                        )}

                        {/* Statistiques */}
                        {showStats && statEntries.length > 0 && (
                            <div className="item-tooltip__stats">
                                {statEntries.map((stat) => (
                                    <StatBar
                                        key={stat.statHash}
                                        statHash={stat.statHash}
                                        value={stat.value}
                                        // Doctrine : ce sont des écarts (0, ±10), une barre n'aurait
                                        // pas de sens — on les affiche signés.
                                        withBar={stat.withBar && !isSubclassItem}
                                        signed={isSubclassItem}
                                        max={statMax}
                                        breakdown={statBreakdown[stat.statHash]}
                                        tuned={
                                            showTuned
                                                ? stat.statHash === armorPerks.tunedStatHash
                                                : undefined
                                        }
                                    />
                                ))}
                            </div>
                        )}

                        {/* Capacité d'énergie (armure) */}
                        {isArmor && energy && energy.energyCapacity > 0 && (
                            <div className="item-tooltip__energy">
                                <span className="item-tooltip__energy-title">
                                  {energy.energyCapacity} {t("energy")}
                                </span>
                                <div className="item-tooltip__energy-pips">
                                    {Array.from({length: energy.energyCapacity}).map((_, i) => (
                                        <span
                                            key={i}
                                            className={`item-tooltip__energy-pip${
                                                i < energy.energyUsed
                                                    ? " item-tooltip__energy-pip--used"
                                                    : ""
                                            }`}
                                        />
                                    ))}
                                </div>
                            </div>
                        )}

                        {/* Archétype (arme) : intrinsèque, cadence / impact, et type
                            anti-champion à droite */}
                        {isWeapon && archetypeHash && (
                            <WeaponArchetype
                                itemHash={itemHash}
                                archetypeHash={archetypeHash}
                                breakerType={def.breakerType}
                                rpm={rpm}
                                impact={impact}
                            />
                        )}

                        {/* Perks : toutes les options équipables, en colonnes */}
                        {isWeapon && (
                            <PerkColumns
                                def={def}
                                detail={detail}
                                item={queued}
                                categoryHashes={WEAPON_PERK_ROW}
                            />
                        )}
                        {/* Armure exotique : son attribut intrinsèque, mis en page
                            comme l'armature d'une arme.

                            Il remplace la ligne d'icônes « Attributs de l'armure » :
                            cette catégorie de sockets ne contient rien d'autre que
                            l'archétype — remonté près de la puissance — et trois
                            emplacements de statistiques que le manifeste laisse
                            vides (180 plugs `armor_stats`, aucun avec nom ni icône). */}
                        <div className="intrinsic-rows">
                            {isArmor &&
                                armorPerks.intrinsicHashes?.map((hash) => (
                                    <ArmorIntrinsic key={hash} hash={hash}/>
                                ))}
                        </div>


                        {/* Bonus d'ensemble : au même niveau que les attributs
                            d'armure exotique, donc avant les mods */}
                        {isArmor && <SetBonus def={def}/>}

                        {/* Mods et cosmétiques : plug équipé de chaque socket,
                            cliquable pour choisir ce qu'on y met. Les
                            cosmétiques d'arme (revêtement, ornement, effet de
                            frag) ont leur propre catégorie, distincte de celle
                            des armures. */}
                        <PlugRow
                            def={def}
                            detail={detail}
                            available={available}
                            categoryHashes={WEAPON_SOCKET_ROW}
                        />
                        <PlugRow
                            def={def}
                            detail={detail}
                            available={available}
                            categoryHashes={ARMOR_MOD_ROW}
                        />
                        <PlugRow
                            def={def}
                            detail={detail}
                            available={available}
                            categoryHashes={ARMOR_COSMETIC_ROW}
                        />

                        {/* Coque de Spectre, vaisseau, passereau : attributs,
                            mods, puis décors — trois rangées, découpées par
                            famille de plug (voir GearSockets). */}
                        <GearSockets
                            def={def}
                            detail={detail}
                            available={available}
                            item={queued}
                        />
                        <PlugRow
                            def={def}
                            detail={detail}
                            available={available}
                            categoryHashes={EMOTE_ROW}
                        />

                        {/* Attributs équipés sur un artéfact, et sa remise à zéro */}
                        {isArtifact && (
                            <ArtifactPerks
                                def={def}
                                detail={detail}
                                available={available}
                            />
                        )}

                        {/* Compétences, aspects et fragments d'une doctrine */}
                        {isSubclassItem && (
                            <SubclassSockets
                                def={def}
                                detail={detail}
                                available={available}
                            />
                        )}
                    </>
                )}

                {/* En feuille basse, le sélecteur est un bloc de plus DANS le
                    corps : c'est lui qui défile, l'en-tête et le pied d'actions
                    restant en place quoi qu'il arrive. */}
                {target && sheet && (
                    <div className="item-tooltip__picker">
                        <SocketPicker target={target} error={error} failure={failure}/>
                    </div>
                )}
            </div>

            {/* Où envoyer l'objet, en pied : après ce qu'il EST vient ce qu'on
                peut en faire. Absent de l'édition d'un instantané, où rien ne
                se déplace — on y désigne ce qu'un groupe portera. */}
            {queued && !snapshotEdit && (
                <ItemActions item={queued} onDone={onClose}/>
            )}
        </div>

            {/* Deuxième infobulle : les options du socket cliqué. Dans un
                portail, comme l'infobulle d'objet — elle ne doit pas être
                rognée par elle. */}
            {target && !sheet && (
                <FloatingPortal>
                    <div
                        // setFloating est un callback ref stable de Floating UI
                        // eslint-disable-next-line react-hooks/refs
                        ref={refs.setFloating}
                        style={floatingStyles}
                        className="floating-layer floating-layer--picker"
                    >
                        <SocketPicker target={target} error={error} failure={failure}/>
                    </div>
                </FloatingPortal>
            )}
        </SocketPickerProvider>
    );
}
