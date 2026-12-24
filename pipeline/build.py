"""Build the Kinograph data files from the official IMDb non-commercial datasets.

    python pipeline/build.py                 # download, then build
    python pipeline/build.py --raw my/dir    # reuse files you already have

Writes site/titles.csv, site/people.csv and site/worlds.json. These files are derived
from IMDb data and must not be committed or redistributed (see README).
"""
import argparse, datetime, json, os, urllib.request
import duckdb, igraph as ig, leidenalg as la, numpy as np, pandas as pd, scipy.sparse as sp, umap
from sklearn.decomposition import TruncatedSVD
from sklearn.preprocessing import normalize
import schema

SOURCE = "https://datasets.imdbws.com/"
FILES = ["name.basics", "title.akas", "title.basics", "title.episode", "title.principals", "title.ratings"]
ROLE_WEIGHT = {n: r["weight"] for n, r in schema.PEOPLE.items()}
ROLE_LETTER = {n: r["letter"] for n, r in schema.PEOPLE.items()}
KIND = dict(movie="m", tvMovie="t", tvSeries="s", tvMiniSeries="i")
SKIP_GENRES = "Talk-Show|News|Reality-TV|Game-Show|Documentary"

# Communities are found by the graph itself. A community takes the name of the world whose
# anchor titles it holds most of; unnamed ones are called after their strongest person.
# (name, colour group, anchor title ids)
WORLDS = [
    ("Classic Hollywood", 1, ["tt0068646", "tt0076759", "tt0034583", "tt0053125", "tt0050083"]),
    ("American TV series", 0, ["tt0903747", "tt1520211", "tt1190634", "tt0773262"]),
    ("US comedy and animation", 0, ["tt0910970", "tt0110357", "tt1049413", "tt0266543"]),
    ("Modern Hollywood", 0, ["tt0111161", "tt0468569", "tt1375666", "tt0137523"]),
    ("Britain", 2, ["tt0944947", "tt1475582", "tt1201607"]),
    ("British classics", 2, ["tt0066921", "tt0071853", "tt0079470"]),
    ("Australia and New Zealand", 2, ["tt0120737", "tt0167260", "tt0167261"]),
    ("Japan and anime", 3, ["tt0245429", "tt2560140", "tt0347149", "tt0877057"]),
    ("Japanese classics", 3, ["tt0047478", "tt0042876", "tt0089881"]),
    ("Korea", 3, ["tt6751668", "tt10919420", "tt0364569"]),
    ("China and Hong Kong", 3, ["tt0190332", "tt1220719", "tt0299977"]),
    ("India", 4, ["tt1187043", "tt5074352", "tt0986264"]),
    ("Turkey", 4, ["tt5813916", "tt1831164", "tt0476735", "tt0116231"]),
    ("Iran", 4, ["tt1832382", "tt0118849", "tt5186714"]),
    ("France and Italy", 5, ["tt0110413", "tt1675434", "tt0211915", "tt0060196", "tt0118799", "tt0053779", "tt0040522"]),
    ("Modern Italy", 5, ["tt5726616", "tt1924396", "tt0213847", "tt2358891"]),
    ("Made in Canada", 0, ["tt3581920", "tt0460681", "tt0289879", "tt1136608"]),
    ("Germany", 5, ["tt5753856", "tt0405094", "tt0301357"]),
    ("Scandinavia", 5, ["tt2106476", "tt1139797", "tt10288566"]),
    ("Poland", 5, ["tt0253474", "tt0108394", "tt0111495"]),
    ("Netherlands", 5, ["tt0389557"]),
    ("Balkans", 5, ["tt1273235", "tt10554232"]),
    ("Spain and Latin America", 6, ["tt0457430", "tt6468322", "tt2707408"]),
    ("Brazil", 6, ["tt0317248", "tt0861739"]),
    ("USSR and Russia", 7, ["tt0079944", "tt0091251", "tt0069293"]),
]
ENGLISH = {0, 1, 2}  # colour groups that share one yardstick for a person's strength


def log(*a):
    print(*a, flush=True)


def download(raw):
    os.makedirs(raw, exist_ok=True)
    for f in FILES:
        path = f"{raw}/{f}.tsv.gz"
        if not os.path.exists(path):
            log("downloading", f)
            urllib.request.urlretrieve(f"{SOURCE}{f}.tsv.gz", path + ".part")
            os.rename(path + ".part", path)


