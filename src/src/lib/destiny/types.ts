import type { DisplayProperties } from "@/lib/manifest/use-definition";

/** Un socket tel que décrit par la définition de l'objet. */
export interface SocketEntryDefinition {
  singleInitialItemHash: number;
  /** Pool de plugs fixe (perks curatés) */
  reusablePlugSetHash?: number;
  /** Pool de plugs tiré aléatoirement (rolls aléatoires) */
  randomizedPlugSetHash?: number;
  reusablePlugItems?: { plugItemHash: number }[];
  /**
   * Masque SocketPlugSources : d'où viennent les plugs équipables sur ce
   * socket. Voir PLUG_SOURCE dans sockets.ts — sans lui, impossible de savoir
   * s'il faut lire l'instance ou les plugs débloqués du compte.
   */
  plugSources?: number;
}

// Champs de DestinyInventoryItemDefinition réellement utilisés par l'UI.
export interface InventoryItemDefinition {
  displayProperties: DisplayProperties;
  itemType: number;
  /** DestinyItemSubType — distingue notamment les épées (18) */
  itemSubType?: number;
  itemTypeDisplayName?: string;
  /** Présent sur les plugs (perks, mods, ornements, shaders…) */
  plug?: {
    plugCategoryIdentifier?: string;
    /**
     * Étiquette d'affichage du jeu. Seules trois valeurs existent sur le
     * manifeste : `masterwork` (pièce maîtresse et catalyseur d'exotique),
     * `masterwork_interactable` (le plug « à compléter » d'un catalyseur de
     * l'an 1) et l'absence d'étiquette. Voir `isExoticCatalystPlug`.
     */
    uiPlugLabel?: string;
    /**
     * Coût en énergie d'armure. **Souvent absent**, et c'est significatif :
     * seuls les mods d'armure en portent un, de 0 à 4 (relevé sur le manifeste).
     * Pièces maîtresses et mods d'artifice n'en ont aucun, bien qu'ils logent
     * dans la même catégorie de sockets — voir `plug-energy.ts`.
     *
     * Les **fragments** de doctrine en portent un aussi, valant 1 : c'est la
     * même mécanique que l'énergie d'armure, la capacité venant des aspects.
     */
    energyCost?: {
      energyCost: number;
      /**
       * DestinyEnergyType : 0 = « Any », l'énergie d'armure ; 4 = coque de
       * spectre ; 5 = doctrine (les fragments). C'est le seul champ qui sépare
       * les trois, `plugCategoryIdentifier` mêlant armure et spectre sous la
       * même famille `enhancements` — voir `displayedEnergyCost`.
       */
      energyType?: number;
    };
    /**
     * Capacité accordée par le plug.
     *
     * Sur un **aspect** de doctrine, c'est le nombre d'emplacements de
     * fragments qu'il ouvre : 2 ou 3 (relevé sur le manifeste). L'emplacement
     * d'aspect vide n'a pas ce champ du tout — il n'accorde donc rien, et c'est
     * ce qui verrouille les fragments. Voir `lockedFragmentSockets`.
     */
    energyCapacity?: { capacityValue: number };
  };
  /** Hash de la définition, recopié dans l'entrée du manifeste */
  hash?: number;
  /**
   * Groupe de statistiques : ses `scaledStats` donnent la courbe qui convertit
   * l'investissement en valeur affichée — voir `stat-breakdown.ts`.
   */
  stats?: { statGroupHash?: number };
  /** Écarts de statistiques conférés — voir plug-stats.ts */
  investmentStats?: {
    statTypeHash: number;
    value: number;
    isConditionallyActive?: boolean;
  }[];
  /**
   * Perks associés. Aspects, fragments et attributs d'artéfact ont un
   * `displayProperties.description` vide : leur texte est ici.
   * `perkVisibility` : 0 = visible, 1 = désactivé, 2 = masqué.
   */
  perks?: { perkHash: number; perkVisibility?: number }[];
  /**
   * Étiquettes sémantiques de l'objet (« weapon.hand_cannon », « foundry.hakke »).
   *
   * C'est la seule source de la fonderie d'une arme — voir FOUNDRY_KEYWORDS —
   * et elle est indépendante de la langue, contrairement à sa description.
   */
  traitIds?: string[];
  /** Filigrane de saison par défaut */
  iconWatermark?: string;
  /** Filigrane des objets « mis en avant » */
  iconWatermarkFeatured?: string;
  isFeaturedItem?: boolean;
  /** Arme d'adepte (168 armes au relevé) — voir `stat-breakdown.ts` */
  isAdept?: boolean;
  /** Objet « holofoil » : fond animé au lieu de la couleur de rareté */
  isHolofoil?: boolean;
  /**
   * Objet lié au personnage : doctrines, artéfacts. L'API refuse tout
   * `TransferItem` dessus — il ne peut ni rejoindre le coffre ni changer de
   * personnage.
   */
  nonTransferrable?: boolean;
  /** false pour ce qui ne s'équipe pas (matériaux, quêtes…) */
  equippable?: boolean;
  /**
   * Sortir cet objet des Objets perdus peut détruire quelque chose (Bungie ne
   * sait pas dire quoi) : l'API refuse le `PullFromPostMaster` par défaut.
   */
  doesPostmasterPullHaveSideEffects?: boolean;
  /**
   * Classe requise (DestinyClass) : 0 Titan, 1 Chasseur, 2 Arcaniste,
   * 3 = aucune restriction. Les armures et doctrines la portent.
   */
  classType?: number;
  quality?: {
    /** Filigranes par version : indexés par le versionNumber de l'instance */
    displayVersionWatermarkIcons?: string[];
  };
  inventory?: {
    tierType: number;
    tierTypeName?: string;
    /** Emplacement d'origine de l'objet */
    bucketTypeHash?: number;
  };
  defaultDamageType?: number;
  /**
   * Type anti-champion de l'arme, en énumération DestinyBreakerType (1 bloqueur,
   * 2 surchargé, 3 implacable). Vaut 0 hors de 17 exotiques : pour toutes les
   * autres, l'effet vit dans les perks de leur armature — voir breaker.ts.
   */
  breakerType?: number;
  /**
   * Entrée de collection de l'objet (DestinyCollectibleDefinition) : c'est elle
   * qui porte sa source, que lit `source:`. Présente sur 12 218 objets au
   * relevé (manifeste 245114), et toujours résolue.
   */
  collectibleHash?: number;
  /**
   * Présent sur les doctrines : `hudDamageType` porte leur élément
   * (`defaultDamageType` vaut toujours 0), `buildName` le couple élément/classe.
   */
  talentGrid?: { hudDamageType?: number; buildName?: string };
  equippingBlock?: {
    /** Ensemble d'armures conférant des bonus, s'il y en a un */
    equipableItemSetHash?: number;
    /**
     * Type de munitions (DestinyAmmunitionType) : 1 primaires, 2 spéciales,
     * 3 lourdes. Vaut 0 (None) hors des armes — il ne dépend plus de
     * l'emplacement de l'objet depuis longtemps.
     */
    ammoType?: number;
  };
  sockets?: {
    socketEntries: SocketEntryDefinition[];
    socketCategories: {
      socketCategoryHash: number;
      socketIndexes: number[];
    }[];
  };
}

