"use client";

import {create} from "zustand";
import {createJSONStorage, persist} from "zustand/middleware";
import {cookieStorage} from "./cookie-storage";
import {
    ICON_SIZE,
    PLUG_SIZE,
    PREFS_COOKIE,
    SEARCH_HISTORY_SIZE,
    clampIconSize,
    clampPlugSize,
    clampSearchHistorySize,
    DEFAULT_INVENTORY_LAYOUT,
    DEFAULT_ITEM_CATEGORY,
    DEFAULT_VIEW_MODE,
    parseInventoryLayout,
    parseItemCategory,
    parseManifestLanguage,
    parseSearchMissMode,
    parseViewMode,
    type InventoryLayout,
    type ItemCategory,
    type ManifestLanguagePreference,
    type SearchMissMode,
    type ThemePreference,
    type ViewMode,
} from "./constants";
import {
    DEFAULT_SORT_RULES,
    moveSortRule,
    parseSortRules,
    serializeSortRules,
    type SortId,
    type SortRule,
} from "@/lib/destiny/sort";
import {
    DEFAULT_ARMOR_GROUPING,
    DEFAULT_WEAPON_GROUPING,
    parseArmorGrouping,
    parseWeaponGrouping,
    type ArmorGrouping,
    type WeaponGrouping,
} from "@/lib/destiny/grouping";

export {ICON_SIZE, PLUG_SIZE, SEARCH_HISTORY_SIZE, clampIconSize, clampPlugSize};
export type {
    InventoryLayout,
    ItemCategory,
    ManifestLanguagePreference,
    SearchMissMode,
    ThemePreference,
    ViewMode,
};

export interface SettingsState {
    theme: ThemePreference;
    /**
     * Langue des définitions du jeu (noms, descriptions), ou `auto` pour
     * suivre celle de l'interface. Celle de l'interface, elle, n'est pas un
     * réglage : c'est l'URL qui la porte.
     */
    manifestLanguage: ManifestLanguagePreference;
    /** Taille des icônes d'inventaire et d'équipement en px, bornée à [40, 96] */
    iconSize: number;
    /**
     * Taille des icônes de la disposition « trois personnages », en px, bornée
     * à [40, 96]. Elle ne suit pas celle de la disposition historique : trois
     * colonnes tiennent dans la largeur qu'une seule occupait, et la taille qui
     * convient à l'une est trop grande pour l'autre.
     */
    columnsIconSize: number;
    /**
     * Régler `columnsIconSize` d'après la fenêtre plutôt qu'au curseur : la
     * plus grande taille pour laquelle les colonnes ne défilent pas, sans
     * dépasser les deux tiers de la largeur — voir `CharacterColumns`.
     */
    columnsIconSizeAuto: boolean;
    /** Taille des icônes du coffre et des objets perdus en px, bornée à [40, 96] */
    vaultIconSize: number;
    /**
     * Taille des vignettes d'emplacement d'équipement en px, bornée à [40, 96].
     * Elles ne montrent pas un objet mais un emplacement du jeu (fond + glyphe)
     * et servent les vues « équipements » et « groupes » : leur lisibilité ne
     * se règle pas avec celle du coffre, où elles vivaient auparavant.
     */
    loadoutIconSize: number;
    /**
     * Régler la taille des emplacements de l'éditeur de groupes d'après la
     * fenêtre : la plus grande pour laquelle ses grilles ne défilent pas. Les
     * cartes de groupes et la vue « équipements » gardent `loadoutIconSize`.
     */
    loadoutIconSizeAuto: boolean;
    /**
     * Taille des icônes de plugs — attributs, mods, aspects, fragments — en px,
     * bornée à [24, 80]. Un plug n'est pas un objet : il vit dans les colonnes
     * d'attributs et le sélecteur de socket, dont il commande la largeur, d'où
     * son propre réglage et ses propres bornes.
     */
    plugSize: number;
    /**
     * Effets de transparence et de flou des surfaces flottantes (infobulles,
     * sélecteur d'attributs). Coupés, ces surfaces redeviennent opaques et
     * aucun `backdrop-filter` n'est posé : c'est un filtre par pixel de la zone
     * recouverte, que les machines modestes paient à chaque survol.
     */
    visualEffects: boolean;
    /** Afficher l'ornement équipé plutôt que l'icône de base */
    showOrnaments: boolean;
    /**
     * Révéler l'apparence d'origine d'une armure ornementée au survol.
     * Sans ornement affiché, le réglage n'a pas d'objet — il est alors masqué
     * dans les paramètres, mais conservé tel quel pour le retour en arrière.
     */
    showOriginalOnHover: boolean;
    /**
     * Bloc « Informations de la communauté » (Clarity) des infobulles de
     * plugs. Coupé, le fichier des descriptions n'est même pas téléchargé.
     */
    communityInsights: boolean;
    /**
     * À l'équipement d'un groupe entier, ranger au coffre les armes et armures
     * du personnage qu'aucun de ses emplacements ne cite. Voir `planVaultSweep`.
     */
    vaultUnlistedGear: boolean;
    /**
     * Famille d'objets montrée par la vue d'inventaire — emplacements du
     * personnage comme contenu du coffre. Persistée comme le mode d'affichage :
     * on retrouve l'onglet quitté au rechargement.
     */
    itemCategory: ItemCategory;
    /**
     * Disposition de la vue d'inventaire : le seul personnage affiché, ou les
     * trois côte à côte. Persistée comme la famille d'objets — c'est un choix
     * qu'on fait une fois, pas à chaque visite.
     */
    inventoryLayout: InventoryLayout;
    /**
     * Masquer du stockage les armures qu'une autre classe que celle du
     * personnage affiché serait seule à porter. Ne vaut que pour la disposition
     * à un seul personnage, où le bouton qui la commande est posé.
     */
    ownClassArmor: boolean;
    /** Critères de tri du coffre, du plus important au moins important */
    sortRules: SortRule[];
    /** Sous-groupe des sections d'armes du coffre — un seul critère à la fois */
    weaponGrouping: WeaponGrouping;
    /** Sous-groupe des sections d'armures du coffre */
    armorGrouping: ArmorGrouping;
    /** Nombre de recherches passées proposées sous la barre de recherche */
    searchHistorySize: number;
    /** Sort des objets du coffre qui ne répondent pas à la recherche */
    searchMissMode: SearchMissMode;
    /**
     * Mode d'affichage de la page d'équipement. Persisté comme le reste : on
     * retrouve la vue quittée au rechargement, ce qui est le comportement
     * attendu d'un onglet.
     */
    viewMode: ViewMode;
    /**
     * Synchronisation des préférences avec le compte Bungie.
     *
     * Désactivée, rien ne change : le cookie fait foi, comme toujours. Activée,
     * l'état est aussi déposé en base et c'est *lui* qui prime au chargement —
     * le cookie n'est plus qu'un miroir local, ce qui permet de servir le bon
     * thème sans attendre.
     *
     * Le drapeau qui fait autorité est `User.syncEnabled` en base, allumé par
     * défaut : celui-ci n'en est que la copie locale, imposée au chargement par
     * `SettingsSync`. Le `false` par défaut ci-dessous ne vaut donc que hors
     * session, où il n'y a personne avec qui synchroniser.
     */
    syncEnabled: boolean;

