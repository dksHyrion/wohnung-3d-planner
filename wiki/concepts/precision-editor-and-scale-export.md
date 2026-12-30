# 2D-Editor-Präzision, Maßband & Maßstabsgetreuer Plan-Export

**Quellen:** [docs/reviews/2026-10-23-externes-review.md](../../docs/reviews/2026-10-23-externes-review.md), [din-and-neufert-standards.md](../../raw/furniture-specs/din-and-neufert-standards.md)  
**Verwandte Konzepte:** [coordinate-system-cm.md](coordinate-system-cm.md), [wall-graph-topology.md](wall-graph-topology.md), [collision-detection.md](collision-detection.md), [app-state-and-views.md](../architecture/app-state-and-views.md)

---

## 1. Interaktives Maßband & Lichte Durchgangsmessung (`measureMath.ts`)

Für die verlässliche Stellprobe benötigt der Planer zwei Formen von Abstandsermittlung: freie Punkt-zu-Punkt-Messung und automatisierte Kante-zu-Kante-Durchgangsbreiten.

### A. Freies 2D-Maßband-Werkzeug (`EditorTool: 'measure'`)
Wird das Maßband in der TopBar aktiviert, erlaubt [`FloorplanCanvas2D.tsx`](../../src/components/editor2d/FloorplanCanvas2D.tsx) das Aufspannen einer dynamischen Messstrecke per Klick:
- **Euklidische Distanz & Deltas:**
  $$d = \sqrt{(x_2 - x_1)^2 + (z_2 - z_1)^2}, \quad \Delta x = |x_2 - x_1|, \quad \Delta z = |z_2 - z_1|$$
- **Visuelle Repräsentation:** Gestrichelte Bemaßungslinie (`#818cf8`), End-Ticks, Kreis-Ankerpunkte und ein zentriertes Bemaßungs-Badge mit Formatierung `formatMeasureDimension(d)` (z. B. `185,0 cm (1,85 m)`).

### B. Kante-zu-Kante-Minimaldistanz (Separating Axis Theorem)
Herzkern für realistische und professionelle Stellproben ist die Durchgangsprüfung zwischen zwei Möbelstücken (`computeFurnitureClearanceCm`) und zu Wänden (`computeFurnitureToWallDistanceCm`):
- Evaluiert alle Teil-Polygone aus `layoutFurnitureParts(item)` (Tischplatte + Stühle, Ecksofa-Chaiselongue, Bett + Nachttische) unter Berücksichtigung der individuellen Y-Drehung (`rotationYDeg`).
- Führt eine Überlappungsprüfung via **Separating Axis Theorem (SAT)** auf allen 4 Kanten-Normalen jedes Teil-Polygons durch.
- Bei Überlappung ist der Abstand $0.0\text{ cm}$.
- Bei Disjunktheit wird der exakte Minimalabstand aller 4 Eckpunkte von Poly A zu den 4 Liniensegmenten von Poly B (und umgekehrt) analytisch bestimmt:
  $$d_{\min}(P, AB) = \|P - \text{proj}_{AB}(P)\|$$
- Im Inspector (`InspectorSidebar.tsx`) werden unter **„📏 Lichte Durchgänge & Abstände“** automatisch die minimalen Durchgangsbreiten zu den nächsten 3 Möbeln sowie der Abstand zu den nächsten 2 Wänden in Zentimetern live ausgewiesen.

### C. Drag-Transaktionen im Verlaufsspeicher (`recordHistory: false`)
- Beim Ziehen von Ecken (`moveCorner`), Möbeln (`moveFurniture`) oder Teppichen (`moveRug`) in 2D (`FloorplanCanvas2D.tsx`) und 3D (`Scene3D.tsx`, `FurnitureMesh3D.tsx`, `RugMesh3D.tsx`) wird zu Beginn der Ziehgeste einmalig `pushUndoSnapshot()` aufgerufen und während `PointerMove` mit `{ recordHistory: false }` verschoben, sodass der 30-Schritte-Ringpuffer nicht durch Zwischenpositionen geflutet wird.

