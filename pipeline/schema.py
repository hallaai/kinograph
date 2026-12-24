"""Reads schema/kinograph.yaml, the single place that names node types and relations."""
import pathlib
import yaml

_raw = yaml.safe_load((pathlib.Path(__file__).parent.parent / "schema/kinograph.yaml").read_text())
_types = {t["name"] for t in _raw["entity_types"]}
RELATIONS = {}
for r in _raw["relation_types"]:
    if not {r["source"], r["target"]} <= _types:
        raise ValueError(f"relation {r['name']} uses an unknown entity type")
    RELATIONS[r["name"]] = dict(_raw["kinograph"][r["name"]], kind=r["target"])
if len({r["letter"] for r in RELATIONS.values()}) != len(RELATIONS) or set(RELATIONS) != set(_raw["kinograph"]):
    raise ValueError("every relation needs one entry in the kinograph section and a letter of its own")

PEOPLE = {n.lower(): r for n, r in RELATIONS.items() if r["kind"] == "Person"}  # keys: actor, director, ...
THINGS = {n: r for n, r in RELATIONS.items() if r["kind"] != "Person"}


def for_page(with_things):
    """What the page needs to know about relations."""
    keep = {**PEOPLE, **(THINGS if with_things else {})}
    return {r["letter"]: {k: r[k] for k in ("kind", "label", "switch", "default", "weight")} for r in keep.values()}