def load(raw, tmp):
    """Filter the raw tables down to the titles and credits the graph needs."""
    c = duckdb.connect()
    c.execute(f"set memory_limit='5GB'; set preserve_insertion_order=false; set temp_directory='{tmp}'")
    src = lambda f: (f"read_csv('{raw}/{f}.tsv.gz', delim='\t', header=true, all_varchar=true, quote='', escape='', "
                     f"nullstr='\\N', max_line_size=10000000)")
    c.execute(f"""create table bas as select tconst, titleType tt, primaryTitle pt, originalTitle ot,
        try_cast(startYear as int) y, try_cast(endYear as int) ye, genres g
        from {src('title.basics')} where isAdult = '0' and titleType <> 'videoGame'""")
    c.execute(f"""create table ti as select b.*, r.averageRating::float r, r.numVotes::int v
        from bas b join {src('title.ratings')} r using (tconst)
        where tt in ('movie','tvSeries','tvMiniSeries','tvMovie') and y is not null
          and (r.numVotes::int >= 5000 or (r.numVotes::int >= 2500 and pt <> ot))
          and not regexp_matches(coalesce(g,''), '{SKIP_GENRES}')""")
    c.execute(f"""create table ep as select e.tconst, e.parentTconst par, b.y
        from {src('title.episode')} e join ti on ti.tconst = e.parentTconst join bas b on b.tconst = e.tconst""")
    c.execute("create table mp as select tconst, tconst t, y from ti union all select tconst, par, y from ep")
    c.execute(f"""create table pr as select m.t, m.tconst <> m.t isep, m.y, p.nconst n, p.ordering::int o,
        case p.category when 'actress' then 'actor' else p.category end cat
        from {src('title.principals')} p join mp m using (tconst)
        where p.category in ('actor','actress','director','writer','composer','cinematographer','editor','producer')""")
    titles = c.execute("select * from ti order by v desc, tconst").df()
    credits = c.execute("""select t, n, cat, count(*) filter (isep) nep, min(o) filter (not isep) o, min(y) y
        from pr group by 1,2,3 order by 1,2,3""").df()
    names = c.execute(f"""select nconst n, primaryName nm, try_cast(birthYear as int) b, try_cast(deathYear as int) d
        from {src('name.basics')} where nconst in (select n from pr)""").df()
    episodes = c.execute("select par, count(*) k from ep group by 1").df().set_index("par").k
    ru = c.execute(f"""select titleId t, min_by(title, ordering::int) ru from {src('title.akas')}
        where region in ('RU','SUHH') and titleId in (select tconst from ti) and regexp_matches(title, '[а-яА-Я]')
        group by 1""").df().set_index("t").ru
    return titles, credits, names, episodes, ru


def edges(T, E, episodes):
    """One weighted edge per (title, person): lead role 1, one-episode guest much less."""
    total = E.t.map(episodes).fillna(1).clip(lower=1)
    o = E.o.astype("float64").fillna(99)
    direct = np.where(E.cat == "actor", np.where(o < 99, np.clip(1.08 - .08 * o.clip(upper=9), .4, 1), 0), np.where(o < 99, 1, 0))
    guest = np.sqrt(np.clip(E.nep.astype(float) / np.maximum(1, .35 * total), 0, 1))
    E["w"] = E.cat.map(ROLE_WEIGHT) * np.maximum(direct, guest)
    E["y"] = pd.to_numeric(E.y).astype("float64").fillna(9999.)
    E = E.sort_values(["w", "t", "n", "cat"], ascending=[False, True, True, True])
    G = E.groupby(["t", "n"], sort=False).agg(w=("w", "max"), cat=("cat", "first"), cats=("cat", ",".join),
                                              nep=("nep", "max"), y=("y", "min")).reset_index()
    G["ti"] = G.t.map({t: i for i, t in enumerate(T.tconst)})
    G["pi"], people = pd.factorize(G.n)
    return G, people


def communities(T, G, P):
    """Leiden on the bipartite graph. Returns a community per title and per person, -1 for tiny ones."""
    N, deg = len(T), np.bincount(G.pi, minlength=P)
    k = (deg[G.pi] >= 2)
    used = np.unique(G.pi[k])
    at = np.full(P, -1)
    at[used] = np.arange(len(used)) + N
    g = ig.Graph(n=N + len(used), edges=np.c_[G.ti[k], at[G.pi[k]]])
    w = (G.w[k] / np.sqrt(np.bincount(G.pi, G.w, P)[G.pi[k]])).tolist()
    mem = np.array(la.find_partition(g, la.RBConfigurationVertexPartition, weights=w, resolution_parameter=1.3,
                                     n_iterations=4, seed=1).membership)
    size = np.bincount(mem[:N], minlength=mem.max() + 1)
    pc = np.full(P, -1)
    pc[used] = mem[N:]
    small = np.flatnonzero(size < 120)
    title = np.where(np.isin(mem[:N], small), -1, mem[:N])
    pc[np.isin(pc, small)] = -1
    return title, pc


