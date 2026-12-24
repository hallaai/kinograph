"""Build the Kinograph data files from Wikidata (CC0), so the result may be hosted publicly.

    python pipeline/wikidata.py              # query, then build
    python pipeline/wikidata.py --raw my/dir # reuse downloaded query results

Wikidata has no audience ratings. Fame is the number of Wikipedia language editions with an
article about the title, and quality is hinted at by awards and nominations.
"""
import argparse, datetime, gzip, os, re, time, urllib.parse, urllib.request
import numpy as np, pandas as pd
import schema
from build import build, log

ENDPOINT = "https://qlever.dev/api/wikidata"
AGENT = "Kinograph/1.0 (https://github.com/hallaai/kinograph)"
MIN_WIKIS, MAX_TITLES, BATCH = 7, 30000, 15000
PREFIX = """PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> PREFIX wikibase: <http://wikiba.se/ontology#>
"""
ROLES = {prop: role for role, r in schema.PEOPLE.items() for prop in r["wikidata"]}
LINKS = {prop: r for r in schema.THINGS.values() for prop in r["wikidata"]}
MAX_LINKS = 300  # a thing that links more titles than this says little about any of them
LANGS = 'FILTER(LANG(?l) = "en" || LANG(?l) = "mul" || LANG(?l) = "ru")'
EPISODE = "?e wdt:P31/wdt:P279* wd:Q21191270 . ?e wdt:P179 ?f ."


def of_class(q):
    return (f"SELECT DISTINCT ?f ?n WHERE {{ {{ SELECT DISTINCT ?c WHERE {{ ?c wdt:P279* wd:{q} }} }} "
            f"?f wdt:P31 ?c . ?f wikibase:sitelinks ?n . FILTER(?n >= {MIN_WIKIS}) }}")


# The server stops long queries, so only these run over the whole of Wikidata ...
WHOLE = {"films": of_class("Q11424"), "series": of_class("Q5398426"),
         "episodes": f"SELECT ?e ?f ?d WHERE {{ {EPISODE} OPTIONAL {{ ?e wdt:P577 ?d }} }}"}
for prop in ("P161", "P57", "P58"):
    WHOLE[f"episode_{prop}"] = f"SELECT ?e ?p WHERE {{ {EPISODE} ?e wdt:{prop} ?p }}"
# ... and the rest ask about many known titles or people at a time.
TITLES = {"titles": ("?f ?imdb ?n", "?f wdt:P345 ?imdb . ?f wikibase:sitelinks ?n"),
          "title_labels": ("?f ?l", f"?f rdfs:label ?l . {LANGS}"),
          "original": ("?f ?l", "?f wdt:P1476 ?l"),
          "dates": ("?f ?d", "?f wdt:P577|wdt:P580 ?d"),
          "ends": ("?f ?d", "?f wdt:P582 ?d"),
          "kinds": ("?f ?l", '?f wdt:P31|wdt:P136 ?g . ?g rdfs:label ?l . FILTER(LANG(?l) = "en")'),
          "awards": ("?f ?a", "?f wdt:P166 ?a"),
          "nominations": ("?f ?a", "?f wdt:P1411 ?a")}
for prop in ROLES:
    TITLES[f"credit_{prop}"] = ("?f ?p", f"?f wdt:{prop} ?p")
for prop in LINKS:
    if prop != "P166":  # awards are already there
        TITLES[f"link_{prop}"] = ("?f ?a", f"?f wdt:{prop} ?a")
THINGS = {"thing_labels": ("?a ?l", f"?a rdfs:label ?l . {LANGS}")}
PEOPLE = {"people": ("?p ?imdb", "?p wdt:P345 ?imdb"),
          "people_labels": ("?p ?l", f"?p rdfs:label ?l . {LANGS}"),
          "born": ("?p ?d", "?p wdt:P569 ?d"),
          "died": ("?p ?d", "?p wdt:P570 ?d")}

# Wikidata has thousands of genre labels; these words map them onto the genres the page offers.
GENRES = {"Action": "action|martial arts", "Adventure": "adventure", "Animation": "animat|anime", "Biography": "biograph",
          "Comedy": "comed|sitcom", "Crime": "crime|gangster|heist|police|mafia", "Drama": "drama", "Family": "family|children",
          "Fantasy": "fantas|fairy", "Film-Noir": "noir", "History": "histor", "Horror": "horror|slasher|zombie",
          "Music": r"\bmusic\b", "Musical": "musical", "Mystery": "mystery|detective|whodunit", "Romance": "roman",
          "Sci-Fi": "science fiction|cyberpunk|space opera", "Sport": "sport", "Thriller": "thriller", "War": r"\bwar\b",
          "Western": "western"}
