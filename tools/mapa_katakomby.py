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


def dress_interior(s, chambers, crypts):
    rooms=list(dict.fromkeys(chambers+[(round(sum(x for x,y in p)/8),round(sum(y for x,y in p)/8)) for p in crypts]))
    themes=["Vyloupená hrobka", "Zřícená komora", "Kostnicový sklad", "Zapomenutá svatyně",
            "Krysí hnízdo", "Podmáčený kout", "Opuštěná strážnice"]
    ground={"kat-bone-scatter","gen2-kosti","kosti-hromada","kat-cobweb-grey","kat-floor-moss",
            "kat-floor-puddle","kat-floor-crack","d-listi","d-seno","smiti"}
    counter=0
    def add(asset,x,y,w,h=None,rot=None,grounded=False,**extra):
        nonlocal counter
        if not (1<x<s.w-1 and 1<y<s.h-1) or s.grid[int(y)][int(x)] in "#~":return
        if 49<x<70 and 8<y<22:return
        flat=asset in ground
        options=dict(blocks=False,difficult=False,cover=0,stin=not flat,anim=False,
                     z=-14 if flat or grounded else 0,opacity=s.rng.uniform(.82,1))
        if asset=="kat-skull-candles-top":
            options["light"]=dict(bright=0,dim=0,intenzita=0)
            options["zap"]=False
        options.update(extra)
        o=s.obj(asset,x,y,w,h,rot if rot is not None else s.rng.uniform(0,360),**options)
        o["id"]=f"kat-dressing-{counter}";counter+=1
        if asset=="gen2-sloup":o["v"]=0
        return o

    for i,(cx,cy) in enumerate(rooms):
        theme=themes[i%len(themes)];side=s.rng.choice([-1,1]);angle=s.rng.uniform(-18,18)
        x,y=cx+side*.95,cy-.85
        if theme=="Vyloupená hrobka":
            add("kat-sarcophagus-open",x,y,.95,1.5,angle,cover=2)
            add("kat-sarcophagus-lid-broken",cx-side*.8,cy+.8,.85,1.1,angle+52)
            add("gen2-truhla",cx+side*.9,cy+1,.65,.55,angle+100)
        elif theme=="Zřícená komora":
            add("kat-cave-in-rubble",x,y,1.6,1.1,angle,cover=2)
            add("p3-sloup-ruina",cx-side*.7,cy+.9,1.45,.6,angle+60)
            add("kat-rubble-scatter",cx+side*.9,cy+.8,.9,.8,grounded=True)
        elif theme=="Kostnicový sklad":
            add("kat-ossuary-niche-strip",cx,cy-1.5,1.9,.6,angle*.25)
            add("gen2-kosti",x,cy+.8,1.2,.85)
            add("gen2-bedny",cx-side*.9,cy-.8,.9,.8,angle)
        elif theme=="Zapomenutá svatyně":
            add("kat-statue-king-top",x,y,1.1,1.1,angle+180)
            add("kat-skull-candles-top",x,cy+.45,.65)
            add("kat-open-grimoire",cx-side*.9,cy+.9,.8,.6,angle)
        elif theme=="Krysí hnízdo":
            add("d-seno",x,y,1.45,1.2)
            add("smiti",x+.25,y+.1,1.1,.8)
            add("d-listi",cx-side*.8,cy+.9,.95,.65)
        elif theme=="Podmáčený kout":
            add("kat-floor-puddle",x,y,1.9,1.45)
            add("kat-floor-moss",x+.25,y+.25,1.35,.9)
            add("kat-sarcophagus-lid-broken",cx-side*.8,cy+.85,.95,1.1,angle+35)
        else:
            add("zbroj-stojan",x,y,1.15,.85,angle+80)
            add("gen2-bedny",cx-side*.8,cy+.8,.95,.75,angle)
            add("gen2-truhla",x,cy+.9,.8,.6,angle+12)
        for dx,dy in [(side,-1),(-side,1)]:
            for _ in range(2):
                add(s.rng.choice(["kat-bone-scatter","kat-rubble-scatter","kat-rubble-scatter","kat-floor-crack"]),cx+dx+s.rng.uniform(-.3,.25),cy+dy+s.rng.uniform(-.25,.25),s.rng.uniform(.7,1.1),grounded=True)
        add("kat-cobweb-grey",cx-side*1.25,cy-1.25,1.2,1.1,s.rng.uniform(-20,20))
        if theme in ("Kostnicový sklad","Krysí hnízdo","Opuštěná strážnice"):add("kat-urn-top",cx+side*.85,cy+.9,.55)

    candidates=[]
    for y in range(1,s.h-1):
        for x in range(1,s.w-1):
            if s.grid[y][x] in "#~":continue
            if any(hx-1<x<hx+w and hy-1<y<hy+h for hx,hy,w,h,_ in HALLS):continue
            if any(abs(x+.5-cx)<2.4 and abs(y+.5-cy)<2.4 for cx,cy in rooms):continue
            walls=[(dx,dy) for dx,dy in [(1,0),(-1,0),(0,1),(0,-1)] if s.grid[y+dy][x+dx]=="#"]
            if walls:candidates.append((x+.5,y+.5,walls))
    s.rng.shuffle(candidates);anchors=[]
    for x,y,walls in candidates:
        if any(math.hypot(x-ax,y-ay)<3.1 for ax,ay in anchors):continue
        anchors.append((x,y));dx,dy=s.rng.choice(walls);x+=dx*.08;y+=dy*.08
        for j in range(s.rng.choice([2,3,3])):
            t=s.rng.uniform(-.6,.6)
            asset="kat-rubble-scatter" if j==0 else s.rng.choice(["kat-bone-scatter","kat-rubble-scatter","kat-floor-moss","kat-floor-crack"])
            add(asset,x-dy*t,y+dx*t,s.rng.uniform(.55,.9) if asset=="kat-bone-scatter" else s.rng.uniform(.7,1.15),grounded=True)
        if len(anchors)%5==0:
            add("kat-ossuary-niche-strip",x+dx*.08,y+dy*.08,1.5,.5,90 if dx else 0)
        elif len(walls)>1:
            add("kat-cobweb-grey",x,y,1.15,1,45)
        if len(anchors)%13==0:add("kat-cave-in-rubble",x,y,1.25,.8,90 if dx else 0)

    for hx,hy,w,h,_ in [HALLS[0],HALLS[2],HALLS[3]]:
        for side in (-1,1):
            x=hx+2.8 if side<0 else hx+w-2.8
            for j in range(3):
                y=hy+3+j*(h-5)/3+s.rng.uniform(-.4,.4)
                xj=x+s.rng.uniform(-.3,.3)
                if hx==48 and math.hypot(xj-62.3,y-48.4)<4:continue
                add("kat-sarcophagus-open",xj,y,1.2,2,side*8+s.rng.uniform(-12,12),cover=2)
                add("kat-sarcophagus-lid-broken",xj-side*.9,y+.55,1.1,1.5,s.rng.uniform(20,70))
                add("gen2-kosti",xj-side*.7,y-.65,1.35,.9)
        for x,y in [(hx+4,hy+h-3),(hx+w-4,hy+3)]:
            add("gen2-sloup",x,y,1.25,1.25,0,cover=3)
            for _ in range(3):
                add("kat-rubble-scatter",x+s.rng.uniform(-.75,.75),y+s.rng.uniform(-.7,.7),s.rng.uniform(.8,1.2),grounded=True)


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
            s.paint("kat-flagstone-worn",[(a,y),(b,y),(b,y+1),(a,y+1)],poly=True,h=1)
    for poly in polygons:s.paint("kat-flagstone-worn",poly,poly=True,h=1)
    for i,(cx,cy) in enumerate(chambers):
        s.paint("kat-flagstone-grimy" if i%2 else "kat-ossuary-floor",[(cx-1.7,cy-1.6),(cx+1.4,cy-1.4),(cx+1.6,cy+1.3),(cx-1.5,cy+1.4)],poly=True,h=.18,b=1.4,o=.55)
    for x,y,w,h,_ in HALLS:
        s.paint("kat-ossuary-floor",[(x+2,y+2),(x+w*.65,y+1.7),(x+w-2,y+h-3),(x+w*.35,y+h-1.8)],poly=True,b=2,h=.15,o=.32)
        for side in [0,1]:
            px=x+2 if side==0 else x+w-2
            s.paint("kat-flagstone-grimy",[(px,y+2),(px+s.rng.uniform(-.7,.7),y+h*.5),(px,y+h-2)],b=3.5,o=.72,h=.12)
        s.paint("kat-flagstone-grimy",[(x+3,y+h-1.5),(x+w*.6,y+h-2),(x+w-2,y+h-1.2)],b=3.2,o=.6,h=.12)
    s.rect(52,10,15,10,"melka-voda",",",o=.7)
    s.m["malba"][-1].update(h=.2,b=2.8)
    s.rect(56,12,7,6,"hluboka-voda","~",o=.75)
    s.m["malba"][-1].update(h=.15,b=2.6)
    for y in range(10,20):
        for x in range(52,67):
            s.m["vyska"][f"{x},{y}"] = -5
    s.rect(49,40,21,12,"mramor",o=.08)
    s.m["malba"][-1].update(h=.15,b=3.5)
    s.rect(10,41,15,11,"kat-flagstone-grimy","u",o=.65)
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
        start = a+s.rng.uniform(.4,2)
        while start+3 < b:
            along, side = start+1.5, n+(.3 if inward else -.3)
            niche_slots.append((along,side,0 if inward else 180) if horizontal else (side,along,90 if inward else -90))
            start += s.rng.uniform(5,10)
    s.rng.shuffle(niche_slots)

    def prop(asset,x,y,w,h=None,rot=0,**options):
        return s.obj(asset,x,y,w,h,rot,blocks=False,stin=True,anim=False,**options)

    def debris(asset,x,y,size,rot=None):
        if not (0<x<s.w and 0<y<s.h) or s.grid[int(y)][int(x)] in "#~":return
        flat = asset in ("kat-bone-scatter","kat-cobweb-grey") or asset.startswith("kat-floor-")
        s.obj(asset,x,y,size,size*s.rng.uniform(.75,1.1),s.rng.uniform(0,360) if rot is None else rot,
              blocks=False,stin=not flat,anim=False,z=-12 if flat else 0,opacity=.38 if asset.startswith("kat-floor-") else s.rng.uniform(.6,.9))

    for x,y,rot in niche_slots[:55]:
        prop("kat-ossuary-niche-strip",x,y,3,.72,rot+s.rng.uniform(-2,2))
        if s.rng.random()<.55:
            nx,ny=math.sin(math.radians(rot)),math.cos(math.radians(rot))
            for _ in range(s.rng.randint(1,3)):
                debris(s.rng.choice(["kat-bone-scatter","kat-rubble-scatter","kat-floor-crack"]),x+nx*.65+s.rng.uniform(-.6,.6),y+ny*.65+s.rng.uniform(-.6,.6),s.rng.uniform(.45,.95))
    for i,(x,y) in enumerate(chambers):
        if i%4==0:continue
        side=s.rng.choice([-1,1])
        prop("kat-burial-alcove-top",x+side*s.rng.uniform(.65,1),y+s.rng.uniform(-.3,.3),.85,1.6,s.rng.choice([0,180])+s.rng.uniform(-8,8),cover=2)
        if i%3:
            prop("kat-urn-top",x-side*.85,y+s.rng.uniform(-1,-.6),.5,.5,s.rng.uniform(0,360))
        if i%5==1:
            prop("kat-skull-candles-top",x-side*.8,y+.7,.6)
        if i%3==0:
            debris("kat-bone-scatter",x+side*.4,y+.85,.9)
            s.note(x,y,"Návrh: rozbitá rakev; kosti se vysypaly do prachu u stěny.")
    for x,y in [(12.3,11.4),(23.2,12.6),(14.4,18.8),(24.1,19.7)]:
        pillar=prop("gen2-sloup",x,y,1.3,1.3,s.rng.uniform(-4,4),cover=3,vyska=2.4)
        pillar["v"]=0
    for x,y,rot in [(13.1,9.8,85),(20.4,20.5,98),(25.6,17.7,174)]:
        prop("gen2-sarkofag",x,y,1,1.8,rot,cover=2)
    for x,y,rot in [(50.2,10.1,8),(68.4,18.8,191),(66.8,9.4,165)]:
        options=dict(light=dict(bright=12,dim=28,color="#9cb9d9",intenzita=.42,efekt="zadny",stiny=False)) if x==68.4 else {}
        prop("kat-statue-king-top",x,y,1.4,1.4,rot,cover=3,**options)
    for x,y in [(56.8,14.2),(59.1,13.8),(61.2,14.3),(63.1,13.9)]:
        prop("kamen",x,y,1.4,.9,s.rng.uniform(-15,15),vyska=.35)
        x,y=round(x),round(y)
        s.grid[y][x] = "."
    for x,y,rot in [(10.8,14.4,9),(25,18.6,173),(54,10,-8),(65.8,20.1,85),(50,41.1,74),(68.8,49.2,102),(11,43,-12),(23.8,50,22)]:
        prop("kat-sarcophagus-open",x,y,1.3,2.3,rot,cover=2)
        prop("kat-sarcophagus-lid-broken",x+.9,y+.6,1,1.4,rot+49,vyska=.25)
        debris("kat-bone-scatter",x+.7,y+1.2,1.1)
        debris("kat-rubble-scatter",x-.5,y+.8,.7)
    altar=prop("kat-necro-altar",62.3,48.4,3.2,3.2,-6,cover=2,
         light=dict(bright=10,dim=16,color="#b7a8bd",intenzita=.65,efekt="zadny",stiny=True))
    altar.update(blocks=True,vyska=1.2)
    s.obj("kat-ritual-circle-floor",62.3,48.4,7.6,7.6,-6,anim=False,z=-12,blocks=False,stin=False,opacity=.9)
    s.obj("kat-floor-mosaic-skull",18,15,5,5,3,anim=False,z=-12,blocks=False,stin=False,opacity=.88)
    for x,y,size,rot in [(12.2,49.8,3.3,-23),(24,40.8,2.6,148)]:
        prop("kat-cave-in-rubble",x,y,size,size*.7,rot,cover=2,vyska=1.3)
        for _ in range(4):debris("kat-rubble-scatter",x+s.rng.uniform(-1.5,1.5),y+s.rng.uniform(-1.3,1.3),s.rng.uniform(.6,1.2))
    for x,y in [(11.3,10.2),(51.2,40.3),(67.8,51.1)]:
        prop("kat-muted-brazier",x,y,.95,.95,s.rng.uniform(0,360))
    for i,(x,y) in enumerate([(15.2,13),(23.6,19),(56.1,42),(65.9,49.8),(36.2,28.4)]):
        prop("kat-skull-candles-top",x,y,.85 if i<2 else .6,light=dict(bright=8 if i<2 else 4,dim=13,color="#dfb481",intenzita=.7,efekt="zadny",stiny=i<2))
    for x,y in [(59.1,43),(66.3,50.2)]:
        prop("kat-urn-top",x,y,.7,.7,s.rng.uniform(0,360))
    for x,y in [(58,16),(19,46)]:
        s.light(x,y,"#aeb6b7",0,10,.16,False)
        s.m["svetla"][-1].update(efekt="zadny",stiny=False)
    for name,points,w,h,opacity in [
        ("low-mist",[(57.2,18.7),(18.8,49.6)],8,3,.18),
        ("muted-wisps",[(62.4,16.2)],2.3,1.6,.28),
        ("low-dust",[(14.2,42.4),(22.4,10.3)],2.2,4,.16)]:
        for x,y in points:
            o=s.obj("kat-"+name,x,y,w,h,s.rng.uniform(-18,18),blocks=False,stin=False,anim=False,opacity=opacity)
            if name=="low-dust" and x<20:o["light"]=dict(bright=4,dim=13,color="#c4bb9e",intenzita=.3,efekt="zadny",stiny=True)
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
    corners=[]
    for y in range(2,s.h-2):
        for x in range(2,s.w-2):
            if s.grid[y][x] in "#~":continue
            vertical=s.grid[y-1][x]=="#" or s.grid[y+1][x]=="#"
            horizontal=s.grid[y][x-1]=="#" or s.grid[y][x+1]=="#"
            if vertical and horizontal:corners.append((x+.5,y+.5))
    s.rng.shuffle(corners)
    for i,(x,y) in enumerate(corners[:42]):
        debris("kat-cobweb-grey",x,y,s.rng.uniform(.8,1.4))
        if i%3:
            debris(s.rng.choice(["kat-floor-moss","kat-floor-puddle","kat-floor-crack"]),x+s.rng.uniform(-.15,.15),y+s.rng.uniform(-.15,.15),s.rng.uniform(.7,1.6))
    for x,y in [(5,5),(21,5),(37,29),(29,21),(37,45),(53,29)]:
        prop("kat-skull-candles-top",x-.65,y-.65,.5)
        prop("kat-urn-top",x-.8,y+.1,.42,.42,s.rng.uniform(0,360))
        debris("kat-bone-scatter",x-.4,y+.65,.55)

    for x,y in [(11,14.8),(25,18.6),(14.4,18.8),(54,10),(65.8,20.1),(68.4,18.8),
                (50,41.1),(68.8,49.2),(53.5,41.7),(64.8,48.7),(12.2,49.8),(24,40.8),(23.8,50)]:
        for _ in range(s.rng.randint(7,10)):
            debris(s.rng.choice(["kat-bone-scatter","kat-rubble-scatter"]),x+s.rng.gauss(0,.42),y+s.rng.gauss(0,.38),s.rng.uniform(.65,1.15))
        prop("kat-urn-top",x+.55,y-.35,.55,rot=s.rng.uniform(0,360))
    for x,y,rot in [(51,46,5),(68.8,43,178),(14,20.4,92),(24.8,11,176)]:
        prop("kat-sarcophagus-open",x,y,1.2,2.2,rot,cover=2)
        prop("kat-sarcophagus-lid-broken",x+.9,y+.7,.9,1.4,rot+37,vyska=.25)
    for x,y,rot in [(12.2,49.8,-23),(24,40.8,148)]:
        for _ in range(10):
            angle=math.radians(rot+s.rng.uniform(-65,65));r=s.rng.uniform(.7,2.2)
            debris("kat-rubble-scatter",x+math.cos(angle)*r,y+math.sin(angle)*r,s.rng.uniform(.65,1.05))
    for x,y in [(53.5,41.7),(66.2,41),(53.1,50.8),(66.5,51.6)]:
        pillar=prop("gen2-sloup",x,y,1.5,1.5,s.rng.uniform(-12,12),cover=3,vyska=2.4)
        pillar["v"]=0
    for x,y in [(59.8,48.1),(64.8,48.7)]:
        prop("kat-muted-brazier",x,y,.85,light=dict(bright=6,dim=12,color="#d5b08b",intenzita=.6,efekt="zadny",stiny=False))
    for x,y in [(59.5,47.4),(65.4,49.6),(62.8,51.3)]:
        for dx,dy in [(0,0),(.4,.15),(.15,-.38)]:
            prop("kat-skull-candles-top",x+dx,y+dy,.48,rot=s.rng.uniform(0,360),
                 light=dict(bright=0,dim=0,intenzita=0))
    for x,y in [(59.2,47.8),(65.7,48.9),(62.3,51.2)]:
        prop("kat-open-grimoire",x,y,.8,.7,s.rng.uniform(0,360),vyska=.15)
        for _ in range(3):
            debris("kat-bone-scatter",x+s.rng.gauss(0,.3),y+s.rng.gauss(0,.3),s.rng.uniform(.6,.8))
    for wall in s.m["steny"]:
        if wall["typ"]!="wall":continue
        (ax,ay),(bx,by)=wall["a"],wall["b"]
        length=math.hypot(bx-ax,by-ay)
        if length<3:continue
        s.obj("kat-wall-base-grime",(ax+bx)/2,(ay+by)/2,length+1,.95,math.degrees(math.atan2(by-ay,bx-ax)),
              anim=False,z=-13,blocks=False,stin=False,opacity=.6)
    for o in s.m["objekty"]:
        if o["asset"]=="kat-muted-brazier" or o["asset"]=="kat-skull-candles-top" and o["w"]>=.5:
            o["anim"]="ohen"
        if o["asset"].startswith("kat-floor-") or o["asset"] in ("kat-cobweb-grey","kat-bone-scatter"):
            o.update(stin=False,z=-12)
    shore = [(52,12),(53.2,10.6),(55.8,11),(57.4,10.2),(60.3,10.9),(62.9,10.4),
             (65.2,11.4),(66.8,11.1),(67.5,13.6),(66.7,15),(67.1,17.5),(65.7,19.5),
             (63.4,19),(61.4,20.2),(58.5,19.4),(56.4,20),(54.9,18.7),(52.7,18.9),
             (51.8,17),(52.4,14.8),(51.4,13.5)]
    deep = [(55,13),(58,12),(61,12.6),(64.8,12.5),(65.5,15.7),(63,18),(59,18.4),(55.6,17)]
    for paint in s.m["malba"]:
        if paint["t"] in ("melka-voda","hluboka-voda"):
            paint["p"]=[list(p) for p in (shore if paint["t"]=="melka-voda" else deep)]
            paint["o"]=1
    for y in range(9,21):
        for x in range(51,68):
            s.m["vyska"].pop(f"{x},{y}",None)
            s.grid[y][x]="."
            if inside(x+.5,y+.5,shore):
                s.grid[y][x]="~" if inside(x+.5,y+.5,deep) else ","
                s.m["vyska"][f"{x},{y}"]=-5
    old_objects = list(s.m["objekty"])
    def crypt_prop(asset,x,y,w,h=None,rot=0,**options):
        return prop(asset,x,y,w,h,rot,**options)
    for x,y,rot,v in [(61.3,9.5,20,0),(66.7,19.7,195,1),(68.1,12.8,250,2)]:
        o=crypt_prop("kat-statue-king-top",x,y,2,2,rot,cover=3,
                     **({"light":dict(bright=15,dim=22,color="#9cb9d9",intenzita=.95,efekt="zadny",stiny=False)} if v==1 else {}))
        o["v"]=v
    for x,y,rot in [(53.5,16.8,-17),(64,11.3,76),(61.2,18.6,-62)]:
        crypt_prop("kat-sarcophagus-open",x,y,1.55,2.65,rot,cover=2,opacity=.85)
        crypt_prop("kat-sarcophagus-lid-broken",x+1,y+.5,1.25,1.9,rot+38,opacity=.62)
    for x,y,rot in [(53.2,16.2,-15),(64.1,10.8,77)]:
        candle=crypt_prop("kat-skull-candles-top",x,y,1.05,1.05,rot,
                          light=dict(bright=12,dim=18,color="#ffd49a",intenzita=.95,efekt="zadny",stiny=False))
        candle["anim"]="ohen"
    crypt_prop("p3-sloup-ruina",55.7,12.3,3.5,1.3,36,cover=2,opacity=.8,v=0)
    crypt_prop("schod-dolu",66.2,16.5,2.5,2.8,90,opacity=.68,v=0)
    for y in (15,16,17):
        s.grid[y][66]="S"
    for x,y,rot in [(53,12,18),(56.6,10.5,-12),(60,10.5,62),(65.7,12,20),(67.1,14.1,44),
                    (66.4,18.4,-20),(63.3,19.4,80),(58.5,19.7,25),(54.5,18.9,52),(52,14.6,80)]:
        crypt_prop("kat-sarcophagus-lid-broken",x,y,.95,.65,rot,opacity=.9,v=1)
        s.obj("kat-floor-moss",x+.18,y+.25,1.5,.9,rot,blocks=False,stin=False,anim=False,z=-12,opacity=.8)
    for x,y,rot in [(54,18.8,20),(52.2,16.7,10),(64.8,10.2,80)]:
        s.obj("kat-bone-scatter",x,y,1.35,1,rot,blocks=False,stin=False,anim=False,z=-12,opacity=.9)
    for x,y,rot in [(55.1,15,20),(60.8,17.7,70),(64.8,14.8,120),(56.6,17.5,10)]:
        s.obj("d-listi",x,y,1.5,.8,rot,blocks=False,stin=False,anim=False,z=-11,opacity=.7,v=0)
        crypt_prop("kat-sarcophagus-lid-broken",x+.5,y-.25,.7,.35,rot+25,opacity=.5,v=2)
    for x,y,rot in [(50,9,0),(69,9,90),(50,21,270),(69,21,180)]:
        s.obj("kat-cobweb-grey",x,y,2.3,1.7,rot,blocks=False,stin=False,anim=False,z=-12,opacity=.7)
    s.m["objekty"]=[o for o in old_objects if not (49<o["x"]<70 and 8<o["y"]<22)]+s.m["objekty"][len(old_objects):]
    dress_interior(s,chambers,crypts)
    s.m["mrizkaStyl"].update(opacita=.09)
    s.starts([(4,4),(5,4),(4,5),(5,5)],[(57,45),(65,46)])
    s.m["osvetleni"] = "Šero kostnice; vlastní teplá světla voskovic, bledé žárovnice a zaprášené průduchy. Směrové stíny hlavních zdrojů. Fog of war při založení boje zapnut."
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
