#!/usr/bin/env python3
"""Deterministické Katakomby Bezejmenných; --zapsat mění pouze vlastní ID."""
import argparse
import itertools
import math

from mapa_epicke import Scene, STORE, update_store, inside

MAP_ID = "katakomby-bezejmennych"
HALLS = [(9, 8, 18, 14, "Síň tisíce lebek"),
         (49, 8, 21, 14, "Zatopená krypta"),
         (48, 38, 23, 16, "Svatyně beze jména"),
         (9, 39, 18, 15, "Zřícená pohřební síň")]


def runs(values):
    for _, group in itertools.groupby(enumerate(values), lambda p: p[1]-p[0]):
        group = list(group)
        yield group[0][1], group[-1][1]+1


def generate(audit=None):
    s = Scene(MAP_ID, "Katakomby Bezejmenných", "krypta", "",
              "Stav: návrh. Rozsáhlé kostnicové podzemí: úzké chodby, pohřební komory, "
              "zatopená krypta, zával a nekromantův oltář. Smyčky umožňují obchvat; "
              "výklenky poskytují kryt, širší síně prostor pro střetnutí. Připraveno pro fog of war.",
              1202601, "zadne", .36, "#080e18")
    s.w, s.h = 80, 60
    s.grid = [["#"]*s.w for _ in range(s.h)]
    s.m["atmosfera"]["vineta"] = .2
    s.m["mlha"] = True

    def carve(x, y, w, h):
        for yy in range(y, y+h):
            for xx in range(x, x+w):
                s.grid[yy][xx] = "."

    nodes = [(x, y) for y in range(7) for x in range(9)]
    edges, visited, stack = set(), {(0, 0)}, [(0, 0)]
    while stack:
        x, y = stack[-1]
        choices = [(x+dx,y+dy) for dx,dy in [(1,0),(-1,0),(0,1),(0,-1)]
                   if (x+dx,y+dy) in nodes and (x+dx,y+dy) not in visited]
        if not choices:
            stack.pop()
            continue
        nxt = s.rng.choice(choices)
        edges.add(tuple(sorted(((x,y),nxt))))
        visited.add(nxt); stack.append(nxt)
    alternatives = [tuple(sorted((a,b))) for a in nodes for b in nodes
                    if a < b and abs(a[0]-b[0])+abs(a[1]-b[1]) == 1 and tuple(sorted((a,b))) not in edges]
    edges.update(s.rng.sample(alternatives, 9))
    for (ax,ay),(bx,by) in sorted(edges):
        carve(4+min(ax,bx)*8, 4+min(ay,by)*8, abs(bx-ax)*8+2, abs(by-ay)*8+2)
    chambers = []
    for ix,iy in nodes:
        x,y = 4+ix*8, 4+iy*8
        if any(hx-2 <= x <= hx+hw+1 and hy-2 <= y <= hy+hh+1 for hx,hy,hw,hh,_ in HALLS):
            continue
        if s.rng.random() < .73:
            carve(x-1,y-1,4,4)
            chambers.append((x+1,y+1))
    for x,y,w,h,title in HALLS:
        carve(x,y,w,h)
        s.note(x+w/2,y+h/2,title)
    s.interior([(0,0),(80,0),(80,60),(0,60)])
    diagonals = [((25,18),(36,28),3.2),((37,29),(49,22),3.6),
                 ((36,30),(30,38),2.8),((29,39),(38,46),3.4),
                 ((38,46),(49,45),3),((22,30),(31,35),2.6)]
    base_grid=[row[:] for row in s.grid]
    polygons=[]
    for (ax,ay),(bx,by),width in diagonals:
        length=math.hypot(bx-ax,by-ay);nx=-(by-ay)/length*width/2;ny=(bx-ax)/length*width/2
        tx,ty=(bx-ax)/length,(by-ay)/length
        ax-=tx;ay-=ty;bx+=tx;by+=ty
        polygons.append([(ax+nx,ay+ny),(bx+nx,by+ny),(bx-nx,by-ny),(ax-nx,ay-ny)])
    crypts=[]
    for cx,cy,r in [(37,29,4.3),(37,45,4),(29,21,3.7),(45,5,3.5)]:
        p=[(cx+math.cos(math.pi/8+i*math.tau/8)*r,cy+math.sin(math.pi/8+i*math.tau/8)*r) for i in range(8)]
        polygons.append(p);crypts.append(p)
    if audit is not None:
        audit.extend({"name":title,"x":x+w//2,"y":y+h//2} for x,y,w,h,title in HALLS)
        audit.extend({"name":f"Pohřební komora {i+1}","x":x,"y":y} for i,(x,y) in enumerate(chambers))
        audit.extend({"name":f"Osmiboká krypta {i+1}","x":round(sum(x for x,y in p)/8),"y":round(sum(y for x,y in p)/8)} for i,p in enumerate(crypts))
    for poly in polygons:
        for yy in range(s.h):
            for xx in range(s.w):
                if inside(xx+.5,yy+.5,poly):s.grid[yy][xx]="."
    s.paint("kat-catacomb-masonry",[(0,0),(80,0),(80,60),(0,60)],poly=True,h=1)
    for y,row in enumerate(s.grid):
        for a,b in runs([x for x,c in enumerate(row) if c != "#"]):
            s.paint("kat-ossuary-floor",[(a,y),(b,y),(b,y+1),(a,y+1)],poly=True,h=1)
    for poly in polygons:s.paint("teren-krypta",poly,poly=True,h=1)
    for i,(cx,cy) in enumerate(chambers):
        s.paint("teren-ruiny" if i%2 else "kat-catacomb-masonry",[(cx-1.7,cy-1.6),(cx+1.4,cy-1.4),(cx+1.6,cy+1.3),(cx-1.5,cy+1.4)],poly=True,h=.45,o=.4)
    for x,y,w,h,_ in HALLS:
        s.paint("teren-krypta",[(x+1,y+1),(x+w-1,y+2),(x+w-2,y+h-1),(x+1,y+h-2)],poly=True,h=.6,o=.6)
        for _ in range(4):
            px,py=s.rng.uniform(x+1,x+w-1),s.rng.uniform(y+1,y+h-1)
            s.paint(s.rng.choice(["teren-rubble","teren-ruiny","kat-ossuary-floor"]),[(px,py),(px+s.rng.uniform(-2,2),py+1.3)],b=2.7,o=.35,h=.2)
    s.rect(52,10,15,10,"melka-voda",",",o=.7)
    s.m["malba"][-1].update(h=.2,b=2.8)
    s.rect(56,12,7,6,"hluboka-voda","~",o=.75)
    s.m["malba"][-1].update(h=.15,b=2.6)
    for y in range(10,20):
        for x in range(52,67):
            s.m["vyska"][f"{x},{y}"] = -5
    s.rect(49,40,21,12,"mramor",o=.33)
    s.m["malba"][-1].update(h=.15,b=3.5)
    s.rect(10,41,15,11,"teren-rubble","u",o=.6)
    boundaries = []
    for horizontal in [True,False]:
        limit, along = (s.h+1,s.w) if horizontal else (s.w+1,s.h)
        for n in range(limit):
            sides = {True:[],False:[]}
            for k in range(along):
                a = (k,n-1) if horizontal else (n-1,k)
                b = (k,n) if horizontal else (n,k)
                free = lambda p: 0 <= p[0] < s.w and 0 <= p[1] < s.h and s.grid[p[1]][p[0]] != "#"
                if free(a) != free(b):
                    sides[free(b)].append(k)
            for inward, cells in sides.items():
                for a,b in runs(cells):
                    p,q = ((a,n),(b,n)) if horizontal else ((n,a),(n,b))
                    mx,my=(p[0]+q[0])/2,(p[1]+q[1])/2
                    if not any(inside(mx,my,poly) for poly in polygons):s.wall(p,q)
                    boundaries.append((horizontal,n,a,b,inward))
    for poly in polygons:
        for p,q in zip(poly,poly[1:]+poly[:1]):
            length=math.dist(p,q);steps=math.ceil(length*2)
            dx,dy=q[0]-p[0],q[1]-p[1];nx,ny=-dy/length*.12,dx/length*.12
            def floor(x,y):
                return any(inside(x,y,shape) for shape in polygons) or (0<=x<s.w and 0<=y<s.h and base_grid[int(y)][int(x)]!="#")
            for i in range(steps):
                mx,my=p[0]+dx*(i+.5)/steps,p[1]+dy*(i+.5)/steps
                if floor(mx+nx,my+ny)==floor(mx-nx,my-ny):continue
                s.wall((p[0]+dx*i/steps,p[1]+dy*i/steps),(p[0]+dx*(i+1)/steps,p[1]+dy*(i+1)/steps))
    niche_slots = []
    for horizontal,n,a,b,inward in boundaries:
        for start in range(a,b-2,4):
            along, side = start+1.6, n+(.24 if inward else -.24)
            niche_slots.append((along,side,0 if inward else 180) if horizontal else (side,along,90 if inward else -90))
    s.rng.shuffle(niche_slots)
    for x,y,rot in niche_slots[:110]:
        s.obj("kat-ossuary-wall",x,y,3.1,.95,rot,blocks=False,stin=False)
    for i,(x,y,rot) in enumerate(niche_slots[:40:2]):
        s.obj("kat-skull-candles" if i%3==0 else "kosti-hromada",x,y,.45,.45,rot,blocks=False,stin=False,anim=False)
        if i%4==0:s.obj("pavouk-web",x,y,1.2,1.2,rot,blocks=False,stin=False,opacity=.5)
    for i,(x,y) in enumerate(chambers):
        s.obj("kat-burial-alcove-coffin" if i%3 else "kat-sarcophagus-open",x+.1,y,1.25,2.1,90 if i%2 else 0,cover=2)
        s.obj("z-urna-kamen",x-1,y-1,.55,.55,stin=False)
        if i%3 == 0:
            s.obj("kat-skull-candles",x+1,y-1,.55,.55)
    for x in [12,17,22]:
        for y in [11,18]:
            s.obj("gen2-sloup",x,y,1.4,1.4,cover=3,vyska=3)
    for x in [13,18,23]:
        for y in [13,16]:
            s.obj("gen2-sarkofag",x,y,1,1.8,90,cover=2)
    for x,y,rot in [(52,12,0),(67,12,0),(52,18,0),(67,18,0)]:
        s.obj("z-socha-kral",x,y,1.5,1.5,rot,cover=3)
    for x,y in [(57,14),(59,14),(61,14),(63,14)]:
        s.obj("kamen",x,y,1.4,.9,0,blocks=False,stin=False)
        s.grid[y][x] = "."
    for x,y,rot in [(11,14,0),(25,14,0),(54,10,0),(65,19,90),(51,42,90),(68,50,90),(11,43,0),(23,50,0)]:
        s.obj("kat-sarcophagus-open",x,y,1.4,2.6,rot,cover=2)
        s.obj("kat-sarcophagus-lid-broken",x+1.2,y+.6,1.2,1.6,rot+35,blocks=False,stin=False)
    s.obj("kat-necro-altar",60,46,4.2,4.2,0,cover=2,stin=False)
    s.obj("svitici-runa",60,46,7,7,0,anim=False,z=-2,blocks=False,stin=False,opacity=.4)
    s.obj("kat-cave-in-rubble",15,48,6,4.6,-20,cover=2)
    s.obj("kat-cave-in-rubble",22,42,5,3.8,155,cover=2)
    for x,y in [(11,10),(25,20),(50,40),(69,52)]:
        s.obj("kat-brazier-green",x,y,.9,.9)
    for x,y in [(56,40),(65,40),(55,51),(66,51)]:
        s.obj("kat-brazier-green",x,y,.9,.9,anim=False)
    for x,y in [(56,43),(64,43),(57,50),(64,50)]:
        s.obj("kat-skull-candles",x,y,.65,.65)
    for x,y,col,bright,dim in [(60,46,"#bc6bff",12,20),(60,15,"#64bde5",4,17),(18,46,"#dac29a",4,14),
                              (18,14,"#ffba70",10,25),(37,29,"#7bcbca",3,12)]:
        s.light(x,y,col,bright,dim,.6,False)
        s.m["svetla"][-1].update(efekt="zadny",stiny=False)
    for name,points,w,h,opacity in [
        ("ground-mist",[(57,17),(63,12),(18,49),(58,49),(18,18)],7,4,.4),
        ("spirit-wisps",[(60,15),(18,16),(54,48)],3.5,2.6,.45),
        ("dust-shaft",[(15,43),(23,49),(20,10)],3,5,.4)]:
        for x,y in points:
            s.obj("kat-"+name,x,y,w,h,s.rng.uniform(-12,12),blocks=False,stin=False)
            s.m["objekty"][-1]["opacity"] = opacity
    door_candidates = []
    for (ax,ay),(bx,by) in sorted(edges):
        x,y = 5+(ax+bx)*4,5+(ay+by)*4
        if any(hx-1 < x < hx+hw+1 and hy-1 < y < hy+hh+1 for hx,hy,hw,hh,_ in HALLS):
            continue
        a,b = ((x, y-1),(x,y+1)) if ax != bx else ((x-1,y),(x+1,y))
        door_candidates.append((a,b))
    for i,(a,b) in enumerate(s.rng.sample(door_candidates,14)):
        s.wall(a,b,"door",art="kat-portcullis" if i%3 == 0 else "gen2-dvere",open=i%4 == 0)
    for a,b in door_candidates[-2:]:
        s.wall(a,b,"secret")
    for x,y in chambers[:4]:
        s.note(x,y,"Postranní hrobka; návrh pro PJ: zapomenuté jméno nebo tajný úkryt.")
    free_cells = [(x+.5,y+.5) for y,row in enumerate(s.grid) for x,c in enumerate(row) if c not in "#~"]
    s.rng.shuffle(free_cells)
    accents = ["d-prasklina","d-sut","d-mech","kosti-hromada","pavouk-web","d-kaluz"]
    for x,y in free_cells:
        if len(s.m["objekty"]) >= 370:
            break
        if any(abs(x-o["x"])<.8 and abs(y-o["y"])<.8 for o in s.m["objekty"]):
            continue
        size=s.rng.uniform(.4,1.1)
        s.obj(s.rng.choice(accents),x,y,size,size,s.rng.uniform(0,360),blocks=False,stin=False,anim=False,opacity=.65)
    def flat(asset, x, y, w, h=None, rot=None):
        options = dict(blocks=False, stin=False, anim=False, difficult=False, z=-12)
        if asset in ("kat-skull-candles", "svicka"):
            options["light"] = dict(bright=0, dim=0, intenzita=0, efekt="zadny", stiny=False)
        return s.obj(asset,x,y,w,h,s.rng.uniform(0,360) if rot is None else rot,**options)

    themes = [
        ("Kostnice", ["gen2-kosti", "kosti-hromada", "kat-ossuary-wall"]),
        ("Rodová hrobka", ["gen2-sarkofag", "kat-sarcophagus-lid-broken", "z-urna-kamen"]),
        ("Kořenová krypta", ["koreny", "d-mech", "pavouk-web"]),
        ("Síň uren", ["z-urna-kamen", "z-urna-kamen", "d-prasklina"]),
        ("Zavalený hrob", ["d-sut", "kat-sarcophagus-lid-broken", "kamen"]),
        ("Svíčková kaple", ["kat-skull-candles", "svicka", "z-socha-kral"]),
        ("Vlhký výklenek", ["d-kaluz", "d-mech", "gen2-kosti"]),
        ("Zapomenuté rakve", ["kat-burial-alcove-coffin", "pavouk-web", "z-urna-kamen"]),
    ]
    for i,(x,y) in enumerate(chambers):
        title,props=themes[i%len(themes)]
        s.note(x,y,f"{title} {i+1}: návrh pohřební kompozice.")
        for j in range(8):
            angle=j*math.tau/8
            asset=props[j%len(props)]
            size=1.1 if asset in ("kat-burial-alcove-coffin","gen2-sarkofag","koreny","z-socha-kral") else .65
            flat(asset,x+math.cos(angle)*1.25,y+math.sin(angle)*1.25,size,size*1.25)
    for x,y,rot in niche_slots[110:]:
        flat("kat-ossuary-wall",x,y,2.7,.85,rot)
    wall_dressing=["kat-burial-alcove-coffin","z-urna-kamen","kat-skull-candles","pavouk-web","gen2-kosti","koreny"]
    for horizontal,n,a,b,inward in boundaries:
        for k in range(a,b,2):
            along,side=k+.65,n+(.42 if inward else -.42)
            x,y=(along,side) if horizontal else (side,along)
            if not (0<x<80 and 0<y<60):continue
            asset=s.rng.choice(wall_dressing)
            flat(asset,x,y,.8,1.1,(0 if inward else 180) if horizontal else (90 if inward else -90))
    for x,y in [(x,y) for y in (10.5,19.5) for x in (14,16,18,20,22,24)]:
        flat("gen2-sarkofag",x,y,.8,1.5,90)
        flat("kat-skull-candles",x+.5,y+.35,.4)
    # Krátké statické světelné kapsy, nikoli další animované zdroje.
    for i,(ix,iy) in enumerate(nodes):
        x,y=5+ix*8,5+iy*8
        if i%2 or any(hx<x<hx+hw and hy<y<hy+hh for hx,hy,hw,hh,_ in HALLS):continue
        flat("kat-skull-candles",x-.55,y-.55,.65)
        s.light(x-.55,y-.55,"#ffc582",5,13,.65,False)
        s.m["svetla"][-1].update(efekt="zadny",stiny=False)
    # Rozptýlené ploché detaily ponechávají průchodnost i krytí beze změny.
    ordered=sorted(free_cells,key=lambda p:min(p[0]%4, p[1]%4))
    for x,y in ordered:
        if len(s.m["objekty"])>=1600:break
        asset=s.rng.choice(["gen2-kosti","kosti-hromada","d-prasklina","d-sut","d-kaluz","d-mech","pavouk-web"])
        flat(asset,x+s.rng.uniform(-.25,.25),y+s.rng.uniform(-.25,.25),s.rng.uniform(.45,1.15))
    for x,y in free_cells:
        if not any(abs(o["x"]-x)<=2 and abs(o["y"]-y)<=2 for o in s.m["objekty"]):
            flat("d-prasklina",x,y,1.2)
    animated = {"kat-brazier-green": 1, "kat-skull-candles": 1, "kat-ground-mist": 1, "kat-spirit-wisps": 1}
    for o in s.m["objekty"]:
        if o["asset"] in animated:
            if animated[o["asset"]]:
                animated[o["asset"]] -= 1
            else:
                o["anim"] = False
        elif o["asset"] == "kat-dust-shaft":
            o["anim"] = False
    s.starts([(4,4),(5,4),(4,5),(5,5)],[(57,45),(63,47)])
    s.m["osvetleni"] = "Šero kostnice; krátká teplá světla, zelené žárovnice, modré duše a fialový oltář. Fog of war při založení boje zapnut."
    return s.finish()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--zapsat", action="store_true")
    args = parser.parse_args()
    m=generate()
    if args.zapsat:
        update_store(STORE,[m])
    print(m["id"], len(m["mrizka"][0]), "×", len(m["mrizka"]), len(m["objekty"]), "objects",len(m["steny"]),"walls")


if __name__ == "__main__":
    main()
