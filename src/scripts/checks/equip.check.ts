// Vérification de `lib/loadouts/groups/equip.ts` — le plan d'un équipement de
// groupe.
//
// Ce que ces cas protègent, et qui s'était cassé ou aurait pu se casser :
//  - les trois valeurs enregistrées qui ne demandent AUCUNE requête, sur une
//    API dont Bungie limite le débit ;
//  - le vidage restreint aux emplacements que le groupe ne remplit pas ;
//  - un emplacement écarté plutôt qu'équipé à moitié, quand ses objets ont
//    disparu ou que son apparence est incomplète — `SnapshotLoadout` exige les
//    trois identifiants.
//
// L'**ordre** dans lequel les emplacements sortent du plan n'est plus celui du
// personnage (voir `equip-order.check.ts`) : les contrôles qui portent sur le
// contenu d'un emplacement le retrouvent par son `loadoutIndex`, jamais par sa
// place dans `slots`.

import {
    planGroupEquip,
    planRequestCount,
    planVaultSweep,
    type CharacterGear,
    type GroupEquipContext,
} from "../../src/lib/loadouts/groups/equip";
import {BUCKET} from "../../src/lib/destiny/buckets";
import {
    emptyGroupLoadout,
    type GroupLoadout,
} from "../../src/lib/loadouts/groups/types";
import {INVALID_HASH} from "../../src/lib/loadouts/loadout";
import type {QueuedItem} from "../../src/lib/actions/store";
import {check, report, section} from "./assert";

// —— Profil témoin ————————————————————————————————————————————
//
// `a1` et `a2` existent, `gone` a été démantelé depuis l'enregistrement.
const HASHES: Record<string, number> = {a1: 11, a2: 12};

/** Aucune substitution : ce que l'instantané porte est ce qu'il faut poser. */
const KEEP: GroupEquipContext["resolvePlug"] = (_, __, plugItemHash) =>
    plugItemHash;

const SOCKETS: Record<string, number[]> = {a1: [100, 200, 300], a2: [400]};

const ctx: GroupEquipContext = {
    itemOf: (id) =>
        HASHES[id] === undefined
            ? undefined
            : ({itemInstanceId: id, itemHash: HASHES[id]} satisfies QueuedItem),
    socketsOf: (id) => SOCKETS[id] ?? [],
    resolvePlug: KEEP,
    equippedNow: [],
};

/** Les attributs de chaque emplacement, rangés par `loadoutIndex`. */
const plugsByIndex = (plan: {slots: {loadoutIndex: number; plugs: {plugItemHash: number}[]}[]}) =>
    [...plan.slots]
        .sort((a, b) => a.loadoutIndex - b.loadoutIndex)
        .map((slot) => slot.plugs.map((plug) => plug.plugItemHash));

/** Un emplacement plein, avec une apparence valide. */
const full = (items: {id: string; plugs: number[]}[]): GroupLoadout => ({
    colorHash: 1,
    iconHash: 2,
    nameHash: 3,
    items: items.map((i) => ({itemInstanceId: i.id, plugItemHashes: i.plugs})),
});

/** Une liste d'emplacements de groupe, les trous étant des emplacements vides. */
const group = (slots: (GroupLoadout | undefined)[]): GroupLoadout[] =>
    slots.map((slot) => slot ?? emptyGroupLoadout());

// —— Les objets à équiper ——————————————————————————————————————
section("objets à équiper");

const one = planGroupEquip(
    [full([{id: "a1", plugs: [100, 555, INVALID_HASH]}])],
    [emptyGroupLoadout()],
    ctx,
);
check("un emplacement plein est planifié", one.slots.length, 1);
check("son objet part en équipement",
    one.slots[0].equip.map((i) => i.itemInstanceId), ["a1"]);
check("l'objet porte son hash, pour la carte du panneau",
    one.slots[0].equip[0].itemHash, HASHES.a1);
