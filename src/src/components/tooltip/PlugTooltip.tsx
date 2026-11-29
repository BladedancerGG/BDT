"use client";

import { useTranslations } from "next-intl";
import { useDefinition } from "@/lib/manifest/use-definition";
import type {
  InventoryItemDefinition,
  StatDefinition,
} from "@/lib/destiny/types";
import { plugStatModifiers } from "@/lib/destiny/plug-stats";
import {
  usePlugDescription,
  usePlugPerks,
} from "@/lib/destiny/use-plug-description";
import { isExoticCatalystPlug } from "@/lib/destiny/sockets";
import type { PlugBlock } from "@/lib/destiny/plug-blocking";
import { fragmentSlots } from "@/lib/destiny/subclass";
import { BUNGIE_ROOT } from "@/lib/destiny/display";
import { DestinySymbol } from "@/components/DestinySymbol";
import { useHoverless } from "@/lib/ui/use-media-query";
import { useClarityDescription } from "@/lib/clarity/use-clarity";
import { ClarityInsight } from "./ClarityInsight";
import { CatalystProgress } from "./CatalystProgress";
import { isCatalystProgressPlug, isUnfinished } from "@/lib/destiny/catalyst";
import type { PlugObjective } from "@/lib/bungie/item-components";

/** Une ligne « +10 Stabilité » / « -5 Maniement ». */
function StatLine({ statHash, value }: { statHash: number; value: number }) {
  const def = useDefinition<StatDefinition>("DestinyStatDefinition", statHash);
  const name = def?.displayProperties?.name;
  if (!name) return null;

  return (
    <li
      className={`plug-tooltip__stat${
        value < 0 ? " plug-tooltip__stat--negative" : ""
      }`}
    >
      <span className="plug-tooltip__stat-value">
        {value > 0 ? `+${value}` : value}
      </span>
      <span className="plug-tooltip__stat-name">{name}</span>
    </li>
  );
}

/**
 * Infobulle d'un attribut, mod ou capacité : nom et type en en-tête,
 * description et écarts de statistiques dans le corps.
 *
 * Le type vient de `itemTypeDisplayName`, déjà localisé par le manifeste et
 * plus précis qu'une catégorisation maison (« Canon », « Mod d'arme amélioré »,
 * « Mod d'armure de jambes »…). `typeLabel` permet de le remplacer là où le
 * manifeste n'en fournit pas — c'est le cas des bonus d'ensemble.
 *
 * `equippable` ajoute en pied la marche à suivre pour équiper l'attribut. C'est
 * une indication, pas un bouton : l'infobulle se ferme dès que le curseur
 * quitte l'icône, elle n'est pas atteignable à la souris. Le clic se fait sur
 * l'icône.
 *
 * Les perks d'un **catalyseur d'exotique** sont détaillés sous sa description :
 * celle-ci ne dit que « passe l'arme en pièce maîtresse », l'effet réel vivant
 * dans ses perks. Le catalyseur n'a pas à être achevé pour cela — c'est
 * justement avant de l'appliquer qu'on veut savoir ce qu'il apporte, que
 * l'infobulle soit celle de l'emplacement ou d'une option du sélecteur.
 * Sauf dans les **colonnes de perks d'arme** (`catalystPerks` à faux) : les
 * refontes (« Refit ») de Revision Zero ou de Vexcalibur y figurent comme une
 * perk parmi d'autres, et leur infobulle répéterait sous la description la
 * perk qu'elles confèrent. Rien dans leur définition ne les distingue d'un
 * catalyseur ordinaire — c'est donc l'endroit où l'icône est posée qui
 * décide, pas le plug.
 *
 * Un catalyseur **inachevé** montre en outre où en est son objectif, entre sa
 * description et ses perks : c'est là qu'on regarde ce qu'il apporte, donc ce
 * qu'il reste à faire pour l'obtenir. Les objectifs viennent de l'objet
 * (`objectives`), la définition du plug ne connaissant pas l'avancement.
 *
 * `browseLabel` remplace ce pied lorsque le clic n'équipe pas mais **ouvre le
 * sélecteur** du socket — les mods, revêtements et ornements sont trop nombreux
 * pour être proposés dans l'infobulle elle-même.
 *
 * `blocked` remplace ce pied par le motif du refus : une option grisée sans
 * explication passerait pour un défaut d'affichage.
 */
