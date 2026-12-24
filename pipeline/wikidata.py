"""Build the Kinograph data files from Wikidata (CC0), so the result may be hosted publicly.

    python pipeline/wikidata.py              # query, then build
    python pipeline/wikidata.py --raw my/dir # reuse downloaded query results

Wikidata has no audience ratings. Fame is the number of Wikipedia language editions with an
article about the title, and quality is hinted at by awards and nominations.
"""
import argparse, datetime, gzip, os, re, time, urllib.parse, urllib.request
import numpy as np, pandas as pd
from build import build, log

ENDPOINTS = ["https://qlever.dev/api/wikidata", "https://qlever.cs.uni-freiburg.de/api/wikidata"]
AGENT = "Kinograph/1.0 (https://github.com/hallaai/kinograph)"
MIN_WIKIS, MAX_TITLES = 7, 30000
PREFIX = """PREFIX wd: <http://www.wikidata.org/entity/> PREFIX wdt: <http://www.wikidata.org/prop/direct/>
PREFIX rdfs: <http://www.w3.org/2000/01/rdf-schema#> PREFIX schema: <http://schema.org/>
PREFIX wikibase: <http://wikiba.se/ontology#>
"""
ROLES = dict(P161="actor", P725="actor", P57="director", P58="writer", P170="writer", P86="composer",
             P344="cinematographer", P1040="editor", P162="producer")
FILM = f"""{{ SELECT DISTINCT ?f WHERE {{ VALUES ?class {{ wd:Q11424 wd:Q5398426 }}
  ?f wdt:P31/wdt:P279* ?class . @WIKIS@ FILTER(?n >= {MIN_WIKIS}) }} }}"""
# Endpoints store the number of Wikipedia articles in different places, so fetch() tries these in turn.
WIKIS = ["?f wikibase:sitelinks ?n .", "?f ^schema:about/wikibase:sitelinks ?n .",
         "{ SELECT ?f (COUNT(DISTINCT ?a) AS ?n) WHERE { ?a schema:about ?f . ?a schema:isPartOf ?w } GROUP BY ?f }"]
PEOPLE = f"{{ SELECT DISTINCT ?p WHERE {{ {FILM} ?f {'|'.join('wdt:' + p for p in ROLES)} ?p }} }}"
LANGS = 'FILTER(LANG(?l) = "en" || LANG(?l) = "mul" || LANG(?l) = "ru")'
EPISODE = "?e wdt:P31/wdt:P279* wd:Q21191270 . ?e wdt:P179 ?f ."

QUERIES = {
    "titles": f"SELECT ?f ?imdb ?n WHERE {{ {FILM} ?f wdt:P345 ?imdb . @WIKIS@ }}",
    "series": f"SELECT DISTINCT ?f WHERE {{ {FILM} ?f wdt:P31/wdt:P279* wd:Q5398426 }}",
    "title_labels": f"SELECT ?f ?l WHERE {{ {FILM} ?f rdfs:label ?l . {LANGS} }}",
    "original": f"SELECT ?f ?l WHERE {{ {FILM} ?f wdt:P1476 ?l }}",
    "dates": f"SELECT ?f ?d WHERE {{ {FILM} ?f wdt:P577|wdt:P580 ?d }}",
    "ends": f"SELECT ?f ?d WHERE {{ {FILM} ?f wdt:P582 ?d }}",
    "kinds": f'SELECT ?f ?l WHERE {{ {FILM} ?f wdt:P31|wdt:P136 ?g . ?g rdfs:label ?l . FILTER(LANG(?l) = "en") }}',
    "awards": f"SELECT ?f ?a WHERE {{ {FILM} ?f wdt:P166 ?a }}",
    "nominations": f"SELECT ?f ?a WHERE {{ {FILM} ?f wdt:P1411 ?a }}",
    "episodes": f"SELECT ?e ?f ?d WHERE {{ {EPISODE} OPTIONAL {{ ?e wdt:P577 ?d }} }}",
    "people": f"SELECT ?p ?imdb WHERE {{ {PEOPLE} ?p wdt:P345 ?imdb }}",
    "people_labels": f"SELECT ?p ?l WHERE {{ {PEOPLE} ?p rdfs:label ?l . {LANGS} }}",
    "born": f"SELECT ?p ?d WHERE {{ {PEOPLE} ?p wdt:P569 ?d }}",
    "died": f"SELECT ?p ?d WHERE {{ {PEOPLE} ?p wdt:P570 ?d }}",
}
for prop in ROLES:
    QUERIES[f"credit_{prop}"] = f"SELECT ?f ?p WHERE {{ {FILM} ?f wdt:{prop} ?p }}"
for prop in ("P161", "P57", "P58"):
    QUERIES[f"episode_{prop}"] = f"SELECT ?e ?p WHERE {{ {EPISODE} ?e wdt:{prop} ?p }}"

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
    """Run one query, trying the endpoints in turn. Returns the TSV body, or None."""
    for attempt in range(tries):
        url = ENDPOINTS[attempt % len(ENDPOINTS)]
        try:
            req = urllib.request.Request(url, urllib.parse.urlencode({"query": PREFIX + query}).encode(),
                                         {"Accept": "text/tab-separated-values", "User-Agent": AGENT})
            body = urllib.request.urlopen(req, timeout=600).read()
            if body.startswith(b"?"):
                return body
            log(name, url, "unexpected answer:", body[:300])
        except Exception as e:
            log(name, url, "failed:", e, e.read()[:500] if hasattr(e, "read") else "")
        time.sleep(10 * (attempt + 1))


def fetch(raw):
    os.makedirs(raw, exist_ok=True)
    todo = [n for n in QUERIES if not os.path.exists(f"{raw}/{n}.tsv.gz")]
    if not todo:
        return
    for wikis in WIKIS:
        body = ask("probe", f"SELECT (COUNT(?f) AS ?c) WHERE {{ {FILM} }}".replace("@WIKIS@", wikis), 2) or b"?c\n0"
        found = int(re.search(r"\d+", body.decode().split("\n", 1)[1])[0])
        log("probe:", found, "titles with", wikis)
        if found > 5000:
            break
    else:
        raise SystemExit("no way of counting Wikipedia articles found enough titles")
    for name in todo:
        body = ask(name, QUERIES[name].replace("@WIKIS@", wikis))
        if body is None:
            raise SystemExit(f"query '{name}' failed on every endpoint, see the messages above")
        rows = body.count(b"\n") - 1
        log(name, rows, "rows")
        if not rows:
            raise SystemExit(f"query '{name}' came back empty")
        with gzip.open(f"{raw}/{name}.tsv.gz", "wb") as f:
            f.write(body)
        time.sleep(2)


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
    return T[["tconst", "tt", "pt", "ot", "y", "ye", "g", "r", "v", "quality"]], E, names, ep.f.map(tt).value_counts(), russian


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--raw", default="data/wikidata")
    a.add_argument("--out", default="site")
    a = a.parse_args()
    fetch(a.raw)
    build(*load(a.raw), a.out, dict(source="wikidata", built=datetime.date.today().isoformat()))