check("l'apparence enregistrée est transmise à l'écrasement",
    one.slots[0].identifiers, {colorHash: 1, iconHash: 2, nameHash: 3});
check("aucun emplacement écarté", one.skipped, []);

// —— Les attributs : seuls ceux qui diffèrent ————————————————————
section("attributs à poser");

check("seul l'attribut qui diffère est posé",
    one.slots[0].plugs.map((p) => [p.socketIndex, p.plugItemHash]), [[1, 555]]);
check("attribut déjà en place : ignoré",
    planGroupEquip([full([{id: "a2", plugs: [400]}])], [], ctx).slots[0].plugs, []);
check("sentinelle (socket non enregistré) : ignorée",
    planGroupEquip([full([{id: "a2", plugs: [INVALID_HASH]}])], [], ctx).slots[0].plugs,
    []);
check("socket vide (0) : ignoré",
    planGroupEquip([full([{id: "a2", plugs: [0]}])], [], ctx).slots[0].plugs, []);
// Aucun socket n'est plus écarté pour cause de verrou : voir la section
// « aspects et fragments » plus bas.
check("un attribut qui diffère est posé, socket verrouillé ou non",
    planGroupEquip([full([{id: "a1", plugs: [100, 200, 777]}])], [], ctx)
        .slots[0].plugs.map((p) => [p.socketIndex, p.plugItemHash]), [[2, 777]]);
check("l'attribut porte l'objet qu'il vise",
    planGroupEquip([full([{id: "a2", plugs: [401]}])], [], ctx)
        .slots[0].plugs.map((p) => [p.itemInstanceId, p.itemHash]),
    [["a2", HASHES.a2]]);

// —— Un objet partagé par plusieurs emplacements ————————————————
//
// Le cas qui se voyait sur les compétences d'une doctrine : un personnage n'en a
// qu'une par élément, et deux emplacements du groupe s'en disputent les sockets.
// « Déjà en place » se juge contre le profil d'AVANT la séquence — écarter ici
// un attribut qu'un emplacement antérieur va déplacer le perd pour de bon,
// l'exécuteur ne sachant pas transformer zéro requête en une.
section("un objet partagé par plusieurs emplacements");

/** Doctrine unique, socket 0 = grenade. Le profil la porte à 400. */
const SUBCLASS: GroupEquipContext = {
    itemOf: (id) =>
        id === "sub" ? ({itemInstanceId: "sub", itemHash: 55} satisfies QueuedItem)
                     : undefined,
    socketsOf: () => [400, 500],
    resolvePlug: KEEP,
    equippedNow: [],
};

const grenade = (hash: number): GroupLoadout => ({
    colorHash: 1, iconHash: 2, nameHash: 3,
    items: [{itemInstanceId: "sub", plugItemHashes: [hash, 500]}],
});

// Slot 0 veut 401 (diffère), slot 1 veut 400 (la valeur en place AVANT).
// Sans relevé des sockets volatils, le second était écarté et son écrasement
// enregistrait la grenade du premier.
const shared = planGroupEquip([grenade(401), grenade(400)], [], SUBCLASS);
check("le socket disputé est posé pour les DEUX emplacements",
    plugsByIndex(shared), [[401], [400]]);
// L'ordre, lui, s'inverse : commencer par la valeur déjà en place épargne une
// insertion. C'est tout le propos d'`equip-order.ts`.
check("… et l'emplacement le moins cher passe en premier",
    shared.slots.map((s) => s.loadoutIndex), [1, 0]);

// Le socket 1 vaut 500 partout, et 500 est déjà en place : rien à poser.
check("un socket stable et déjà en place reste écarté",
    shared.slots.every((s) => s.plugs.every((p) => p.socketIndex !== 1)), true);

// Trois emplacements, trois valeurs : aucune n'est écartée.
const three = planGroupEquip(
    [grenade(400), grenade(401), grenade(402)], [], SUBCLASS);
check("trois valeurs pour un socket : les trois sont posées",
    plugsByIndex(three), [[400], [401], [402]]);

