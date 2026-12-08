// Ce qu'équiper un groupe demande, calculé avant tout envoi.
//
// Un module **pur**, comme `edit.ts` : il reçoit le groupe, l'état des
// emplacements du personnage et de quoi interroger le profil, et rend un plan.
// Rien n'est envoyé ici, rien n'est réactif — d'où l'absence de "use client".
//
// La séquence suit le cahier des charges : vider les emplacements, puis, pour
// chacun de ceux du groupe, équiper ses objets avec leurs attributs et écraser
// l'emplacement avec ce qui est alors équipé. **L'ordre dans lequel les
// emplacements y passent, lui, n'est pas celui du personnage** : il est choisi
// pour que deux emplacements qui se ressemblent se suivent — voir
// `equip-order.ts`.

import type {DestinyLoadout} from "@/lib/bungie/profile";
import type {QueuedItem} from "@/lib/actions/store";
import {INVALID_HASH, isEmptyLoadout, isRealHash} from "../loadout";
import type {LoadoutIdentifierHashes} from "../use-loadout-identifiers";
import type {GroupLoadout} from "./types";
// Chemin relatif et non alias : c'est une valeur, et `@/…` ne se résout pas
// hors du bundler — les vérifications de `scripts/checks` l'exécutent.
import {ARMOR_BUCKETS, WEAPON_BUCKETS} from "../../destiny/buckets";
import {
    orderCost,
    orderEquipSlots,
    type EquipState,
    type OrderedSlot,
} from "./equip-order";

/** Un attribut à poser une fois l'objet équipé. */
export interface PlannedPlug {
    itemInstanceId: string;
    itemHash: number;
    socketIndex: number;
    plugItemHash: number;
}

/** Ce qu'un emplacement du groupe demande, dans l'ordre. */
export interface PlannedGroupSlot {
    /** Place de l'emplacement dans la liste du personnage, à partir de 0 */
    loadoutIndex: number;
    /** Apparence à donner à l'emplacement : `SnapshotLoadout` exige les trois */
    identifiers: LoadoutIdentifierHashes;
    /** Objets à équiper : ceux de l'instantané, exotiques en dernier */
    equip: QueuedItem[];
    /** Attributs à poser ensuite — seuls ceux qui diffèrent */
    plugs: PlannedPlug[];
}

/** Pourquoi un emplacement du groupe est écarté. */
export type SkipReason =
    /** Aucun de ses objets n'existe encore dans le profil */
    | "noItems"
    /**
     * Apparence incomplète. `SnapshotLoadout` exige les trois identifiants et
     * refuse la sentinelle : l'appel partirait pour être refusé.
     */
    | "noIdentifiers";

export interface SkippedGroupSlot {
    loadoutIndex: number;
    reason: SkipReason;
}

export interface GroupEquipPlan {
    /** Emplacements du personnage à vider, dans l'ordre */
    clear: number[];
    /** Emplacements à équiper, **dans l'ordre d'exécution choisi** */
    slots: PlannedGroupSlot[];
    skipped: SkippedGroupSlot[];
    /**
     * Emplacements que le jeu porte **déjà** tels que le groupe les décrit :
     * ni équipés, ni écrasés, ni vidés. Voir `matchesInGame`.
     */
    unchanged: number[];
    /**
     * Requêtes que les équipements et les attributs demanderont, l'ordre choisi
     * pris en compte — un objet déjà en place n'en coûte aucune. Les vidages et
     * les écrasements n'y sont pas : voir `planRequestCount`.
     */
    changes: number;
    /**
     * Armes et armures du personnage que le groupe ne cite pas, à ranger au
     * coffre — absent quand le réglage est coupé. Voir `planVaultSweep`.
     */
    vault?: VaultSweep;
}

/** Une arme ou une armure du personnage, et l'emplacement qu'elle occupe. */
export interface CharacterGear {
    item: QueuedItem;
    bucketHash: number;
}

/**
 * Ce que le rangement envoie au coffre, en deux vagues.
 *
 * Deux et non une, parce que l'API ne sait pas déséquiper : un objet porté au
 * moment du plan ne se range qu'une fois que la séquence l'a remplacé — si elle
 * le remplace.
 */
