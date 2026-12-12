# Korki Studio — środowisko pisania pracy inżynierskiej

Jedna aplikacja desktopowa (Rust + Tauri 2) zoptymalizowana pod monitor panoramiczny (21:9 / 32:9),
do pisania pracy o kongestii ruchu drogowego.

## Co jest w środku

| Panel | Funkcje |
|---|---|
| 📄 **Dokument** (jak Word) | strona A4, Times New Roman 12 pt, interlinia 1,5, marginesy pod oprawę; style rozdziałów; automatyczna numeracja rysunków, tabel i wzorów (np. *Rys. 4.2*); spis treści; licznik słów i stron znormalizowanych (1800 zn.); eksport do **.doc** (otwiera się w Wordzie) i HTML; druk / PDF |
| 📊 **Arkusz** (jak Excel) | formuły z polskimi i angielskimi nazwami (`=ŚREDNIA(B2:B20)`, `=SUMA`, `=JEŻELI`, `=WSP.KORELACJI`, `=NACHYLENIE`, `=MEDIANA`, `=ODCH.STANDARDOWE`…), przecinek dziesiętny i średnik jak w polskim Excelu; wiele arkuszy; kopiuj/wklej z Excela; import/eksport CSV |
| 📈 **Wykres** | liniowy / punktowy / słupkowy z zakresu arkusza; PNG; wstawianie do dokumentu jako numerowany rysunek |
| 🚦 **Symulacja** (rdzeń w Rust) | model IDM: pierścień (korek „znikąd”, eksperyment Sugiyamy) i odcinek z sygnalizacją; wąskie gardło; diagram czasoprzestrzenny; statystyki k, q, v, strata czasu, LOS; **wykres podstawowy q(k)** liczony serią symulacji; eksport przebiegu do arkusza i obrazu do dokumentu |
| 🗺 **Mapa** | OpenStreetMap (3 warstwy), wyszukiwanie miejsc, punkty pomiarowe → arkusz, pomiar długości trasy z czasem przejazdu, przycisk „ruch na żywo” (Google Maps z warstwą ruchu) |
| 🧮 **Kalkulatory** | Greenshields, cykl Webstera, strata czasu Webstera + LOS (HCM), kolejka na czerwonym, pojazdy umowne, przeliczenia jednostek, **przepustowość wlotu ronda (Brilon-Wu)**, **skrzyżowanie bez sygnalizacji metodą luk krytycznych (Harders / Siegloch)** ze stratą czasu, kolejką 95% i LOS |
| 🌊 **CTM** (rdzeń w Rust) | model transmisji komórkowej Daganzo: popyt ze szczytem, incydent/zwężenie, mapa gęstości w przestrzeni i czasie z falami uderzeniowymi, strata czasu [poj·h], długość zatoru, prędkości fal policzone analitycznie |
| ✅ **Zadania**, 📚 **Bibliografia** | lista zadań z terminami i notatki; bibliografia (uproszczony PN-ISO 690) z przyciskiem „cytuj” i wstawianiem listy do pracy |
| 🔗 **SUMO** | wykrywanie instalacji Eclipse SUMO i uruchamianie `sumo` / `sumo-gui` z pliku `.sumocfg`; linki do narzędzi i danych (GDDKiA GPR, OSM, Overpass…) |
| 📸 **Slajdy → PDF** | zdjęcia slajdów z wykładu (galeria lub aparat): automatyczne wykrycie krawędzi, ręczna korekta narożników (lupa), prostowanie perspektywy, kadr 16:9 / 4:3 / A4, wyrównanie oświetlenia i biel tła, kolejność/obrót/usuwanie, zapis do PDF albo wstawienie do pracy jako rysunki; zdjęcia pamiętane między uruchomieniami, wszystko liczone lokalnie |
| ♫ **Odtwarzacz** | mały widżet w rogu (przeciągany, zwijany): pliki lokalne lub radio internetowe; Ctrl+Alt+Spacja = pauza |
| 🍅 **Pomodoro**, zegar, motyw jasny/ciemny, presety układu (Pełny / Pisanie / Analiza), przeciągane granice paneli, maksymalizacja panelu (Esc wraca) |

Projekt zapisuje się automatycznie (autozapis) oraz przyciskiem **💾 Zapisz / Ctrl+S** do
`~/Dokumenty/PracaInzynierska/projekty/<nazwa>.json` (z kopią `.bak`). Eksporty trafiają do
`~/Dokumenty/PracaInzynierska/eksport/`.