// Deux emplacements qui demandent la MÊME valeur, déjà en place : rien à poser.
check("deux emplacements d'accord sur la valeur en place : rien à poser",
    plugsByIndex(planGroupEquip([grenade(400), grenade(400)], [], SUBCLASS)),
    [[], []]);

// La sentinelle d'un emplacement ne rend pas le socket volatil : elle veut
// justement dire « ne pas y toucher ».
check("un emplacement à la sentinelle ne rend pas le socket volatil",
    plugsByIndex(planGroupEquip([grenade(400), grenade(INVALID_HASH)], [], SUBCLASS)),
    [[], []]);



// —— Aspects et fragments ————————————————————————————————————————
//
// Une doctrine déverrouille ses emplacements de fragments au fil des aspects
// équipés. Sans aucun aspect en place, les six sont verrouillés *au moment du
// plan* — les écarter perdait tous les fragments de l'emplacement.
//
// Fixture calquée sur « Revenant », relevé sur le manifeste : 5 compétences
// (0-4), 2 aspects (5-6), 6 fragments (7-12). Les dix-huit doctrines placent
// leurs aspects AVANT leurs fragments, ce qui donne à l'ordre des index la
// propriété dont l'insertion dépend.
section("aspects et fragments");

const EMPTY_ASPECT = 900, EMPTY_FRAGMENT = 901;

/** Doctrine sans aucun aspect : tout est à son emplacement vide. */
const BARE: GroupEquipContext = {
    itemOf: () => ({itemInstanceId: "sub", itemHash: 55} satisfies QueuedItem),
    socketsOf: () => [
        10, 11, 12, 13, 14,                     // compétences
        EMPTY_ASPECT, EMPTY_ASPECT,             // aspects, vides
        EMPTY_FRAGMENT, EMPTY_FRAGMENT, EMPTY_FRAGMENT,
        EMPTY_FRAGMENT, EMPTY_FRAGMENT, EMPTY_FRAGMENT,
    ],
    resolvePlug: KEEP,
    equippedNow: [],
};

/** Un instantané avec deux aspects et trois fragments. */
const withAspects: GroupLoadout = {
    colorHash: 1, iconHash: 2, nameHash: 3,
    items: [{
        itemInstanceId: "sub",
        plugItemHashes: [
            10, 11, 12, 13, 14,
            801, 802,                            // aspects
            701, 702, 703,                       // fragments
            EMPTY_FRAGMENT, EMPTY_FRAGMENT, EMPTY_FRAGMENT,
        ],
    }],
};

const restored = planGroupEquip([withAspects], [], BARE).slots[0].plugs;
check("les deux aspects sont posés",
    restored.filter((p) => p.socketIndex >= 5 && p.socketIndex <= 6)
        .map((p) => p.plugItemHash), [801, 802]);
check("les trois fragments le sont AUSSI, verrou ou non",
    restored.filter((p) => p.socketIndex >= 7)
        .map((p) => [p.socketIndex, p.plugItemHash]),
    [[7, 701], [8, 702], [9, 703]]);
check("les emplacements de fragments restés vides ne demandent rien",
    restored.some((p) => p.plugItemHash === EMPTY_FRAGMENT), false);
check("les compétences déjà en place ne demandent rien",
    restored.some((p) => p.socketIndex <= 4), false);

// L'ordre est ce qui fait que ça marche : les aspects doivent partir d'abord.
check("les aspects précèdent les fragments dans la file",
    restored.map((p) => p.socketIndex), [5, 6, 7, 8, 9]);

// —— Les emplacements écartés ————————————————————————————————————
section("emplacements écartés");

const orphan = planGroupEquip(
    [full([{id: "gone", plugs: [1]}, {id: "a1", plugs: []}])],
    [],
    ctx,
);
check("objet démantelé écarté, l'emplacement subsiste",
    orphan.slots[0].equip.map((i) => i.itemInstanceId), ["a1"]);