export interface VaultSweep {
    /**
     * Stockés dès maintenant : rangés **avant** les équipements. Ils libèrent
     * l'inventaire où arrivent les objets du groupe, qui sinon provoqueraient
     * des évictions — et une éviction choisit le moins précieux, pas le moins
     * utile : elle pouvait renvoyer au coffre un objet du groupe attendu par
     * l'emplacement suivant.
     */
    before: QueuedItem[];
    /**
     * Portés au moment du plan : rangés **après** la séquence, et seulement si
     * elle les a ôtés. Un emplacement que le groupe ne couvre jamais (aucun
     * casque nulle part) laisse le sien en place — voir
     * `QueuedMoveAction.ifStored`.
     */
    after: QueuedItem[];
}

/**
 * Ce que le plan ne peut pas deviner : l'état du profil.
 *
 * Injecté comme dans `edit.ts` — le module reste ainsi exécutable hors React,
 * et vérifiable (voir « Vérifier son travail »).
 */
export interface GroupEquipContext {
    /**
     * L'objet tel qu'il part en file, ou `undefined` s'il a disparu du profil
     * (démantelé depuis l'enregistrement). Ses habillages en font partie : la
     * carte du panneau d'actions redessine sa vignette.
     */
    itemOf: (itemInstanceId: string) => QueuedItem | undefined;
    /** Attributs actuels de l'objet, indexés par index de socket */
    socketsOf: (itemInstanceId: string) => readonly number[];
    /**
     * L'attribut à poser réellement, à la place de celui qu'un emplacement a
     * enregistré.
     *
     * Une arme façonnée, améliorée ou montée d'un palier **remplace ses
     * attributs par leur version améliorée**, qui porte un autre hash — et
     * l'opération n'existe pas dans l'API : le groupe n'en sait rien jusqu'à ce
     * qu'il constate l'écart. Sans cette résolution, la séquence demandait
     * l'ancien hash, que l'arme n'offre plus, et Bungie refusait. Voir
     * `upgradedPlug`.
     *
     * Elle est appliquée **avant tout le reste** — relevé des sockets
     * volatils, filtre des attributs déjà en place, calcul de l'ordre : tous
     * comparent des hashes, et les faire travailler sur des valeurs périmées
     * fausserait aussi bien le plan que son coût annoncé.
     */
    resolvePlug: (
        itemInstanceId: string,
        socketIndex: number,
        plugItemHash: number,
    ) => number;
    /**
     * L'attribut enregistré occupe-t-il un emplacement que l'API ne laisse pas
     * changer — pièce maîtresse d'arme ou d'armure, catalyseur, mémento ?
     *
     * `InsertSocketPlugFree`, la seule insertion ouverte à une application,
     * refuse ce qui coûte des matériaux. Demander un tel attribut ne menait
     * qu'à un refus de Bungie, une requête perdue sur un débit limité, et un
     * emplacement marqué en échec alors que tout le reste avait abouti. Il est
     * donc traité comme un socket non enregistré : le jeu garde ce que l'objet
     * porte, et l'écrasement l'enregistre tel quel. Omis, aucun ne l'est.
     *
     * Le test porte sur la valeur **enregistrée**, avant `resolvePlug` : une
     * pièce maîtresse n'a pas de version améliorée à substituer.
     */
    isLockedPlug?: (plugItemHash: number) => boolean;
    /**
     * Instances équipées sur le personnage avant toute action.
     *
     * Elles décident par quel emplacement commencer : celui qui ressemble le
     * plus à ce qui est déjà porté ne coûte presque rien. Le vidage qui le
     * précède n'y change rien — `ClearLoadout` efface un emplacement
     * enregistré, il ne déséquipe personne.
     */
    equippedNow: readonly string[];
    /**
     * L'objet est-il exotique ? Il décide de l'ordre des équipements d'un
     * emplacement — voir `exoticsLast`. Omis, aucun ne l'est.
     */
    isExotic?: (itemHash: number) => boolean;
}

/**
 * Les objets d'un emplacement, **non exotiques d'abord**.
 *
 * Le jeu n'accepte qu'une arme et qu'une armure exotiques équipées. Passer
 * d'un exotique cinétique à un exotique énergétique, dans l'ordre de
 * l'instantané, demandait de chasser le premier par un remplaçant — amené du
 * coffre au besoin, soit deux requêtes de plus, voire un refus. Équiper avant
 * lui l'arme légendaire que l'emplacement prévoit de toute façon dans son
 * emplacement fait le même travail gratuitement : l'exotique part de lui-même.
 *
 * Le tri est stable : à rareté égale, l'ordre de l'instantané demeure.
 */
