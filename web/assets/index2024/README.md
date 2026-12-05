# Rejstřík Monster Manual (2025) a Dungeon Master's Guide (2024)

Tyto soubory doplňují katalog o položky, které nejsou v místních datech SRD. Neobsahují statbloky, popisy předmětů ani text pravidel. Úplné znění je v příslušné knize nebo na odkazované stránce D&D Beyond, která může vyžadovat zakoupení knihy.

- Názvy, metadata a odkazy: veřejný katalog D&D Beyond, [Monster Manual](https://www.dndbeyond.com/monsters?filter-source=147) a [Dungeon Master's Guide](https://www.dndbeyond.com/magic-items?filter-source=146). Pokud detail položky uvádí jiný zdroj než knihy v tomto rejstříku, položku nezahrnujeme.
- Odkazy na tištěné strany: [rejstřík netvorů](https://dumbdecision.de/books/xmm/143), [rejstřík pokladů](https://dumbdecision.de/books/xdmg/40a) a bibliografické údaje [5etools](https://github.com/5etools-mirror-3/5etools-src/tree/main/data). Číslo stránky se uvádí jen tam, kde je doložené.
- Varianty netvorů vedené samostatně na D&D Beyond mají samostatné karty. Obecné názvy magických předmětů, jejichž varianty už obsahuje místní SRD, se neopakují. Například Deck of Many Things odpovídá položce Mysterious Deck.

Pravidla obou knih vydává Wizards of the Coast. Tento rejstřík ani jeho ilustrace nepřebírají text či ilustrace z knih a nejsou součástí licence SRD 5.2.1.

`predmety-doplnky.json` obsahuje dodatečné rejstříkové karty z dalších knih, s vlastními českými shrnutími. U starších knih se karty zobrazují pouze po zapnutí **Zobrazit Legacy**. Ilustrace balíčků je společná stylizace, nikoli reprodukce jejich skutečného vzhledu.

`predmety-knihy.json` rozšiřuje rejstřík o položky ověřené ve veřejných seznamech D&D Beyond podle konkrétní knihy. Tištěné strany jsou uvedené jen tam, kde je lze doložit. Když katalog už uvádí novější vydání téže položky nebo jednotlivé varianty rodiny, další rejstříková karta se nepřidává. Společná ilustrace relikvie označuje rejstříkové karty bez vlastní ilustrace.

## Povolání pro D&D 2024

`povolani.json` přidává fakta o samostatných povoláních pro D&D 2024 (5.5e) a samostatně označeném playtestu Psion. Každá karta odkazuje na zdroj a uvádí dostupnost a stav licence. Rok, Hit Die a hlavní atribut se uvádějí jen tam, kde jsou veřejně doložené pro tuto edici; u aktualizace Valda’s Spire of Secrets je rokem rok vydání celé aktualizace. Rejstřík nepřebírá text pravidel.

`povolani-detaily.json` doplňuje vlastní české představení, doložené zdatnosti, názvy schopností podle úrovně a přehled doložených podpovolání. Zdroje jsou v detailech karet. Chybějící údaj se zobrazí jako „neověřeno“; pomlčka v postupu znamená, že doložená tabulka na dané úrovni novou schopnost neuvádí. U Psiona jde o první zveřejněnou verzi UA, ne o směs různých revizí.

`povolani-schopnosti.json` přidává původní česká mechanická shrnutí z doložených vydání. `zaklad` řadí shrnutí podle úrovně a názvu schopnosti. `prehled` uvádí doložené mechaniky z ukázek bez ověřené úrovně, `omezeni` popisuje mezery ve zdroji. V `podtridy` má každé zpracované podpovolání svůj zdroj a řádky ve tvaru `[úroveň, název, shrnutí]`. Jde o dílčí pokrytí, nikoli o úplný přepis knihy. Veřejný přístup ke stránce neznamená oprávnění k přetisku; pro zde použitá shrnutí Mage Hand Press platí [zásady vydavatele](https://magehandpress.com/content-usage-policy/).