SKIP = ("documentary|short film|talk show|reality|news program|game show|quiz|pornograph|music video|concert film|"
        "film series|trilogy|media franchise|television special|variety show|professional wrestling")


def ask(name, query, tries=6):
    """Run one query and return the header line and the rows as bytes.

    The server grants each client a budget of query time per hour. When it is used up, the answer says
    how long to wait, and this waits that long; such waits do not count as failures.
    """
    attempt, waited = 0, 0
    while attempt < tries:
        try:
            req = urllib.request.Request(ENDPOINT, (PREFIX + query).encode(),
                                         {"Content-Type": "application/sparql-query",
                                          "Accept": "text/tab-separated-values", "User-Agent": AGENT})
            body = urllib.request.urlopen(req, timeout=300).read()
            if body.startswith(b"?"):
                head, _, rows = body.partition(b"\n")
                return head, rows if rows.endswith(b"\n") or not rows else rows + b"\n"
            log(name, "unexpected answer:", body[:300])
        except Exception as e:
            answer = e.read().decode(errors="replace")[:500] if hasattr(e, "read") else ""
            retry = re.search(r"retry in (\d+)\s*s", answer)
            if retry and waited < 2 * 3600:
                pause = int(retry[1]) + 5
                log(f"{name}: hourly budget used up, waiting {pause} s as the server asks")
                time.sleep(pause)
                waited += pause
                continue
            log(name, "failed:", e, answer[:300])
        attempt += 1
        time.sleep(10 * attempt)
    raise SystemExit(f"query '{name}' failed {tries} times, see the messages above")


def ask_or_split(name, query):
    """Ask; if a query over many ids keeps failing, ask about each half of them instead."""
    ids = re.search(r"(?<=\{ )wd:Q\d+(?: wd:Q\d+)+(?= \})", query)
    ids = ids[0].split() if ids else []
    try:
        return ask(name, query, 2 if len(ids) > 1000 else 6)
    except SystemExit:
        if len(ids) <= 1000:
            raise
    log(name, "splitting a batch of", len(ids))
    half = len(ids) // 2
    (head, a), (_, b) = [ask_or_split(name, query.replace(" ".join(ids), " ".join(part))) for part in (ids[:half], ids[half:])]
    return head, a + b


def save(raw, name, queries):
    path = f"{raw}/{name}.tsv.gz"
    if os.path.exists(path):
        return
    head, rows = b"", []
    for q in queries:
        head, part = ask_or_split(name, q)
        rows.append(part)
        time.sleep(.5)
    rows = b"".join(rows)
    log(name, rows.count(b"\n"), "rows in", len(queries), "queries")
    if not rows:
        raise SystemExit(f"query '{name}' came back empty")
    with gzip.open(path + ".part", "wb") as f:
        f.write(head + b"\n" + rows)
    os.rename(path + ".part", path)


def batches(ids, var, group):
    for name, (columns, pattern) in group.items():
        yield name, [f"SELECT {columns} WHERE {{ VALUES {var} {{ {' '.join('wd:' + i for i in ids[k:k + BATCH])} }} {pattern} }}"
                     for k in range(0, len(ids), BATCH)]