function exoticsLast(
    items: QueuedItem[],
    isExotic: ((itemHash: number) => boolean) | undefined,
): QueuedItem[] {
    if (!isExotic) return items;
    return [
        ...items.filter((item) => !isExotic(item.itemHash)),
        ...items.filter((item) => isExotic(item.itemHash)),
    ];
}

/** Clé d'un socket précis d'un objet précis. */
function socketKey(itemInstanceId: string, socketIndex: number): string {
    return `${itemInstanceId}:${socketIndex}`;
}

/**
 * Les sockets que la séquence fait **changer de valeur** en cours de route.
 *
 * Un même objet sert souvent plusieurs emplacements d'un groupe — un personnage
 * n'a qu'une doctrine par élément, et deux emplacements peuvent en demander des
 * compétences différentes. Le socket prend alors une valeur, puis une autre.
 *
 * Ce relevé est ce qui autorise — ou non — d'écarter un attribut déjà en place.
 * Voir `plugsToInsert`.
 */
function volatileSockets(
    groupLoadouts: readonly GroupLoadout[],
): Set<string> {
    const seen = new Map<string, number>();
    const volatiles = new Set<string>();

    for (const loadout of groupLoadouts) {
        for (const entry of loadout.items) {
            entry.plugItemHashes.forEach((plugItemHash, socketIndex) => {
                // Les valeurs qui ne demandent rien ne changent rien non plus.
                if (plugItemHash === INVALID_HASH || plugItemHash === 0) return;
                const key = socketKey(entry.itemInstanceId, socketIndex);
                const first = seen.get(key);
                if (first === undefined) seen.set(key, plugItemHash);
                else if (first !== plugItemHash) volatiles.add(key);
            });
        }
    }

    return volatiles;
}

/**
 * Les attributs d'un objet qu'il faut réellement poser.
 *
 * Trois valeurs enregistrées ne demandent **rien**, et les confondre coûterait
 * des requêtes que Bungie limite :
 *
 *  - la sentinelle `INVALID_HASH` — socket non enregistré, ou socket à choix
 *    unique dont le jeu n'écrit pas le vrai hash (voir `savedSockets`), ou
 *    attribut que l'API ne laisse pas changer (voir `isLockedPlug`) ;
 *  - `0` — socket vide. Il n'y a pas d'attribut « rien » à insérer ; vider un
 *    socket demanderait son plug d'origine, que l'instantané ne porte pas ;
 *  - celle déjà en place — **mais à une condition**, voir ci-dessous.
 *
 * > **Un socket verrouillé n'est PAS écarté**, et c'est le même piège que
 * > ci-dessous. Une doctrine déverrouille ses emplacements de fragments au fil
 * > des aspects équipés (voir `ItemDetail.disabledSockets`) : sans aspect en
 * > place, les six emplacements de fragments sont verrouillés *au moment du
 * > plan*, et les écarter perdait tous les fragments de l'emplacement. Ils sont
 * > donc conservés — les aspects, insérés avant, les auront déverrouillés le
 * > temps que leur tour vienne.
 * >
 * > Le cas bénin se filtre de lui-même : un socket qui reste verrouillé porte
 * > l'emplacement vide des deux côtés, et l'égalité ci-dessus l'écarte. Reste un
 * > refus de Bungie, visible dans le panneau, là où l'ancien filtre perdait
 * > l'attribut en silence.
 *
 * > **L'ordre d'insertion est celui des index de sockets**, et c'est ce qui fait
 * > que les aspects passent avant les fragments. Ce n'est pas une supposition :
 * > relevé sur le manifeste, les **dix-huit** doctrines placent leurs deux
 * > emplacements d'aspects avant leurs six emplacements de fragments. À ne pas
 * > confondre avec l'ordre d'*affichage* des compétences, qui lui ne suit pas
 * > les index — voir `subclass.ts`.
 *
 * > **« Déjà en place » se juge contre le profil d'AVANT la séquence**, et c'est
 * > un piège coûteux. L'exécuteur sait transformer une requête devenue inutile
 * > en zéro requête ; il ne sait pas faire l'inverse. Écarter ici un attribut
 * > qu'un emplacement antérieur va déplacer le perd donc pour de bon : le second
 * > emplacement n'insérait rien et son écrasement enregistrait la valeur du
 * > premier. C'est ce qui se voyait sur les compétences d'une doctrine — un
 * > personnage n'en a qu'une par élément, et deux emplacements s'en disputaient
 * > les sockets. D'où `volatileSockets` : un socket que la séquence fait changer
 * > de valeur n'est jamais pré-filtré, et l'exécuteur tranche à l'envoi.
 */
