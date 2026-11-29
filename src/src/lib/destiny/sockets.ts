// Helpers génériques sur les sockets, indépendants de leur usage.

import type {InventoryItemDefinition} from "./types";
import {SOCKET_CATEGORY, TIER} from "./display";
import {isSubclass} from "./subclass";

/**
 * Catégories de sockets des artéfacts. Elles n'ont **aucun nom** dans le
 * manifeste : l'UI fournit donc son propre libellé.
 */
export const ARTIFACT_SOCKET_CATEGORIES: readonly number[] = [
    2631166533, 2631166534, 2631166535,
];

/**
 * Catégorie du seul socket de « Réinitialisation d'artéfact ».
 *
 * L'API expose la remise à zéro comme un plug ordinaire
 * (`plugCategoryIdentifier: "artifact_reset"`), logé dans un socket à lui, dans
 * sa propre catégorie. C'est ce qui permet de l'afficher sur sa propre ligne
 * plutôt qu'au milieu des attributs.
 */
export const ARTIFACT_RESET_CATEGORY = 3072446841;

/**
 * Sockets d'un objet après l'insertion d'un plug, pour corriger le cache local
 * sans attendre le rechargement du profil.
 *
 * Le cas ordinaire tient en une affectation. La **réinitialisation d'un
 * artéfact** n'en est pas un : une seule requête y vide *tous* les emplacements
 * d'attributs, et le socket de réinitialisation lui-même ne garde rien. Sans ce
 * traitement, l'infobulle continuerait d'afficher les attributs jusqu'au
 * rechargement.
 */
export function socketsAfterInsert(
    def: InventoryItemDefinition | undefined,
    sockets: readonly number[],
    socketIndex: number,
    plugItemHash: number,
): number[] {
    const next = [...sockets];
    const categories = def?.sockets?.socketCategories ?? [];

    const isReset = categories.some(
        (category) =>
            category.socketCategoryHash === ARTIFACT_RESET_CATEGORY &&
            category.socketIndexes.includes(socketIndex),
    );

    if (!isReset) {
        next[socketIndex] = plugItemHash;
        return next;
    }

    // Chaque emplacement revient à son plug d'origine — « Mod d'artéfact vide »
    for (const category of categories) {
        if (
            !ARTIFACT_SOCKET_CATEGORIES.includes(category.socketCategoryHash) &&
            category.socketCategoryHash !== ARTIFACT_RESET_CATEGORY
        ) {
            continue;
        }
        for (const index of category.socketIndexes) {
            const initial = def?.sockets?.socketEntries?.[index]?.singleInitialItemHash;
            if (initial) next[index] = initial;
        }
    }
    return next;
}

/**
 * Les index des sockets qui consomment l'énergie d'une armure.
 *
 * La catégorie `ARMOR_MODS` ne contient pas que des mods : la pièce maîtresse et
 * les emplacements d'artifice y logent aussi (relevé sur le manifeste, sur
 * « Masque de Bakris »). Ni l'une ni les autres ne portent de coût en énergie —
 * c'est donc le coût, et non la famille du plug, qui départage. Voir
 * `plug-energy.ts`.
 */
export function armorModSocketIndexes(
    def: InventoryItemDefinition | undefined,
): number[] {
    return (def?.sockets?.socketCategories ?? [])
        .filter(
            (category) => category.socketCategoryHash === SOCKET_CATEGORY.ARMOR_MODS,
        )
        .flatMap((category) => category.socketIndexes);
}

/** Les index de sockets d'attributs d'un artéfact, dans l'ordre du manifeste. */
export function artifactSocketIndexes(
    def: InventoryItemDefinition | undefined,
): number[] {
    return (def?.sockets?.socketCategories ?? [])
        .filter((category) =>
            ARTIFACT_SOCKET_CATEGORIES.includes(category.socketCategoryHash),
        )
        .flatMap((category) => category.socketIndexes);
}

