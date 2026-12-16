"""Regenerate the Rainix road network and address index from public OSM and GeoNames extracts.
Usage: python build-road-data.py mediterranean.osm.pbf TR.zip admin1CodesASCII.txt (requires osmium).
"""
from array import array
from collections import defaultdict
from itertools import pairwise
from pathlib import Path
from functools import lru_cache
import gzip
import json
import math
import sys
import zipfile
import osmium

OUT = Path(__file__).resolve().parents[1] / 'public/rota'
WEST, SOUTH, EAST, NORTH = 32.45, 35.98, 36.60, 38.64
ROADS = set('motorway trunk primary secondary tertiary unclassified residential living_street road service motorway_link trunk_link primary_link secondary_link tertiary_link'.split())
places = []

@lru_cache(maxsize=40000)
def nearest_cell(y,x):
    y/=200;x/=200
    _,area=min(((y-a)**2+(.8*(x-b))**2,label) for label,a,b in places)
    return area

def nearby(y,x):
    return nearest_cell(round(y*200),round(x*200))

def distance(a,b):
    lat = math.radians((a[0]+b[0])*.5)
    return math.hypot((a[0]-b[0])*111132,(a[1]-b[1])*111320*math.cos(lat))

def permitted(t):
    access=next((t[k] for k in ('motorcar','motor_vehicle','vehicle','access') if k in t), 'yes')
    return access not in ('no','private','agricultural','forestry','customers','permit','delivery','emergency')

def point(n):
    return (round(n.lat,6),round(n.lon,6))

def inside(y,x):
    return SOUTH<=y<=NORTH and WEST<=x<=EAST

def write_gz(name,blob):
    (OUT/name).write_bytes(gzip.compress(blob,compresslevel=9,mtime=0))

def compact(data):
    return json.dumps(data,ensure_ascii=False,separators=(',',':')).encode()