function plugsToInsert(
    item: QueuedItem,
    recorded: readonly number[],
    current: readonly number[],
    volatiles: ReadonlySet<string>,
): PlannedPlug[] {
    const plugs: PlannedPlug[] = [];

    recorded.forEach((plugItemHash, socketIndex) => {
        if (plugItemHash === INVALID_HASH || plugItemHash === 0) return;
        if (
            current[socketIndex] === plugItemHash &&
            !volatiles.has(socketKey(item.itemInstanceId, socketIndex))
        ) {
            return;
        }

        plugs.push({
            itemInstanceId: item.itemInstanceId,
            itemHash: item.itemHash,
            socketIndex,
            plugItemHash,
        });
    });

    return plugs;
}

/**
 * Le groupe, ses attributs enregistrés remis à jour contre les objets.
 *
 * Fait **une fois pour toutes, en tête de plan**, plutôt qu'au moment de poser
 * chaque attribut : `volatileSockets` et le relevé qui choisit l'ordre
 * comparent eux aussi des hashes enregistrés, et deux emplacements demandant le
 * même attribut — l'un sous sa version d'origine, l'autre sous sa version
 * améliorée — se seraient crus en désaccord. Voir `GroupEquipContext.resolvePlug`.
 *
 * Les attributs que l'API ne laisse pas changer y deviennent la sentinelle, pour
 * la même raison : écartés ici, ils ne comptent ni dans les sockets volatils, ni
 * dans le coût qui choisit l'ordre. Voir `GroupEquipContext.isLockedPlug`.
 */
function resolveGroupPlugs(
    groupLoadouts: readonly GroupLoadout[],
    resolvePlug: GroupEquipContext["resolvePlug"],
    isLockedPlug: GroupEquipContext["isLockedPlug"],
): GroupLoadout[] {
    return groupLoadouts.map((loadout) => ({
        ...loadout,
        items: loadout.items.map((entry) => ({
            ...entry,
            plugItemHashes: entry.plugItemHashes.map((plugItemHash, socketIndex) =>
                isLockedPlug?.(plugItemHash)
                    ? INVALID_HASH
                    : resolvePlug(entry.itemInstanceId, socketIndex, plugItemHash),
            ),
        })),
    }));
}

/**
 * L'emplacement du jeu est-il déjà celui que le groupe décrit ?
 *
 * Le recréer coûterait ses équipements, ses attributs et un écrasement — soit
 * souvent une dizaine de requêtes — pour réécrire exactement ce qui y est. Le
 * cas est le plus courant qui soit : on rééquipe un groupe dont seuls un ou
 * deux emplacements ont bougé depuis la dernière fois.
 *
 * « Identique » se juge sur **ce que la séquence imposerait**, pas sur une
 * égalité brute des tableaux : un socket qu'elle ne fixe pas, elle ne le
 * rétablirait pas non plus, et l'écrasement enregistrerait la valeur du jeu
 * telle quelle. D'où, socket par socket, côté groupe :
 *
 *  - la sentinelle — socket non enregistré, colonne d'attributs d'une arme
 *    façonnée oubliée à l'enregistrement, ou attribut que l'API ne laisse pas
 *    changer (`resolveGroupPlugs` l'y a déjà ramené) — accepte tout ;
 *  - sinon la valeur doit être celle du jeu, **après** `resolvePlug` : un
 *    groupe enregistré avant qu'une arme soit améliorée porte l'ancien hash,
 *    que le jeu, réenregistré depuis, a remplacé.
 *
 * Côté jeu, la sentinelle marque entre autres un socket à choix unique, dont le
 * jeu n'écrit pas le vrai hash (voir `savedSockets`) : la valeur actuelle de
 * l'objet en tient lieu.
 *
 * Les entrées `"0"` sont ignorées des deux côtés : le jeu en renvoie une par
 * emplacement d'objet resté vide (voir `isEmptyLoadout`), et un instantané
 * édité dans l'application ne les porte pas forcément.
 *
 * Tout écart, même bénin, fait recréer l'emplacement : se tromper dans ce sens
 * ne coûte que des requêtes, dans l'autre il laisserait en jeu un équipement
 * que le groupe ne décrit pas.
 */