check("… et rien n'est signalé", orphan.skipped, []);

const allGone = planGroupEquip([full([{id: "gone", plugs: []}])], [], ctx);
check("plus aucun objet : emplacement écarté",
    allGone.skipped, [{loadoutIndex: 0, reason: "noItems"}]);
check("… et rien à équiper", allGone.slots, []);

// `SnapshotLoadout` exige les trois identifiants et refuse la sentinelle :
// l'appel partirait pour être refusé.
for (const [label, ids] of [
    ["couleur", {colorHash: INVALID_HASH, iconHash: 2, nameHash: 3}],
    ["glyphe", {colorHash: 1, iconHash: INVALID_HASH, nameHash: 3}],
    ["nom", {colorHash: 1, iconHash: 2, nameHash: INVALID_HASH}],
] as const) {
    check(`apparence incomplète (${label}) : emplacement écarté`,
        planGroupEquip(
            [{...ids, items: [{itemInstanceId: "a1", plugItemHashes: []}]}],
            [],
            ctx,
        ).skipped,
        [{loadoutIndex: 0, reason: "noIdentifiers"}]);
}

// —— Le vidage ————————————————————————————————————————————————
section("vidage des emplacements du personnage");

// Un objet que le groupe ne cite pas : sinon l'emplacement 0 serait déjà
// conforme, et ni joué ni vidé — voir « emplacements déjà en jeu ».
const occupied = full([{id: "old", plugs: []}]);
// Le personnage : 0, 1 et 3 occupés, 2 déjà libre.
const character = [occupied, occupied, emptyGroupLoadout(), occupied];

const partial = planGroupEquip(
    group([full([{id: "a1", plugs: []}]), undefined, undefined,
           full([{id: "a2", plugs: []}])]),
    character,
    ctx,
);
check("ni les libres, ni ceux qu'un écrasement réécrit", partial.clear, [1]);
check("les emplacements remplis sont tous là",
    [...partial.slots].map((s) => s.loadoutIndex).sort(), [0, 3]);

const onlyClear = planGroupEquip(group([undefined, undefined, undefined, undefined]),
    character, ctx);
check("groupe entièrement vide : vide tout ce qui est occupé", onlyClear.clear, [0, 1, 3]);
check("… et n'équipe rien", onlyClear.slots, []);

check("personnage sans emplacement : rien à vider",
    planGroupEquip(group([full([{id: "a1", plugs: []}])]), [], ctx).clear, []);
check("personnage aux emplacements tous libres : rien à vider",
    planGroupEquip(group([full([{id: "a1", plugs: []}])]),
        [emptyGroupLoadout(), emptyGroupLoadout()], ctx).clear, []);

// Un emplacement écarté N'EST PAS réécrit : il doit donc être vidé.
check("un emplacement écarté est tout de même vidé",
    planGroupEquip([full([{id: "gone", plugs: []}])], [occupied], ctx).clear, [0]);

// —— Les emplacements que le jeu porte déjà tels quels ————————————
//
// Les recréer coûtait équipements, attributs et écrasement pour réécrire
// exactement ce qui y était. Ils ne sont ni joués, ni vidés.
section("emplacements déjà en jeu");