class Network(osmium.SimpleHandler):
    def __init__(self):
        super().__init__()
        self.coords={}; self.used=set(); self.junctions=set(); self.blocked=set()
        self.ways=[]; self.turns=[]; self.addresses={}
    def address(self,t,y,x,street=''):
        label=street or ' '.join(filter(None,[t.get('addr:street',''),t.get('addr:housenumber','')])) or t.get('name','')
        if not label or len(label)>140:return
        context=nearby(y,x)
        area=' · '.join(dict.fromkeys(part for part in (t.get('addr:suburb','') or t.get('addr:city',''),context) if part))
        key=(label,area,round(y*55),round(x*45))
        self.addresses.setdefault(key,[label,area,round(y,5),round(x,5)])
    def node(self,n):
        y,x=point(n.location)
        if not inside(y,x):return
        t=n.tags
        if t.get('barrier') and (not permitted(t) or t['barrier'] in ('bollard','block','bus_trap','jersey_barrier','cycle_barrier')): self.blocked.add(n.id)
        if t.get('addr:housenumber') or t.get('place') or (t.get('name') and (t.get('amenity') or t.get('railway')=='station' or t.get('shop'))):self.address(t,y,x)
    def way(self,w):
        t=w.tags
        if not w.nodes or not w.nodes[0].location.valid():return
        y,x=point(w.nodes[0].location)
        if not inside(y,x):return
        if t.get('addr:housenumber') or (t.get('name') and (t.get('amenity') or t.get('shop'))):self.address(t,y,x)
        if t.get('highway') not in ROADS or t.get('area')=='yes' or not permitted(t):return
        one=t.get('oneway:motor_vehicle',t.get('oneway','yes' if t.get('junction')=='roundabout' or t.get('highway')=='motorway' else 'no'))
        if one not in ('1','yes','true','-1','no','false','0'):return
        ids=[]
        for n in w.nodes:
            if not n.location.valid():return
            loc=point(n.location)
            if not inside(*loc):return
            i=n.ref
            if i in self.used:self.junctions.add(i)
            self.used.add(i); self.coords[i]=loc; ids.append(i)
        if len(ids)<2:return
        if t.get('name'):
            for i in (ids[0],ids[len(ids)//2],ids[-1]): self.address(t,*self.coords[i],street=t['name'])
        self.junctions.update((ids[0],ids[-1]))
        self.ways.append((w.id,ids,one))
    def relation(self,r):
        if r.tags.get('type')!='restriction':return
        kind=r.tags.get('restriction:motorcar',r.tags.get('restriction',''))
        if not kind.startswith(('only_','no_')) or 'motorcar' in r.tags.get('except','').split(';'):return
        a=[m.ref for m in r.members if m.role=='from' and m.type=='w']
        b=[m.ref for m in r.members if m.role=='to' and m.type=='w']
        via=[m.ref for m in r.members if m.role=='via' and m.type=='n']
        if len(via)==1:
            self.junctions.add(via[0])
            self.turns.extend((f,via[0],t,kind) for f in a for t in b)
        else:
            # For a signed restriction via a way, conservatively exclude the affected entry.
            vias=[m.ref for m in r.members if m.role=='via' and m.type=='w']
            if vias:self.turns.extend((f,None,vias[0],'exclude_entry') for f in a)
    def save(self):
        restricted={w for f,_,t,_ in self.turns for w in (f,t)}
        legs=[]; vertices=set()
        for way,ids,one in self.ways:
            last=ids[0]; length=0
            for a,b in pairwise(ids):
                length+=distance(self.coords[a],self.coords[b])
                if b in self.blocked or a in self.blocked:
                    last=b;length=0;continue
                if b not in self.junctions and length<90:continue
                if last!=b and length>0:
                    vertices.update((last,b)); legs.append((last,b,max(1,round(length*10)),one,way))
                last=b;length=0
        # Sorting by the 0.01-degree cell makes the nearest-road search bounded.
        def cell(p):return (math.floor(p[0]*100),math.floor(p[1]*100))
        ids=sorted(vertices,key=lambda n: cell(self.coords[n]))
        ix={n:i for i,n in enumerate(ids)}; xy=array('i'); edges=[[] for i in ids]; byway=defaultdict(list)
        for n in ids:xy.extend(round(c*1e6) for c in self.coords[n])
        for a,b,d,one,w in legs:
            if one!='-1':edges[ix[a]].append((ix[b],d,w))
            if one not in ('yes','true','1'):edges[ix[b]].append((ix[a],d,w))
        offsets=array('I',[0]);dest=array('I');cost=array('I')
        for i,group in enumerate(edges):
            for j,d,w in group:
                if w in restricted:byway[w].append((i,j,len(dest)))
                dest.append(j);cost.append(d)
            offsets.append(len(dest))
        blocked=set()
        for f,v,t,kind in self.turns:
            if v is not None and v not in ix:continue
            for start,end,e in byway[f]:
                if v is not None and end!=ix[v]:continue
                exits={j for origin,j,_ in byway[t] if origin==end}
                if not exits:continue
                for idx in range(offsets[end],offsets[end+1]):
                    j=dest[idx]
                    if kind=='no_u_turn' and f==t:ban=j==start
                    elif kind.startswith('only'):ban=j not in exits
                    else:ban=j in exits
                    if ban:blocked.add((e,idx))
        cells=[];first=0
        for i,n in enumerate(ids):
            c=cell(self.coords[n])
            if i==0 or c!=prev:cells.extend((c[0]*10000+c[1],i))
            prev=c
        blocks=[array('I',[0x524E5831,len(ids),len(dest),len(cells)//2,len(blocked)]),xy,offsets,dest,cost,array('I',cells),array('I',(i for pair in sorted(blocked) for i in pair))]
        if sys.byteorder!='little':
            for block in blocks:block.byteswap()
        write_gz('yollar.bin.gz',b''.join(x.tobytes() for x in blocks))
        print('Road vertices, directed edges, restricted turns:',len(ids),len(dest),len(blocked),flush=True)

if __name__=='__main__':
    provinces={line.split('\t')[0][3:]:line.split('\t')[1] for line in Path(sys.argv[3]).read_text().splitlines() if line.startswith('TR.')}
    towns=[]
    with zipfile.ZipFile(sys.argv[2]) as gazetteer:
        for line in gazetteer.read('TR.txt').decode().splitlines():
            f=line.split('\t')
            if f[6]!='P' or not (f[7] in ('PPLA','PPLA2','PPLC') or int(f[14] or '0')>=1000):continue
            y,x=map(float,f[4:6]);province=provinces.get(f[10],'Türkiye')
            towns.append([f[1],province,y,x])
            if inside(y,x) and f[7] in ('PPLA','PPLA2'):
                places.append((f[1] if f[1]==province else f[1]+' / '+province,y,x))
    places.append(('Yenice / Tarsus / Mersin',36.976,35.047))
    net=Network();net.apply_file(sys.argv[1],locations=True,idx='flex_mem');net.save()
    rows=list(net.addresses.values())+towns
    write_gz('adresler.json.gz',compact(rows))
    print('Searchable addresses and places:',len(rows))
