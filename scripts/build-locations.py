"""Build the local reverse address index from the Rainix Mediterranean OSM extract.
Usage: python3 scripts/build-locations.py mediterranean.osm.pbf (requires osmium).
"""
import gzip
import json
import math
import sys
from pathlib import Path

import osmium


OUT = Path(__file__).resolve().parents[1] / 'public/rota/konum'
ROADS = set('motorway trunk primary secondary tertiary unclassified residential living_street road service pedestrian'.split())
PLACES = {'neighbourhood', 'suburb', 'quarter', 'village', 'hamlet'}
SCALE = 100000
# Each file covers a degree of longitude and a degree of latitude centered on a whole parallel.
tiles = {(lat, lon): dict(areas=[], streets=[], places=[]) for lat in range(36, 40) for lon in range(32, 37)}


def coordinates(nodes):
    return [value for node in nodes for value in (round(node.lat * SCALE), round(node.lon * SCALE))]


def add(group, entry, points, margin=0):
    # Include features near a tile edge on both sides, even when the first node is outside.
    ys, xs = points[::2], points[1::2]
    south, north = min(ys) / SCALE - margin, max(ys) / SCALE + margin
    west, east = min(xs) / SCALE - margin, max(xs) / SCALE + margin
    for lat in range(math.floor(south + .5), math.floor(north + .5) + 1):
        for lon in range(math.floor(west), math.floor(east) + 1):
            if (lat, lon) in tiles:
                tiles[lat, lon][group].append(entry)


def build(source):
    data = osmium.FileProcessor(source).with_areas(osmium.filter.TagFilter(('boundary', 'administrative')))
    data.with_filter(osmium.filter.KeyFilter('highway', 'boundary', 'place'))
    for item in data:
        tags = item.tags
        name = tags.get('name:tr') or tags.get('name')
        if not name or len(name) > 140:
            continue
        if item.is_area():
            level = tags.get('admin_level')
            if tags.get('boundary') != 'administrative' or level not in ('4', '6', '8'):
                continue
            for outer in item.outer_rings():
                rings = [coordinates(outer)] + [coordinates(ring) for ring in item.inner_rings(outer)]
                add('areas', [int(level), name, rings], rings[0])
        elif item.is_way() and tags.get('highway') in ROADS and tags.get('area') != 'yes':
            if len(item.nodes) >= 2 and all(node.location.valid() for node in item.nodes):
                line = coordinates(item.nodes)
                add('streets', [name, line], line, .002)
        elif item.is_node() and tags.get('place') in PLACES:
            point = [round(item.location.lat * SCALE), round(item.location.lon * SCALE)]
            add('places', [name, *point], point, .01)

    OUT.mkdir(exist_ok=True)
    for (lat, lon), tile in tiles.items():
        payload = json.dumps(tile, separators=(',', ':'), ensure_ascii=False).encode()
        path = OUT / f'{lat}-{lon}.json.gz'
        path.write_bytes(gzip.compress(payload, compresslevel=6, mtime=0))
        print(path.name, len(tile['areas']), len(tile['streets']), len(tile['places']), path.stat().st_size)


if __name__ == '__main__':
    build(sys.argv[1])