def fetch(raw):
    os.makedirs(raw, exist_ok=True)
    for name, q in WHOLE.items():
        save(raw, name, [q])
    found = pd.concat([table(raw, "films"), table(raw, "series")]).drop_duplicates("f")
    found = found.assign(n=found.n.astype(int)).sort_values(["n", "f"], ascending=[False, True])
    titles = found.f.head(MAX_TITLES * 5 // 4).tolist()  # some of them are dropped later
    log(len(found), "titles found,", len(titles), "kept for the next queries")
    for name, queries in batches(titles, "?f", TITLES):
        save(raw, name, queries)
    series_of = table(raw, "episodes").drop_duplicates("e").set_index("e").f
    links = [table(raw, f"credit_{p}")[["f", "p"]] for p in ROLES]
    links += [table(raw, f"episode_{p}").assign(f=lambda d: d.e.map(series_of))[["f", "p"]] for p in ("P161", "P57", "P58")]
    links = pd.concat(links)
    seen = links[links.f.isin(set(titles))].drop_duplicates().p.value_counts()
    people = sorted(p for p in seen[seen >= 2].index if re.fullmatch(r"Q\d+", p))  # one title links nothing
    log(len(people), "people link at least two titles")
    for name, queries in batches(people, "?p", PEOPLE):
        save(raw, name, queries)
    things = sorted(thing_links(raw, set(titles)).a.unique())
    log(len(things), "things link at least two titles")
    for name, queries in batches(things, "?a", THINGS):
        save(raw, name, queries)


def thing_links(raw, titles):
    """Every (title, thing, relation letter), without things that link one title or far too many."""
    X = pd.concat([table(raw, "awards" if p == "P166" else f"link_{p}")[["f", "a"]].assign(c=r["letter"], w=r["weight"])
                   for p, r in LINKS.items()]).drop_duplicates(["f", "a", "c"])
    X = X[X.f.isin(titles) & X.a.str.fullmatch(r"Q\d+")]
    # a film that others are based on belongs to its own group of remakes
    b = schema.THINGS["BASED_ON"]["letter"]
    own = X[X.a.isin(titles) & (X.c == b)].drop_duplicates("a")
    X = pd.concat([own.assign(f=own.a, c=b + "z"), X])  # z marks the original itself.drop_duplicates(["f", "a", "c"])
    n = X.groupby("a").f.nunique()
    return X[X.a.map(n).between(2, MAX_LINKS)]


def things_table(raw, T):
    """One row per thing, with the positions of its titles."""
    X = thing_links(raw, set(T.f))
    en, ru = labels(raw, "thing_labels", "a")
    X = X[X.a.isin(en.index)].assign(i=lambda d: d.f.map({f: i for i, f in enumerate(T.f)}))
    main = X.assign(c=X.c.str[0]).groupby(["a", "c"]).agg(n=("f", "size"), w=("w", "first")).reset_index()
    main = main.sort_values(["n", "w"], ascending=False).drop_duplicates("a").set_index("a").c  # its most common relation
    edges = X.groupby(["a", "i"]).c.agg(lambda c: "".join(sorted(c))).reset_index()
    e = (edges.i.astype(str) + edges.c).groupby(edges.a).agg(" ".join)
    D = pd.DataFrame(dict(id=e.index.str[1:].astype(int), k=main.reindex(e.index).values, t=en.reindex(e.index).values,
                          r=ru.reindex(e.index).fillna("").values, e=e.values))
    D.loc[D.r == D.t, "r"] = ""
    log(len(D), "things:", ", ".join(f"{k} {n}" for k, n in D.k.value_counts().items()))
    return D


def table(raw, name):
    d = pd.read_csv(f"{raw}/{name}.tsv.gz", sep="\t", dtype=str, quoting=3, keep_default_na=False, lineterminator="\n")
    d.columns = [c.lstrip("?") for c in d.columns]
    for c in d.columns:
        if c == "l":
            d["lang"] = d.l.str.extract(r'"@([\w-]+)$')[0].fillna("")
            d["l"] = d.l.str.replace(r'^"|"(@[\w-]+|\^\^.*)?$', "", regex=True).str.replace('\\"', '"', regex=False)
        else:
            d[c] = d[c].str.replace(r"^<.*/entity/|>$", "", regex=True).str.replace(r'^"|"(\^\^.*)?$', "", regex=True)
    return d


def labels(raw, name, key):
    d = table(raw, name)
    pick = lambda lang: d[d.lang == lang].drop_duplicates(key).set_index(key).l
    return pick("en").combine_first(pick("mul")), pick("ru")


def with_year(d):
    return d.assign(y=pd.to_numeric(d.d.str.extract(r"^(\d{4})-")[0]))


def years(raw, name, key, how="min"):
    return with_year(table(raw, name)).dropna(subset="y").groupby(key).y.agg(how)


def load(raw):
    T = table(raw, "titles")
    T = T[T.imdb.str.fullmatch(r"tt\d+")].assign(v=lambda d: d.n.astype(int)).drop_duplicates("f").drop_duplicates("imdb")
    kinds = table(raw, "kinds").groupby("f").l.agg(lambda s: "|".join(sorted(set(s))).lower())
    T["kind"] = T.f.map(kinds).fillna("")
    T = T[~T.kind.str.contains(SKIP, regex=True)].copy()
    en, ru = labels(raw, "title_labels", "f")
    T["pt"], T["y"], T["ye"] = T.f.map(en), T.f.map(years(raw, "dates", "f")), T.f.map(years(raw, "ends", "f", "max"))
    T = T.dropna(subset=["pt", "y"])
    T["ot"] = T.f.map(table(raw, "original").drop_duplicates("f").set_index("f").l).fillna(T.pt)
    series = set(table(raw, "series").f)
    T["tt"] = [("tvMiniSeries" if "miniseries" in k else "tvSeries") if f in series else
               "tvMovie" if "television film" in k else "movie" for f, k in zip(T.f, T.kind)]
    T.loc[~T.f.isin(series), "ye"] = np.nan
    T["g"] = [",".join(g for g, r in GENRES.items() if re.search(r, k)) for k in T.kind]
    count = lambda name: T.f.map(table(raw, name).groupby("f").size()).fillna(0)
    T["honours"] = count("awards") + .5 * count("nominations")

    person = table(raw, "people")
    person = person[person.imdb.str.fullmatch(r"nm\d+")].drop_duplicates("p").drop_duplicates("imdb").set_index("p").imdb
    direct = pd.concat([table(raw, f"credit_{p}").assign(cat=c) for p, c in ROLES.items()])
    direct = direct[direct.f.isin(set(T.f)) & direct.p.isin(person.index)][["f", "p", "cat"]].drop_duplicates()
    ep = with_year(table(raw, "episodes"))
    ep = ep[ep.f.isin(set(T.f))].sort_values(["e", "f", "y"]).drop_duplicates("e").set_index("e")
    guest = pd.concat([table(raw, f"episode_{p}").assign(cat=ROLES[p]) for p in ("P161", "P57", "P58")])
    guest = guest[guest.e.isin(ep.index) & guest.p.isin(person.index)]
    guest = guest.assign(f=guest.e.map(ep.f), y=guest.e.map(ep.y))
    guest = guest.groupby(["f", "p", "cat"]).agg(nep=("e", "nunique"), y=("y", "min")).reset_index()

    credited = pd.concat([direct, guest]).groupby("f").p.nunique()  # a series may credit people only in its episodes
    T = T[T.f.map(credited).fillna(0) >= 4]
    T = T.sort_values(["v", "f"], ascending=[False, True]).head(MAX_TITLES).reset_index(drop=True)
    tt, start = T.set_index("f").imdb, T.set_index("f").y
    ep, guest = ep[ep.f.isin(tt.index)], guest[guest.f.isin(tt.index)]
    direct = direct[direct.f.isin(tt.index)].assign(o=4)  # billing order is unknown: everyone counts alike
    E = direct.merge(guest, on=["f", "p", "cat"], how="outer")
    E["y"] = np.where(E.o.notna(), E.f.map(start), E.y.fillna(E.f.map(start)))
    E = pd.DataFrame(dict(t=E.f.map(tt), n=E.p.map(person), cat=E.cat, nep=E.nep.fillna(0).astype(int), o=E.o, y=E.y))
    en_p, ru_p = labels(raw, "people_labels", "p")
    names = pd.DataFrame(dict(n=person, nm=en_p, ru=ru_p, b=years(raw, "born", "p"), d=years(raw, "died", "p")))
    names = names.dropna(subset=["n", "nm"])
    E = E[E.n.isin(set(names.n))].sort_values(["t", "n", "cat"]).reset_index(drop=True)
    russian = pd.Series(T.f.map(ru).values, index=T.imdb).dropna()
    T = T.assign(tconst=T.imdb, r=0., y=T.y.astype(int), quality=.55 + .45 * np.clip(np.log1p(T.honours) / np.log(16), 0, 1))
    return T[["f", "tconst", "tt", "pt", "ot", "y", "ye", "g", "r", "v", "quality"]], E, names, ep.f.map(tt).value_counts(), russian


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--raw", default="data/wikidata")
    a.add_argument("--out", default="site")
    a = a.parse_args()
    fetch(a.raw)
    T, *rest = load(a.raw)
    things = things_table(a.raw, T)
    build(T, *rest, a.out, dict(source="wikidata", built=datetime.date.today().isoformat()), things)