def strength(T, G, P):
    """PageRank-style loop: titles score by their people, people by their ten best OTHER titles."""
    n = np.bincount(G.ti, minlength=len(T))
    voice = T.g.fillna("").str.contains("Animation").values[G.ti] & (G.cat == "actor").values
    w = G.w.values * np.where(voice, .3, 1)
    t, p = G.ti.values, G.pi.values
    rating = (T.v * T.r + 3000 * 6.4) / (T.v + 3000)
    fame = .5 * np.clip((np.log10(T.v) - 2.8) / 3, .1, 1) + .5 * T.groupby("com").v.rank(pct=True) ** 1.5
    quality = np.clip((rating - 4.5) / 4, 0, 1) ** 1.5
    if "quality" in T:  # Wikidata: no ratings, and v counts Wikipedia languages instead of votes
        quality = .7 * T.quality
        fame = .5 * np.clip(np.log(T.v / 5) / np.log(20), .1, 1) + .5 * T.groupby("com").v.rank(pct=True) ** 1.5
    prior = (quality * fame).values
    q, share = prior.copy(), .35 + .65 * np.clip(w, 0, 1)
    for step in range(40):
        e = w * q[t]
        od = np.lexsort((-e, p))
        ep, es = p[od], e[od]
        st = np.r_[0, np.flatnonzero(np.diff(ep)) + 1]
        rank = np.arange(len(od)) - np.repeat(st, np.diff(np.r_[st, len(od)]))
        top, nxt = np.bincount(ep, es * (rank < 10), P), np.bincount(ep, es * (rank == 10), P)
        m = np.empty(len(od))
        m[od] = np.where(rank < 10, top[ep] - es + nxt[ep], top[ep])  # leave this title out
        C = np.bincount(t, (m / 4) ** 2 * share, len(T)) / np.sqrt(np.maximum(n, 6))
        new = .5 * prior + .5 * np.clip(C / np.quantile(C, .995), 0, 1.3)
        change = abs(new - q).max()
        q = new
        if change < 1e-3:
            break
    log("strength converged after", step + 1, "rounds")
    return m, top, n


def name_worlds(T, pc, merit, names):
    where = dict(zip(T.tconst, T.com))
    votes = pd.DataFrame([(where[a], name, grp) for name, grp, an in WORLDS for a in an if where.get(a, -1) >= 0],
                         columns=["c", "name", "grp"])
    votes = votes.groupby(["c", "name", "grp"]).size().reset_index(name="k").sort_values("k", ascending=False)
    out, taken = {}, set()
    for r in votes.itertuples():
        if r.c not in out and r.name not in taken:
            out[r.c] = [r.name, r.grp]
            taken.add(r.name)
    for c in sorted(set(T.com) - {-1}):
        if c not in out:
            ps = np.flatnonzero(pc == c)
            out[c] = [f"Around {names.nm[ps[np.argmax(merit[ps])]]}", 0]
    out[-1] = ["Outside communities", 8]
    return {int(k): v for k, v in out.items()}


def layout(T, G, P):
    N, deg = len(T), np.bincount(G.pi, minlength=P)
    k = deg[G.pi] >= 2
    X = sp.csr_matrix((G.w[k] * np.log(1 + N / deg[G.pi[k]]) / 3, (G.ti[k], G.pi[k])), shape=(N, P))
    Y = normalize(TruncatedSVD(96, random_state=1).fit_transform(normalize(X)))
    Y = np.c_[Y, .45 * np.eye(T.com.max() + 2)[T.com + 1]]
    xy = umap.UMAP(n_neighbors=18, min_dist=.12, metric="cosine", random_state=1).fit_transform(Y)
    return np.round((xy - np.median(xy, 0)) * 100).astype(int)


