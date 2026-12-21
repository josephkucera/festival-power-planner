# Festival Power Planner

Webová aplikace pro plánování elektrického zapojení na kávovém festivalu: půdorys, přípojky,
rozvaděče, spotřebiče, kabelové větve, kontrola zatížení a seznam potřebných kabelů.

> **Upozornění:** Nástroj je pouze pomůcka pro plánování. Nenahrazuje revizi elektrického
> zařízení ani posouzení kvalifikovaným odborníkem. Všechny hodnoty v katalogu (zejména nosnost
> kabelů) jsou orientační a je nutné je ověřit.

## Co umí

- nahrání půdorysu (obrázek nebo PDF, výběr stránky, výřez oblastí) a kalibrace měřítka,
- rozmístění přípojek, rozvaděčů a spotřebičů z knihovny typů,
- kreslení kabelů, výpočet délek a výběr standardních kusů (včetně ručního přepsání),
- rozpoznání zdí z půdorysu (s ručním doplněním zdí a průchodů) a automatické vedení kabelů
  nejkratší cestou kolem zdí,
- kontrola přetížení, jističů, symetrie fází a úbytku napětí,
- mobiliář (nůžkové stany, stoly a další typy z katalogu) ve skutečné velikosti, v samostatném
  režimu a vrstvě, se soupisem kusů,
- seznam kabelů a mobiliáře s exportem do CSV, uložení a otevření projektu,
- tisk / PDF: plán na samostatné straně A4–A1 na šířku, nebo rozdělený na listy A4 k slepení,
  s volbou vrstev; za ním kontrola zapojení a seznamy,
- automatické ukládání rozpracovaného projektu v prohlížeči,
- úprava katalogu (konektory, kabely, standardní délky, jističe, parametry výpočtů, mobiliář),
- zpět / znovu a klávesové zkratky (nápověda pod tlačítkem **?**).

Katalog i knihovna typů spotřebičů se ukládají v prohlížeči a jsou společné pro všechny projekty.
Soubor projektu obsahuje i použité položky katalogu a typy spotřebičů, takže ho lze otevřít na
jiném počítači.

## Vývoj

Požadavky: Node.js 22+.

```sh
npm install
npm run dev        # vývojový server
npm run lint       # ESLint + Prettier
npm run typecheck  # TypeScript
npm test           # Vitest
```

## Struktura

- `src/domain/` – doménová logika (model, výpočty, validace), bez závislosti na UI
- `src/catalog/` – katalog konektorů, kabelů a standardních délek
- `src/ui/` – komponenty a plátno
- `src/state/` – stav aplikace
- `tests/` – testy doménové logiky