/**
 * Le socket du **même artéfact** qui porte déjà ce plug, s'il y en a un.
 *
 * Un artéfact n'équipe pas deux fois le même attribut : l'insertion serait
 * refusée. Il faut donc d'abord le retirer de là où il est. Le cas se présente
 * dès qu'on déplace un attribut d'une colonne à l'autre — geste courant, et
 * l'API n'en dit rien d'exploitable.
 *
 * Le test est restreint aux artéfacts : ailleurs, deux sockets qui accepteraient
 * le même plug tirent de pools distincts, et rien n'interdit le doublon.
 *
 * **Le plug d'origine — « Mod d'artéfact vide » — n'est jamais un doublon** :
 * un artéfact a autant d'emplacements vides qu'il veut. Le prendre pour un
 * attribut déjà porté faisait « libérer » un autre socket vide en y réinsérant
 * ce même plug, ce que Bungie refuse (`DestinySocketAlreadyHasPlug`) : tout
 * emplacement de groupe vidant un socket d'artéfact échouait dès qu'un autre
 * était déjà vide.
 */
export function artifactDuplicateSocket(
    def: InventoryItemDefinition | undefined,
    sockets: readonly number[],
    socketIndex: number,
    plugItemHash: number,
): number | undefined {
    const indexes = artifactSocketIndexes(def);
    // Le socket visé doit être un socket d'attribut d'artéfact : la
    // réinitialisation, elle, a sa propre catégorie et son propre plug.
    if (!indexes.includes(socketIndex)) return undefined;
    if (plugItemHash === socketInitialPlug(def, socketIndex)) return undefined;

    return indexes.find(
        (index) => index !== socketIndex && sockets[index] === plugItemHash,
    );
}

/**
 * Le plug qui **vide** un socket : celui d'origine.
 *
 * Pour un artéfact c'est le « Mod d'artéfact vide » — voir `socketsAfterInsert`,
 * qui s'en sert déjà pour rejouer une réinitialisation.
 */
export function socketInitialPlug(
    def: InventoryItemDefinition | undefined,
    socketIndex: number,
): number | undefined {
    return def?.sockets?.socketEntries?.[socketIndex]?.singleInitialItemHash || undefined;
}

/**
 * Masque `SocketPlugSources` : d'où proviennent les plugs équipables.
 *
 * C'est la définition du socket qui le dit, et il ne faut pas en décider
 * autrement : un socket de mod d'armure vaut 13 (inventaire + plug sets), un
 * socket d'attribut d'arme 0 ou 2 (l'instance, et elle seule). Lire les plug
 * sets du compte pour un attribut d'arme afficherait le pool du manifeste à la
 * place du tirage réel de l'arme.
 */
export const PLUG_SOURCE = {
    /** Objets de l'inventaire du joueur (revêtements, ornements « à la carte ») */
    Inventory: 1,
    /** `reusablePlugs` de l'instance — composant 310 */
    Reusable: 2,
    /** `profilePlugSets` : débloqués au niveau du compte */
    ProfilePlugSet: 4,
    /** `characterPlugSets` : débloqués sur un personnage */
    CharacterPlugSet: 8,
} as const;

/**
 * Ce socket lit-il les plugs **débloqués du compte** (`profilePlugSets` /
 * `characterPlugSets`) ?
 *
 * Les drapeaux le disent — sauf pour les doctrines, où la donnée elle-même est
 * fausse : Bungie déclare leurs plug sets de portée compte à tort et les renvoie
 * du point de vue d'**un seul personnage**, toujours le même et pas forcément
 * celui qu'on regarde (Bungie-net/api#1572). `canInsert` comme `enabled` y
 * décrivent alors quelqu'un d'autre, et des aspects pourtant débloqués
 * disparaissent du sélecteur — le symptôme changeant d'un personnage à l'autre,
 * ce qui donnait l'illusion que la stase et le prismatique fonctionnaient.
 *
 * Aucune lecture ne rattrape cela. Les doctrines prennent donc le pool du
 * manifeste tel quel, comme DIM, qui a tranché de la même façon et pour la même
 * raison (`SubclassPlugDrawer` : « there's no kind of unlock check here »). Le
 * prix est connu et assumé : un aspect non débloqué peut être proposé, et
 * Bungie refusera l'insertion en le disant.
 *
 * Ce que l'instance porte elle-même (`reusablePlugs`, composant 310) n'est pas
 * concerné : c'est la donnée de CET objet, sur CE personnage, et le bug ne la
 * touche pas.
 */
export function usesAccountPlugs(
    def: InventoryItemDefinition | undefined,
    plugSources: number,
): boolean {
    if (isSubclass(def)) return false;
    return Boolean(
        plugSources & (PLUG_SOURCE.ProfilePlugSet | PLUG_SOURCE.CharacterPlugSet),
    );
}

