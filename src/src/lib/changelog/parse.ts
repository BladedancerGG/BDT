// Notes de changements : lecture de l'export de `git log` produit par
// `make changelog` (voir le Makefile).
//
// Module pur — ni React, ni réseau — vérifié par
// `scripts/checks/changelog.check.ts`.
//
// Le format est fait de séparateurs ASCII et non de JSON : la cible make tourne
// sur l'hôte, où l'on ne peut compter que sur git et le shell, et aucun des deux
// ne sait échapper une chaîne JSON. Les séparateurs d'enregistrement (0x1E) et de
// champ (0x1F) n'apparaissent jamais dans un message de commit tapé au clavier.

export const CHANGELOG_URL = "/changelog.txt";

const RECORD = "\x1e";
const FIELD = "\x1f";

/**
 * Familles affichées en badge. Le groupe de messages
 * `settings.changelog.kinds.<kind>` les couvre toutes : c'est un ensemble fermé.
 * `perf` et `style` se lisent comme un `refactor` pour qui utilise le site ;
 * tout le reste — y compris les fautes de frappe de l'historique (`reafactor`) —
 * tombe dans `other`.
 */
export const CHANGE_KINDS = ["feat", "fix", "refactor", "other"] as const;
export type ChangeKind = (typeof CHANGE_KINDS)[number];

const KIND_ALIASES: Record<string, ChangeKind> = {
    feat: "feat",
    fix: "fix",
    refactor: "refactor",
    perf: "refactor",
    style: "refactor",
};

/** Morceau de texte en ligne : seul le `code` est interprété. */
export interface InlineSegment {
    text: string;
    code: boolean;
}

export interface ListItem {
    text: InlineSegment[];
    children: ListItem[];
}

export type BodyBlock =
    | {type: "paragraph"; text: InlineSegment[]}
    | {type: "list"; items: ListItem[]};

export interface ChangelogEntry {
    hash: string;
    /** ISO 8601, telle que git la donne */
    date: string;
    /** `null` quand le titre n'a pas de préfixe conventionnel */
    kind: ChangeKind | null;
    title: string;
    body: BodyBlock[];
}

/**
 * `feat:`, `fix(scope):`, `feat!:` — le préfixe des Conventional Commits.
 * En minuscules seulement : un titre de prose (« Note: … ») garde son premier mot.
 * Le reste peut être vide : l'historique compte des commits titrés `feat:` seul,
 * dont tout le contenu est dans le corps — le titre est alors vide, pas `feat:`.
 */
const PREFIX = /^([a-z]+)(?:\([^)]*\))?!?:\s*(.*)$/;

export function parseTitle(line: string): {kind: ChangeKind | null; title: string} {
    const match = PREFIX.exec(line.trim());
    if (!match) return {kind: null, title: line.trim()};
    const kind = KIND_ALIASES[match[1]] ?? "other";
    return {kind, title: match[2].trim()};
}

/**
 * Découpe les `code` en ligne. Un accent grave sans partenaire reste du texte :
 * l'avaler ferait disparaître un caractère que l'auteur a bel et bien tapé.
 */
export function parseInline(text: string): InlineSegment[] {
    const segments: InlineSegment[] = [];
    const pattern = /`([^`]+)`/g;
    let last = 0;
    for (const match of text.matchAll(pattern)) {
        const index = match.index ?? 0;
        if (index > last) segments.push({text: text.slice(last, index), code: false});
        segments.push({text: match[1], code: true});
        last = index + match[0].length;
    }
    if (last < text.length) segments.push({text: text.slice(last), code: false});
    return segments;
}

const BULLET = /^(\s*)[-*+]\s+(.*)$/;

/** Largeur d'indentation, une tabulation comptant pour deux espaces. */
const indentOf = (raw: string) => raw.replace(/\t/g, "  ").length;

/**
 * Corps d'un commit : paragraphes et listes à puces imbriquées.
 *
 * La profondeur d'une puce se décide par comparaison avec les puces ouvertes et
 * non par un pas fixe : l'historique mélange deux et quatre espaces, et une
 * puce plus indentée que sa voisine en est l'enfant quel que soit l'écart.
 * Une ligne sans puce qui suit une puce la prolonge (retour à la ligne manuel).
 */
export function parseBody(body: string): BodyBlock[] {
    const blocks: BodyBlock[] = [];
    let paragraph: string[] | null = null;
    let list: ListItem[] | null = null;
    // Puces ouvertes, de la racine vers la plus profonde
    let stack: {indent: number; item: ListItem; raw: string[]}[] = [];

    const flushItems = () => {
        for (const open of stack) open.item.text = parseInline(open.raw.join(" "));
    };
    const closeList = () => {
        if (!list) return;
        flushItems();
        blocks.push({type: "list", items: list});
        list = null;
        stack = [];
    };
    const closeParagraph = () => {
        if (!paragraph) return;
        blocks.push({type: "paragraph", text: parseInline(paragraph.join(" "))});
        paragraph = null;
    };

    for (const line of body.split(/\r?\n/)) {
        if (line.trim() === "") {
            closeParagraph();
            closeList();
            continue;
        }

        const bullet = BULLET.exec(line);
        if (bullet) {
            closeParagraph();
            const indent = indentOf(bullet[1]);
            const item: ListItem = {text: [], children: []};
            const entry = {indent, item, raw: [bullet[2].trim()]};

            // Referme les puces qui ne sont pas plus à gauche que celle-ci
            while (stack.length > 0 && stack[stack.length - 1].indent >= indent) {
                const closed = stack.pop()!;
                closed.item.text = parseInline(closed.raw.join(" "));
            }
            const parent = stack[stack.length - 1];
            if (parent) parent.item.children.push(item);
            else (list ??= []).push(item);
            stack.push(entry);
            continue;
        }

        if (list && stack.length > 0) {
            stack[stack.length - 1].raw.push(line.trim());
            continue;
        }

        (paragraph ??= []).push(line.trim());
    }

    closeParagraph();
    closeList();
    return blocks;
}

/** Un enregistrement : `hash ␟ date ␟ message complet`. */
export function parseChangelog(raw: string): ChangelogEntry[] {
    const entries: ChangelogEntry[] = [];
    for (const record of raw.split(RECORD)) {
        const fields = record.split(FIELD);
        if (fields.length < 3) continue;
        const [hash, date, ...rest] = fields;
        const message = rest.join(FIELD).trim();
        if (!message) continue;

        const newline = message.indexOf("\n");
        const head = newline === -1 ? message : message.slice(0, newline);
        const body = newline === -1 ? "" : message.slice(newline + 1);
        entries.push({
            hash: hash.trim(),
            date: date.trim(),
            ...parseTitle(head),
            body: parseBody(body),
        });
    }
    return entries;
}