def build(T, E, names, episodes, ru, out, meta, things=None):
    """Everything after loading, shared by the IMDb and Wikidata sources."""
    log(len(T), "titles,", len(E), "credits")
    G, people = edges(T, E, episodes)
    P, N = len(people), len(T)
    names = names.drop_duplicates("n").set_index("n").reindex(pd.Index(people, name="n")).reset_index()
    T["com"], pc = communities(T, G, P)
    m, merit, n = strength(T, G, P)
    worlds = name_worlds(T, pc, merit, names)
    log(", ".join(v[0] for v in worlds.values()))

    # Fewer IMDb votes should not make a whole national cinema weak: scale by the world's top 40 people.
    top40 = lambda mask: np.sort(merit[mask])[-40:].mean() if mask.any() else np.nan
    english = np.isin(pc, [c for c, (_, g) in worlds.items() if g in ENGLISH])
    base = top40(english)
    japan = next((c for c, v in worlds.items() if v[0] == "Japan and anime"), None)
    scale = np.ones(P)
    for c, (nm, g) in worlds.items():
        if c >= 0 and g not in ENGLISH:
            ref = japan if nm == "Japanese classics" and japan is not None else c
            scale[pc == c] = np.clip((base / top40(pc == ref)) ** .5, 1, 2.2)
    M = merit * scale
    order = np.argsort(np.argsort(-M, kind="stable"), kind="stable")
    t, p, w, gw = G.ti.values, G.pi.values, G.w.values, np.clip(G.w.values, 0, 1)
    T["S"] = np.bincount(t, (m * scale[p] / 4) ** 2 * (.35 + .65 * gw), N)
    T["n"] = n

    # "Before fame": appeared here earlier than in the first notable part, judged within its decade.
    decade = T.groupby((T.y // 10).astype(int)).v.rank(pct=True).values[t]
    local = T.groupby("com").v.rank(pct=True).values[t]
    notable = (w >= .45) & ((decade > .72) | (local > .9))
    first = pd.Series(np.where(notable, G.y, 9999)).groupby(p).min().reindex(range(P)).fillna(9999).values
    star = order < 5000
    G["fut"] = (star[p] & (G.cat == "actor").values & (G.y.values < first[p]) & (first[p] < 9999)
                & ~((G.nep.values > 0) & (w > .7)))
    T["stars"] = np.bincount(t, star[p], N).astype(int)
    T["fut"] = np.bincount(t, G.fut, N).astype(int)

    # Keep the 75 weightiest credits per title and people who link at least two titles.
    G["c"] = M[p] * (.35 + .65 * gw) + 4 * (w >= .5) + 2 * G.fut
    rk = G.groupby("ti").c.rank(ascending=False, method="first").values
    keep = (rk <= 75) & ((w >= .3) | (M[p] > np.quantile(M, .985)))
    floor = np.quantile(M, .93)
    for _ in range(6):
        d = np.bincount(p[keep], minlength=P)
        keep = keep & (d[p] >= 2) & ((d[p] >= 3) | (M[p] > floor))
    log(int(keep.sum()), "edges kept")

    used = np.unique(p[keep])
    used = used[np.argsort(-M[used], kind="stable")]
    new = np.full(P, -1)
    new[used] = np.arange(len(used))
    os.makedirs(out, exist_ok=True)
    pd.DataFrame(dict(id=names.n[used].str[2:].astype(int), name=names.nm[used].fillna("?"), b=names.b[used].astype("Int64"),
                      d=names.d[used].astype("Int64"), m=np.round(M[used] * 100).astype(int), w=pc[used],
                      r=names.ru[used].fillna("") if "ru" in names else "")
                 ).to_csv(f"{out}/people.csv", index=False)
    xy = layout(T, G, P)
    K = G[keep].sort_values(["ti", "c"], ascending=[True, False])
    # edge token: person, role letters, weight 0-9, "f" for before fame, "x12" for episodes
    tok = [f"{new[i]}{''.join(dict.fromkeys(ROLE_LETTER[x] for x in cs.split(',')))}{min(9, int(round(min(1, ww) * 9)))}"
           f"{'f' if f else ''}{f'x{int(ne)}' if ne > 0 else ''}" for i, cs, ww, f, ne in zip(K.pi, K.cats, K.w, K.fut, K.nep)]
    e = pd.Series(tok).groupby(K.ti.values).agg(" ".join).reindex(range(N)).fillna("")
    r = T.tconst.map(ru).fillna("")
    pd.DataFrame(dict(id=T.tconst.str[2:].astype(int), t=T.pt, o=np.where(T.ot != T.pt, T.ot, ""), r=np.where(r != T.pt, r, ""),
                      k=T.tt.map(KIND), y=T.y, ye=T.ye.astype("Int64"), g=T.g.fillna(""), rt=T.r.round(1), v=T.v, c=T.com,
                      S=T.S.round(3), n=T.n, st=T.stars, fu=T.fut, mx=xy[:, 0], my=xy[:, 1], e=e)
                 ).to_csv(f"{out}/titles.csv", index=False)
    with open(f"{out}/worlds.json", "w") as f:
        json.dump(worlds, f, ensure_ascii=False, indent=1)
    with open(f"{out}/meta.json", "w") as f:
        json.dump(dict(meta, titles=N, people=len(used), links=int(keep.sum()), things=0 if things is None else len(things),
                       schema=schema.for_page(things is not None)), f)
    if things is None:
        things = pd.DataFrame(columns=["id", "k", "t", "r", "e"])
    things.to_csv(f"{out}/things.csv", index=False)
    log("done:", out)


if __name__ == "__main__":
    a = argparse.ArgumentParser()
    a.add_argument("--raw", default="data")
    a.add_argument("--out", default="site")
    a = a.parse_args()
    download(a.raw)
    build(*load(a.raw, f"{a.raw}/tmp"), a.out, dict(source="imdb", built=datetime.date.today().isoformat()))
