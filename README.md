# Kinograph

**A movie recommender that ranks films the way PageRank ranks web pages, and shows you why.**

Films, series, actors, directors, writers, composers, cinematographers, editors and producers are nodes in one graph. A title gets heavy when many strong people meet in it. Name two titles you like and Kinograph finds the people who connect them, then recommends along those paths.

![Paths between Dead Man and Parasite](docs/connect.png)

## Why it is different

Most recommenders ask what similar viewers watched. Kinograph uses no viewing history at all, so:

- every recommendation comes with its reason: *John Hurt → "Dead Man"; Bong Joon Ho → "Parasite"*
- a title nobody around you has watched can still rank high, because of who made it
- you can choose which links count: only composers, only cinematographers, only directors

## What the graph shows

Built from the December 2026 IMDb files: 27,537 titles, 49,778 people, 391,557 links.

- **Columbo** sits at the 80th percentile by votes, but at the 98th by the summed strength of everyone credited in it.
- That holds for the *number* of strong people. Divide by cast size and Columbo drops to the 25th percentile. The app has a slider between the two readings.
- **Law & Order** is the biggest star nursery: 86 later stars appear in it before their first notable part.
- National cinemas such as India, Korea, Turkey and Iran separate into their own islands without any country data. Only the names are added by hand.

![Map of world cinema](docs/map.png)

## Run it

You need Python 3.10+, about 8 GB of memory and 5 GB of disk. The build takes a few minutes after the download.

```sh
pip install -r requirements.txt
python pipeline/build.py          # downloads the IMDb files, writes site/*.csv
python -m http.server -d site     # open http://localhost:8000
```

Tests use a tiny invented graph and need no data: `node --test test/core.test.js`

## How it works

1. **Links.** Each credit gets a weight: a lead counts 1, a guest in one episode much less. Voice work is discounted.
2. **Strength.** A title's score comes from its people; a person's score comes from their ten best *other* titles. Leaving the title itself out stops a film from lifting itself. The loop repeats until it settles.
3. **Worlds.** Leiden community detection finds clusters of shared people. Cinemas with fewer IMDb votes are rescaled so they are not weak by default.
4. **Paths.** Dijkstra finds several routes that share no nodes, either the shortest or through strong nodes.
5. **Recommendations.** A random walk with restart runs from every pick. Titles close to *all* picks come first, with an adjustable penalty for fame.

`pipeline/build.py` does steps 1–3. `site/core.js` does the rest in the browser, with no server and no dependencies.

## Limits

- Only credited people are in the data. True uncredited extras are not.
- "Before fame" is an estimate from votes and credits, not a biography, and it is sometimes wrong.
- The further apart two titles are, the weaker the bridge. Recommendations have not been evaluated against real viewing data.

## Data

This repository contains **no IMDb data**. The build script downloads the [IMDb non-commercial datasets](https://developer.imdb.com/non-commercial-datasets/) to your machine. IMDb allows personal, non-commercial use and does not allow republishing the data as an online database, so do not host the built files publicly. Commercial use needs a separate licence from IMDb.

Information courtesy of IMDb (https://www.imdb.com). Used with permission.

## License

[PolyForm Noncommercial 1.0.0](LICENSE). You may read, run, change and share the code for any noncommercial purpose. This is source-available, not open source.

**Commercial use needs a separate licence.** If you work on recommendations at a streaming service and want to use this, open an issue.

Built with Claude.
