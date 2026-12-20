# Festival Power Planner

Webová aplikace pro plánování elektrického zapojení na kávovém festivalu: půdorys, přípojky,
rozvaděče, spotřebiče, kabelové větve, kontrola zatížení a seznam potřebných kabelů.

> **Upozornění:** Nástroj je pouze pomůcka pro plánování. Nenahrazuje revizi elektrického
> zařízení ani posouzení kvalifikovaným odborníkem. Všechny hodnoty v katalogu (zejména nosnost
> kabelů) jsou orientační a je nutné je ověřit.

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