{
    const wanted = full([{id: "a1", plugs: [100, 555, INVALID_HASH]}]);
    const same = planGroupEquip([wanted], [wanted], ctx);
    check("identique : ni joué", same.slots, []);
    check("… ni vidé", same.clear, []);
    check("… mais signalé", same.unchanged, [0]);
    check("… et sans coût", planRequestCount(same), 0);

    const at = (loadout: GroupLoadout, mutate: (l: GroupLoadout) => void) => {
        const copy: GroupLoadout = JSON.parse(JSON.stringify(loadout));
        mutate(copy);
        return planGroupEquip([wanted], [copy], ctx);
    };
    check("autre nom : recréé",
        at(wanted, (l) => { l.nameHash = 99; }).unchanged, []);
    check("autre attribut : recréé",
        at(wanted, (l) => { l.items[0].plugItemHashes[1] = 556; }).slots.length, 1);
    check("objet en plus côté jeu : recréé",
        at(wanted, (l) => { l.items.push({itemInstanceId: "a2", plugItemHashes: []}); })
            .unchanged, []);
    check("objet en moins côté jeu : recréé",
        planGroupEquip(
            [full([{id: "a1", plugs: []}, {id: "a2", plugs: []}])],
            [full([{id: "a1", plugs: []}])], ctx).unchanged, []);

    // La sentinelle côté groupe ne fixe rien : la séquence ne la rétablirait
    // pas non plus (arme façonnée, pièce maîtresse, socket non enregistré).
    check("sentinelle côté groupe : n'importe quelle valeur du jeu convient",
        at(wanted, (l) => { l.items[0].plugItemHashes[2] = 12345; }).unchanged, [0]);

    // Sentinelle côté jeu : socket à choix unique, la valeur de l'objet fait foi.
    check("sentinelle côté jeu, objet portant la valeur voulue : conforme",
        planGroupEquip([full([{id: "a1", plugs: [100]}])],
            [full([{id: "a1", plugs: [INVALID_HASH]}])], ctx).unchanged, [0]);
    check("sentinelle côté jeu, objet portant autre chose : recréé",
        planGroupEquip([full([{id: "a1", plugs: [101]}])],
            [full([{id: "a1", plugs: [INVALID_HASH]}])], ctx).unchanged, []);

    // Les entrées « 0 » que le jeu renvoie pour un emplacement d'objet vide.
    check("entrées « 0 » ignorées",
        at(wanted, (l) => { l.items.push({itemInstanceId: "0", plugItemHashes: []}); })
            .unchanged, [0]);
    check("ordre des objets indifférent",
        planGroupEquip(
            [full([{id: "a1", plugs: []}, {id: "a2", plugs: []}])],
            [full([{id: "a2", plugs: []}, {id: "a1", plugs: []}])], ctx).unchanged, [0]);

    // Groupe enregistré avant l'amélioration de l'arme, jeu réenregistré après.
    const upgraded: GroupEquipContext = {
        ...ctx,
        resolvePlug: (_, __, plug) => (plug === 555 ? 5550 : plug),
    };
    check("attribut amélioré depuis : comparé à sa version améliorée",
        planGroupEquip([wanted],
            [full([{id: "a1", plugs: [100, 5550, INVALID_HASH]}])], upgraded).unchanged,
        [0]);

    // Un emplacement libre côté jeu n'est conforme à rien.
    check("emplacement du jeu libre : recréé",
        planGroupEquip([wanted], [emptyGroupLoadout()], ctx).slots.length, 1);

    // Sans emplacements du jeu (recréer un seul emplacement, n'équiper que
    // ses objets), rien ne se compare : le geste est exécuté.
    check("sans emplacements du jeu : rien de conforme",
        planGroupEquip([wanted], [], ctx).unchanged, []);

    // Mélange : 0 conforme, 1 à recréer, 2 libéré par le groupe.
    const other = full([{id: "a2", plugs: [401]}]);
    const mixed = planGroupEquip(group([wanted, other, undefined]),
        [wanted, full([{id: "a2", plugs: [400]}]), other], ctx);
    check("mélange : seul le différent est joué",
        mixed.slots.map((s) => s.loadoutIndex), [1]);
    check("mélange : seul celui que le groupe laisse vide est vidé", mixed.clear, [2]);
    check("mélange : le conforme est signalé", mixed.unchanged, [0]);

    // Un emplacement conforme n'est pas joué : il ne rend aucun socket volatil.
    // Ici, sans lui, le socket 0 de la doctrine (400 en place) ne bouge pas,
    // et l'attribut déjà en place reste écarté.
    const sub400 = grenade(400);
    const sub401 = grenade(401);
    const notVolatile = planGroupEquip([sub401, sub400],
        [sub401, emptyGroupLoadout()], SUBCLASS);
    check("un conforme ne rend aucun socket volatil",
        notVolatile.slots.map((s) => [s.loadoutIndex, s.plugs.length]), [[1, 0]]);
}