/**
 * Un plug a-t-il réellement été inséré dans ce socket ?
 *
 * Faux quand le plug équipé est encore le plug initial du socket : c'est le
 * placeholder par défaut (« Mod d'artéfact vide », « Ornement d'origine »…),
 * qu'il ne faut pas présenter comme un choix du joueur.
 */
export function isPlugApplied(
    def: InventoryItemDefinition | undefined,
    socketIndex: number,
    equippedPlugHash: number,
): boolean {
    const initial =
        def?.sockets?.socketEntries?.[socketIndex]?.singleInitialItemHash;
    return equippedPlugHash !== initial;
}

/**
 * Ce plug est-il un compte-frags (« kill tracker ») ?
 *
 * Le compte lui-même est déjà repris dans le résumé de l'arme : son icône dans
 * la rangée de mods n'ajoute rien. Les deux familles concernées se distinguent
 * par leur segment `trackers` (`v300.plugs.weapons.masterworks.trackers` pour
 * les compteurs classiques, `crafting.plugs.weapons.mods.trackers` pour les
 * armes façonnées), y compris l'emplacement vide.
 */
export function isTrackerPlug(
    def: InventoryItemDefinition | undefined,
): boolean {
    const category = def?.plug?.plugCategoryIdentifier;
    return Boolean(category?.split(".").includes("trackers"));
}

/**
 * Ce plug occupe-t-il un emplacement que l'application ne sait pas changer ?
 *
 * Deux familles, logées comme les autres dans la catégorie des mods :
 *
 *  - **la pièce maîtresse** (`masterworks`), sur les armes comme sur les
 *    armures — la changer coûte des matériaux ;
 *  - **le mémento** d'une arme façonnée (`mementos`, et
 *    `crafting.recipes.empty_socket` quand l'emplacement est libre) — il faut
 *    posséder l'objet correspondant, qui est consommé.
 *
 * Dans les deux cas `InsertSocketPlugFree` — la seule insertion accessible à
 * une application ordinaire — refuse par construction ce qui n'est pas gratuit.
 * L'icône reste affichée, mais ouvrir son sélecteur ne mènerait qu'à un refus.
 *
 * Les familles relevées dans le manifeste :
 * `v400.plugs.weapons.masterworks.stat.range`,
 * `v460.plugs.armor.masterworks.stat.resistance_2`, `mementos`. Les
 * compte-frags partagent le segment `masterworks` mais sont de toute façon
 * déjà écartés des rangées.
 */
export function isFixedPlug(
    def: InventoryItemDefinition | undefined,
): boolean {
    if (isMementoPlug(def)) return true;
    const category = def?.plug?.plugCategoryIdentifier;
    return Boolean(category?.split(".").includes("masterworks"));
}

/** Emplacement de mémento libre — voir `isMementoPlug`. */
const EMPTY_MEMENTO_CATEGORY = "crafting.recipes.empty_socket";

/**
 * Ce plug occupe-t-il l'emplacement de mémento d'une arme façonnée ou
 * améliorée, rempli (`mementos`) ou libre (`crafting.recipes.empty_socket`) ?
 *
 * Familles relevées dans le manifeste : les 36 mémentos sont tous dans
 * `mementos`, et l'emplacement vide est « Emplacement de mémento vide ». La
 * famille vide est partagée avec d'autres emplacements de recette (lunettes,
 * poings…), qu'on ne trouve pas sur une arme. Les « Traqueurs de mémento »,
 * eux, sont des compte-frags (`…trackers`) — voir `isTrackerPlug`.
 */
export function isMementoPlug(
    def: InventoryItemDefinition | undefined,
): boolean {
    const category = def?.plug?.plugCategoryIdentifier;
    if (!category) return false;
    return category === EMPTY_MEMENTO_CATEGORY || category.split(".").includes("mementos");
}

/**
 * Pièce maîtresse ou catalyseur — l'emplacement que le mode « équipements » ne
 * montre pas.
 *
 * Le test ne peut pas être celui d'`isFixedPlug` : les familles de pièces
 * maîtresses **ne sont pas** toutes découpées par des points. Relevé sur les
 * 40 000 plugs du manifeste, on trouve `v400.plugs.weapons.masterworks.stat.range`
 * mais aussi `v300_new_auto_rifle0_masterwork` (tirets bas), `v400.new.bow0.masterwork`
 * et `v620.exotic.weapon.masterwork` (singulier), ou encore `generic_exotic_masterwork`.
 * Un `split(".")` en rate la grande majorité — d'où la coupe sur les deux
 * séparateurs, et le singulier accepté.
 *
 * Les catalyseurs d'exotiques, eux, tiennent dans une seule famille
 * (`catalysts`, 40 entrées) ; `v400.empty.exotic.masterwork` est leur
 * emplacement vide.
 */
