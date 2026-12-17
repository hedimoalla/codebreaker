# Licence of the word lists

The MIT licence at the root of this repository does **not** cover the lists in this folder.

| File | Licence | Built from |
| --- | --- | --- |
| `en.valid.txt` | Public domain | ENABLE |
| `en.common.txt`, `en.daily.txt` | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [FrequencyWords](https://github.com/hermitdave/FrequencyWords) by Hermit Dave, filtered with ENABLE |
| `fr.valid.txt`, `fr.common.txt`, `fr.daily.txt` | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | [Lexique 3.83](http://www.lexique.org) by Boris New, Christophe Pallier and colleagues |

The database built from these lists (`src/data/words.sqlite`) and the daily word pool in
`supabase/migrations/` carry the same CC BY-SA 4.0 terms for the words taken from them.

What was changed from the sources is described in `scripts/curate-wordlists.js` and on the
game's Credits page (`src/credits.html`).