// —— Le coût annoncé ————————————————————————————————————————————
section("coût annoncé");

const counted = planGroupEquip(
    group([
        full([{id: "a1", plugs: [100, 555, INVALID_HASH]}, {id: "a2", plugs: [401]}]),
        undefined,
    ]),
    character,
    ctx,
);
check("vidages : 1 et 3 (0 est réécrit, 2 est libre)", counted.clear, [1, 3]);
check("2 équipements et 2 attributs pour l'unique emplacement",
    [counted.slots[0].equip.length, counted.slots[0].plugs.length], [2, 2]);
// 2 vidages + 2 équipements + 2 attributs + 1 écrasement
check("requêtes annoncées", planRequestCount(counted), 7);
check("un plan sans rien à faire ne coûte rien",
    planRequestCount(planGroupEquip([], [], ctx)), 0);
check("un groupe qui ne fait que vider coûte un vidage par emplacement",
    planRequestCount(onlyClear), 3);

// —— La version améliorée d'un attribut ———————————————————————
//
// L'arme a été façonnée, améliorée ou montée d'un palier depuis
// l'enregistrement : son attribut porte désormais un autre hash, et le
// résolveur substitue. Ce qui se vérifie ici n'est pas l'appariement lui-même
// (voir `perk-upgrades.check.ts`) mais que la substitution passe AVANT tout le
// reste du plan — sans quoi le filtre du déjà-en-place et le relevé des sockets
// volatils travailleraient sur des hashes périmés.
section("attribut remplacé par sa version améliorée");

/** L'attribut 100 du socket 0 de `a1` n'existe plus que sous le hash 101. */
const UPGRADE: GroupEquipContext = {
    ...ctx,
    resolvePlug: (id, socketIndex, plugItemHash) =>
        id === "a1" && socketIndex === 0 && plugItemHash === 100 ? 101 : plugItemHash,
};

check("l'attribut enregistré part sous sa version améliorée",
    planGroupEquip([full([{id: "a1", plugs: [100]}])], [], UPGRADE)
        .slots[0].plugs.map((plug) => plug.plugItemHash), [101]);
check("substitué, il vaut celui en place et ne coûte plus rien",
    planGroupEquip([full([{id: "a1", plugs: [100]}])], [], {
        ...UPGRADE,
        socketsOf: () => [101],
    }).slots[0].plugs, []);
check("sans substitution, l'ancien hash serait demandé pour rien",
    planGroupEquip([full([{id: "a1", plugs: [100]}])], [], {
        ...ctx,
        socketsOf: () => [101],
    }).slots[0].plugs.map((plug) => plug.plugItemHash), [100]);

// —— Les attributs que l'API ne laisse pas changer ———————————————
//
// Pièce maîtresse, catalyseur, mémento : `InsertSocketPlugFree` les refuse. Les
// demander coûtait une requête et marquait l'emplacement en échec.
section("pièces maîtresses et améliorations écartées");

/** 555 est une pièce maîtresse : le socket 1 de `a1` n'est pas à toucher. */
const LOCKED: GroupEquipContext = {...ctx, isLockedPlug: (hash) => hash === 555};

check("la pièce maîtresse enregistrée n'est pas demandée",
    planGroupEquip([full([{id: "a1", plugs: [100, 555, 777]}])], [], LOCKED)
        .slots[0].plugs.map((plug) => plug.plugItemHash), [777]);
check("elle ne compte pas dans les requêtes annoncées",
    planGroupEquip([full([{id: "a1", plugs: [100, 555]}])], [], LOCKED).changes, 1);