/** Bonus d'ensemble : perks actifs à partir de N pièces équipées. */
export interface EquipableItemSetDefinition {
  displayProperties: DisplayProperties;
  /** Tous les objets de l'ensemble (5 emplacements × 3 classes) */
  setItems: number[];
  setPerks: { requiredSetCount: number; sandboxPerkHash: number }[];
}

/**
 * Entrée de collection. On n'en lit que la source : `sourceHash` désigne une
 * activité précise (510 valeurs distinctes au relevé), que la table de DIM
 * regroupe en familles — voir `lib/search/sources.ts`. Le libellé
 * (`sourceString`) est traduit, et donc inutilisable pour filtrer.
 */
export interface CollectibleDefinition {
  sourceHash?: number;
}

export interface SandboxPerkDefinition {
  displayProperties: DisplayProperties;
  /** false quand le perk ne porte pas d'information destinée au joueur */
  isDisplayable?: boolean;
}

export interface StatDefinition {
  displayProperties: DisplayProperties;
  statCategory?: number;
}

/**
 * Groupe de statistiques d'un objet. `scaledStats` donne, par statistique, la
 * courbe qui convertit l'investissement en valeur affichée : l'identité presque
 * partout, mais pas pour l'Impact (72 groupes sur 74 au relevé).
 */
