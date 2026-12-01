"""Příručka hráče: obsah (kapitoly PHB 2024), sekce a detail položek."""
from fastapi import APIRouter, Depends, HTTPException, Query
from fastapi.responses import FileResponse

from .. import prirucka, security
from ..config import DATA_DIR

router = APIRouter(prefix="/api/prirucka", tags=["prirucka"])


def _lang(lang: str) -> str:
    return "en" if lang == "en" else "cs"


@router.get("")
def obsah(legacy: bool = False, u: dict | None = Depends(security.optional)):
    return prirucka.obsah(legacy)


@router.get("/hledat")
def hledat(q: str = Query("", max_length=120), offset: int = Query(0, ge=0), lang: str = "cs", legacy: bool = False,
           u: dict | None = Depends(security.optional)):
    return prirucka.hledat(q, offset, _lang(lang), legacy)


@router.get("/legacy/tcoe.pdf")
def tcoe_pdf(u: dict = Depends(security.user)):
    pdf = DATA_DIR / "tcoe.pdf"
    if not pdf.is_file():
        raise HTTPException(404, "Místní PDF nebylo importováno.")
    return FileResponse(pdf, media_type="application/pdf", headers={"Cache-Control": "private, no-store"})


@router.get("/presmerovani")
def presmerovani(chapter: str = "", anchor: str = "", u: dict | None = Depends(security.optional)):
    return {"url": prirucka.presmerovani(chapter, anchor)}


@router.get("/polozka/{kind}/{key:path}")
def polozka(kind: str, key: str, lang: str = "cs", legacy: bool = False,
            u: dict | None = Depends(security.optional)):
    r = prirucka.polozka(kind, key, _lang(lang), legacy)
    if not r:
        raise HTTPException(404, "položka nenalezena")
    return r


@router.get("/{kap}/{sek}")
def sekce(kap: str, sek: str, lang: str = "cs", legacy: bool = False, u: dict | None = Depends(security.optional)):
    r = prirucka.sekce(kap, sek, _lang(lang), legacy)
    if not r:
        raise HTTPException(404, "sekce nenalezena")
    return r


@router.post("/kalkulacka")
def kalkulacka(body: dict, u: dict | None = Depends(security.optional)):
    """Multiclass kalkulačka – jen výpočet, nic se neukládá (dostupné i hráčům)."""
    return prirucka.kalkulacka(body or {})