const MASTERWORK_PLUG_CATEGORY =
    /(?:^|[._])(?:masterworks?|catalysts?)(?:[._]|$)/;

export function isMasterworkPlug(
    def: InventoryItemDefinition | undefined,
): boolean {
    const category = def?.plug?.plugCategoryIdentifier;
    return category ? MASTERWORK_PLUG_CATEGORY.test(category) : false;
}

/**
 * Emplacements d'arme que le jeu gère ailleurs que dans la liste des mods, et
 * qui n'ont donc rien à faire dans l'infobulle.
 *
 * Ils n'apparaissent que sur les armes **façonnées** et **améliorées**, et
 * aucun ne se change à la main :
 *
 *  - `…transfusers.level` : le « Boost de niveau d'arme », dont l'effet est
 *    déjà lisible dans le niveau affiché en tête d'infobulle ;
 *  - `…enhancers` : le palier d'amélioration, façonné (`crafting.plugs…`) comme
 *    d'équipement (`weapon_tiering.plugs…`), déjà signalé par le marquage de la
 *    vignette.
 *
 * Le test porte sur le plug **d'origine** du socket, pas sur celui qui s'y
 * trouve : c'est le seul qui ne dépende pas de l'état de l'arme.
 */
export function isHiddenSocketPlug(
    def: InventoryItemDefinition | undefined,
): boolean {
    const category = def?.plug?.plugCategoryIdentifier;
    if (!category) return false;
    const segments = category.split(".");
    return segments.includes("enhancers") || segments.includes("transfusers");
}

/**
 * Ce plug est-il la version **améliorée** d'un attribut d'arme ?
 *
 * Rien ne le signale explicitement dans le manifeste : les deux versions d'un
 * même attribut partagent leurs `itemCategoryHashes`, leur `plugStyle` et leur
 * `plugCategoryIdentifier`. La seule différence indépendante de la langue est la
 * rareté — relevée sur les 628 plugs de la catégorie `frames` : 357 en Ordinaire
 * (attributs de base) contre 226 en Peu commun (« Attribut amélioré »). Les
 * autres familles améliorables suivent la même règle (canons, chargeurs,
 * particularités d'origine…).
 *
 * Deux plugs échappent à la règle côté Bungie — Déconstruction et Osmose sont en
 * Peu commun sans être des versions améliorées. Ils seront donc signalés à tort ;
 * c'est le prix de l'absence de marqueur, et le comportement de DIM également.
 */
export function isEnhancedPlug(
    def: InventoryItemDefinition | undefined,
): boolean {
    const category = def?.plug?.plugCategoryIdentifier;
    if (!category) return false;
    // Les cosmétiques ont eux aussi des variantes en Peu commun (ornements
    // « magnifiques », revêtements, interactions) sans rien d'amélioré.
    if (COSMETIC_PLUG_CATEGORY.test(category)) return false;
    return def?.inventory?.tierType === TIER.Common;
}

/** Familles de plugs purement cosmétiques — voir isEnhancedPlug. */
const COSMETIC_PLUG_CATEGORY =
    /^(?:armor_skins|v\d+_plugs_armor_skins|shader|emote|events\.)/;

/**
 * Types d'énergie de `plug.energyCost.energyType` (DestinyEnergyType).
 *
 * Seuls ces trois-là existent aujourd'hui sur le manifeste, tous les autres
 * mods n'ayant aucun `energyCost` : `Any` (l'énergie d'armure — les éléments
 * d'antan ont disparu), `Ghost` et `Subclass`.
 */
const ENERGY_TYPE = {
    Any: 0,
    Ghost: 4,
    Subclass: 5,
} as const;