### D. Ehrliche 2D-Architektursymbole im Editor & SVG-Export
- Sowohl der 2D-Editor (`FloorplanCanvas2D.tsx`) als auch der maßstabsgetreue Planexport (`planSvgExport.ts`) zeichnen Mehrteil-Möbel über `layoutFurnitureParts(item)` statt als generische Klotz-Rechtecke (Esstisch mit Stuhlsymbolen, L-Ecksofa, Bett mit Kopfteil/Kissen/Nachttischen sowie ausgeklappte BoConcept Osaka Schlafcouch).

---

## 2. 2D-Editor-Präzision & Fangraster (`wallMath.ts`)

### A. 90°-Orthogonal-Winkelfang (`snapAngleToOrthogonal`)
Beim Zeichnen von Wänden rastet die Führungslinie automatisch auf die 4 orthogonalen Hauptachsen ($0^\circ, 90^\circ, 180^\circ, 270^\circ$) ein:
- Einrastkorridor: Schwellenwert $\Delta \alpha \le 5^\circ$ (also $85^\circ$–$95^\circ \to 90^\circ$, $175^\circ$–$185^\circ \to 180^\circ$, etc.).
- **Shift-Lock:** Halten der `Shift`-Taste erzwingt die Orthogonalität unabhängig vom Winkel.
- **Visuelles Feedback:** Eingerastete Wandlinien färben sich im 2D-Editor leuchtend grün (`#10b981`), um dem Planer die exakt rechtwinklige Geometrie unmittelbar zu signalisieren.

### B. Konfigurierbares Fangraster (`snapValueToGrid`)
- Unterstützt Rasterweiten von `1 cm`, `5 cm`, `10 cm` und `25 cm` (Standard: `5 cm`).
- Alle Wand- und Eckpunkt-Koordinaten werden auf ganzzahlige Vielfache der aktiven Rasterweite gerundet:
  $$\text{snapped} = \text{round}\left(\frac{v}{\text{gridSize}}\right) \times \text{gridSize}$$

### C. Smart Alignment Guides & Kante-an-Kante Möbel-Snapping (`alignmentMath.ts`)
- Beim Verschieben eines Möbels mit aktivem `snapToWallEnabled` rastet `computeFurnitureAlignment` innerhalb von `DEFAULT_FURNITURE_SNAP_THRESHOLD_CM = 8 cm` bündig Kante an Kante (`0 cm` Spalt auf derselben Wand, `kind: 'flush'`) sowie auf Mittelachsen (`kind: 'center'`) und Fluchtkanten (`kind: 'edge'`) im Raum ein.
- Aktive Hilfslinien (`activeAlignmentGuides`) werden im 2D-SVG-Editor und im 3D-Viewport gezeichnet und beim Loslassen der Maustaste via `clearAlignmentGuides()` geleert.

### D. Ehrliche Flächenterminologie & optionale WoFlV bei Dachschrägen
Standardmäßig weisen alle Raumstempel und Exporte wahrheitsgemäß die **„Lichte Innenfläche“ (`netAreaSqM`)** aus (ohne geschätzte Putz- oder Pauschalabzüge). Erst wenn an mindestens einer Wand explizit eine **Dachschräge (`RoofSlope`)** gepflegt wird, berechnet [`roofSlopeMath.ts`](../../src/core/roofSlopeMath.ts) zusätzlich die **WoFlV-Wohnfläche (`woflvAreaSqM`)** mit exakter `100 %` / `50 %` / `0 %`-Aufschlüsselung (`1,00 m`- und `2,00 m`-Höhenlinien in 2D und im Raum-Inspektor).

---

## 3. Session-Sicherheit: Undo / Redo & LocalStorage-Autosave

### A. Zustand-Verlaufsspeicher (`src/store/history.ts`)
- **Ringpuffer-Stacks:** `undoStack` und `redoStack` speichern tiefe Kopien von Ecken, Wänden, Öffnungen, Möbeln, Teppichen, Raumstempeln und der Unterleger-Lage.
- **Kapazitätsdeckelung:** 30 Schritte (`MAX_HISTORY = 30`).
- **Tastatur:** `Ctrl+Z` macht rückgängig. `Ctrl+Shift+Z` oder `Ctrl+Y` wiederholt.
- Die Kopien enthalten `imageId`, Deckkraft, Sperre und Maße. Sie enthalten keine `data:`-URL und keine `blob:`-URL.
- Bilder, die weder der aktuelle Plan noch Undo oder Redo nennen, werden aus dem Bildspeicher gelöscht.

