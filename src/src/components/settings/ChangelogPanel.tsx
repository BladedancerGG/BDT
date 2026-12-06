"use client";

import {useFormatter, useTranslations} from "next-intl";
import {useQuery} from "@tanstack/react-query";
import {
    CHANGELOG_URL,
    parseChangelog,
    type BodyBlock,
    type ChangelogEntry,
    type InlineSegment,
    type ListItem,
} from "@/lib/changelog/parse";

/**
 * Onglet « Notes de changements » : l'historique git, du plus récent au plus
 * ancien.
 *
 * Chargé à l'ouverture de l'onglet seulement, et jamais embarqué dans le bundle :
 * le fichier est exporté par `make changelog` à chaque build, il change donc
 * sans que le code change. Une fois lu, il n'est plus redemandé de la session :
 * une page ouverte avant un déploiement garde l'ancienne liste jusqu'au
 * rechargement, et c'est sans conséquence.
 */
export function ChangelogPanel() {
    const t = useTranslations("settings.changelog");
    const tCommon = useTranslations("common");
    const {data, isPending, isError} = useQuery({
        queryKey: ["changelog"],
        queryFn: async () => {
            const response = await fetch(CHANGELOG_URL);
            if (!response.ok) throw new Error(`changelog: ${response.status}`);
            return parseChangelog(await response.text());
        },
        staleTime: Infinity,
        // Un 404 veut dire que l'export n'a pas été fait : réessayer n'y
        // changera rien.
        retry: false,
    });

    if (isPending) return <p className="changelog__status">{tCommon("loading")}</p>;
    if (isError || data.length === 0) {
        return <p className="changelog__status">{t("unavailable")}</p>;
    }

    return (
        <ol className="changelog">
            {data.map((entry) => (
                <ChangelogCard key={entry.hash} entry={entry}/>
            ))}
        </ol>
    );
}

function ChangelogCard({entry}: { entry: ChangelogEntry }) {
    const t = useTranslations("settings.changelog");
    const format = useFormatter();
    const date = new Date(entry.date);

    return (
        <li className="changelog__entry">
            <header className="changelog__header">
                <h3 className="changelog__title">
                    {entry.kind && (
                        <span className={`changelog__badge changelog__badge--${entry.kind}`}>
                            {t(`kinds.${entry.kind}`)}
                        </span>
                    )}
                    {/* Titre vide : le commit ne portait que son préfixe */}
                    {entry.title && <span className="changelog__text">{entry.title}</span>}
                </h3>
                <time className="changelog__date" dateTime={entry.date}>
                    {format.dateTime(date, {dateStyle: "long"})}
                </time>
            </header>
            {entry.body.length > 0 && (
                <div className="changelog__body">
                    {entry.body.map((block, index) => (
                        <Block key={index} block={block}/>
                    ))}
                </div>
            )}
        </li>
    );
}

function Block({block}: { block: BodyBlock }) {
    if (block.type === "paragraph") {
        return <p className="changelog__paragraph"><Inline segments={block.text}/></p>;
    }
    return <Items items={block.items}/>;
}

function Items({items}: { items: ListItem[] }) {
    return (
        <ul className="changelog__list">
            {items.map((item, index) => (
                <li key={index}>
                    <Inline segments={item.text}/>
                    {item.children.length > 0 && <Items items={item.children}/>}
                </li>
            ))}
        </ul>
    );
}

function Inline({segments}: { segments: InlineSegment[] }) {
    return segments.map((segment, index) =>
        segment.code
            ? <code key={index} className="changelog__code">{segment.text}</code>
            : segment.text,
    );
}
