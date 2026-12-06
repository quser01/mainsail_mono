# Tema Monolith v3 (EM Racing) per Mainsail

Lo stesso aspetto del tema monolith-v3 di KlipperScreen, portato su Mainsail.

## Cosa c'e'

- **Tema "Monolith v3 (EM Racing)"** nell'elenco dei temi (Impostazioni, Interfaccia):
  nero e giallo, pannelli e pulsanti in rilievo con la luce da in alto a sinistra,
  angoli dei pulsanti da 1.5em, pulsante premuto che si abbassa e si accende di giallo,
  carattere Chakra Petch semi-grassetto e corsivo (non nella console, nell'editor e nei campi).
- **Grafico temperature a fasce**: con questo tema ogni sensore ha la sua fascia con la sua
  scala, stretta attorno ai suoi valori e all'obiettivo. Da 6 sensori in su le fasce vanno su
  due colonne. Nome, valore attuale e obiettivo sono scritti nella fascia.
- **Linea graduale** per stepper, MCU, EBB e Pi: media degli ultimi 30 secondi, come su
  KlipperScreen, per non vedere picchi a ogni scalino di mezzo grado.
- **Colori dei sensori dal nome**: ugello arancio, piatto azzurro, MCU viola, EBB giallo,
  Beacon verde, gli altri in ordine. Un colore scelto a mano in Mainsail resta quello.
- Con gli altri temi Mainsail resta com'e' (grafico normale, colori normali).

File toccati:

| File                                           | Cosa                                                        |
| ---------------------------------------------- | ----------------------------------------------------------- |
| `src/store/variables.ts`, `src/store/types.ts` | il tema e le sue opzioni `chartLanes` e `chartColors`       |
| `public/css/themes/monolith-v3.css`            | lo stile                                                    |
| `public/fonts/chakra-petch/`                   | il carattere, con la sua licenza libera SIL OFL (`OFL.txt`) |
| `src/plugins/tempChartLanes.ts`                | regole delle fasce: scala, media, posizione, colori         |
| `src/components/charts/TempChart.vue`          | il grafico a fasce                                          |
| `src/store/printer/tempHistory/`               | colori del tema per i sensori nuovi                         |
| `tests/plugins/tempChartLanes.spec.ts`         | test                                                        |
| `scripts/mock-moonraker.mjs`                   | stampante finta per provare senza stampante                 |

## Provare sul PC, senza stampante

Serve Node.js 20 o piu' recente. Nella cartella del progetto, in PowerShell:

```powershell
npm ci
```

Crea il file `.env.development.local` (non va nel commit) con queste righe, cosi' l'anteprima
parla con la stampante finta e mai con quella vera:

```
VUE_APP_HOSTNAME=127.0.0.1
VUE_APP_PORT=7125
VUE_APP_PATH="/"
```

Poi, in due finestre di PowerShell:

```powershell
node scripts/mock-moonraker.mjs
```

```powershell
npm run serve
```

e apri http://localhost:8080. La stampante finta sta stampando, con ugello, piatto, MCU, EBB36,
Beacon e quattro stepper. Ascolta solo sul PC (127.0.0.1) e non salva nulla.

Test: `npm run test:unit`. Controlli: `npm run lint`.

## Installare sul Raspberry (lo fa una persona)

Attenzione prima di iniziare:

- Mainsail sul Raspberry viene sostituito da questa versione. Se poi aggiorni Mainsail da
  Mainsail stesso (Macchina, Aggiornamenti), torna la versione ufficiale senza tema.
  Per tenerlo serve pubblicare le versioni sul proprio fork e cambiare in `moonraker.conf`
  la sezione `[update_manager mainsail]` (`repo:` del fork). Da decidere a parte.
- Klipper, Moonraker, printer.cfg e le impostazioni di Mainsail (salvate in Moonraker) non
  vengono toccati.

1. Sul PC, nella cartella del progetto, crea i file da copiare:

```powershell
npx vite build
```

```powershell
Compress-Archive -Path dist\* -DestinationPath mainsail-monolith.zip -Force
```

2. Con MobaXterm trascina `mainsail-monolith.zip` nella cartella `/home/biqu` del Raspberry.

3. Nel terminale del Raspberry, un comando alla volta (il primo tiene da parte l'originale):

```
mv ~/mainsail ~/mainsail-originale
```

```
mkdir ~/mainsail && unzip -q ~/mainsail-monolith.zip -d ~/mainsail
```

```
cp ~/mainsail-originale/config.json ~/mainsail/config.json
```

Se `unzip` non c'e': `sudo apt install unzip` (chiede la password, la scrivi tu nel terminale).

4. Ricarica Mainsail nel browser (Ctrl+F5). Poi Impostazioni, Interfaccia, Tema:
   "Monolith v3 (EM Racing)", modalita' scura.

Per tornare all'originale:

```
rm -rf ~/mainsail && mv ~/mainsail-originale ~/mainsail
```

## Cosa non e' verificato

- Non e' provato su una stampante vera ne' con un Mainsail installato sul Raspberry: solo sul PC
  con la stampante finta.
- I nomi dei sensori sono quelli di prova (`mcu`, `EBB36`, `beacon_coil`, `stepper_x`...): se in
  printer.cfg sono diversi, la regola dei colori e della linea graduale li riconosce dalle parole
  del nome (stepper, motor, tmc, mcu, ebb, host, rpi, pi, cpu).
- In modalita' fasce non c'e' la finestrella con i valori al passaggio del mouse: i valori
  sono scritti in ogni fascia.
- La modalita' chiara non e' curata: il tema e' pensato per la modalita' scura.