    setTheme: (theme: ThemePreference) => void;
    setManifestLanguage: (language: ManifestLanguagePreference) => void;
    setIconSize: (size: number) => void;
    setColumnsIconSize: (size: number) => void;
    setColumnsIconSizeAuto: (auto: boolean) => void;
    setVaultIconSize: (size: number) => void;
    setLoadoutIconSize: (size: number) => void;
    setLoadoutIconSizeAuto: (auto: boolean) => void;
    setPlugSize: (size: number) => void;
    setVisualEffects: (enabled: boolean) => void;
    setShowOrnaments: (show: boolean) => void;
    setShowOriginalOnHover: (show: boolean) => void;
    setCommunityInsights: (enabled: boolean) => void;
    setVaultUnlistedGear: (enabled: boolean) => void;
    setItemCategory: (category: ItemCategory) => void;
    setInventoryLayout: (layout: InventoryLayout) => void;
    setOwnClassArmor: (enabled: boolean) => void;
    setWeaponGrouping: (grouping: WeaponGrouping) => void;
    setArmorGrouping: (grouping: ArmorGrouping) => void;
    setSearchHistorySize: (size: number) => void;
    setSearchMissMode: (mode: SearchMissMode) => void;
    setViewMode: (mode: ViewMode) => void;
    setSyncEnabled: (enabled: boolean) => void;
    /** Passe au mode suivant, en cycle — c'est ce que fait la touche Tab */
    toggleViewMode: () => void;

    /** Active ou désactive un critère, sans changer sa place */
    toggleSort: (id: SortId) => void;
    /** Inverse le sens d'un critère */
    reverseSort: (id: SortId) => void;
    /** Déplace un critère dans l'ordre d'importance (glisser-déposer) */
    moveSort: (from: number, to: number) => void;
    resetSorts: () => void;
}


