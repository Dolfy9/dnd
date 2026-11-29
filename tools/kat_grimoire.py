"""Oddělení otevřeného grimoáru z existujícího oltářního obrázku pro pohřební dary."""
import json
from pathlib import Path
from PIL import Image, ImageDraw
from import_gen10 import sprite_profile

ROOT=Path(__file__).resolve().parents[1]


def main():
    folder=ROOT/"11_Mapy/bojove/assets/Katakomby"
    image=Image.open(folder/"kat-necro-altar.webp").convert("RGBA")
    mask=Image.new("L",(image.width*4,image.height*4))
    ImageDraw.Draw(mask).polygon([(x*4,y*4) for x,y in [(374,166),(508,207),(478,315),(336,270)]],fill=255)
    mask=mask.resize(image.size,Image.Resampling.LANCZOS)
    image.putalpha(mask)
    image=image.crop((334,164,510,317))
    image.save(folder/"kat-open-grimoire.webp","WEBP",quality=90,method=6)
    path=folder.parent/"stiny.json"
    profiles=json.loads(path.read_text())
    hull,ratio=sprite_profile(image)
    profiles["kat-open-grimoire"]={"hulls":[hull],"ratios":[ratio]}
    path.write_text("{\n"+",\n".join(json.dumps(k)+":"+json.dumps(v,separators=(",", ":")) for k,v in profiles.items())+"\n}\n")
    path=ROOT/"11_Mapy/bojove/assets/assety.json"
    data=json.loads(path.read_text())
    entry=dict(id="kat-open-grimoire",nazev="Otevřený pohřební grimoár",kategorie="Katakomby",
               src="bojove/assets/Katakomby/kat-open-grimoire.webp",w=.8,h=.7,vyska=.15,custom=False,tags=["Katakomby","gen13"],varianty=[])
    data["assety"]=[a for a in data["assety"] if a["id"]!=entry["id"]]+[entry]
    path.write_text(json.dumps(data,ensure_ascii=False,indent=1))
    print("EXTRACTED kat-open-grimoire.webp 176×153")


if __name__=="__main__":
    main()