// Deux emplacements qui l'enregistrent sous deux valeurs ne rendent pas son
// socket volatil : l'attribut voisin, déjà en place, reste écarté.
check("deux pièces maîtresses différentes ne rendent rien volatil",
    plugsByIndex(planGroupEquip(group([
        full([{id: "a1", plugs: [100, 555]}]),
        full([{id: "a1", plugs: [100, 556]}]),
    ]), [], {...ctx, isLockedPlug: (hash) => hash === 555 || hash === 556})),
    [[], []]);
check("sans le prédicat, elle serait demandée",
    planGroupEquip([full([{id: "a1", plugs: [100, 555]}])], [], ctx)
        .slots[0].plugs.map((plug) => plug.plugItemHash), [555]);

// —— Le plan n'altère rien ————————————————————————————————————
section("immuabilité");

const source = group([full([{id: "a1", plugs: [100, 555]}])]);
const before = JSON.stringify(source);
planGroupEquip(source, character, ctx);
check("le groupe passé en entrée est intact", JSON.stringify(source), before);

const substituted = group([full([{id: "a1", plugs: [100, 555]}])]);
const untouched = JSON.stringify(substituted);
planGroupEquip(substituted, character, UPGRADE);
check("une substitution non plus", JSON.stringify(substituted), untouched);

// —— L'ordre des objets d'un emplacement ———————————————————————
section("exotiques en dernier");

// Le jeu n'accepte qu'un exotique par famille : équiper d'abord la légendaire
// que l'emplacement prévoit chasse l'exotique en place sans remplaçant à
// amener. `a1` est ici l'exotique, `a2` la légendaire.
const EXOTICS: GroupEquipContext = {...ctx, isExotic: (hash) => hash === 11};
check("la légendaire passe avant l'exotique",
    planGroupEquip([full([{id: "a1", plugs: []}, {id: "a2", plugs: []}])], [], EXOTICS)
        .slots[0].equip.map((item) => item.itemInstanceId), ["a2", "a1"]);
check("sans exotique, l'ordre de l'instantané demeure",
    planGroupEquip([full([{id: "a1", plugs: []}, {id: "a2", plugs: []}])], [], ctx)
        .slots[0].equip.map((item) => item.itemInstanceId), ["a1", "a2"]);

// —— Le rangement au coffre ———————————————————————————————————
section("rangement au coffre");

const held = (id: string, bucketHash: number): CharacterGear => ({
    item: {itemInstanceId: id, itemHash: 1},
    bucketHash,
});
const ids = (items: {itemInstanceId: string}[]) =>
    items.map((item) => item.itemInstanceId);

// `a1` dans un emplacement, `a2` dans un autre — écarté faute d'apparence :
// il fait pourtant partie du groupe.
const sweepGroup = group([
    full([{id: "a1", plugs: []}]),
    {...full([{id: "a2", plugs: []}]), nameHash: INVALID_HASH},
]);
const sweep = planVaultSweep(
    sweepGroup,
    [
        held("a1", BUCKET.KineticWeapons),
        held("a2", BUCKET.Helmet),
        held("w", BUCKET.PowerWeapons),
        held("h", BUCKET.ClassArmor),
        held("mail", BUCKET.Postmaster),
        held("engram", BUCKET.Engrams),
        held("ghost", BUCKET.GhostShells),
    ],
    [
        held("a3", BUCKET.EnergyWeapons),
        held("sub", BUCKET.Subclass),
        held("art", BUCKET.Artifact),
    ],
);
check("seules les armes et armures absentes du groupe partent d'abord",
    ids(sweep.before), ["w", "h"]);
check("un objet d'un emplacement écarté reste : il est du groupe",
    ids(sweep.before).includes("a2"), false);
check("les portés absents du groupe partent après, doctrine et artéfact exclus",
    ids(sweep.after), ["a3"]);

const sweptPlan = planGroupEquip(sweepGroup, [], ctx);
check("le coût annoncé compte un transfert par objet rangé",
    planRequestCount({...sweptPlan, vault: sweep}),
    planRequestCount(sweptPlan) + 3);

process.exit(report());