function matchesInGame(
    wanted: GroupLoadout,
    inGame: DestinyLoadout | undefined,
    socketsOf: GroupEquipContext["socketsOf"],
): boolean {
    if (!inGame || isEmptyLoadout(inGame)) return false;
    if (
        wanted.colorHash !== inGame.colorHash ||
        wanted.iconHash !== inGame.iconHash ||
        wanted.nameHash !== inGame.nameHash
    ) {
        return false;
    }

    const entries = (loadout: DestinyLoadout) =>
        new Map(
            loadout.items
                .filter((entry) => entry.itemInstanceId !== "0")
                .map((entry) => [entry.itemInstanceId, entry.plugItemHashes ?? []]),
        );
    const wantedItems = entries(wanted);
    const gameItems = entries(inGame);
    if (wantedItems.size !== gameItems.size) return false;

    for (const [itemInstanceId, wantedPlugs] of wantedItems) {
        const gamePlugs = gameItems.get(itemInstanceId);
        if (!gamePlugs) return false;

        const current = socketsOf(itemInstanceId);
        const ok = wantedPlugs.every((plugItemHash, socketIndex) => {
            if (plugItemHash === INVALID_HASH) return true;
            const recorded = gamePlugs[socketIndex];
            if (recorded === undefined || recorded === INVALID_HASH) {
                return current[socketIndex] === plugItemHash;
            }
            return recorded === plugItemHash;
        });
        if (!ok) return false;
    }

    return true;
}

/**
 * Le plan complet d'un équipement de groupe.
 *
 * **Le vidage est restreint aux emplacements que le groupe ne remplit pas.**
 * L'état final est identique — un `SnapshotLoadout` écrase l'emplacement qu'il
 * vise — et cela épargne une requête par emplacement rempli, sur une API dont
 * Bungie limite le débit toutes routes confondues. Les emplacements déjà libres
 * sont écartés pour la même raison, et parce que `ClearLoadout` refuserait.
 *
 * Un emplacement que le groupe laisse vide n'apparaît donc que dans `clear` :
 * c'est le vidage qui produit son état final.
 *
 * **Un emplacement que le jeu porte déjà tel quel n'est pas recréé** (voir
 * `matchesInGame`) : il n'est ni joué, ni vidé, et ne compte pas dans les
 * sockets volatils — n'étant pas joué, il ne fait changer aucune valeur. Sans
 * `characterLoadouts` (recréer un seul emplacement, n'en équiper que les
 * objets), rien ne se compare : le geste est explicite, il est exécuté.
 */
export function planGroupEquip(
    savedLoadouts: readonly GroupLoadout[],
    characterLoadouts: readonly DestinyLoadout[],
    ctx: GroupEquipContext,
): GroupEquipPlan {
    const groupLoadouts = resolveGroupPlugs(
        savedLoadouts,
        ctx.resolvePlug,
        ctx.isLockedPlug,
    );
    const slots: PlannedGroupSlot[] = [];
    const skipped: SkippedGroupSlot[] = [];

    const unchanged = new Set(
        groupLoadouts.flatMap((loadout, loadoutIndex) =>
            !isEmptyLoadout(loadout) &&
            matchesInGame(loadout, characterLoadouts[loadoutIndex], ctx.socketsOf)
                ? [loadoutIndex]
                : [],
        ),
    );
    const volatiles = volatileSockets(
        groupLoadouts.filter((_, loadoutIndex) => !unchanged.has(loadoutIndex)),
    );

    /** Ce que chaque emplacement retenu coûte, pour en choisir l'ordre. */
    const costs: OrderedSlot[] = [];
    /** L'état des sockets avant la séquence, restreint à ceux qui servent. */
    const initialSockets = new Map<string, number>();

    groupLoadouts.forEach((loadout, loadoutIndex) => {
        // Le groupe laisse cet emplacement vide : le vidage suffit à l'y mettre.
        if (isEmptyLoadout(loadout)) return;
        // Déjà en jeu tel quel : rien à équiper, rien à écraser.
        if (unchanged.has(loadoutIndex)) return;

        const {colorHash, iconHash, nameHash} = loadout;
        if (
            !isRealHash(colorHash) ||
            !isRealHash(iconHash) ||
            !isRealHash(nameHash)
        ) {
            skipped.push({loadoutIndex, reason: "noIdentifiers"});
            return;
        }

        const equip: QueuedItem[] = [];
        const plugs: PlannedPlug[] = [];
        const sockets = new Map<string, number>();

        for (const entry of loadout.items) {
            const item = ctx.itemOf(entry.itemInstanceId);
            // Objet démantelé depuis l'enregistrement : l'emplacement se
            // remplira sans lui, comme le fait le jeu.
            if (!item) continue;

            const current = ctx.socketsOf(entry.itemInstanceId);
            equip.push(item);
            plugs.push(
                ...plugsToInsert(item, entry.plugItemHashes, current, volatiles),
            );

            // Le relevé qui sert au choix de l'ordre. Il part des valeurs
            // **enregistrées**, et non des `plugs` ci-dessus : ceux-ci ont déjà
            // écarté ce qui est en place, alors qu'ici c'est justement ce qu'un
            // emplacement voisin fait économiser qu'on cherche à voir.
            entry.plugItemHashes.forEach((plugItemHash, socketIndex) => {
                if (plugItemHash === INVALID_HASH || plugItemHash === 0) return;
                const key = socketKey(entry.itemInstanceId, socketIndex);
                sockets.set(key, plugItemHash);
                const now = current[socketIndex];
                if (now !== undefined) initialSockets.set(key, now);
            });
        }

        // Plus un seul objet : il n'y aurait rien à équiper, et l'écrasement
        // enregistrerait la panoplie du moment — tout sauf ce qu'on demande.
        if (equip.length === 0) {
            skipped.push({loadoutIndex, reason: "noItems"});
            return;
        }

        slots.push({
            loadoutIndex,
            identifiers: {colorHash, iconHash, nameHash},
            equip: exoticsLast(equip, ctx.isExotic),
            plugs,
        });
        costs.push({items: equip.map((item) => item.itemInstanceId), sockets});
    });

    // —— Choisir l'ordre d'exécution, et ranger les emplacements dedans.
    const initial: EquipState = {
        items: new Set(ctx.equippedNow),
        sockets: initialSockets,
    };
    const order = orderEquipSlots(costs, initial);
    const ordered = order.map((index) => slots[index]);
    const changes = orderCost(costs, order, initial);

    /**
     * Les emplacements qu'un écrasement va de toute façon réécrire, et ceux
     * déjà conformes — que le vidage détruirait.
     */
    const kept = new Set([
        ...slots.map((slot) => slot.loadoutIndex),
        ...unchanged,
    ]);

    const clear = characterLoadouts.flatMap((loadout, index) =>
        isEmptyLoadout(loadout) || kept.has(index) ? [] : [index],
    );

    return {
        clear,
        slots: ordered,
        skipped,
        unchanged: [...unchanged].sort((a, b) => a - b),
        changes,
    };
}

