# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

Application web de gestion d'équipements (« loadouts ») Destiny 2, adossée à l'API Bungie.
Next.js 16 (App Router) + PostgreSQL, le tout en conteneurs Docker.

## Général

S'il y a des points à clarifier dans les prompts utilisateurs, ne surtout pas hésiter à demander des précisions avant de modifier la moindre ligne de code. 

## Documents de référence

Ne pas dupliquer leur contenu ici — y renvoyer.

| Fichier                 | Contenu                                                                    |
| ----------------------- | -------------------------------------------------------------------------- |
| `README.md`             | Installation locale et déploiement en production, uniquement               |
| `docs/ARCHITECTURE.md`  | Notes techniques détaillées : OAuth, manifeste, icônes, ornements, doctrines, préchargement, virtualisation, SCSS, thème |
| `docs/DLM.md`           | Cahier des charges d'origine (fonctionnalités visées)                      |

`ARCHITECTURE.md` est la première chose à lire avant de toucher à la logique Destiny.
Les deux premiers sont bilingues : **anglais d'abord, puis français**. Conserver cette structure.

## Organisation du dépôt

La racine ne contient que ce qui sert à Docker : `Dockerfile`, `.dockerignore`,
`docker-compose*.yml`, `Makefile`, `.env*`. Le projet Next.js entier vit dans **`src/`**
(`package.json`, `node_modules`, `prisma/`, `messages/`, `public/`, `scripts/`, `Caddyfile*`),
et ses sources dans `src/src/`. La documentation est dans `docs/`.

- `src/` est monté en **`/app`** dans le conteneur (`./src:/app`) : c'est le répertoire de
  travail de `docker compose exec app …`.
- Le contexte de build reste la racine, d'où les `COPY src/…` du `Dockerfile` et les motifs
  `src/…` de `.dockerignore`.
- `make` et `docker compose` se lancent depuis la racine.

**Sauf mention contraire, les chemins cités plus bas sont relatifs à `src/`** (donc à `/app`),
et `lib/…` / `components/…` abrègent `src/src/lib/…` / `src/src/components/…`.

## Tout tourne dans Docker

C'est la contrainte à connaître avant toute autre : `npm`, `npx` et `tsc` lancés depuis l'hôte
échouent. `node_modules` est bien dans le dossier du projet (`src/node_modules`) — pour que
l'IDE y résolve types, imports et règles ESLint — mais ses binaires natifs (`@next/swc`, `lightningcss`, `sass`, moteurs
Prisma) sont compilés pour la **musl** du conteneur, pas pour la glibc de l'hôte. Seul le
JavaScript pur y tourne des deux côtés.

L'entrypoint (`scripts/docker/dev-entrypoint.sh`) l'installe au démarrage s'il manque ou si
`package-lock.json` a bougé — l'image ne le livre plus, le bind mount le masquerait. Le conteneur
tourne sous l'UID de l'hôte (`DOCKER_UID`/`DOCKER_GID`, 1000 par défaut) pour que ce qu'il écrit
dans le projet appartienne à l'utilisateur ; seul `.next` reste dans un volume anonyme.

```bash
docker compose exec app npx tsc --noEmit     # vérification de types
docker compose exec app npm run lint
docker compose exec app npm install <pkg>    # ou : make install pkg=<pkg>
```

Raccourcis (`make help` les liste tous) :

```bash
make start          # démarre app + base — NOTE : au premier plan, malgré le commentaire du Makefile
make stop           # arrête et supprime les conteneurs (données conservées)
make logs           # suit les logs Next.js
make lint
make migrate        # prisma migrate dev
make studio         # Prisma Studio, http://localhost:5555
make db-shell       # console psql
```

**Aucun framework de test n'est installé.** Il n'y a donc pas de commande de test.

Les modules **purs** — ceux qui ne connaissent ni React, ni le store, ni le réseau — ont
malgré tout leurs vérifications, rangées dans `scripts/checks/` :