### B. LocalStorage-Autosave
- Der Plan liegt unter dem Schlüssel `wohnung_autosave`. Geschrieben wird dieselbe JSON-Form wie beim Export, also ohne Pixel.
- **Auslöser:** eine Änderung an Ecken, Wänden, Öffnungen, Möbeln, Teppichen, Raumstempeln oder am Unterleger. Der Text des Plans wird in dem Moment festgehalten. Das Schreiben wartet 400 ms, damit ein Verschieben nicht bei jeder Mausbewegung speichert. Zusätzlich schreiben `beforeunload` und das Verlassen des Tabs in `App.tsx`, auch wenn die Wartezeit noch läuft. Ein Nachladen des Programms schreibt diesen festgehaltenen Text, bevor es den gespeicherten Plan wieder liest.
- Eine reine Ansichtsänderung schreibt nicht. Dazu gehören Auswahl, Kamera, Tageszeit und die Laufwege-Anzeige.
- **Beim Öffnen** liest das Programm den Schlüssel. Liegt nichts darin, bleibt die Beispielwohnung `standard-55`. Wird der Programmspeicher neu erzeugt, liest es den Schlüssel erneut, damit das Beispiel den offenen Plan nicht ersetzt. Ein gespeicherter Plan wird nicht durch das unveränderte Beispiel überschrieben. Der gelesene Stand löscht den Undo-Stapel.
- Schlägt das Schreiben fehl, bleibt der bisherige Plan stehen. Die Leiste zeigt „Der Plan konnte nicht im Browser gesichert werden.“ Ein stilles `console.warn` gibt es an dieser Stelle nicht.
- **Startzustand ohne gespeicherten Plan:** die Beispielwohnung `standard-55`. `empty-room` bleibt eine eigene Vorlage. `plaene/wohnung.json` wird nicht angelegt. Ein abgepauster Grundriss kommt später als JSON ohne Pixel nach `plaene/` und wird über den JSON-Import geladen.
- Dieselbe JSON-Form schreibt das laufende Programm zusätzlich nach `.autosave/plan.json`. Die Datei ist die Sicherung, nicht der abgepauste Grundriss. Liegt im Browser nur die Beispielwohnung, liest das Programm diese Datei. Ein echter Plan im Browser bleibt stehen. Fehlt der Programmdienst, bleibt die Sicherung im Browser.

---

## 4. Maßstabsgetreuer CAD-, DXF-, SVG- & Stücklisten-Export (`planSvgExport.ts`, `dxfExport.ts`, `bomExport.ts`)

Für Bauherren, Vermieter und Handwerker generiert [`planSvgExport.ts`](../../src/core/export/planSvgExport.ts) druckfertige Architektur-Vektordokumente nach DIN 1356, ergänzt durch AutoCAD-DXF (`dxfExport.ts`) und Stück-/Flächenlisten (`bomExport.ts`).

### A. Maßstabs- und Papiermathematik
Da SVG-Dokumente mit Millimeter-Einheiten (`width="297mm"`, `viewBox="0 0 297 210"`) arbeiten, entspricht 1 SVG-User-Unit genau 1 physikalischem Millimeter auf Papier:
- **Maßstab 1:50 (Detailmaßstab):**
  $$k = 0{,}2\text{ mm pro cm} \quad (50\text{ cm Natur} \to 10\text{ mm Papier} = 1\text{ cm Papier})$$
- **Maßstab 1:100 (Übersichtsmaßstab):**
  $$k = 0{,}1\text{ mm pro cm} \quad (100\text{ cm Natur} \to 10\text{ mm Papier} = 1\text{ cm Papier})$$
- Unterstützt DIN A4 (297 × 210 mm) und DIN A3 (420 × 297 mm) in Quer- oder Hochformat.