/**
 * Les armes et armures du personnage que le groupe ne cite nulle part.
 *
 * « Faire partie du groupe », c'est figurer dans **n'importe lequel** de ses
 * emplacements, écartés compris : un emplacement ignoré faute d'apparence
 * complète n'en reste pas moins le groupe, et ses objets n'ont pas à partir.
 *
 * Seuls les emplacements d'armes et d'armures sont balayés. Doctrine et
 * artéfact ne quittent pas le personnage ; le Courrier, les engrammes et la
 * personnalisation ne sont pas ce que l'utilisateur appelle son équipement.
 */
export function planVaultSweep(
    groupLoadouts: readonly GroupLoadout[],
    stored: readonly CharacterGear[],
    equipped: readonly CharacterGear[],
): VaultSweep {
    const kept = new Set(
        groupLoadouts.flatMap((loadout) =>
            loadout.items.map((entry) => entry.itemInstanceId),
        ),
    );
    const sweep = (gear: readonly CharacterGear[]) =>
        gear
            .filter(
                ({item, bucketHash}) =>
                    (WEAPON_BUCKETS.has(bucketHash) || ARMOR_BUCKETS.has(bucketHash)) &&
                    !kept.has(item.itemInstanceId),
            )
            .map(({item}) => item);

    return {before: sweep(stored), after: sweep(equipped)};
}

/**
 * Nombre de requêtes que le plan enverra, à peu près — pour le dire à l'avance.
 *
 * Un vidage et un écrasement par emplacement, plus ce que l'ordre choisi laisse
 * de différences à combler (`changes`). L'estimation n'encadre rien : un objet
 * déjà équipé ne coûte rien, mais un objet au coffre peut coûter plusieurs
 * requêtes (déséquipement, rangement, transfert). D'où « environ » dans la
 * confirmation.
 */
export function planRequestCount(plan: GroupEquipPlan): number {
    // Un transfert par objet rangé. Ceux de la seconde vague comptent aussi,
    // bien qu'un emplacement non couvert les laisse en place : « environ ».
    const sweep = plan.vault
        ? plan.vault.before.length + plan.vault.after.length
        : 0;
    return plan.clear.length + plan.slots.length + plan.changes + sweep;
}