```bash
src/scripts/checks/run.sh    # depuis la racine : compile et exécute les vérifications, dans le conteneur
```

Elles couvrent aujourd'hui `lib/loadouts/groups/edit.ts`, `lib/loadouts/groups/equip.ts`,
`lib/loadouts/groups/equip-order.ts`,
`lib/loadouts/groups/sync-merge.ts`, `lib/destiny/insert-plan.ts`, `lib/settings/backup.ts`,
`lib/destiny/subclass.ts`, `lib/destiny/gear.ts`, `lib/destiny/moves.ts` (les piles, les
remplaçants), `lib/destiny/perk-upgrades.ts` (attributs améliorés et armes façonnées),
`lib/manifest/projection.ts` et `lib/manifest/json-entries.ts` (allègement du manifeste),
`lib/manifest/progress.ts` (progression pondérée du chargement),
`lib/destiny/stat-breakdown.ts` (décomposition des statistiques, bonus de palier),
`lib/loadouts/share/snapshot.ts` (l'instantané d'un partage),
`lib/loadouts/share/import.ts` (l'import d'un partage),
`lib/admin/filters.ts` / `lib/admin/sort.ts` (filtres et tri des statistiques d'administration),
`lib/clarity/format.ts` (allègement des descriptions communautaires de Clarity),
`lib/destiny/plug-blocking.ts` (options grisées d’un sélecteur de socket),
`lib/search/sources.ts` (filtre `source:` de la recherche),
et `lib/changelog/parse.ts` (notes de changements, lues depuis l'export de `make changelog`),
et contrôlent au passage les règles CSS qui se recouvrent.
**Les lancer après toute modification de ces modules**, et y ajouter un cas quand un piège
Destiny est écarté : c'est là que la logique se casse en silence. Voir
`scripts/checks/README.md` pour en écrire une.

Pour un module pur qui n'en a pas encore, la voie praticable reste de le compiler puis de
l'exécuter dans le conteneur :

```bash
docker compose exec app npx tsc src/lib/destiny/sort.ts --outDir /tmp/st \
  --module commonjs --target es2022 --skipLibCheck --moduleResolution node
```

Les alias `@/…` ne se résolvent pas hors du bundler : les imports concernés doivent être des
`import type` (effacés à la compilation), sinon il faut les rediriger vers des doublures.
Si le module compilé requiert `react`, lier les dépendances : `ln -s /app/node_modules /tmp/st/node_modules`.

## HTTPS obligatoire

Bungie refuse les URL de redirection en HTTP. Caddy sert donc l'app en HTTPS même en local, avec
un certificat auto-signé : l'app est sur **https://localhost**, et tout `curl` a besoin de `-k`.
`http://localhost:3000` contourne le proxy et n'est pas le point d'entrée normal.

## Langue et conventions

- **Commentaires de code, messages de commit et échanges : en français.**
- Les commentaires expliquent *pourquoi*, pas *quoi* — souvent le piège écarté ou la mesure qui a
  tranché. C'est la norme du dépôt, la suivre.
- Chaînes d'interface dans `messages/en.json` et `messages/fr.json`, **parité stricte des clés**
  (à vérifier après toute modification). Locales : `en` par défaut sans préfixe (`/`), `fr` sur `/fr` — l’URL seule en décide (pas de détection). La langue du manifeste est un réglage distinct (`manifestLanguage`).
  Aucun texte ne s'y répète : les mots partagés par plusieurs écrans vivent dans `common`, et les
  noms de facettes d'objet (tri comme regroupement) dans `criteria`. Un groupe lu dynamiquement
  (`criteria.<id>`, `actions.status.<valeur>`) doit couvrir *toutes* les valeurs possibles :
  c'est ce qui décide où va une chaîne. Apostrophes typographiques (`’`) en français.
- Styles en SCSS, **un fichier par composant** sous `src/scss/components/`, en BEM, importé dans
  `src/scss/style.scss`. Pas de style inline hors valeurs dynamiques.

## Architecture : ce qui ne se voit pas dans un seul fichier

**Un seul appel de profil sert tout l'écran.** `GetProfile` renvoie ~1,1 Mo de composants d'objets ;
`lib/bungie/item-components.ts` les élague en `ItemDetail` (~250 Ko) — instance, stats, sockets,
plugs équipables. Toute l'UI lit ce `ItemDetail`, jamais l'API par objet.

**Le manifeste est en IndexedDB** (Dexie), pas en mémoire serveur. Le serveur ne fait que relayer
les fichiers de tables, allégés des champs non lus et précompressés en Brotli dans le volume
`manifest_cache` (`lib/manifest/server-cache.ts`) ; `lib/manifest/` les télécharge depuis ce relais et les met en
cache ; `lib/destiny/item-defs.tsx` (`ItemDefsProvider`) exécute **une seule requête groupée** pour
tout l'arbre, et les composants lisent via `useSharedDefinition` /
`useSharedIconDefinition`. Ne pas ajouter de requête Dexie par vignette : c'est l'optimisation
majeure du projet (auparavant 2000+ souscriptions pour un coffre).

**Les préférences vivent dans un cookie, pas dans localStorage** (`lib/settings/`). Le serveur les
lit et rend directement le bon thème et la bonne taille d'icônes : ni flash, ni écart d'hydratation,
ni script inline. Le cookie est plafonné à 4 Ko et partagé — sérialiser de façon compacte
(cf. les jetons de tri dans `lib/destiny/sort.ts`).

**Le tri du coffre** est un tri multi-critères ordonné par l'utilisateur : `lib/destiny/sort.ts`
(moteur pur, sérialisation cookie), `lib/destiny/sort-traits.ts` (caractéristiques dont le nom vit
ailleurs que dans la définition de l'objet), `components/settings/SortRuleList.tsx` (glisser-déposer
via `@dnd-kit`).

**Le coffre est virtualisé** (`components/VirtualItemGrid.tsx`, `@tanstack/react-virtual`) : environ
un millier d'objets, virtualisés par lignes. Les infobulles passent par un portail Floating UI pour
ne pas être rognées par le conteneur de défilement.

## Pièges déjà payés

- **Une constante exportée depuis un module `"use client"` arrive `undefined` côté serveur.** Tout
  ce qui est partagé avec le serveur va dans un module sans directive — voir
  `lib/settings/constants.ts`, dont l'en-tête le rappelle.
- **Le serveur ne transmet que les champs du manifeste que l'app déclare lire.** Lire un champ
  d'une définition, c'est d'abord le déclarer dans le type de sa table dans `ManifestReads`
  (`lib/manifest/projection.ts`, en général via `lib/destiny/types.ts`) ; `tsc` réclame alors son
  ajout à `MANIFEST_PROJECTION`. Un cast vers une interface locale ou un type en ligne y
  échapperait : le champ arriverait `undefined`, sans erreur — `scripts/checks/projection.check.ts`
  le refuse. `MANIFEST_SCHEMA_VERSION` est calculée (empreinte des tables et de la projection) :
  plus de bump manuel.
- **Ne jamais deviner un hash ou une sémantique Destiny** : les vérifier contre le manifeste.
  Exemples relevés ainsi, contre-intuitifs : les artéfacts ont `itemType: 0` et ne sont
  identifiables que par leur emplacement ; l'élément d'une doctrine est dans
  `talentGrid.hudDamageType` (son `defaultDamageType` vaut toujours 0) ; les attributs intrinsèques
  d'armure exotique partagent la famille `intrinsics` des armatures d'armes ; un identifiant non
  renseigné vaut la sentinelle `2166136261` (base FNV-1a) et non zéro, si bien qu'un test de
  vérité le prend pour un vrai hash.
- **Les plug sets d'une doctrine sont faux, et aucune lecture ne les rattrape.** Bungie les
  déclare de portée compte à tort et les renvoie du point de vue d'un seul personnage —
  toujours le même, pas forcément celui qu'on regarde (Bungie-net/api#1572). `canInsert`
  comme `enabled` y décrivent alors quelqu'un d'autre, et des aspects pourtant débloqués
  disparaissent du sélecteur, avec un symptôme qui change d'un personnage à l'autre. Les
  doctrines prennent donc le pool du manifeste tel quel (`usesAccountPlugs`), comme DIM.
- **Après une migration Prisma, redémarrer le conteneur `app`.** Le client est un
  singleton posé sur `globalThis` (`lib/db/prisma.ts`) : le rechargement à chaud
  garde l'instance construite avec l'*ancien* modèle, et toute requête touchant
  un champ neuf lève une `PrismaClientValidationError`. Là où l'appel est
  enveloppé d'un `try`, le symptôme est muet — un réglage lu en base paraît
  simplement absent.
- **Un emplacement absent de `TRACKED` (`use-bucket-capacities.ts`) invente des refus.**
  Le planificateur retombe alors sur la capacité par défaut — dix, celle d'une arme — et
  refuse tout transfert vers un rangement qui en contient cinquante, avec « l'emplacement de
  destination est plein » alors qu'il ne l'est pas. Toute nouvelle famille d'emplacements
  affichée doit y entrer.
- **Next (≥ 16.4.6) retire `Content-Encoding` et `Content-Length` de toute réponse de route.**
  Un fichier précompressé servi par une route arrive donc illisible au navigateur (`JSON.parse`
  échoue au premier caractère), et aucun réglage de Next ne l'empêche. Les tables du manifeste
  sont pour cela servies par Caddy (`/manifest-files/…`, voir `TABLE_FILES_PREFIX` dans
  `lib/manifest/server-cache.ts`). Un Caddyfile modifié avec `sed -i` n'est pas vu par le
  conteneur (montage d'un fichier unique, attaché à l'ancien inode) : le recréer.
- **Une URL servie en `immutable` ne peut plus jamais changer de contenu ni de forme.** Les
  navigateurs la gardent un an sans redemander : changer ce qu'elle renvoie impose une URL
  neuve (c'est pourquoi la description d'une table est sous `…/<table>/info`).
- **`docker compose down -v` détruit le volume de la base.** En production il emporte aussi les
  certificats et le compte ACME de Caddy, soumis à des quotas Let's Encrypt. `make clean` fait
  exactement ça — ne pas le lancer sur un serveur.
- **Le mot de passe Postgres doit être hexadécimal** (`openssl rand -hex 32`), jamais base64 :
  `/`, `+` et `=` cassent l'analyse de `DATABASE_URL` (`P1013`).
- **Changer `SESSION_SECRET` déconnecte tous les utilisateurs.**
- **Le minificateur CSS réduit `blur(0)` et `blur(0px)` à `blur()`.** Se méfier plus largement des
  valeurs nulles dans les fonctions animées ; vérifier le CSS **compilé**, pas la source.
- **Le lint n'est pas propre**, et c'est l'état attendu : une erreur préexistante dans
  `src/app/[locale]/page.tsx` (apostrophe non échappée) et un avertissement connu de
  `@tanstack/react-virtual` dans `VirtualItemGrid.tsx`. Ne pas les confondre avec une régression.

## Vérifier son travail

Sans tests automatisés, la vérification est manuelle et attendue :

```bash
docker compose exec app npx tsc --noEmit                    # types
docker compose exec app npm run lint                        # au-delà des 2 problèmes connus
src/scripts/checks/run.sh                                   # moteurs purs
curl -skL -o /dev/null -w "%{http_code}\n" https://localhost/fr   # et /en
docker compose logs app --since 30s                         # erreurs runtime
```

Pour du CSS, récupérer la feuille compilée (`/_next/static/…/*.css`) et y contrôler les règles :
les greps de chaînes exactes sur la source donnent des faux négatifs, le compilateur normalisant les
valeurs (`125ms` → `.125s`, `top right` → `100% 0`).

`.env` est ignoré par git et contient des secrets en clair.