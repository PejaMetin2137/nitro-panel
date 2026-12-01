# Nitro Panel

Panel do prowadzenia sklepu LEGO, finansów i budżetu. Jedna strona HTML, dane w chmurze (Supabase), dostęp tylko po zalogowaniu.

- `index.html` – gotowa aplikacja (to otwiera GitHub Pages)
- `src/` – kod źródłowy podzielony na części; `./build.sh` składa z nich `index.html`
- `supabase.sql` – tabela i reguły bezpieczeństwa do wklejenia w Supabase

W repozytorium nie ma żadnych danych finansowych – są tylko w bazie, chronione logowaniem i regułami RLS.
Klucz `sb_publishable_…` w kodzie jest kluczem publicznym (tak ma być).

Tryb bez chmury do testów: dopisz `?lokalnie` do adresu.
