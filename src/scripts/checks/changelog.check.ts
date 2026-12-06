// Vérification de `lib/changelog/parse.ts` — les notes de changements.
//
// Ce que ces cas protègent :
//  - le préfixe conventionnel quitte le titre pour devenir un badge, et une
//    famille inconnue (ou mal tapée : `reafactor` est dans l'historique) tombe
//    dans `other` sans rester collée au titre ;
//  - les puces imbriquées suivent l'indentation relative, que le pas soit de
//    deux ou de quatre espaces ;
//  - une ligne sans puce prolonge la puce qui la précède ;
//  - un accent grave orphelin reste du texte.

import {parseBody, parseChangelog, parseInline, parseTitle} from "../../src/lib/changelog/parse";

import {check, report, section} from "./assert";

const plain = (text: string) => [{text, code: false}];

section("Titre");
check("feat", parseTitle("feat: community insights"), {kind: "feat", title: "community insights"});
check("portée et !", parseTitle("fix(api)!: plug tooltip"), {kind: "fix", title: "plug tooltip"});
check("perf → refactor", parseTitle("perf: faster"), {kind: "refactor", title: "faster"});
check("faute de frappe → other", parseTitle("reafactor: stuff"), {kind: "other", title: "stuff"});
check("préfixe seul", parseTitle("feat:"), {kind: "feat", title: ""});
check("sans préfixe", parseTitle("Initial commit"), {kind: null, title: "Initial commit"});
check("majuscule : de la prose", parseTitle("Note: a b"), {kind: null, title: "Note: a b"});

section("En ligne");
check("code", parseInline("the `source:x` filter"), [
    {text: "the ", code: false},
    {text: "source:x", code: true},
    {text: " filter", code: false},
]);
check("accent orphelin", parseInline("a ` b"), plain("a ` b"));

section("Corps");
check(
    "listes imbriquées, pas de 2 puis de 4",
    parseBody("- a\n  - b\n    - c\n- d\n    - e"),
    [{
        type: "list",
        items: [
            {
                text: plain("a"),
                children: [{text: plain("b"), children: [{text: plain("c"), children: []}]}],
            },
            {text: plain("d"), children: [{text: plain("e"), children: []}]},
        ],
    }],
);
check(
    "remontée de deux niveaux",
    parseBody("- a\n  - b\n    - c\n  - d"),
    [{
        type: "list",
        items: [{
            text: plain("a"),
            children: [
                {text: plain("b"), children: [{text: plain("c"), children: []}]},
                {text: plain("d"), children: []},
            ],
        }],
    }],
);
check(
    "continuation de puce",
    parseBody("- a long\n  line"),
    [{type: "list", items: [{text: plain("a long line"), children: []}]}],
);
check(
    "paragraphe puis liste",
    parseBody("Intro\ntext\n\n- a"),
    [
        {type: "paragraph", text: plain("Intro text")},
        {type: "list", items: [{text: plain("a"), children: []}]},
    ],
);
check("corps vide", parseBody(""), []);

section("Export complet");
const raw =
    "aaa\x1f2026-12-07T10:24:56+11:00\x1ffeat: source filter\n\n- one\n\x1e\n" +
    "bbb\x1f2026-11-29T18:24:51+11:00\x1ffix: tooltip\n\x1e\n";
check("deux entrées, ordre conservé", parseChangelog(raw), [
    {
        hash: "aaa",
        date: "2026-12-07T10:24:56+11:00",
        kind: "feat",
        title: "source filter",
        body: [{type: "list", items: [{text: plain("one"), children: []}]}],
    },
    {hash: "bbb", date: "2026-11-29T18:24:51+11:00", kind: "fix", title: "tooltip", body: []},
]);
check("fichier vide", parseChangelog(""), []);

process.exit(report());