/**
 * Forme persistée des préférences — cookie comme base de données.
 *
 * Les règles de tri partent en jetons courts : un cookie est plafonné à 4 Ko et
 * porte déjà tout le reste. Le même format sert des deux côtés, si bien qu'une
 * sauvegarde serveur se relit exactement comme un cookie.
 */
export function persistedSettings(state: SettingsState) {
    return {
        theme: state.theme,
        manifestLanguage: state.manifestLanguage,
        visualEffects: state.visualEffects,
        iconSize: state.iconSize,
        columnsIconSize: state.columnsIconSize,
        columnsIconSizeAuto: state.columnsIconSizeAuto,
        vaultIconSize: state.vaultIconSize,
        loadoutIconSize: state.loadoutIconSize,
        loadoutIconSizeAuto: state.loadoutIconSizeAuto,
        plugSize: state.plugSize,
        showOrnaments: state.showOrnaments,
        showOriginalOnHover: state.showOriginalOnHover,
        communityInsights: state.communityInsights,
        vaultUnlistedGear: state.vaultUnlistedGear,
        itemCategory: state.itemCategory,
        inventoryLayout: state.inventoryLayout,
        ownClassArmor: state.ownClassArmor,
        sorts: serializeSortRules(state.sortRules),
        weaponGrouping: state.weaponGrouping,
        armorGrouping: state.armorGrouping,
        searchHistorySize: state.searchHistorySize,
        searchMissMode: state.searchMissMode,
        viewMode: state.viewMode,
        syncEnabled: state.syncEnabled,
    };
}

export type PersistedSettings = ReturnType<typeof persistedSettings>;

/**
 * Reconstruit un état complet depuis une forme persistée.
 *
 * Reconstruit les règles depuis les jetons. Un cookie écrit avant l'arrivée du
 * tri n'a pas de clé `sorts` : les valeurs par défaut s'appliquent alors, sans
 * migration ni perte des autres réglages. Même tolérance pour les
 * regroupements, relus par leur analyseur plutôt que recopiés tels quels : une
 * valeur inconnue serait sinon acceptée et donnerait un coffre sans
 * sous-groupes.
 */
export function mergeSettings(
    persisted: unknown,
    current: SettingsState,
): SettingsState {
    const {
        sorts,
        weaponGrouping,
        armorGrouping,
        searchHistorySize,
        searchMissMode,
        viewMode,
        itemCategory,
        inventoryLayout,
        ownClassArmor,
        columnsIconSizeAuto,
        loadoutIconSizeAuto,
        communityInsights,
        vaultUnlistedGear,
        manifestLanguage,
        syncEnabled,
        ...rest
    } = (persisted ?? {}) as Partial<SettingsState> & {sorts?: unknown};

    return {
        ...current,
        ...rest,
        sortRules: parseSortRules(sorts) ?? current.sortRules,
        weaponGrouping: parseWeaponGrouping(weaponGrouping) ?? current.weaponGrouping,
        armorGrouping: parseArmorGrouping(armorGrouping) ?? current.armorGrouping,
        searchHistorySize:
            typeof searchHistorySize === "number"
                ? clampSearchHistorySize(searchHistorySize)
                : current.searchHistorySize,
        searchMissMode: parseSearchMissMode(searchMissMode) ?? current.searchMissMode,
        // Relue par son analyseur : une langue inconnue ferait échouer le
        // chargement du manifeste, donc toute l'application.
        manifestLanguage:
            parseManifestLanguage(manifestLanguage) ?? current.manifestLanguage,
        viewMode: parseViewMode(viewMode) ?? current.viewMode,
        itemCategory: parseItemCategory(itemCategory) ?? current.itemCategory,
        inventoryLayout:
            parseInventoryLayout(inventoryLayout) ?? current.inventoryLayout,
        ownClassArmor:
            typeof ownClassArmor === "boolean" ? ownClassArmor : current.ownClassArmor,
        // Un cookie écrit avant ce réglage n'a pas la clé : le défaut (actif)
        // s'applique, comme avant son arrivée.
        communityInsights:
            typeof communityInsights === "boolean"
                ? communityInsights
                : current.communityInsights,
        // Même tolérance : un cookie antérieur au réglage reçoit le défaut.
        vaultUnlistedGear:
            typeof vaultUnlistedGear === "boolean"
                ? vaultUnlistedGear
                : current.vaultUnlistedGear,
        columnsIconSizeAuto:
            typeof columnsIconSizeAuto === "boolean"
                ? columnsIconSizeAuto
                : current.columnsIconSizeAuto,
        loadoutIconSizeAuto:
            typeof loadoutIconSizeAuto === "boolean"
                ? loadoutIconSizeAuto
                : current.loadoutIconSizeAuto,
        syncEnabled: syncEnabled === true,
    };
}

