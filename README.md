# Kinograph

**A movie recommender that ranks films the way PageRank ranks web pages, and shows you why.**

**[Open the live demo](https://hallaai.github.io/kinograph/)** · 30,000 films and series from around the world

Films, series and the people who made them are nodes in one graph, together with the ideas they share: the book behind a film, a character, a theme, a place, a studio, an award. A title gets heavy when many strong people meet in it. Name two titles you like and Kinograph finds what connects them, then recommends along those paths.

![Paths between Dead Man and Parasite](docs/connect.png)

## Why it is different

Most recommenders ask what similar viewers watched. Kinograph uses no viewing history at all, so:

- every recommendation comes with its reason: *John Hurt → "Dead Man"; Bong Joon Ho → "Parasite"*
- a title nobody around you has watched can still rank high, because of who made it
- you can choose which links count: only composers, only directors, or no people at all and just books and themes
- a slider sets how long the way may be, from a direct link to five films in between

## What the graph shows

Built from the December 2026 IMDb files: 27,537 titles, 49,778 people, 391,557 links.

- **Columbo** sits at the 80th percentile by votes, but at the 98th by the summed strength of everyone credited in it.
- That holds for the *number* of strong people. Divide by cast size and Columbo drops to the 25th percentile. The app has a slider between the two readings.
- **Law & Order** is the biggest star nursery: 86 later stars appear in it before their first notable part.
- National cinemas such as India, Korea, Turkey and Iran separate into their own islands without any country data. Only the names are added by hand.

![Map of world cinema](docs/map.png)

## The ontology

[`schema/kinograph.yaml`](schema/kinograph.yaml) names every kind of node and link in one place, and both the build and the page read it.

| Node | Linked to a title as | Read from Wikidata | On by default |
|---|---|---|---|
| Person | actor, director, writer, composer, cinematographer, editor, producer | P161, P725, P57, P58, P170, P86, P344, P1040, P162 | yes |
| Source | based on, inspired by | P144, P941 | yes |
| Character | character | P674 | yes |
| Theme | main subject, movement | P921, P135 | yes |
| Franchise | part of | P179, P8345 | no |
| Place | set in, filmed in | P840, P915 | no |
| Studio | made by | P272 | no |
| Award | won | P166 | no |

- A shared thing counts for more when few titles share it. One that links over 300 titles is dropped.
- When a film is itself the source of others, it joins their group, so an original is linked to its remakes.
- Things shape paths and recommendations. They do not change the weight of a title, which comes from people only.
- Types carry schema.org or Wikidata addresses. The layout follows [ontology-anything](https://github.com/gogoymh/ontology-anything), so the same types could later guide extraction from reviews and interviews. That part is not built.

To add a relation, add it to `relation_types` and to the `kinograph` section with its Wikidata property.

## Run it

You need Python 3.10+, about 8 GB of memory and 5 GB of disk. The build takes a few minutes after the download.

```sh
pip install -r requirements.txt
python pipeline/build.py          # downloads the IMDb files, writes the data files into site/
python -m http.server -d site     # open http://localhost:8000
```

Tests use a tiny invented graph and need no data: `node --test test/core.test.js`

## How it works

1. **Links.** Each credit gets a weight: a lead counts 1, a guest in one episode much less. Voice work is discounted.
2. **Strength.** A title's score comes from its people; a person's score comes from their ten best *other* titles. Leaving the title itself out stops a film from lifting itself. The loop repeats until it settles.
3. **Worlds.** Leiden community detection finds clusters of shared people. Cinemas with fewer IMDb votes are rescaled so they are not weak by default.
4. **Paths.** Several routes that share no nodes. A two-ended slider sets how many films may lie in between, say 1 to 3 or exactly 2; for each length the search takes the heaviest nodes. Columbo reaches Twin Peaks through one film, *The West Wing*, or through two, *Catch Me If You Can* and *Marvin's Room*, by way of Spielberg and DiCaprio.
5. **Recommendations.** A random walk with restart runs from every pick. Titles close to *all* picks come first, with an adjustable penalty for fame.

`pipeline/build.py` does steps 1–3. `site/core.js` does the rest in the browser, with no server and no dependencies.

## Limits

- Only credited people are in the data. True uncredited extras are not.
- "Before fame" is an estimate from votes and credits, not a biography, and it is sometimes wrong.
- The further apart two titles are, the weaker the bridge. Recommendations have not been evaluated against real viewing data.

## Data

There are two sources, and the repository contains data from neither.

| | IMDb | Wikidata |
|---|---|---|
| Build | `python pipeline/build.py` | `python pipeline/wikidata.py` |
| Fame and quality | votes and ratings | Wikipedia languages and awards |
| Guest roles in episodes | detailed | patchy |
| Sources, characters, themes, places | no | yes |
| May be hosted publicly | **no** | yes, CC0 |

IMDb allows personal, non-commercial use of its [datasets](https://developer.imdb.com/non-commercial-datasets/) and does not allow republishing them as an online database. Commercial use needs a separate licence from IMDb. The figures and screenshots above come from the IMDb build.

Information courtesy of IMDb (https://www.imdb.com). Used with permission.

### Publish a demo

Set **Settings → Pages → Source** to *GitHub Actions*, then run **Actions → Publish the public demo**. It builds from Wikidata only.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). You may read, run, change and share the code for any noncommercial purpose. This is source-available, not open source.

**Commercial use needs a separate licence.** If you work on recommendations at a streaming service and want to use this, open an issue.