export interface StatGroupDefinition {
  maximumValue?: number;
  scaledStats?: {
    statHash: number;
    maximumValue: number;
    displayAsNumeric?: boolean;
    displayInterpolation: { value: number; weight: number }[];
  }[];
}

/** Type de dégâts : c'est lui qui porte l'icône d'élément d'une arme. */
export interface DamageTypeDefinition {
  displayProperties: DisplayProperties;
  /** Variante détourée, celle que le jeu affiche sur fond sombre */
  transparentIconPath?: string;
  /**
   * Valeur de DestinyDamageType, celle que portent instances et définitions
   * d'objets — le hash de la définition n'en est pas une.
   */
  enumValue?: number;
}

/** Classe de personnage (Titan, Chasseur, Arcaniste). */
export interface ClassDefinition {
  displayProperties: DisplayProperties;
  /** Valeur de DestinyClass : c'est elle, et non le hash, que portent les objets */
  classType?: number;
}

/** Emplacement d'inventaire (cinétique, casque, coffre…). */
export interface InventoryBucketDefinition {
  displayProperties: DisplayProperties;
  /** Capacité de l'emplacement, objet équipé compris */
  itemCount?: number;
}

/** Type anti-champion d'une arme (bloqueur, surchargé, implacable). */
export interface BreakerTypeDefinition {
  displayProperties: DisplayProperties;
  enumValue: number;
}

/**
 * Objectif d'un plug : compte-frags d'arme, niveau d'arme façonnée…
 *
 * `progressDescription` porte le libellé affiché (« Ennemis vaincus ») —
 * `displayProperties.name` est vide sur ces objectifs. `uiLabel` est la seule
 * clé stable et indépendante de la langue pour les reconnaître : trois hashes
 * différents partagent `crafting_weapon_level_progress`.
 */
export interface ObjectiveDefinition {
  displayProperties: DisplayProperties;
  progressDescription?: string;
  completionValue: number;
  uiLabel?: string;
}

export interface SocketCategoryDefinition {
  displayProperties: DisplayProperties;
}

/** Pool de plugs possibles pour un socket. */
export interface PlugSetDefinition {
  reusablePlugItems: {
    plugItemHash: number;
    currentlyCanRoll?: boolean;
  }[];
}
// —— Identifiants des équipements sauvegardés ————————————————————
//
// Ces trois tables sont les seules du manifeste utilisées ici à ne PAS avoir de
// `displayProperties` : leur contenu tient dans un unique champ, et un accès
// via `displayProperties.icon` y renverrait toujours undefined.

/** Fond coloré d'une vignette d'équipement. */
export interface LoadoutColorDefinition {
  colorImagePath: string;
}

/** Glyphe d'une vignette d'équipement. */
export interface LoadoutIconDefinition {
  iconImagePath: string;
}

/** Nom d'un équipement, choisi dans une liste fermée (« Alpha », « Bêta »…). */
export interface LoadoutNameDefinition {
  name: string;
}

/**
 * Listes **ordonnées** des identifiants proposés par le jeu.
 *
 * Une seule entrée dans la table (hash 1). Les trois tables d'identifiants sont
 * indexées par hash : sans ces listes, rien ne dit dans quel ordre le jeu les
 * présente.
 */
export interface LoadoutConstantsDefinition {
  loadoutColorHashes: number[];
  loadoutIconHashes: number[];
  loadoutNameHashes: number[];
}

/** Hash de l'unique DestinyLoadoutConstantsDefinition. */
export const LOADOUT_CONSTANTS_HASH = 1;