### B. Architektur-Elemente im SVG-Plan
1. **Gehrungs- und öffnungsgeschnittene Wandpolygone (`wallExportPolygons.ts`):** `computeWallPlanPolygons` zerlegt jede Wand um alle Öffnungsintervalle in auf Gehrung geschnittene `.arch-wall`-`<polygon>`-Segmente mit diagonaler Schraffur (`#arch-wall-hatch`) — ganz ohne überdeckende Weiß-Aussparungen, sodass Bodenpolygone unter Türen sichtbar bleiben.
2. **Öffnungen (5 Bauarten):**
   - Fenster (`arch-window`) als dreilinige Parallelen mit Rahmen und Glasebene.
   - Drehtüren (`arch-door`) und verglaste Balkontüren (`arch-balcony-door`) mit Türblatt und gestricheltem 90°-Aufschlagschwung-Kreisbogen. Im 3D-Bild steht dasselbe Blatt 72° offen in der gewählten Richtung, mit Zarge und Griff.
   - Schiebetüren (`arch-sliding-door`) mit Laufschiene und parallel zur Wand versetztem Schiebeflügel ohne 90°-Schwenkbogen.
   - Offene Wanddurchgänge (`arch-passage`) mit gestrichelten Laibungslinien ohne Türblatt und ohne Schwenkbogen.
3. **Teppiche (`arch-rug`) & 2D-CAD-Möbelsymbole (`arch-furniture`):** Exakt ausgerichtete 2D-Grundrisse anhand von `item.visual` und `layoutFurnitureParts` inklusive architektonischer Symboldetails (`data-cad="*"`: Kopfteil/Kissen/Decke beim Bett, Klosettbecken/Spülkasten, Badewannen-Becken/Ablauf, Duschkreuz, Küchenspüle/Kochfeld, Osaka-Klappfalz).
4. **Außen-Bemaßungsketten, Raumstempel, Plankopf & Maßstabsleiste:** DIN-gerechte Maßlinien (`dimensionMath.ts`), Raumstempel mit lichter Nettofläche (`m²`), Plankopf und Kontrollbalken.

### C. Offline AutoCAD R12 DXF-Export (`dxfExport.ts`) & BOM-Stückliste (`bomExport.ts`)
- **`exportFloorplanDxf`:** Reiner Offline-ASCII-DXF-Generator (`$ACADVER AC1009`, `1 DXF-Einheit = 1 cm`, `dxfY = -z` für ungespiegelte Draufsicht) mit dedizierten Layern (`WALLS`, `OPENINGS`, `FURNITURE`, `RUGS`, `DIMENSIONS`, `TEXT`).
- **`exportFurnitureBomCsv` & `exportFurnitureBomMarkdown`:** Stückliste mit Raumzuordnung (`isPointInRoom`), `isRealFurniture`-Kennzeichnung, Marke/Modell/Artikelnummer, Katalog- vs. Ist-Maßen inkl. Abweichungsmarkierung sowie Netto-/Brutto-/Möbel-Stellflächen- und optionaler WoFlV-Bilanz.

---

## 5. Grundriss-Unterleger (Tracing) & DIN 18040 Ergonomie-Heatmap

### A. Bild-Import & 2-Punkt-Referenzskalierung (`tracingMath.ts`, `overlayImageStore.ts`)
Der Eintrag vom 27.10.2026 beschreibt den früheren Weg, das Bild als Data-URL in den Plan zu schreiben. Seit dem 28.10.2026 gilt der Bildspeicher.

- **Formate:** PNG, JPEG, WebP, SVG.
- **Pixel:** IndexedDB, Datenbank `wohnung-planer`, Store `overlay-images`. Fehlt IndexedDB, hält ein Speicher im Modul das Blob für diese Sitzung.
- **Verkleinerung:** die längere Kante wird auf 1920 px begrenzt (`fitSize`). Fotos werden JPEG mit Qualität 0,82. SVG unter 400 KB bleibt SVG. Größeres SVG wird gerastert. Ohne `document` bleibt die Originaldatei liegen.
- **Im Plan:** `BackgroundImageOverlay.url` ist zur Laufzeit eine kurze Blob-Adresse. `imageId` zeigt auf die Pixel. Export, Undo und `wohnung_autosave` speichern Lage, Maß, Deckkraft, Sperre und `imageId`.
- **Alter Import:** eine eingebettete Data-URL wird in den Bildspeicher gelegt und danach nur noch über `imageId` geführt. Beim Laden holt der Store das Blob und setzt die Blob-Adresse neu.
- **Fehler beim Dateiwählen:** der bisherige Plan bleibt. Die Leiste zeigt „Das Grundrissbild konnte nicht gespeichert werden.“
- **2-Punkt-Kalibrierung (`calculateScaleFromReference`):**
  Der Planer wählt zwei bekannte Referenzpunkte im Bild (z. B. eine 400 cm lange Außenwand oder ein 90 cm breites Türmaß) und gibt das reale Zentimeter-Maß ein:
  $$d_{\text{pixel}} = \sqrt{(x_2 - x_1)^2 + (z_2 - z_1)^2}, \quad s_{\text{cmPerPixel}} = \frac{d_{\text{realCm}}}{d_{\text{pixel}}}$$
  $$\text{widthCm} = \text{naturalWidthPx} \times s_{\text{cmPerPixel}}, \quad \text{heightCm} = \text{naturalHeightPx} \times s_{\text{cmPerPixel}}$$