export function PlugTooltip({
  hash,
  table = "DestinyInventoryItemDefinition",
  typeLabel,
  equippable = false,
  browseLabel,
  blocked,
  objectives,
  catalystPerks = true,
}: {
  hash: number;
  table?: string;
  typeLabel?: string;
  equippable?: boolean;
  browseLabel?: string;
  blocked?: PlugBlock;
  objectives?: readonly PlugObjective[];
  /** Détailler les perks d'un catalyseur — voir plus haut */
  catalystPerks?: boolean;
}) {
  const t = useTranslations("item");
  const hoverless = useHoverless();
  const tCommon = useTranslations("common");
  const def = useDefinition<InventoryItemDefinition>(table, hash);
  const modifiers = plugStatModifiers(def);
  // Un aspect ouvre deux ou trois emplacements de fragments. Le jeu l'annonce,
  // le manifeste ne le met dans aucune description : sans cette ligne, choisir
  // entre deux aspects se faisait sans savoir ce qu'on y gagnait.
  const slots = fragmentSlots(def);
  // Aspects, fragments et attributs d'artéfact ont une description vide :
  // le hook va la chercher dans leurs perks associés.
  const description = usePlugDescription(def);
  // La définition n'est passée que pour un catalyseur : sans ce filtre, chaque
  // infobulle de mod ouvrirait une lecture Dexie de plus pour rien. Sur une
  // colonne de perks d'arme, pas de lecture non plus — voir `catalystPerks`.
  const plugPerks = usePlugPerks(
    isExoticCatalystPlug(def) && catalystPerks ? def : undefined,
  );
  // Clarity indexe ses descriptions par hash de plug, et seulement ceux de la
  // table des objets : une perk de sandbox homonyme n'a pas la même clé.
  const clarity = useClarityDescription(
    table === "DestinyInventoryItemDefinition" ? hash : undefined,
    def,
  );

  if (!def) return null;

  const catalystObjectives =
    isCatalystProgressPlug(def) && isUnfinished(objectives)
      ? objectives
      : undefined;

  const name = def.displayProperties?.name;
  const type = typeLabel ?? def.itemTypeDisplayName;

  return (
    <div className="plug-tooltip">
      <div className="plug-tooltip__header">
        <span className="plug-tooltip__name">{name}</span>
        {type && <span className="plug-tooltip__type">{type}</span>}
      </div>

      {(description ||
        slots > 0 ||
        modifiers.length > 0 ||
        plugPerks.length > 0 ||
        catalystObjectives ||
        clarity) && (
        <div className="plug-tooltip__body">
          {description && (
            <p className="plug-tooltip__description">{description}</p>
          )}
          {catalystObjectives && (
            <CatalystProgress objectives={catalystObjectives} />
          )}
          {plugPerks.length > 0 && (
            <ul className="plug-tooltip__perks">
              {plugPerks.map((perk) => (
                <li key={perk.perkHash} className="plug-tooltip__perk">
                  {perk.icon && (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`${BUNGIE_ROOT}${perk.icon}`}
                      alt=""
                      className="plug-tooltip__perk-icon"
                    />
                  )}
                  <div className="plug-tooltip__perk-text">
                    <span className="plug-tooltip__perk-name">{perk.name}</span>
                    <p className="plug-tooltip__perk-description">
                      {perk.description}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {/* Après les perks d'un catalyseur : Clarity n'a qu'une description
              par catalyseur, qui les couvre toutes. */}
          {clarity && <ClarityInsight blocks={clarity} />}
          {slots > 0 && (
            <p className="plug-tooltip__slots">
              {t("fragmentSlots", { count: slots })}
            </p>
          )}
          {modifiers.length > 0 && (
            <ul className="plug-tooltip__stats">
              {modifiers.map((modifier) => (
                <StatLine
                  key={modifier.statHash}
                  statHash={modifier.statHash}
                  value={modifier.value}
                />
              ))}
            </ul>
          )}
        </div>
      )}

      {blocked && (
        <p className="plug-tooltip__action plug-tooltip__action--blocked">
          {t(`blocked.${blocked}`)}
        </p>
      )}

      {!blocked && (equippable || browseLabel) && (
        <p className="plug-tooltip__action">
          {/* Le bouton de souris n'a rien à montrer à un doigt. Et au doigt,
              équiper demande un SECOND appui — le premier ouvre cette
              infobulle, faute de survol pour la porter — ce que seule cette
              ligne peut dire : rien d'autre à l'écran ne l'annonce. Ouvrir un
              sélecteur, lui, se fait du premier coup et garde son libellé. */}
          {!hoverless && (
            <DestinySymbol name="mouseLeft" className="plug-tooltip__action-key" />
          )}
          {equippable
            ? hoverless
              ? t("tapTwiceToEquip")
              : tCommon("equip")
            : t("browsePlugs")}
        </p>
      )}
    </div>
  );
}