## Gotowe pliki (GitHub Actions)

Każdy push do gałęzi `main` uruchamia workflow **Budowa aplikacji**, który buduje:
* **Android** — `KorkiStudio.apk` (artefakt `KorkiStudio-android`),
* **Windows** — instalator `.exe` (NSIS) i `.msi` (artefakt `KorkiStudio-windows`).

Pliki pobierzesz w zakładce **Actions** → ostatnie uruchomienie → *Artifacts*.

### Stały klucz podpisu APK (zalecane)

Bez sekretów każde budowanie podpisuje APK nowym, jednorazowym kluczem — wtedy aktualizacja wymaga
odinstalowania poprzedniej wersji. Aby aktualizacje instalowały się „na wierzch”, wygeneruj klucz raz:

```bash
keytool -genkeypair -keystore korki.jks -alias korki -keyalg RSA -keysize 2048 -validity 10000
base64 -w0 korki.jks   # na Windows: certutil -encode korki.jks korki.b64
```
i dodaj w *Settings → Secrets and variables → Actions* trzy sekrety:
`ANDROID_KEYSTORE_B64` (zawartość base64), `ANDROID_KEYSTORE_PASSWORD`, `ANDROID_KEY_ALIAS` (`korki`).

### Android — co działa inaczej

* Układ mobilny: jeden panel na ekranie i dolny pasek nawigacji (Dokument, Arkusz, Wykres, Symulacja, Mapa, Narzędzia).
* Eksport (PDF, .doc, CSV) otwiera systemowe okno „Zapisz jako” — wybierasz folder (np. Pobrane, Dysk Google). Projekty zapisują się w `Documents` lub `Download/PracaInzynierska`; gdy system na to nie pozwala, aplikacja proponuje zapis kopii w wybranym miejscu.
* **SUMO nie działa na telefonie** (to program desktopowy). Symulator IDM i CTM działają, bo liczy je wbudowany rdzeń Rust.
* Druk/PDF zależy od WebView — na telefonie wygodniej wyeksportować `.doc` i otworzyć go w Wordzie lub Dokumentach Google.

## Uruchomienie

### 1. Wymagania (jednorazowo)

* **Rust**: https://rustup.rs
* **Windows 10/11**: „Microsoft C++ Build Tools” (Visual Studio Installer → *Desktop development with C++*). WebView2 jest już w systemie.
* **Linux (Ubuntu/Debian)**:
  `sudo apt install libwebkit2gtk-4.1-dev libgtk-3-dev librsvg2-dev libssl-dev build-essential`
* **macOS**: `xcode-select --install`
* Tauri CLI: `cargo install tauri-cli --version "^2"`

### 2. Start w trybie deweloperskim

```bash
cd korki-studio/src-tauri
cargo tauri dev
```

### 3. Instalator (.msi / .exe / .deb / .AppImage / .dmg)

```bash
cd korki-studio/src-tauri
cargo tauri build
```
Gotowy instalator: `src-tauri/target/release/bundle/`.

Podgląd interfejsu bez kompilacji: otwórz `ui/index.html` w przeglądarce (symulator i zapis do folderu działają tylko w aplikacji).

### Testy rdzenia symulacji

```bash
cd src-tauri && cargo test
```

## Struktura

```
ui/                 interfejs (HTML/CSS/JS, bez kroku budowania)
  js/editor.js      edytor dokumentu
  js/sheet.js       arkusz + parser formuł
  js/chart.js       wykresy
  js/sim.js         interfejs symulatora
  js/map.js         mapa (Leaflet + OSM)
  js/tools.js       kalkulatory, zadania, bibliografia, SUMO
  js/player.js      odtwarzacz muzyki
src-tauri/
  src/sim.rs        model IDM, scenariusze, wykres podstawowy (+ testy)
  src/ctm.rs        model CTM (Daganzo) (+ testy)
  src/storage.rs    zapis projektu, eksport, integracja z SUMO
  src/main.rs       komendy Tauri
```

## Uwagi

* Prawdziwego MS Word/Excel nie da się osadzić w aplikacji — edytor i arkusz są wbudowane. Plik `.doc` otwiera się w Wordzie do końcowego formatowania, a CSV w Excelu.
* Współczynniki pojazdów umownych w kalkulatorze są przykładowe — podmień je na wartości z wytycznych, na które powołujesz się w pracy.
* Model IDM: Treiber, Hennecke, Helbing (2000), *Phys. Rev. E* 62, 1805.