/**
 * Coût à afficher sur l'icône d'un mod, ou `undefined` s'il n'y a rien à
 * montrer.
 *
 * Ce que le manifeste impose, et qui ne se devine pas :
 *
 *  - **les fragments de doctrine portent eux aussi un `energyCost`** (valant 1),
 *    et sous la même forme que les mods d'armure. Un test sur la seule présence
 *    du champ collerait donc un « 1 » sur les 99 fragments du jeu, alors que
 *    leur coût est déjà dit par le compteur d'emplacements de l'infobulle. Seul
 *    `energyType` les sépare (5, contre 0 pour l'armure).
 *  - **`plugCategoryIdentifier` ne suffit pas** : armure et spectre partagent la
 *    famille `enhancements` (`enhancements.v2_head`, `enhancements.ghosts_*`).
 *  - un coût de **zéro est réel** — 25 mods d'armure en ont un, dont les
 *    générateurs de munitions — et n'a rien à afficher : le jeu ne montre rien
 *    sur un mod gratuit.
 */
export function displayedEnergyCost(
    def: InventoryItemDefinition | undefined,
): number | undefined {
    const energy = def?.plug?.energyCost;
    if (!energy || energy.energyCost <= 0) return undefined;
    const type = energy.energyType ?? ENERGY_TYPE.Any;
    if (type !== ENERGY_TYPE.Any && type !== ENERGY_TYPE.Ghost) return undefined;
    return energy.energyCost;
}

/** Voir `isExoticCatalystPlug` : le trait ne couvre plus les catalyseurs récents. */
const EXOTIC_CATALYST_TRAIT = "item.exotic_catalyst";

/**
 * Ce plug est-il un catalyseur d'exotique ?
 *
 * Aucun champ ne le dit à lui seul, et chacun des candidats évidents laisse
 * passer une famille entière. Relevé sur le manifeste, où 423 plugs portent une
 * étiquette de pièce maîtresse :
 *
 *  - `plugCategoryIdentifier` mêle catalyseurs et pièces maîtresses ordinaires
 *    dans les mêmes familles `v###.….masterwork` — voir `isMasterworkPlug` ;
 *  - `uiPlugLabel: "masterwork"` seul ramasse les 180 pièces maîtresses
 *    légendaires (armes, armures, coques de Spectre), toutes de rareté
 *    légendaire ;
 *  - la **rareté exotique** seule laisse de côté les « refontes » de Révision
 *    Zéro et d'Osteo Striga, de rareté commune (31 plugs) ;
 *  - le **trait** `item.exotic_catalyst` seul laisse de côté les catalyseurs
 *    récents : Bungie a cessé de le renseigner vers la v800, et 16 plugs en sont
 *    dépourvus (Brise-Glace, Aléthonyme, Turncoat, Fafnir, les lames et fusils
 *    à choix multiple…). C'est ce qui les privait de leur cadre doré et du
 *    détail de leurs perks.
 *
 * D'où l'étiquette **plus** l'une des deux marques d'exotique. Tombent d'
 * eux-mêmes l'emplacement de catalyseur vide (étiquette à blanc) et le plug
 * « à compléter » d'un catalyseur de l'an 1, étiqueté
 * `masterwork_interactable`.
 */
export function isExoticCatalystPlug(
    def: InventoryItemDefinition | undefined,
): boolean {
    if (def?.plug?.uiPlugLabel !== "masterwork") return false;
    return (
        def.inventory?.tierType === TIER.Exotic ||
        Boolean(def.traitIds?.includes(EXOTIC_CATALYST_TRAIT))
    );
}

/**
 * Ce plug est-il un catalyseur **terminé** ?
 *
 * La présence du catalyseur dans le socket ne suffit pas, et c'est toute la
 * difficulté : les catalyseurs de l'**an 1** s'insèrent d'abord et se complètent
 * ensuite, l'objectif vivant dans un second plug (« Améliorer la pièce
 * maîtresse »). Ceux de l'an 2 et des suivants font l'inverse — l'insertion est
 * refusée tant que l'objectif de déblocage n'est pas rempli.
 *
 * C'est donc l'état de l'**arme** qui tranche, et lui seul : l'API la marque
 * pièce maîtresse dès qu'un catalyseur terminé et débloqué occupe
 * l'emplacement. Un seul test couvre ainsi les deux générations, sans lire les
 * objectifs.
 */
export function isCompletedCatalystPlug(
    def: InventoryItemDefinition | undefined,
    masterwork: boolean,
): boolean {
    return masterwork && isExoticCatalystPlug(def);
}