export const useSettings = create<SettingsState>()(
    persist(
        (set) => ({
            theme: "system",
            manifestLanguage: "auto",
            visualEffects: true,
            iconSize: ICON_SIZE.default,
            columnsIconSize: ICON_SIZE.default,
            columnsIconSizeAuto: false,
            vaultIconSize: ICON_SIZE.default,
            loadoutIconSize: ICON_SIZE.default,
            loadoutIconSizeAuto: false,
            plugSize: PLUG_SIZE.default,
            showOrnaments: true,
            showOriginalOnHover: true,
            communityInsights: true,
            vaultUnlistedGear: true,
            itemCategory: DEFAULT_ITEM_CATEGORY,
            inventoryLayout: DEFAULT_INVENTORY_LAYOUT,
            ownClassArmor: false,
            sortRules: [...DEFAULT_SORT_RULES],
            weaponGrouping: DEFAULT_WEAPON_GROUPING,
            armorGrouping: DEFAULT_ARMOR_GROUPING,
            searchHistorySize: SEARCH_HISTORY_SIZE.default,
            searchMissMode: "hide",
            viewMode: DEFAULT_VIEW_MODE,
            syncEnabled: true,

            setTheme: (theme) => set({theme}),
            setManifestLanguage: (manifestLanguage) => set({manifestLanguage}),
            setVisualEffects: (visualEffects) => set({visualEffects}),
            setIconSize: (size) => set({iconSize: clampIconSize(size)}),
            setColumnsIconSize: (size) =>
                set({columnsIconSize: clampIconSize(size)}),
            setColumnsIconSizeAuto: (columnsIconSizeAuto) =>
                set({columnsIconSizeAuto}),
            setVaultIconSize: (size) => set({vaultIconSize: clampIconSize(size)}),
            setLoadoutIconSize: (size) =>
                set({loadoutIconSize: clampIconSize(size)}),
            setLoadoutIconSizeAuto: (loadoutIconSizeAuto) =>
                set({loadoutIconSizeAuto}),
            setPlugSize: (size) => set({plugSize: clampPlugSize(size)}),
            setShowOrnaments: (showOrnaments) => set({showOrnaments}),
            setShowOriginalOnHover: (showOriginalOnHover) =>
                set({showOriginalOnHover}),
            setCommunityInsights: (communityInsights) => set({communityInsights}),
            setVaultUnlistedGear: (vaultUnlistedGear) => set({vaultUnlistedGear}),
            setItemCategory: (itemCategory) => set({itemCategory}),
            setInventoryLayout: (inventoryLayout) => set({inventoryLayout}),
            setOwnClassArmor: (ownClassArmor) => set({ownClassArmor}),
            setWeaponGrouping: (weaponGrouping) => set({weaponGrouping}),
            setArmorGrouping: (armorGrouping) => set({armorGrouping}),
            setSearchHistorySize: (size) =>
                set({searchHistorySize: clampSearchHistorySize(size)}),
            setSearchMissMode: (searchMissMode) => set({searchMissMode}),
            setViewMode: (viewMode) => set({viewMode}),
            setSyncEnabled: (syncEnabled) => set({syncEnabled}),
            // Une bascule, et non un cycle sur les trois modes : la navigation
            // n'offre plus que deux destinations, `loadouts` n'étant plus qu'un
            // étage sous `groups`. Tab passe donc d'une branche à l'autre, et
            // ramène à l'inventaire depuis l'étage du bas.
            toggleViewMode: () =>
                set((state) => ({
                    viewMode: state.viewMode === "inventory" ? "groups" : "inventory",
                })),

            toggleSort: (id) =>
                set((state) => ({
                    sortRules: state.sortRules.map((rule) =>
                        rule.id === id ? {...rule, enabled: !rule.enabled} : rule,
                    ),
                })),

            reverseSort: (id) =>
                set((state) => ({
                    sortRules: state.sortRules.map((rule) =>
                        rule.id === id ? {...rule, desc: !rule.desc} : rule,
                    ),
                })),

            moveSort: (from, to) =>
                set((state) => ({
                    sortRules: moveSortRule(state.sortRules, from, to),
                })),

            resetSorts: () => set({sortRules: [...DEFAULT_SORT_RULES]}),
        }),
        {
            name: PREFS_COOKIE,
            version: 1,
            // Cookie : le serveur peut lire ces préférences et rendre le bon thème
            storage: createJSONStorage(() => cookieStorage),
            // Ne persiste que les préférences, pas les setters.
            partialize: persistedSettings,
            merge: (persisted, current) => mergeSettings(persisted, current),
        },
    ),
);