- **Floating Toolbar (`BackgroundOverlayControls.tsx`):** Deckkraft (10%–100%), Sperren/Entsperren (`locked`), Sichtbarkeit (`visible`), 2-Punkt-Kalibrieren und Löschen.

### B. Ergonomie-, Laufwege- & Engstellen-Engine (`ergonomicsEngine.ts`)
Analysiert alle Engstellen und Durchgangsbreiten nach DIN 18040 / Neufert:
- Untersucht Möbel $\leftrightarrow$ Möbel und Möbel $\leftrightarrow$ Wand via Separating Axis Theorem (SAT).
- Filtert Wandanschläge ($\le 5\text{ cm}$) und vertikal gestapelte Möbel aus.
- **DIN 18040 Ampel-Klassifizierung:**
  - $< 60\text{ cm}$: Kritische Engstelle (Rot `#ef4444`, `⚠️ X cm`)
  - $60\dots90\text{ cm}$: Warnung / Eingeschränkter Durchgang (Amber `#f59e0b`, `⚡ X cm`)
  - $90\dots120\text{ cm}$: Optimaler barrierefreier Hauptweg (Grün `#10b981`, `✓ X cm`)
- **Visualisierung:**
  - **2D:** Gestrichelte Linien und kontraststarke Pill-Badges im SVG-Canvas (`pointer-events: none`).
  - **3D (`PassageClearance3D.tsx`):** Flache Bodenstreifen ($Y = 0.4\text{ cm}$, `depthWrite={false}`) und 3D `<Html>` Badges.
  - **Wann gerechnet wird:** `setWithCollisions` aktualisiert `collisionReports` (referenzstabilisiert über `stabilizeCollisionReports`) und berechnet bei aktiver Heatmap `passageReport` sowie `ergonomicsScorecard` für das aktive Geschoss (`activeLevelId`) über `sharedErgonomicsWorkerClient` (mit Berechnung im Hauptthread, wenn es keinen Worker gibt oder er ausfällt; Standarddistanz `DEFAULT_MAX_PASSAGE_DISTANCE_CM = 120` in `ergonomicsEngine.ts`). Ist die Heatmap aus, bleiben `passageReport` und `ergonomicsScorecard` `null`, und laufende Worker-Aufträge werden abgebrochen.
  - **Anzeige:** `FloorplanCanvas2D`, `PassageClearance3D` und die TopBar lesen nur dieses Ergebnis. Sie rufen `evaluatePassageClearances` nicht selbst auf.
  - **TopBar:** Die Taste heißt „Laufwege“. Die Zahl kritischer Engstellen steht daran, sobald die Heatmap an ist und der Bericht welche enthält.

---

## 6. 3D-/AR-Export, URL-Snapshot-Sharing & Varianten-Ghost-Diff (`Sprint 7`)

### A. `.glb` & `.usdz` (AR Quick Look) Export (`scene3dExport.ts`)
- **Maßstabs-Konversion (`CM_TO_METERS_SCALE = 0.01`):** Da die Szene global in Zentimetern (`1 Unit = 1 cm`) rechnet, glTF und Apple AR Quick Look (`.usdz`) jedoch Meter erwarten, klont `prepareExportSceneGroup` die `exportable-architecture-root`-Gruppe in `Scene3D.tsx` und skaliert sie einheitlich auf `0.01`.
- **Material- & Helper-Bereinigung:** Unsichtbare Raycast-Boxen, Editor-Overlays (`userData.exportIgnore === true`), Linien-Helfer sowie Lichter/Kameras werden entfernt; Nicht-`MeshStandardMaterial`-Materialien werden temporär in `MeshStandardMaterial` überführt, damit `USDZExporter` warnungsfrei exportiert.

### B. Komprimierter URL-Hash-Snapshot (`urlSnapshot.ts`) & Schutz des eigenen Plans (`autosave.ts`)
- **`encodeFloorplanToUrlHash` / `decodeFloorplanFromUrlHash`:** Serialisiert `FloorplanData` ohne nicht-portable `backgroundImage`-Referenzen mittels Browser-`CompressionStream('gzip')` + Base64URL (`#plan=gz:...`, mit `#plan=b64:`-Fallback) bis `DEFAULT_MAX_SHARE_HASH_LENGTH = 32768`.
- **Boot-Verhalten & Schutz des eigenen Plans (`createAppPersistenceController` in `src/store/autosave.ts`):** Enthält `window.location.hash` beim Start einen gültigen `#plan=...`-Parameter, wird das Autosave zunächst pausiert. Existiert bereits ein eigener gespeicherter Plan (in `localStorage` oder `.autosave/plan.json`), wechselt die Sitzung in den `shared-protecting`-Modus mit `SharedPlanBanner`: Autosave bleibt pausiert, *„Geteilten Plan übernehmen“* sichert den eigenen Plan zuvor unter `wohnung_autosave.before_shared` und entfernt den Hash, während *„Zurück zu meinem Plan“* den eigenen Plan wiederherstellt und den Hash bereinigt. Existiert noch kein eigener Plan (`shared-direct`), wird ab der ersten Bearbeitung normal gespeichert und der Hash entfernt.
- **Vorherigen eigenen Plan wiederherstellen (`handleSwapWithBackupPlan`):** tauscht den aktuellen Plan gegen die Sicherung unter `wohnung_autosave.before_shared`. Solange ein geteilter Plan den eigenen schützt, ist der Knopf ausgeblendet und der Tausch gesperrt, sonst ginge der eigene Plan verloren.

### C. Visueller Varianten-Ghost-Diff (`layoutVariants.ts`)
- **`computeVariantDiff`:** Vergleicht aktiven Grundriss und gewählte `ghostVariantId` (`variantSlice.ts`) nach Objekt-IDs (`ghostOnlyFurniture`, `activeOnlyFurniture`, `movedFurniture` mit `distanceCm` und `deltaRotDeg`, sowie Teppiche).
- **2D/3D-Darstellung:** `VariantGhostLayer` in `FurnitureAndOverlaysLayers.tsx` (gestrichelte violette Umrisse + Delta-Pfeile) und `GhostVariantOverlay3D` in `Scene3D.tsx` (außerhalb der Export-Gruppe).

---

## 7. Strukturierter Grundriss-Import (`Sprint 11`: DXF / SVG / Apple RoomPlan)

- **Wandgraph-Normalisierung (`src/core/import/importTopology.ts`):** `buildWallGraphFromSegments` verschmilzt nahe Endpunkte (`weldToleranceCm`), filtert Segmente `< 10 cm`, ruft `splitCrossingWalls` auf und schiebt den Grundriss in den positiven Arbeitsbereich.
- **Formate (`dxfImport.ts`, `svgImport.ts`, `roomPlanImport.ts`):**
  - **DXF:** Liest `LINE`, `LWPOLYLINE`, `POLYLINE`/`VERTEX` inkl. `$INSUNITS` (`mm`/`cm`/`m`) und Wand-Layer-Priorisierung (`z = -y`).
  - **SVG:** Extrahiert Vektorlinien (`<line>`, `<polyline>`, `<polygon>`, `<rect>`, `<path>` `M/L/H/V/Z`) samt einstellbarem Maßstabsfaktor (`cmPerUnit`).
  - **Apple RoomPlan:** Konvertiert `CapturedRoom`-JSON (`walls`, `doors`, `windows`, `openings`, `objects`) inklusive 4×4-Transform-Matrizen und Meter→Zentimeter-Skalierung in kanonisches `FloorplanData` für `PlanImportDialog.tsx`.
