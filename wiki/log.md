# Wiki Audit-Log (`wiki/log.md`)

Chronologisches Append-Only-Protokoll aller Änderungen an der Wissensbasis gemäß [SCHEMA.md](../SCHEMA.md).

---

## [2026-12-30] Fünf kleine Fehler behoben

- **Action:** `BUGFIX`
- **Laufwege-Prüfung:** Fällt der Hintergrund-Worker aus, rechnet `ergonomicsWorkerClient.ts` im Hauptthread weiter. Scheitert die Berechnung selbst, verschwindet die Anzeige „Berechne…“. Beide Aufrufer im Store nutzen dafür `requestErgonomics` (`src/store/ergonomicsRequest.ts`).
- **Geteilter Link mit unbrauchbarem Plan:** `createAppPersistenceController` öffnet den eigenen Plan, statt das Beispiel als geteilten Plan auszugeben.
- **Cutaway-Wände:** Aus- und wieder Einschalten wirkt sofort, auch wenn die Kamera ruht (`LevelGroup3D.tsx`).
- **Hintergrundbild:** Das Nachladen der Pixel gilt nicht mehr als Änderung am Plan und löst kein Speichern aus (`planContentChanged` in `autosave.ts`).
- **Dreh- und Höhengriff in 3D:** Wer den Griff bewegt und vor dem nächsten Bild zurückkehrt, hinterlässt keine kleine Änderung mehr (`Scene3D.tsx`).
- **Prüfung:** 915 Tests in 107 Testdateien und `npm run build` grün. Laufwege, geteilter Link und Cutaway zusätzlich im Browser gegen den alten Stand geprüft.

## [2026-12-29] Zwei Datenverluste behoben, doppelter Code zusammengeführt

- **Action:** `BUGFIX`, `REFACTOR`, `PERFORMANCE`
- **Behobene Fehler:**
  - Der eigene Plan ging verloren, wenn bei geöffnetem geteiltem Plan eine ältere Sicherung wiederhergestellt wurde. Der Knopf ist jetzt ausgeblendet, solange der geteilte Plan den eigenen schützt, und `handleSwapWithBackupPlan` lehnt dann mit `shared-plan-open` ab.
  - Ein eigenes 3D-Modell, das nur noch in einer gelöschten Layout-Variante steckte, war nach „Rückgängig“ weg. `gcCustomModels` berücksichtigt jetzt auch die Varianten in den Undo- und Redo-Schnappschüssen.
- **Leistung 3D:** `Scene3D.tsx` gruppiert jede Objektliste einzeln nach Geschoss. Beim Ziehen von Möbeln bleiben Wände, Böden und Bühne unverändert stehen. Der Kontaktschatten rendert die Sonnen-Schattenkarte nicht mehr mit. Türschwenkbereiche haben eine Hüllbox als Vorprüfung (`doorSwingBox`).
- **Gemeinsame Bausteine statt Kopien:** `buildLevelStaticGeometry` und `enclosingBox` (`collisionEngine.ts`) auch für `freePlacement.ts`, `splitWallInNetwork` (`wallTopology.ts`), `clampOffsetToWall` (`wallGeometry.ts`), `boundsOfPointsXZ` und `normalizeDeg360` (`geometry2d.ts`), `resolveLevelElevationCm` (`levels.ts`), `panViewBox` (`canvas2dMath.ts`).
- **Entfernt:** `adoptPlanFileIfBrowserHasOnlyExample` (die Logik steckt in `createAppPersistenceController`), die Option `recordHistory` von `importJson`, der unerreichbare Kamera-Rückfall ohne Viewport sowie weitere ungenutzte Optionen.
- **Prüfung:** 909 Tests in 107 Testdateien und `npm run build` grün. Alter und neuer Stand liefern für Kollision, Platzierung, Wandteilung, Import, Schattensignatur und Kamera bei Zufallsplänen dieselben Ergebnisse.

## [2026-12-25] Stabilisierung & Feinschliff: 3D-Leistung, 2D-Bedienung, Speichern, Zahlenfelder, Mehrgeschoss & Import/Export

- **Action:** `PERFORMANCE`, `UX`, `PERSISTENCE`, `MULTI_FLOOR`, `IMPORT_EXPORT`, `DOCS`
- **Leistung 3D (`Scene3D.tsx`, `BakedContactShadows.tsx`, `shadowBakeThrottle.ts`, `SceneControllers3D.tsx`, `LevelGroup3D.tsx`, `PostFX3D.tsx`, `FurnitureMesh3D.tsx`, `collisionEngine.ts`, `stabilizeCollisionReports.ts`):**
  - On-Demand-Rendering über `frameloop="demand"` und `DemandRenderController`; gezieltes `invalidate()` u. a. nach Snapshot-Capture (`wohnung-capture-snapshot`).
  - Gedrosselte Kontakt-Schatten in `BakedContactShadows.tsx` mit `ShadowBakeThrottle` (200 ms Cooldown) und deterministischen Signaturen für Boden (`computeFloorShadowSignature`, inkl. Teppichen, Treppen, Haustechnik, Dachschrägen und Ansichtsstatus) und Plinthe (`computePlinthShadowSignature`), sauberer Ressourcen-Freigabe sowie Zustands-Wiederherstellung bei Fehlern.
  - `PostFX3D.tsx` wird per `React.lazy` nur im Schön-Modus geladen (`N8AO_RADIUS_CM = 36`, `halfRes={false}`, `quality="high"`, ohne SMAA); `gl.shadowMap.autoUpdate` pausiert während `OrbitControls`-Drag und aktualisiert sich bei Cutaway-Wechsel.
  - Memoisierung für `FurnitureMesh3D`, `RugMesh3D` und `ArchitecturalFurniture3D` (ignoriert reine Positions-/Rotations-/Snap-Änderungen), stabile Drag-Handler in `Scene3D.tsx`, sauberes Beenden von 3D-Drags und Gizmos über `window` `pointerup`/`pointercancel`/`blur`, `pointermove` mit `buttons === 0` sowie `onPointerMissed`, keine leeren Gizmo-Undo-Snapshots und GLB-Subtree-Freigabe (`disposeObjectSubtree`) nach Maßauslesen im `FurnitureInspector`.
  - Pro-Geschoss-Geometrie-Cache in `collisionEngine.ts` und referenzstabile Kollisionsberichte über `stabilizeCollisionReports.ts`.
- **Bedienung 2D (`keyboardShortcuts.ts`, `freePlacement.ts`, `furnitureLabelLayout.ts`, `canvas2dMath.ts`, `FloorplanCanvas2D.tsx`, `alignmentMath.ts`, `furnitureSlice.ts`, `collisionMessages.ts`):**
  - Neue Tastenkürzel in `src/core/keyboardShortcuts.ts` (und `KeyboardShortcutsDialog.tsx`): Pfeiltasten (`1 cm`, `Shift` `10 cm`, 600-ms-Undo-Bündelung), Drehen (`R` `90°`, `Shift+R` `15°`), Duplizieren (`Ctrl/Cmd+D` für Einzelmöbel und Gruppen), mit Dialog-, Tool- und First-Person-Schutz; `?` schließt die Kürzel-Hilfe nur, wenn genau sie offen ist.
  - Store-Aktion `duplicateFurniture` und Duplizieren-Buttons im Einzel- und Gruppen-Inspektor; lesbare 2D-Möbelbeschriftungen (`furnitureLabelLayout.ts`); Mittelklick-Pan und Zwei-Finger-Touch-Pinch/Pan (`touch-action: none`) beenden sich auch bei `window` `blur` und fehlender mittlerer Maustaste.
  - Kollisionsfreie Neuplatzierung in `src/core/freePlacement.ts`: Sucht im gewählten oder größten Raum unter Berücksichtigung von Treppen, Haustechnik (`fixtures`) und Dachschrägen (`roofSlopes`) in der Reihenfolge `0°` ohne jede Kollision, `90°` ohne jede Kollision, `0°` ohne Körperkollision, `90°` ohne Körperkollision, Schwerpunkt (max. 400 Kandidaten je Drehung) und gibt `rotationYDeg` an die Aufrufer in `InspectorSidebar.tsx` zurück.
  - Eingerastete Möbel bleiben bei `computeFurnitureAlignment` an ihrer Wand; abgekoppelte bzw. vom Träger gelöste Möbel sinken sauber ab (`furnitureSlice.ts`); lokalisierte Kollisionsmeldungen ohne interne Wand-IDs (`collisionMessages.ts`); memoisiertes `FurnitureCatalogSection` und referenzstabiles `useActiveLevelEntities`.
- **Speichern & Session-Sicherheit (`src/store/autosave.ts`, `presetMatch.ts`, `LayoutVariantsSection.tsx`):**
  - `createAppPersistenceController` schützt einen bereits gespeicherten eigenen Plan beim Öffnen geteilter `#plan=...`-Links (`shared-protecting`-Modus, pausiertes Autosave, `beforeunload`-Nachfrage beim Verlassen nach Änderungen, Hinweisbanner zum Übernehmen mit Backup unter `wohnung_autosave.before_shared` inkl. Bestätigung vor Überschreiben einer älteren Sicherung und Fehlerhinweis bei vollem Speicher, sowie Rückkehr zum eigenen Plan inkl. Hash-Bereinigung); der gesicherte frühere Plan lässt sich über das Plan-Menü (`TopBar.tsx`, `handleSwapWithBackupPlan`) wiederherstellen und zurücktauschen.
  - Start-Laden aus `localStorage` oder `.autosave/plan.json` erzeugt weder ungewolltes Autosave noch Undo-Einträge; Bestätigungsdialog beim Preset-Wechsel auf Basis von `presetMatch.ts` (`isPlanEmpty` prüft auch Varianten, Raumnamen, Dachschrägen, Haustechnik, Öffnungen und Zusatzgeschosse); Varianten-Vergleich mit 300-ms-Debounce und Überspringen bei 0 Varianten.
- **Zahlenfelder (`src/components/common/NumberField.tsx`, `InspectorSidebar.tsx`, `LevelManagerSection.tsx`, `TopBar.tsx`):**
  - Einheitliche `NumberField`-Komponente in allen Inspektoren, im Wunschmöbel-Formular, in der Geschossverwaltung und für die Augenhöhe in `TopBar.tsx`: erlaubt Leeren und Komma-Dezimalzahlen, übernimmt bei `Enter`, `Blur`, Stepper, Außen-`pointerdown` oder Unmount und bindet offene Eingaben fest an das ursprüngliche Objekt; `WallInspector`, `FixtureInspector` und `StairInspector` trennen gerundete bzw. abgeleitete Anzeige sauber von bewussten Eingaben (inkl. Zurücksetzen der Stufenanzahl auf Automatik).
  - Feste `key`-Zuordnung mit Objekt-ID an `WallInspector`, Eckpunkt-Abschnitt, `OpeningInspector`, `RugInspector`, `StairInspector`, `FixtureInspector`, `FurnitureInspector` und dem Eigenschaften-Block in `LevelManagerSection.tsx`; Eckpunkt-X/Z lesen beim Übernehmen die aktuelle Gegenkoordinate aus `useFloorplanStore.getState()`.
- **Mehrgeschoss & 3D-Kamera (`CameraController3D.tsx`, `wallSlice.ts`, `wallTopology.ts`, `stairSlice.ts`, `useFloorplanStore.ts`):**
  - Ausgelagerte `CameraController3D.tsx` mit `computeFitCameraView` (Einpassen bei Start, Ansichts-/Preset-Wechsel und Plan-Reloads unter Erhalt des Nutzer-Zooms beim Bearbeiten sowie Nachführung bei geänderter Geschosshöhe auch ohne Geschosswechsel) sowie geschossbezogener `elevationCm`-Ausrichtung für 3D-Drag-Ebene, Gizmos, First-Person-Kamera, WASD-Begehung und Sonnenrichtung.
  - Ergonomie-Worker und Varianten-Vergleich berücksichtigen `levelId` bzw. `levels`/`stairs`; Treppen funktionieren auch auf dem obersten Geschoss und im Einzelgeschoss; `addWallWithCorners` übernimmt die aktive Geschosshöhe; `splitWallAt`, `splitWallsAtCorner` und `splitCrossingWalls` erhalten Haustechnik, Dachschrägen, eingerastete Möbel und klammern Öffnungen; `updateWallLengthCm` klammert Haustechnik.
- **Import/Export (`scene3dReady.ts`, `importTopology.ts`, `planSvgExport.ts`, `svgImport.ts`, `dxfImport.ts`, `PlanImportDialog.tsx`):**
  - `Scene3DReadyReporter` / `scene3dReady.ts`-Handshake stellt sicher, dass 3D-Exporte auf eine bereite Szene warten.
  - Wand-Quad-Kollaps auf eine Mittellinien-Wand in `importTopology.ts`; automatisches Schreiben und Einlesen von `data-cm-per-unit` im SVG-Export/-Import (dateigebunden in `PlanImportDialog.tsx`, ohne den Nutzer-Maßstab für Folgedateien zu überschreiben), Auswertung von SVG-`transform`-Attributen (`translate`, `scale`, `rotate`, `matrix`, verschachtelt) sowie verlustfreier Import fremder SVG-Dateien (Erkennung eigener Exporte über `isOwnExportedSvg`, schlanke `<rect>` ab Seitenverhältnis 3:1 und bis 45 cm Dicke als Mittellinien-Wand mit `Math.max(5, d)`).
- **Dokumentation:** `README.md`, `wiki/log.md` und betroffene Seiten unter `wiki/` mit dem aktuellen Stand abgeglichen.

## [2026-11-18] Sprints 12–14 — Mehrgeschossigkeit, Geschossdecken mit Ausschnitten & Parametrische Treppen

- **Action:** `FEATURE`, `MULTI_FLOOR`, `STAIRS`, `EXPORT`, `ERGONOMICS`
- **Sprint 12 — Multi-Level-Modell (`src/core/levels.ts`, `levelSlice.ts`, `LevelManagerSection.tsx`):**
  - `BuildingLevel` (`EG`/`OG`/`DG`/`UG`, FOK `elevationCm`, `ceilingHeightCm`, `slabThicknessCm`) sowie optionales `levelId` auf allen grundrissgebundenen Entitäten (`DEFAULT_LEVEL_ID = 'level-0'`).
  - `scopeFloorplanToLevel`, `normalizeLevels`, `recomputeLevelElevations`, optionales Kopieren der Außenwände beim Anlegen neuer Geschosse, 2D-Ghost-Below-Unterlage und 3D-Gestapelt/Aktiv/Geist-Modi.
- **Sprint 13 — Parametrische Treppen & Geschossdecken (`src/core/stairsMath.ts`, `src/core/slabMath.ts`, `stairSlice.ts`, `StaircaseMesh3D.tsx`, `StairInspector.tsx`):**
  - `Staircase` (`straight`, `l-shaped`, `u-shaped`) mit DIN-18065-Schrittmaßprüfung (`2s + a`), automatischen Deckenlöchern (`openingPolygonXZ`) in `computeLevelSlabs`, `THREE.ExtrudeGeometry`-Geschossdecken in `Scene3D.tsx` sowie 2D-DIN-Symbolik (`StairsLayer`).
- **Sprint 14 — Geschoss-isolierte Kollision, Cross-Floor-Ergonomie & Exporte:**
  - `collisionEngine.ts` isoliert Wand-/Möbel-/Öffnungsprüfungen je `levelId` und prüft Treppen-/Deckenöffnungsbereiche (`opening-blocked`).
  - `ergonomicsScorecard.ts` seedet Ober-/Untergeschosse über verbindende Treppen (`evaluateErgonomicsScorecard(..., { levelId })`).
  - `planSvgExport.ts`, `dxfExport.ts` und `bomExport.ts` unterstützen `levelId`-Filterung, Treppen-Layer (`STAIRS` / `.arch-stair`) und Geschoss-Aufschlüsselung.

## [2026-11-18] Sprint 11 — Strukturierter Grundriss-Import (DXF / SVG / Apple RoomPlan JSON)

- **Action:** `FEATURE`, `CAD_IMPORT`, `TOPOLOGY`
- **Gemeinsamer Wandgraph-Builder (`src/core/import/importTopology.ts`):**
  - Endpunkt-Verschmelzung (`weldToleranceCm`), Minimal-Wandlängenfilter (`>= 10 cm`), Duplikateliminierung, Koordinatennormalisierung und automatischer X-Schnitt via `splitCrossingWalls`.
- **Format-Parser (`dxfImport.ts`, `svgImport.ts`, `roomPlanImport.ts`):**
  - ASCII-DXF (`LINE`, `LWPOLYLINE`, `POLYLINE`/`VERTEX`, `$INSUNITS` `mm`/`cm`/`m`, `z = -y`).
  - Vektor-SVG (`<line>`, `<polyline>`, `<polygon>`, `<rect>`, `<path>` `M/L/H/V/Z` inkl. Wand-Klassen-/ID-Heuristik).
  - Apple RoomPlan `CapturedRoom`-JSON (`walls[]`, `doors[]`, `windows[]`, `openings[]`, `objects[]` mit 4×4-Transform-Matrix und Möbelkategorie-Mapping).
- **UI (`PlanImportDialog.tsx`, `TopBar.tsx`):**
  - Import-Dialog mit Format-/Einheitenwahl und Live-Vorschau-Statistik vor dem Übernehmen in den Store.

## [2026-11-18] Sprint 10 — WebWorker-Pipeline für Ergonomie 2.0 & Varianten-Vergleich

- **Action:** `FEATURE`, `PERFORMANCE`, `ERGONOMICS`
- **Worker & Stale-Safe Client (`src/core/workers/`):**
  - Dedizierter Vite Module Worker (`ergonomicsWorker.ts` + `ergonomicsWorkerProtocol.ts`) für `evaluatePassageClearances`, `evaluateErgonomicsScorecard` und `compareLayoutVariants`.
  - `createErgonomicsWorkerClient` (`ergonomicsWorkerClient.ts`) mit monotoner `requestId`-Prüfung (Verwerfen veralteter Antworten), `80 ms` Debounce bei Drag-Updates (`recordHistory === false`) und automatischem Synchron-Fallback in Worker-freien Umgebungen (Node/Vitest).
- **Store & Sidebar (`state.ts`, `useFloorplanStore.ts`, `presetSlice.ts`, `ErgonomicsScorecardSection.tsx`, `LayoutVariantsSection.tsx`):**
  - Offloading schwerer 2D-EDT-/C-Space-Berechnungen vom Main-Thread bei aktivem `showPassageHeatmap`, Statusanzeige `isComputingErgonomics` und asynchrone Varianten-Metrik-Berechnung.

## [2026-11-18] Sprint 9 — Seitengetrennte Wandbeläge & Custom-`.glb`-Möbelimport

- **Action:** `FEATURE`, `MATERIALS`, `3D_IMPORT`, `STORAGE`
- **Seitengetrennte Wandbeläge (`src/core/materials/wallFinishes.ts`, `WallMesh3D.tsx`, `WallInspector.tsx`):**
  - `WallFinishType` (`plaster`, `accent-paint`, `wood-slats`, `tile`, `microcement`, `marble`) als `posFinish` / `negFinish` auf `Wall` (inkl. `splitWallsAtCorner`-Vererbung und `planImport.ts`-Sanitizing).
  - Gehrungs- und öffnungsgeschnittene `WallFinishFacePanel`-Meshes in Vollwand- & Cutaway-Ansicht sowie Seiten-Tausch im `WallInspector`.
- **Custom-`.glb`-Möbelimport (`src/core/customModelStore.ts`, `CustomGlbModel.tsx`, `FurnitureInspector.tsx`):**
  - Offline-IndexedDB-Speicher (`wohnung-custom-models`) mit In-Memory-Cache, `GLTFLoader`-Parsing + automatischer Meter→cm-Maßerfassung (`parseGlbSceneAndDimensionsCm`), passgenauer Box-Einpassung (`computeCustomModelFitTransform`) und Garbage Collection (`gcCustomModels`) in `useFloorplanStore.ts`.

## [2026-11-18] Sprint 8 — Multi-Selektion, 2D-Marquee, Gruppen-Transformation & 3D-Gizmos

- **Action:** `FEATURE`, `UX`, `3D_INTERACTION`, `STATE_MANAGEMENT`
- **Gruppen-Mathematik (`src/core/groupTransformMath.ts`):**
  - `computeGroupCentroidXZ`, `rotatePointAroundPivotXZ` und `selectFurnitureIdsInMarquee` (compound-polygon-basiert über `layoutFurnitureParts`).
- **Store & Slices (`state.ts`, `view.ts`, `furnitureSlice.ts`, `useFloorplanStore.ts`, `history.ts`):**
  - `selectedIds: string[]`, `toggleSelectFurniture`, `selectMultipleFurniture`, `moveSelectedFurniture`, `rotateSelectedFurniture`, `removeSelectedFurniture` sowie automatische `selectedIds`-Synchronisation in `setWithCollisions` und `{ recordHistory?: boolean }` in `updateFurniture`.
- **2D / 3D / Sidebar (`FloorplanCanvas2D.tsx`, `FurnitureAndOverlaysLayers.tsx`, `Scene3D.tsx`, `InspectorSidebar.tsx`):**
  - 2D-`Shift+Klick` & `Shift+Drag`-Marquee-Auswahlrahmen samt verlustfreiem Frame-throttled Gruppen-Drag.
  - 3D-Y-Rotations-Ring & vertikaler `elevationCm`-Handle (`furniture-transform-gizmo-3d` mit `userData.exportIgnore = true`), plus Multi-Select-Inspektor-Karte und `Delete`-Gruppenlöschung in `App.tsx`.

## [2026-11-18] Sprint 7 — 3D/AR-Export (`.glb`/`.usdz`), URL-Snapshot-Sharing & Varianten-Ghost-Diff

- **Action:** `FEATURE`, `EXPORT`, `SHARING`, `VARIANTS`
- **3D/AR-Export (`src/core/export/scene3dExport.ts`, `Scene3D.tsx`, `PlanExportDialog.tsx`):**
  - `prepareExportSceneGroup`, `exportSceneToGlb` (`GLTFExporter`) und `exportSceneToUsdz` (`USDZExporter`) mit `CM_TO_METERS_SCALE = 0.01`, Ausschluss von Raycast-/Editor-Overlays (`exportIgnore`) und Material-Normalisierung auf `MeshStandardMaterial`.
- **URL-Snapshot (`src/core/export/urlSnapshot.ts`, `App.tsx`, `TopBar.tsx`, `JsonPlanDialog.tsx`):**
  - Gzip-/Base64URL-Kodierung (`#plan=gz:...` / `#plan=b64:...`) unter Ausschluss von `backgroundImage`, Boot-Priorität vor Autosave/Example-Adoption und Share-Link-Buttons.
- **Varianten-Ghost-Diff (`src/core/layoutVariants.ts`, `variantSlice.ts`, `LayoutVariantsSection.tsx`, `FurnitureAndOverlaysLayers.tsx`, `Scene3D.tsx`):**
  - `computeVariantDiff`, `ghostVariantId` / `setGhostVariantId` sowie 2D-/3D-Ghost-Overlays inkl. Bewegungs-Delta-Linien und Diff-Zusammenfassung.

## [2026-11-17] Paket 3F — Stellproben-Varianten (Layout-Snapshots A/B)

- **Action:** `FEATURE`, `STATE_MANAGEMENT`, `ERGONOMICS`
- **Domänenlogik & Vergleich (`src/core/layoutVariants.ts`):**
  - `LayoutVariant` (`furniture` + `rugs` pro Grundriss) mit `computeVariantMetrics` und `compareLayoutVariants` (Freiflächenquote %, kritische Engstellen, Kollisionen, Scorecard-Note & Empfehlungs-Ranking).
- **Store, Persistenz & UI (`variantSlice.ts`, `LayoutVariantsSection.tsx`, `planImport.ts`):**
  - `saveLayoutVariant`, `switchLayoutVariant` (inkl. automatischem Rücksichern der laufenden Änderungen in die aktive Variante vor dem Umschalten), `renameLayoutVariant`, `deleteLayoutVariant`, Undo/Redo und JSON-Round-Trip.
  - Kompakte Vergleichs-Karten in `InspectorSidebar.tsx` (DE / EN). Damit sind alle Referenz-Pakete `3A–3F` vollständig abgeschlossen.

## [2026-11-17] Paket 3E — Interaktive WASD-Begehung & Sichtachsen-/Blendungs-Check

- **Action:** `FEATURE`, `CAMERA`, `ERGONOMICS`, `LIGHTING`
- **WASD First-Person Navigation (`walkAndSightlines.ts`, `Scene3D.tsx`):**
  - `stepFirstPersonWalk` bewegt Kamera und Orbit-Target synchron entlang der Blick-/Strafe-Achsen auf konstanter Augenhöhe (`cameraEyeLevelCm`), lässt Durchgangsöffnungen (`openingIsWalkthrough`) passieren und gleitet bei schrägem Wandkontakt sauber entlang der Wand.
  - Tastatur-Listener (`WASD` / Pfeiltasten) in `CameraController` aktiv im `first-person`-Modus (mit Eingabefeld-Schutz und `viewer3d.wasdHint`).
- **Blendungs- & Sichtachsen-Analyse (`evaluateWalkAndSightlines`):**
  - Prüft Schreibtische und Monitore (`desk-monitor`, `desk`, `inwerk-masterlift`) gegen Tageslichtöffnungen + Sonnenvektor (`reflection-glare`, `backlight-contrast`) sowie Sitzgruppen-Sichtachsen zu Wandbildern/Medienflächen inkl. Verdeckung durch Wände oder hohe Möbel.
  - Anzeige in `ErgonomicsScorecardSection.tsx` und als farbige 2D-Strahlen in `FurnitureAndOverlaysLayers.tsx`.

## [2026-11-17] Paket 3A — Haustechnik, Anschlüsse, Heizkörper & Versorgungsschächte

- **Action:** `FEATURE`, `MEP`, `COLLISION`, `CAD_EXPORT`
- **Domänenlogik & Kollision (`src/core/mepFixtures.ts`, `collisionEngine.ts`):**
  - `WallFixture` (`radiator`, `socket`, `switch`, `data-outlet`, `water-outlet`, `shaft`) mit automatischer Rauminnenseiten-Auflösung und 3D-OBB-Prüfung (`fixture-blocked`).
  - Semantische Verdeckungs- & Wärmestauprüfung: 30-cm-Wärmestau vor Heizkörpern, verdeckte Lichtschalter/Steckdosen, Erlaubnis von Sanitärmöbeln/Küchen vor Wasseranschlüssen und offenen Schreibtischen vor niedrigen Dosen sowie `evaluateMepDiagnostics` (Steckdosen-Entfernung zu elektrifizierten Möbeln wie *Inwerk Masterlift 2*).
- **2D/3D, Export & UI (`WallFixtureMesh3D.tsx`, `FixtureInspector.tsx`, `WallInspector.tsx`, `ErgonomicsScorecardSection.tsx`, `planSvgExport.ts`, `dxfExport.ts`):**
  - Klickbare 2D-/3D-Darstellung, eigener Inspektor inkl. Wandseitenwechsel, Store-/Undo-/JSON-Integration, SVG-Symbole (`.arch-fixture`) und DXF-Layer `MEP`.

## [2026-11-17] Ausbaustufe Sprints 1–6 & Wiki-Lint: Geometrie, CAD-UX, 3D-Qualität, CAD/BOM-Export, Ergonomie 2.0, Dachschrägen/WoFlV & Playwright E2E

- **Action:** `FEATURE`, `GEOMETRY`, `CAD_EXPORT`, `ERGONOMICS`, `E2E_TESTING`, `LINT`
- **Sprint 1 — Geometrie- & Kollisions-Korrektheit:**
  - Öffnungs-Subsegmente (`computeWallSegmentOBBs`, `computeWallSubSegments`) in `collisionEngine.ts` schließen Fehlalarme in Durchgängen/über Brüstungen.
  - Wandstärken-Änderungen (`updateWallProps` in `wallSlice.ts`) führen gesnappte Möbel samt `attachedToId`-Kindern entlang der Wandnormale mit.
  - Graph-Topologie in `wallMath.ts`: immutables `splitWallsAtCorner`, automatisches `splitCrossingWalls`, einheitliches `geometry2d.ts`, Raum-Löcher (`holes` / `netHoles`) und deterministische Raum-IDs.
  - TypeScript-Strictness: `noUnusedLocals` / `noUnusedParameters` in `tsconfig.json` aktiviert; History-Meldungen über `i18n` lokalisiert.
- **Sprint 2 — 2D-CAD-Performance & UX:**
  - `FloorplanSvg2D` in isolierte Layer (`editor2d/layers/`) mit `React.memo` und `canvas2dMath.ts` (ViewBox-Clamping) zerlegt; `FloorplanCanvas2D.tsx` Fix für `setPointerCapture` auf Wand-Klicks.
  - Interaktive Wandteilung `splitWallAt` (Inspektor & Alt+Klick), Raum-Umbenennung und 2D-Stuhl-/Möbelsymbole.
- **Sprint 3 — 3D-Qualität, Materialehrlichkeit & Kameraführung:**
  - Neutrales Beleuchtungs-Preset (`MOOD_PRESETS.neutral`), ehrliche Augenhöhe (`cameraEyeLevelCm`: 170 cm / 115 cm / manuell, `55°` FOV), Fenster-gekoppelte Sonne (`alignSunWithWindows`) und `showDecor`-Schalter; einheitliche Material- und Render-Qualität über die Möbelmodelle.
- **Sprint 4 — Professioneller CAD- & Stücklisten-Export:**
  - Gehrungs- und öffnungsgeschnittene `.arch-wall`-Polygone (`wallExportPolygons.ts`) mit Schraffurmuster statt Weiß-Aussparungen und `visual`-basierten 2D-CAD-Symboldetails in `planSvgExport.ts`.
  - Offline AutoCAD R12 ASCII-DXF (`dxfExport.ts`, `1 unit = 1 cm`, `dxfY = -z`) und UTF-8-CSV/Markdown-BOM-Stückliste (`bomExport.ts`), integriert in `PlanExportDialog.tsx` und `TopBar.tsx`.
- **Sprint 5 — Ergonomie 2.0 (`ergonomicsScorecard.ts`):**
  - 2D-EDT-Erreichbarkeitsanalyse ab Durchgangstüren, 8-Winkel-C-Space-Lieferwegprüfung um Flurecken, DIN 18040-2 150×150 cm Wendekreis (mit 2D-Overlay), Stuhl-Rückzugsraumprüfung, Klapp-Diff für `pose: 'open'` und Raum-/Wohnungs-Scorecard (`ErgonomicsScorecardSection.tsx`).
- **Sprint 6 — Dachschrägen (WoFlV § 4) & Playwright-E2E:**
  - `RoofSlope` (`roofSlopeMath.ts`), 3D-Höhenkollision (`roof-slope-exceeded`), `RoofSlopeMesh3D.tsx`, 2D-Höhenlinien (`1,00 m` / `2,00 m`), WoFlV-Bilanz in `RoomInspector.tsx` / `bomExport.ts` und JSON/Undo-Integration.
  - Headless-Chromium E2E-Tests (`playwright.config.ts`, `e2e/app.spec.ts`, `npm run test:e2e`) für WebGL-Smoke, 2D-Drag + `clientToWorldCm` + Undo/Redo, SVG-Download und Dachschrägen-Workflow.
- **Wiki-Lint & Hygiene:**
  - `.gitignore` um `test-results/` und `playwright-report/` erweitert; `wiki/index.md`, `wiki/concepts/*`, `wiki/architecture/app-state-and-views.md` und `github-reference-comparison.md` (Paket 3B als umgesetzt eingestuft) synchronisiert.

## [2026-11-12] Refactoring nach Code-Review: Typen, Osaka, Drag, Kollision

- **Action:** `REFACTOR`, `PERFORMANCE`, `I18N`
- `TranslationSchema` wird aus `locales/de.ts` abgeleitet; die von Hand gepflegte Kopie in `types.ts` entfällt. `t()` akzeptiert nur noch gültige `TranslationKey`s (siehe [i18n-subsystem.md](architecture/i18n-subsystem.md)).
- Osaka-Schlafsofa: 2D, 3D und Kollision lesen `osakaSofaBedLayout` und `isOsakaOpen` aus `furnitureShapes.ts`.
- Drag in 2D und 3D schreibt höchstens einmal pro Animation Frame in den Store (`src/core/frameThrottle.ts`).
- Kollision: AABB-Grobprüfung vor OBB/SAT; Ergebnisse unverändert.
- `setWithCollisions` rechnet nur bei geänderten Wänden, Ecken, Öffnungen oder Möbeln neu.

## [2026-11-11] UI-Mehrsprachigkeit (DE / EN), Zero-Dependency i18n-Architektur & GitHub Issue #1

- **Action:** `FEATURE`, `I18N`, `A11Y`, `ACCESSIBILITY`, `ARCHITECTURE`, `COMMUNITY` & `ISSUE_RESOLUTION`
- **Kontext (GitHub Issue #1):**
  - Adressierung von GitHub Issue #1 (`dksHyrion/wohnung-3d-planner#1`) durch `@blender3darchitect`: Vollständige Lokalisierung der Benutzeroberfläche auf Englisch inklusive eines intuitiven Sprachschalters (`DE | EN`) in der Navigationsleiste.
- **Type-Safe i18n Subsystem (`src/i18n/`):**
  - Implementierung eines leichtgewichtigen, autarken i18n-Systems ohne externe Framework-Abhängigkeiten (`types.ts`, `locales/de.ts`, `locales/en.ts`, `i18n.ts`, `useTranslation.ts`).
  - Statische Typprüfung via TypeScript: `TranslationSchema` erzwingt 100 % Key-Parität zwischen `de.ts` und `en.ts` zur Compile-Zeit.
  - Sichere `localStorage`-Persistenz (`'wohnung-3d-planner-lang'`) mit fehlertolerantem Fallback auf Deutsch (`'de'`).
  - Parameter-Interpolation (`{count}`, `{cm}`, `{name}`) und flackerfreie Reaktivität via `React.useSyncExternalStore`.
- **Zustand-Store Synchronisation (`src/store/`):**
  - Erweiterung des Zustand-Stores um `language: Language` und `setLanguage(lang)`.
  - Bidirektionale Kopplung zwischen globalem i18n-Emitter und Store-Zustand.
- **UI-Lokalisierung & `<LanguageSwitch />`:**
  - Neuer barrierefreier Segment-Button `<LanguageSwitch />` in der TopBar (`role="group"`, `aria-label`, `aria-pressed`).
  - Vollständige Übersetzung aller UI-Komponenten:
    - TopBar (Werkzeuge, Ansichtsmodi, Kamera-Presets, Cutaway, Wandsnapping, 3D-Maße, Deko, Konfliktbadge, SVG-/JSON-Aktionen).
    - Atmosphäre & Beleuchtung (`LightingControls.tsx`: Lichtstimmungen, Sonnenstand, Tageszeitslider, Grafikqualität).
    - Alle Dialoge (`KeyboardShortcutsDialog.tsx`, `PlanExportDialog.tsx`, `JsonPlanDialog.tsx`, `MobileNoticeBanner.tsx`).
    - Alle Inspektoren (`InspectorSidebar.tsx`, `WallInspector.tsx`, `RoomInspector.tsx`, `FurnitureInspector.tsx`, `OpeningInspector.tsx`, `RugInspector.tsx`).
    - 2D Hintergrund-Vorlage (`BackgroundOverlayControls.tsx`).
    - Möbelkatalog-Kategorien (`getCatalogCategoryLabel`) und 3D-Modellbezeichnungen (`getFurnitureVisualLabel`).
    - DIN 18040 & Neufert Ergonomie- und Durchgangsbreiten-Diagnosen (`getPassageSeverityLabel`, `formatPassageDescription`).
- **Architektonische Invariante 3B:**
  - Strikt gewahrt: 3D-Modellierung und OBB/SAT-Kollisionsgeometrien hängen ausschließlich von `item.visual` ab, niemals von lokalisierten Benennungen.
- **Dokumentation:**
  - Neues Architektur-Dokument: [`wiki/architecture/i18n-subsystem.md`](architecture/i18n-subsystem.md) angelegt und im Index [`wiki/index.md`](index.md) verlinkt.
- **Test-Integrität & Verifikation:**
  - Neue Testsuiten: `tests/i18n.test.ts`, `tests/storeI18n.test.ts`, `tests/languageSwitch.test.tsx`, `tests/dialogsI18n.test.tsx`, `tests/inspectorsI18n.test.tsx`, `tests/catalogErgonomicsI18n.test.ts`.
  - Gesamtergebnis: **580 Tests in 60 Testdateien** erfolgreich (100 % grün).
  - TypeScript Strictness (`tsc -b`) und Production Build (`npm run build`) fehlerfrei.

---

## [2026-11-03] DX, Test-Hygiene & Zustand-Store Modularisierung (Domain Slices)

- **Action:** `DX`, `TEST_HYGIENE`, `REFACTOR`, `STORE_MODULARIZATION`
- **Vitest Test-Hygiene & R3F Console-Filter:**
  - Erstellung von `tests/setup.ts` und Registrierung via `test.setupFiles` in `vite.config.ts`.
  - Gezielte Filterung von erwarteten React DOM SSR-Warnungen beim Rendern von Three.js/R3F JSX-Primitiven über `ReactDOMServer.renderToStaticMarkup` (`castShadow`, `receiveShadow`, Casing-Meldungen für `<...Geometry />` / `<meshStandardMaterial />`, `useLayoutEffect` auf dem Server).
  - Voller Erhalt aller echten Laufzeitfehler, Test-Assertions und sonstiger DOM-Warnungen; Stderr im gesamten Testrunner von hunderten Zeilen Rauschen auf 0 bereinigt.
- **Store-Modularisierung von `src/store/geometry.ts` in Domain Slices:**
  - Der vormals 1038 Zeilen lange Monolith `src/store/geometry.ts` wurde in vier fokussierte Slices unter `src/store/slices/` zerlegt:
    - `src/store/slices/furnitureSlice.ts` (Möbel-CRUD, Reale Möbel, Katalog-Reset, Hierarchische Objektkopplung via `propagateAttachedChildren`).
    - `src/store/slices/wallSlice.ts` (Wand-Geometrie, Wandlängen-Update, Wandstärke, Ecken-Verschiebung, Öffnungen/Türen/Fenster, Raum-Labels).
    - `src/store/slices/rugSlice.ts` (Teppich-CRUD, Dragging ohne History-Flood, Maßstabsnormalisierung).
    - `src/store/slices/presetSlice.ts` (Grundriss-Presets, DIN 18040 Laufwege-Heatmap Evaluation).
  - `src/store/geometry.ts` fungiert nun als schlanker Typed-Orchestrator (< 50 Zeilen), der alle Slices aggregiert und `propagateAttachedChildren` re-exportiert.
  - 100 % abwärtskompatibel: Bestehende Store-APIs, Schnittstellen und Konsumenten (`useFloorplanStore.ts`) bleiben unverändert.
- **Test-Integrität & Verifikation:**
  - Neuer Unit-Test-Suite: `tests/storeSlices.test.ts` (22 Tests für Slice-Isolation, Mock-Dependencies, Transitive Hierarchie-Propagation und Store-Komposition).
  - Gesamtergebnis: **520 Tests in 54 Testdateien** erfolgreich (100 % grün).
  - TypeScript Strictness (`tsc -b`) fehlerfrei.
  - Production-Build (`npm run build`) erfolgreich in 15.0s.

---

## [2026-10-31] Gesamtrevision, Barrierefreiheit, Community-Standards & Build-Optimierung (Tagesabschluss)

- **Action:** `AUDIT`, `SECURITY`, `UX`, `ACCESSIBILITY`, `COMMUNITY`, `BUILD_OPTIMIZATION`, `LINT` & `TAGESABSCHLUSS`
- **Sicherheits- & Datenschutz-Audit:**
  - Vollständiger Scan des gesamten Repositories auf Secrets, Passwörter, Tokens und persönliche Identifikatoren; Repositorium ist 100 % sauber.
  - Verifikation des Schutzes privater Grundrisse im per `.gitignore` isolierten Ordner `privat/`.
- **Code-Review & Fehlerbehebungen:**
  - Export: Behebung der Schriftkontraste und Linienstärken-Skalierung in `src/core/export/planSvgExport.ts`.
  - Store & Resilienz: Bereinigung des JSON-Imports gegen fehlerhafte Planformate und fehlende `visual`-Keys in `src/store/planImport.ts`.
  - Ergonomie & Geometrie: Präzisierung der Fang- und Wandkontur-Algorithmen.
- **User Experience & Barrierefreiheit (UX):**
  - Neuer barrierefreier Tastaturkürzel-Hilfe-Dialog (`src/components/layout/KeyboardShortcutsDialog.tsx`) mit ARIA-Attributen, Tastenkürzel `?` (`Shift + /`) und TopBar-Icon.
  - Mobil-Hinweisbanner (`src/components/layout/MobileNoticeBanner.tsx`) zur dezenten Information mobiler Besucher (< 850px / Touch), dass der Planer für Desktop-Monitore konzipiert ist, mit Schließungspersistenz via `sessionStorage`.
  - Anpassung der README bezüglich Desktop-Fokus.
- **Open-Source- & Community-Standards:**
  - Erstellung von `CONTRIBUTING.md` mit architektonischen Invarianten (`1 unit = 1 cm`, `EPSILON_CM = 0.05`, `item.visual` Entkopplung, Compound-Kollision, 100 % Offline-First).
  - Erstellung von `SECURITY.md` (Datenschutzgarantien, LocalStorage/IndexedDB-Grenzen, GitHub Security Advisories).
  - GitHub Issue Templates (`bug_report.yml`, `feature_request.yml`, `config.yml`) und Pull-Request-Template (`pull_request_template.md`).
- **Web-Metadaten & Vite Vendor Chunk Splitting:**
  - Eigenes hochauflösendes architektonisches Vektor-Favicon (`public/favicon.svg`) und Social-Preview-Grafik (`public/og-image.png`).
  - Semantische SEO-, Open-Graph- und Twitter-Card-Meta-Tags in `index.html`.
  - Optimierung des Rollup-Bundlings via `manualChunks(id)` in `vite.config.ts`: Aufteilung in `three-core`, `r3f-ecosystem`, `postprocessing`, `react-vendor` und `lucide`.
  - App-Bundle von 582 kB auf 323 kB reduziert, Build-Warnungen auf 0 eliminiert und `chunkSizeWarningLimit: 1000` gesetzt.
- **Test-Integrität & Verifikation:**
  - Neue Tests: `tests/storeKeyboardShortcuts.test.ts`, `tests/keyboardShortcutsDialog.test.tsx`, `tests/mobileNoticeBanner.test.tsx`, `tests/communityStandards.test.ts`, `tests/webMetadataAndChunks.test.ts`.
  - Gesamtergebnis: **495 Tests in 53 Testdateien** erfolgreich (100 % grün).
  - TypeScript Strictness (`tsc -b`) fehlerfrei.
  - Production-Build (`npm run build`) in 15.95s mit 0 Warnungen erfolgreich.
  - Alle Commits sauber auf `origin/main` synchronisiert.


## [2026-10-30] Review-Nachbesserungen zum Öffentlichen Release: Datenschutz, CI-Härtung & Produktions-Build

- **Action:** `REVIEW`, `PRIVACY`, `CI_CD`, `LINT`
- **Datenschutz:** Persönliche Bestelldaten und Händlerangaben aus dem Release-Eintrag entfernt, Verweis auf die nicht versionierte Datei in `privat/` gestrichen, lokale Entwicklerpfade aus allen Plan-/Spec-Dokumenten entfernt. Der Release-Commit wurde bereinigt und per Force-Push ersetzt.
- **CI:** `.github/workflows/ci.yml` mit `permissions: contents: read` und Concurrency-Gruppe gehärtet.
- **Assets:** Vorschau-SVG wird nicht mehr von einem Test, sondern per `npm run docs:assets` ([`scripts/generate-doc-assets.ts`](../scripts/generate-doc-assets.ts)) erzeugt; `npm test` schreibt nicht mehr ins Repository.
- **Produktions-Build:** `src/store/planFile.ts` überspringt `/api/plan` außerhalb des Vite-Dev-Servers (kein 404 mehr auf GitHub Pages); neuer Test `tests/planFileProduction.test.ts`.
- **Typsicherheit:** Alle `any` in `Scene3D.tsx` durch Typdeklarationen ersetzt (`Window.__DEBUG_THREE__`, `OrbitControlsLike`, `CustomEvent`); `src/vite-env.d.ts` ergänzt.
- **Prüfung:** `tsc -b` fehlerfrei, `vitest run` 454 Tests in 45 Testdateien grün.

## [2026-10-30] Öffentliches GitHub-Release: Datenschutz-Bereinigung, MIT-Lizenz, GitHub Actions CI & Pages Live-Demo (Tagesabschluss)

- **Action:** `RELEASE`, `PRIVACY`, `CI_CD`, `DOCUMENTATION` & `TAGESABSCHLUSS`
- **Datenschutz & Neutralisierung (100 % bereinigt):**
  - Alle persönlichen Angaben (Namen, Bestelldaten, Händlerangaben) wurden in allen versionierten Dateien neutralisiert.
  - Persönliche Inventar-Notizen liegen ausschließlich lokal im per `.gitignore` ausgeschlossenen Ordner `privat/` und sind nicht versioniert.
  - Alle 3D-Katalogmodelle (`BoConcept Osaka`, `Inwerk Masterlift 2`, `Steelcase Gesture`, `Regalraum LIUM`, `Neona Viva`, `Musterring Sorrent`, `Vitsœ 606`, `Artemide Tolomeo`) und Grundrisse sind als einheitliche, neutrale Katalog- und Referenzstücke hinterlegt.
- **Open-Source-Lizenz & Metadaten:**
  - Offizielle [`LICENSE`](../LICENSE) (MIT License) hinzugefügt.
  - Metadaten in [`package.json`](../package.json) ergänzt (`license`, `description`, `repository`, `homepage`, `keywords`, `bugs`).
- **Agenten- & Entwickler-Richtlinien:**
  - Neue Leitfäden [`AGENTS.md`](../AGENTS.md) und [`CLAUDE.md`](../CLAUDE.md) angelegt (Zentimeter-Konvention `1 Unit = 1 cm`, OBB/SAT-Kollision, strikte Typentkopplung `visual`, Offline-First).
- **GitHub Actions CI/CD & GitHub Pages Live-Demo:**
  - `.github/workflows/ci.yml`: Automatische CI-Pipeline für alle Tests und Production-Build auf Ubuntu-Runnern bei jedem Push/PR.
  - `.github/workflows/deploy-pages.yml`: Automatisiertes Deployment der App auf GitHub Pages.
  - `vite.config.ts`: `base: './'` für portable relative Asset-Pfade konfiguriert.
  - Öffentliche Live-Demo online unter: `https://dkshyrion.github.io/wohnung-3d-planner/`.
- **Dokumentation & Visuelle Vorschau in [`README.md`](../README.md):**
  - Neuer Schnellstart inkl. macOS Terminal-Anleitung (`ssh -L 5173:127.0.0.1:5173`).
  - Gestraffte, prägnante Kern-Features und kompakte Ordnerstruktur.
  - Direkte Einbindung des maßstabsgetreuen 1:50-Vektorgrundrisses (`docs/assets/floorplan-2d-55sqm.png`) mit DIN-Plankopf und Lichter Innenfläche.
- **Prüfung:** `tsc -b` fehlerfrei, `vitest run` 454 Tests in 45 Testdateien grün, GitHub Actions CI & Pages Deployment erfolgreich (`status: completed, conclusion: success`).

## [2026-10-30] Pakete 3C & 3D: GitHub-Referenzanalyse, Smart Alignment Guides & Kante-an-Kante Möbel-Snapping, Erweiterte Wandöffnungen & Interaktiver Teppich-Editor (Tagesabschluss)

- **Action:** `INGEST`, `FEATURE`, `GEOMETRY`, `UI`, `LINT` & `TAGESABSCHLUSS`
- **GitHub-Recherche & Architektur-Benchmark (`raw/` & `wiki/architecture/`):**
  - Neue unveränderliche Rohquelle [`raw/2026-10-30-github-floorplan-comparison.md`](../raw/2026-10-30-github-floorplan-comparison.md) und kompilierte Architekturseite [`wiki/architecture/github-reference-comparison.md`](architecture/github-reference-comparison.md) angelegt und in [`wiki/index.md`](index.md) indexiert.
  - Systematischer Vergleich mit `laanlabs/openPlan3D`, `charmlinn/blueprint3d-modern` (`furnishup/blueprint3d`), `cvdlab/react-planner`, `threejs-sims-house-builder` und `SweetHome3D` sowie Dokumentation unserer Alleinstellungsmerkmale und des Backlogs (Pakete 3A, 3B, 3E, 3F).
- **Paket 3C (Smart Alignment Guides & Kante-an-Kante Möbel-Snapping):**
  - Neue reine Geometrie-Engine `src/core/alignmentMath.ts` (`getFurnitureWorldBoundsXZ`, `computeFurnitureAlignment`, `DEFAULT_FURNITURE_SNAP_THRESHOLD_CM = 8`).
  - Beim Verschieben eines Möbels (`moveFurniture` in `src/store/geometry.ts`) mit aktivem `snapToWallEnabled` rasten Möbel auf derselben Wand bündig Kante an Kante auf exakt $0\text{ cm}$ Spalt (`kind: 'flush'`) oder mittig (`kind: 'center'`) ein; frei im Raum stehende Möbel rasten auf Mittelachsen (`kind: 'center'`), Fluchtkanten (`kind: 'edge'`) und bündigen Kontakt (`kind: 'flush'`) ein.
  - Aktive Hilfslinien (`activeAlignmentGuides: AlignmentGuide[]`) werden in 2D (`FloorplanSvg2D.tsx`) und 3D (`Scene3D.tsx`) gezeichnet und beim Loslassen (`clearAlignmentGuides` in `FloorplanCanvas2D.tsx` und `Scene3D.tsx`) geleert.
- **Paket 3D-A (Erweiterte Wandöffnungen: `sliding-door`, `passage`, `balcony-door`):**
  - `OpeningType` in `src/core/types.ts` erweitert auf `'door' | 'window' | 'sliding-door' | 'passage' | 'balcony-door'`.
  - Klassifikations-Helfer in `src/core/doorLeaf.ts`: `OPENING_TYPE_LABELS`, `openingHasSwingArc` (`true` nur für `'door'` und `'balcony-door'`), `openingLetsLightThrough` (`true` für `'window'` und `'balcony-door'`), `openingIsWalkthrough` (`true` für alle außer `'window'`).
  - `src/core/collisionEngine.ts` erzeugt für `'sliding-door'` und `'passage'` keinen 90°-Türschwenksektor im Raum, während `checkWallFitCm` in `src/core/wallMath.ts` weiterhin die 1D-Wandöffnung gegen zugestellte Möbel schützt.
  - `StudioStage3D.tsx` (`computeDominantWindowDirection`) und `Scene3D.tsx` (`WindowLightPool3D`) berücksichtigen `'balcony-door'` als Tageslichtöffnung.
  - Vollständige Darstellung und Umschaltung aller 5 Bauarten in `OpeningInspector.tsx`, `WallInspector.tsx`, `FloorplanSvg2D.tsx`, `DoorLeaf3D.tsx`, `planSvgExport.ts` und `planImport.ts`.
- **Paket 3D-B (Interaktiver Teppich-Editor / `AreaRug`):**
  - `SelectableEntityType` um `'rug'` erweitert; Store-Aktionen `addRug`, `updateRug`, `moveRug(id, x, z, { recordHistory })` und `removeRug` in `src/store/geometry.ts` ergänzt.
  - Interaktive Auswahl, Drag-and-Drop (ohne Undo-Flutung) und `Delete`/`Backspace`-Löschung für Teppiche in 2D (`FloorplanSvg2D.tsx`, `FloorplanCanvas2D.tsx`) und 3D (`RugMesh3D.tsx`, `Scene3D.tsx`).
  - Neuer `src/components/sidebar/RugInspector.tsx` mit Maßen, Position, 90°-Drehung, 6 Architektur-Farbpresets (`RUG_COLOR_PRESETS`) und `+ Teppich`-Button in `InspectorSidebar.tsx`.
  - Maßstabsgetreuer Export aller Teppiche (`.arch-rug`) in `src/core/export/planSvgExport.ts`.
- **Nachgezogen:** `raw/2026-10-30-github-floorplan-comparison.md`, `wiki/architecture/github-reference-comparison.md`, `wiki/concepts/collision-detection.md`, `wiki/concepts/wall-graph-topology.md`, `wiki/concepts/precision-editor-and-scale-export.md`, `wiki/architecture/app-state-and-views.md`, `wiki/index.md`, `README.md`.
- **Prüfung am 30.10.2026:** `tsc -b` ohne Fehler, `vitest run` 448 Tests in 41 Dateien grün, `npm run build` durch.

## [2026-10-29] Pakete 1–3: 2D/3D-Präzision, Raum-Inspektor, Objekt-Kopplung (Surface Stacking), 3D-Fensterarchitektur, Boden-Bump-Maps & Kameradämpfung

- **Action:** `FEATURE`, `GEOMETRY`, `STACKING` & `ATMOSPHERE`
- **Paket 1 (Präzision, Editierbarkeit & 2D/3D-Einheit):**
  - **Undo-Historie ohne Drag-Flutung:** `moveCorner` und `moveFurniture` in `src/store/useFloorplanStore.ts` akzeptieren `options?: { recordHistory?: boolean }`. Im 2D-Editor (`FloorplanCanvas2D.tsx`) und 3D-Viewer (`FurnitureMesh3D.tsx`) wird zu Beginn einer Ziehbewegung einmalig `pushUndoSnapshot()` aufgerufen und während `PointerMove` mit `{ recordHistory: false }` verschoben, sodass der 30-Schritte-Undo-Ringpuffer exakt komplette Zieh-Transaktionen speichert.
  - **Ehrliche 2D-Architektursymbole & Compound-Geometrie:** `FloorplanCanvas2D.tsx` und `src/core/export/planSvgExport.ts` zeichnen Mehrteil-Möbel über `layoutFurnitureParts(item)` (Esstisch mit Stühlen, L-Ecksofa, Bett mit Kopfteil/Kissen/Nachttischen sowie ausgeklappte BoConcept Osaka Schlafcouch mit gestrichelter Matratzenfläche). In 3D (`BoConceptOsakaModel.tsx`) bleiben Sofa-Rücken und Armlehnen bei `pose === 'open'` auf 95 cm Tiefe stehen, während davor das ausgeklappte Bettgestell mit Matratze (`osaka-unfolded-bed`) auf 200 cm Gesamttiefe ausfährt. `computeFurnitureClearanceCm` und `computeFurnitureToWallDistanceCm` in `src/core/measureMath.ts` prüfen alle Teil-Polygone aus `layoutFurnitureParts`.
  - **Wand-/Ecken-Löschen & Raum-Inspektor:** Neue Store-Aktionen `removeWall`, `removeCorner`, `selectRoom` und `updateRoom`. Globale Tastatur-Shortcuts (`Delete`/`Backspace` zum Löschen ausgewählter Möbel, Öffnungen, Wände und Ecken; `Escape` zum Abbrechen/Abwählen) in `src/App.tsx`. Klickbare 2D-Raumstempel öffnen `src/components/sidebar/RoomInspector.tsx` zum Editieren von Raumname und Bodenbelag (`parquet` | `microcement` | `tile`, persistiert über `RoomLabel.flooringType` und `applyRoomLabels`).
- **Paket 2 (Physische Objekt-Kopplung / Surface Stacking):**
  - `FurnitureItem` um `attachedToId?: string | null` erweitert (in `standard-55` ist `f-std-monitor` ab Werk an `f-std-masterlift` gekoppelt).
  - `propagateAttachedChildren` in `src/store/useFloorplanStore.ts`: Verschieben eines Träger-Möbels (`moveFurniture`) nimmt gekoppelte Kind-Objekte mit; Drehen oder Höhenänderung (`updateFurniture` / Masterlift-Höhenschieber) rotiert Kind-Objekte um den Träger-Mittelpunkt und führt `elevationCm` automatisch auf der Trägeroberkante nach.
  - Inspector-UI in `src/components/sidebar/InspectorSidebar.tsx` („🔗 Objekt-Kopplung (Trägerfläche)“) zum Koppeln und Lösen von Objekten auf Tischen, Schreibtischen, Sideboards, Regalen und Küchen.
- **Paket 3 (3D-Architektur-Upgrade & Kamera-Gefühl):**
  - **Detaillierte 3D-Fenster (`src/components/viewer3d/WindowFrame3D.tsx`):** Eingebunden in `WallMesh3D.tsx` mit umlaufendem Fensterrahmen (`window-frame`), Mittelpfosten (`window-mullion` ab 90 cm Breite), Fenstergriff (`window-handle`) und innen-/außenseitiger Fensterbank (`window-sill`) bei unverändertem Single-Pass-Architekturglas (`window-glass`).
  - **Prozedurale Boden-Bump-Maps:** `getMicrocementBumpTexture`, `getParquetBumpTexture` und `getStoneTileBumpTexture` in `src/core/materials/proceduralTextures.ts`, eingebunden über `getFloorMaterialProps` in `src/components/viewer3d/Scene3D.tsx` für plastisches Sonnen-Streiflicht.
  - **Sanfte Kameradämpfung & Raum-Fokus:** Exponentiell gedämpfte Kamera-Interpolation in `CameraController` (`Scene3D.tsx`), die bei Benutzer-Interaktion an den `OrbitControls` sofort freigegeben wird, sowie `focusPoint`-Unterstützung in `computeFirstPersonViewpoint` zur direkten Ausrichtung der Augenhöhen-Ansicht auf den ausgewählten Raum oder das ausgewählte Möbelstück.
- **Nachgezogen:** `wiki/architecture/app-state-and-views.md`, `wiki/concepts/wall-graph-topology.md`, `wiki/concepts/furniture-inventory-and-design-specs.md`, `wiki/concepts/precision-editor-and-scale-export.md`, `wiki/concepts/cinematic-lighting-and-atmosphere.md`, `wiki/index.md`, `README.md`.
- **Prüfung am 29.10.2026:** `tsc -b --noEmit` ohne Fehler, `vitest run` 436 Tests in 40 Dateien grün, Production-Build durch.

## [2026-10-28] Store, Möbeltabelle, Türblatt, zerlegte Oberfläche

- **Action:** `STRUCTURE`
- Das Verhalten bleibt. Kollision und Laufwege laufen über `setWithCollisions`. Undo und Redo schieben nur den Schnappschuss und rufen denselben Weg ohne neuen Verlauf auf. Die Heatmap-Taste bleibt bei `set`.
- `FloorplanState` steht in `src/store/state.ts`. Der JSON-Import steht in `src/store/planImport.ts`. Ein unbekanntes `visual` bleibt leer.
- `getInitialState` auf dem Store-Objekt gibt den aktuellen Plan zurück. Der Server-Render liest diese Funktion. Eine Zuweisung nur am Hook trifft sie nicht.
- Bezeichnung und Modellschlüssel stehen in `src/core/furnitureVisualCatalog.ts`. Die React-Komponenten stehen in `src/components/viewer3d/furniture/furnitureRegistry.tsx`. Zwei Dateien, weil eine React-Tabelle in `src/core` den Store beim Start im Kreis lädt. Fehlt ein `FurnitureVisualType`, bricht `tsc` ab.
- Das Türblatt liegt in `src/components/viewer3d/DoorLeaf3D.tsx`. `WallMesh3D` zeichnet es weiter. `computeWallCaps` und `computeCutawayCaps` sind getrennt. Farbe, Höhe und der Überstand der Kappe bleiben.
- Inspektor, Grundriss und Leiste sind zerlegt. Die öffentlichen Dateien bleiben `InspectorSidebar.tsx`, `FloorplanCanvas2D.tsx` und `TopBar.tsx`. Osaka und Masterlift bleiben im Möbel-Inspektor.
- Nachgezogen: `wiki/architecture/app-state-and-views.md`, `wiki/concepts/furniture-inventory-and-design-specs.md`, `wiki/concepts/wall-graph-topology.md`, `wiki/concepts/precision-editor-and-scale-export.md`, `wiki/index.md`, `README.md`.
- Prüfung am 28.10.2026: `tsc -b` ohne Fehler, `npm test` 426 Tests in 40 Dateien grün, `npm run build` durch.

## [2026-10-28] Plan als Datei, Tür im Wandschnitt frei

- **Action:** `PERSISTENCE` & `MODEL`
- Dieselbe automatische Sicherung schreibt `.autosave/plan.json` neben dem Programm. Liegt im Browser nur die Beispielwohnung, wird diese Datei gelesen. `plaene/wohnung.json` bleibt unangetastet.
- Die angeschnittene Wand und ihre Kappe enden an der Tür. Die Öffnung geht bis zum Boden.

## [2026-10-28] Ruhigeres Bild an Scheibe, Tür und Sockel

- **Action:** `ATMOSPHERE`
- Die Fensterscheibe hat den Ton der Wand, matt, eine Lage. Das helle Blau ist aus dem Glas.
- Vor der Tür liegt eine schmale Linie in warmem Grau auf dem Boden. Die orange Fläche ist aus dem 3D-Bild.
- Die Sockelleiste ist `#e4ddd4`, einen Ton unter der Wand, und ebenso matt.

## [2026-10-28] Beispielwohnung schreibt den gespeicherten Plan nicht mehr über

- **Action:** `PERSISTENCE`
- Ein Nachladen des Programms hatte den offenen Plan auf die Beispielwohnung zurückgesetzt und konnte diese danach über `wohnung_autosave` schreiben.
- Der gespeicherte Plan wird beim neuen Speicher wieder gelesen. Das unveränderte Beispiel ersetzt einen anderen gespeicherten Plan nicht.
- Der Text wird beim Verschieben festgehalten. Auch ein Nachladen mitten in der kurzen Wartezeit schreibt diesen Stand.

## [2026-10-28] Ruhigeres Bild, ohne neue Knöpfe

- **Action:** `ATMOSPHERE`
- Das Bild öffnet im vorhandenen Morgenlicht, 08:00. Der neutrale Knopf bleibt.
- Unter den Möbeln liegt auch im schnellen Modus ein Kontakt-Schatten. Im Schön-Modus bleibt er kräftiger.
- Vor jedem Fenster liegt ein Lichtfleck auf dem Boden. Er hat die Farbe der Sonne, läuft weich in den Raum und ist weg, wenn die Sonne aus ist.

## [2026-10-28] Plan bleibt nach dem Verschieben, Türblatt, Wandbild

- **Action:** `PERSISTENCE` & `MODEL`
- Eine Änderung am Plan schreibt nach 400 ms in `wohnung_autosave`. Auswahl und Kamera schreiben nicht. Beim Öffnen wird der Schlüssel einmal gelesen. Ohne Eintrag bleibt `standard-55`. Der gelesene Stand löscht den Undo-Stapel.
- Im 3D-Bild hat jede Tür ein 4 cm dickes Blatt, 72° in der Aufschlagrichtung geöffnet, plus Zarge und Griff. Der 2D-Plan zeigt das Blatt als Fläche im 90°-Symbol.
- Katalog, Platzhalter: „Wandbild“ 90×70×4 cm, Unterkante 115 cm, und „Galerieschiene“ 200 cm, Unterkante 230 cm. Beides ist kein Bestand. Maße und Farbe im Inspektor. An die Wand schieben rastet ein.

## [2026-10-28] Eine Form, ehrliche Maße, Bildspeicher, Laufwege einmal

- **Action:** `GEOMETRY` & `PERSISTENCE`
- Kollision und 3D-Bild für Esstischstühle, Ecksofa und Bett-Nachtkästen kommen aus `src/core/furnitureShapes.ts`. Ein Sofa mit `visual: 'sofa'` bleibt ein Kasten. `generic-bed` hat keine Nachtkästen.
- Die Osaka im Beispiel bleibt zugeklappt 190×95×90. Ausgeklappt werden Breite 170, Tiefe 200 und die nicht gemessene Höhe 90 geschrieben. Der Inspektor sagt das. Der Masterlift-Schieber läuft von 62,5 bis 127,5 cm, Start bleibt 73. Ein importierter Wert außerhalb bleibt stehen und wird beschriftet.
- Vitsœ 606 hat `isRealFurniture: false` und steht nicht unter „Mein Inventar“. Fehlt `visual` oder ist es unbekannt, wird eine Kiste gezeichnet. Ein gesetztes `visual` gilt.
- Grundrissbilder liegen in IndexedDB `wohnung-planer` / `overlay-images`, ersatzweise im Sitzungsspeicher. Export, die 30 Undo-Schritte und `wohnung_autosave` behalten Lage und `imageId`, keine `data:`-URL. Eine alte Data-URL wird beim Import in den Bildspeicher gelegt. Schlägt das Sichern fehl, bleibt der Plan stehen und die Leiste zeigt den Fehlersatz.
- Laufwege rechnet der Store, solange die Heatmap an ist. 2D, 3D und die Leiste lesen nur dieses Ergebnis. Schwelle bleibt 120 cm.
- Katalog, die fünf Grundrisse und der Store sind auf `src/core/catalog.ts`, `src/core/floorplans/` und `src/store/{geometry,view,history}.ts` verteilt. `presets.ts` leitet weiter. `standard-55` bleibt das Beispiel. `plaene/wohnung.json` gibt es nicht.
- Nachgezogen am selben Tag: `wiki/concepts/collision-detection.md`, `wiki/concepts/furniture-inventory-and-design-specs.md`, `wiki/concepts/precision-editor-and-scale-export.md`, `wiki/architecture/app-state-and-views.md`, `wiki/index.md`, `README.md`. Der Log-Eintrag vom 27.10.2026 beschreibt den früheren Data-URL-Weg. Der Bildspeicher auf dieser Seite gilt.

## [2026-10-27] Grundriss-Unterleger (Tracing & 2-Punkt-Kalibrierung) & DIN 18040 Ergonomie-Heatmap

- **Action:** `FEATURE` & `ERGONOMICS`
- **Plan:** [`docs/superpowers/plans/2026-10-27-tracing-and-ergonomics-plan.md`](../docs/superpowers/plans/2026-10-27-tracing-and-ergonomics-plan.md)
- **Tracing & Grundriss-Unterleger (Option 1):**
  - Laden von Grundriss-Grafiken (PNG, JPG, WebP, SVG) direkt über die TopBar („Unterleger“) als Base64-DataURL zur verlustfreien Persistenz in LocalStorage und JSON-Export.
  - Mathematische 2-Punkt-Referenzskalierung (`src/core/tracingMath.ts`): Klick auf zwei bekannte Punkte (z. B. Außenwand oder Türbreite) und Eingabe des Realmaßes in cm berechnet den exakten Maßstab `cmPerPixel` und skaliert das Bild maßstabsgetreu ins Zentimeter-Koordinatensystem.
  - Schwebende Toolbar (`src/components/editor2d/BackgroundOverlayControls.tsx`) mit Deckkraftregler (10%–100%), Sperr-/Entsperrfunktion (verhindert versehentliches Verschieben beim Wände-Nachzeichnen), Sichtbarkeits-Toggle und Löschfunktion.
  - Freies Verschieben des Unterlegers im entsperrten Zustand mit Undo/Redo-Anbindung.
- **Ergonomie-, Laufwege- & Engstellen-Heatmap (Option 3 nach DIN 18040 / Neufert):**
  - Analytische Prüfung aller lichten Durchgänge (`src/core/ergonomicsEngine.ts`) zwischen Möbel $\leftrightarrow$ Möbel und Möbel $\leftrightarrow$ Wand auf Basis der Separating-Axis-Theorem (SAT) Abstandsberechnung.
  - Intelligente Filterung: Möbel mit bündigem Wandanschluss ($\le 5\text{ cm}$) sowie vertikal gestapelte Einheiten (Schreibtischaccessoires, Regale) werden von Fehlalarmen ausgenommen.
  - DIN 18040 Ampel-Klassifizierung:
    - `< 60 cm`: Kritische Engstelle (Rot `#ef4444`, `⚠️ X cm`)
    - `60–90 cm`: Warnung / Eingeschränkter Durchgang (Gelb/Amber `#f59e0b`, kontrastreiche Schrift für WCAG AA, `⚡ X cm`)
    - `90–120 cm`: Optimaler barrierefreier Hauptlaufweg (Grün `#10b981`, `✓ X cm`)
  - 2D-Visualisierung: Gestrichelte Linien mit Endpunkten und zentrierten Pill-Badges im SVG-Canvas (`pointer-events: none`).
  - 3D-Visualisierung (`src/components/viewer3d/PassageClearance3D.tsx`): Flache Bodenstreifen ($Y = 0.4\text{ cm}$, `depthWrite={false}`) und R3F Drei `<Html>` Badges mit Raumtiefenanpassung.
  - TopBar-Integration: Toggle-Button „Laufwege“ mit Live-Counter kritischer Engstellen (`Laufwege (X ⚠️)`).

---

## [2026-10-25] Beispielwohnung: Gesture, Monitor, LIUM, Neona Viva

- **Action:** `PRESET` & `VISUAL`
- In der Beispielwohnung stehen vier weitere echte Stücke. Der Grundriss bleibt ein Beispiel.
- Steelcase Gesture vor dem Masterlift, Blick nach Osten. Bodenkasten 66 cm ist der Fußkreuz-Durchmesser. Mit Kopfstütze 107 cm hoch, Korpus laut Steelcase 62,5 cm tief. Sitzhöhe im Modell 46 cm, im Bereich 41,5 bis 51,8 cm. Bezugsfarbe nicht erfasst.
- Ein Monitor auf der Platte, 27 Zoll als Standardmaß. Diagonale und Marke stehen im Inventar nicht. Die Unterkante liegt auf 73 cm.
- Regalraum LIUM L-1x4, Bestellmaß 57×36×140, links vom Nordfenster. Die Zusatzteile in 86 cm sind nicht angebaut.
- Neona Viva neben der Osaka. Shopmaß 26,5×14×140, drei Kugeln ø12. Farbe nicht erfasst, Modell schwarz.
- Die Monstera im Wohnen steht weiter westlich, damit der Stuhl frei ist.

## [2026-10-25] Katalog: Osaka-Zweisitzer gelöscht

- **Action:** `PRESET`
- Die kleinere Osaka mit zwei Sitzen gehört nicht zum Bestand. Katalogeintrag, Villa und L-Wohnung sind den Zweisitzer los. Die Schlafcouch, zugeklappt rund 190×95×90, bleibt.

## [2026-10-25] Beispielwohnung: Osaka statt Platzhaltersofa

- **Action:** `PRESET`
- Maße: Höhe 90 cm, Tiefe 95 cm. Die Breite bleibt die genannten rund 190 cm. Das graue Katalogsofa ist raus. An derselben Westwand steht die BoConcept Osaka Schlafcouch, schwarz, Alu-Beine.
- Die Liegefläche 170×200 ist der ausgeklappte Zustand und belegt im Alltag keinen extra Platz.
- Der Katalog-Zweisitzer 170×77×87,5 bleibt für Penthouse und Villa.

## [2026-10-25] Beispielwohnung: Masterlift statt Katalogschreibtisch

- **Action:** `PRESET` & `VISUAL`
- Der Katalogschreibtisch ist raus. An der Ostwand steht der Inwerk Masterlift 2, weiße Platte 160×80. Das Nordfenster liegt seitlich zum Platz. Die Höhe 73 cm ist eine Sitzstellung im Herstellerbereich 62,5 bis 127,5 cm, nicht die gespeicherte Höhe.
- Die Gestellfarbe steht im Inventar nicht. Das Modell zeigt ein schwarzes Gestell.
- Die Osaka bleibt draußen. Im Inventar fehlen Tiefe und Höhe im zugeklappten Zustand. Der Katalog-Zweisitzer 170×87,5×77 ist ein anderes Stück.

## [2026-10-25] Wohnküche: Tolomeo, Gardinen, WC, Teppich

- **Action:** `PRESET` & `VISUAL`
- Die Artemide Tolomeo hängt über dem Esstisch. Rosette auf 245 cm, die Beispieldecke ist 250 cm. Im Penthouse hängt dieselbe Leuchte höher, weil dort die Decke 280 cm hat.
- Die Wellengardinen sind dieselben wie im Penthouse und hängen an jedem Fenster. Der Deko-Schalter startet jetzt an. Vorher war er nach dem Neuladen aus, deshalb fehlten die Gardinen.
- Das Wand-WC ist eine hängende Schale mit Brille und Deckel. Der Wohnteppich bleibt flach. Die Kantenrundung hatte ihn zu einer Platte aufgebläht.

## [2026-10-25] Standardwohnung: Wohnküche, Bad und Katalogmöbel

- **Action:** `PRESET` & `VISUAL`
- Die Wand zwischen Wohnen und Küche ist weg, ebenso beide Küchentüren. Gemessen: Schlafen 15,7 m², Wohnküche 27,3 m², Diele 6,5 m², Bad 6,0 m². Summe 55,5 m². Die Diele bleibt ein eigener Raum, die Küche ist eine Nische der Wohnküche.
- Neu im Katalog, jeweils Standardmaß und kein Produkt: Duschkabine 90×90, Wand-WC, Waschmaschine 60×60×85, Waschtisch 70, Couchtisch, kleinere Zimmerpflanze.
- Die Beispielwohnung trägt diese Stücke plus Küchenzeile, Sofa, Esstisch, Schreibtisch, zwei Sideboards, fünf Pflanzen und zwei Teppiche. Der Sorrent bleibt im Schlafen. Die freistehende Wanne bleibt im Katalog und steht in diesem Bad nicht.
- Weiterhin ein Beispiel, nicht der eigene Grundriss.

## [2026-10-25] Standardwohnung: fünf benannte Räume, Bad 6 m²

- **Action:** `PRESET`
- Der vorige Schnitt hatte ein 4,4-m²-Restbad und ein 31-m²-Wohnzimmer. Neu aufgeteilt und beschriftet: Schlafen 15,7 m², Wohnen 19,4 m², Küche 7,5 m², Diele 6,5 m², Bad 6,0 m². Summe 55,1 m².
- Bad lichte Maße 240 × 250 cm. Küche hat ein eigenes Fenster und Türen zur Diele und zum Wohnen. Weiterhin ein Beispiel, nicht der eigene Grundriss.

## [2026-10-25] Standardwohnung neu: Diele mit Tür in jeden Raum

- **Action:** `PRESET`
- Der erste 55-m²-Schnitt hatte keine Tür zwischen Diele und Wohnen. Der große Raum war geschlossen.
- Neuer Schnitt nach üblichem 2-Zimmer-Grundriss: Eingang in die Diele, Türen zu Schlafen, Bad und Wohnen, Fenster auf der gegenüberliegenden Seite. Weiterhin ein Beispiel, nicht der eigene Grundriss.

## [2026-10-25] Standardwohnung 55 m², Sorrent im Penthouse, Sockel weg

- **Action:** `PRESET` & `VISUAL`
- Startvorlage ist `standard-55`, Nettogrundfläche 55,3 m². Beispiel, nicht der eigene Grundriss. Der Sorrent steht im Schlafzimmer.
- Im Penthouse ersetzt der Sorrent den PAX an derselben Wand.
- Sofa ohne dunkles Sockelpodest. Bett auf Beinen statt auf einem Klotz.

## [2026-10-25] Musterring Sorrent 200 als echtes Möbel

- **Action:** `REAL_FURNITURE`
- **Quelle:** Inventar-Spezifikation (25.10.2026). Nur der kleinere Sorrent kommt mit.
- **Maße:** 200 × 67 × 217 cm (Breite × Tiefe × Höhe). Zwei Schiebetüren, keine Auszugszone.
- **Modell:** `src/components/viewer3d/furniture/MusterringSorrentModel.tsx`, Katalogeintrag `visual: musterring-sorrent`.
- **Annahme:** Spiegel auf der rechten Tür. Oberfläche hell matt. Beides steht in der Quelle nicht.

---

## [2026-10-20] Initial Ingest & Architecture Bootstrap

- **Action:** `INGEST` & `INIT`
- **Quellen (`raw/`):**
  - [`raw/2026-10-20-threejs-research-report.md`](../raw/2026-10-20-threejs-research-report.md)
  - [`raw/furniture-specs/din-and-neufert-standards.md`](../raw/furniture-specs/din-and-neufert-standards.md)
  - [`docs/superpowers/specs/2026-10-20-3d-wohnungsvisualisierung-design.md`](../docs/superpowers/specs/2026-10-20-3d-wohnungsvisualisierung-design.md)
- **Erstellte Wiki-Seiten:**
  - [`concepts/coordinate-system-cm.md`](concepts/coordinate-system-cm.md)
  - [`concepts/wall-graph-topology.md`](concepts/wall-graph-topology.md)
  - [`concepts/collision-detection.md`](concepts/collision-detection.md)
  - [`architecture/app-state-and-views.md`](architecture/app-state-and-views.md)
- **Zusammenfassung:** Initialisierung des Karpathy LLM-Wiki-Verzeichnisses. Festlegung der globalen Zentimeter-Konvention (`1 Unit = 1 cm`, `EPSILON_CM = 0.05`), der 1D-Skalarprodukt-Wandlängenprüfung (`checkWallFitCm`) und der 3D-OBB-Kollisionserkennung (`THREE.OBB`).

---

## [2026-10-20] Complete 2D SVG Editor, 3D R3F Scene & Centimeter Inspector UI

- **Action:** `IMPLEMENT` & `VERIFY`
- **Referenzierte Wiki-Seiten:**
  - [`architecture/app-state-and-views.md`](architecture/app-state-and-views.md)
  - [`concepts/coordinate-system-cm.md`](concepts/coordinate-system-cm.md)
  - [`concepts/wall-graph-topology.md`](concepts/wall-graph-topology.md)
  - [`concepts/collision-detection.md`](concepts/collision-detection.md)
- **Implementierte Module (`src/`):**
  - `src/components/layout/TopBar.tsx`, `src/components/editor2d/FloorplanCanvas2D.tsx`, `src/components/viewer3d/Scene3D.tsx`, `src/components/viewer3d/WallMesh3D.tsx`, `src/components/viewer3d/FurnitureMesh3D.tsx`, `src/components/sidebar/InspectorSidebar.tsx`, `src/App.tsx`, `src/main.tsx`
- **Zusammenfassung:** Vollständige Synchronisation zwischen 2D-SVG-Grundriss-Editor (10-cm-/100-cm-Raster, Wandzeichnen, Türschwenkbögen), 3D-React-Three-Fiber-Szene (kamerabasierter Cutaway-Modus auf `30 cm`, Tür-/Fenster-Subsegmente, XZ-Boden-Dragging) und Zentimeter-Inspektor-Sidebar inklusive Live-Kollisionsdiagnose.

---

## [2026-10-20] Multi-Room Floor Polygons (22,0 m² Anbau), Isometric Label Fix & Projekt-Dokumentation

- **Action:** `EXTEND`, `FIX` & `DOCUMENT`
- **Aktualisierte Wiki- & Doku-Seiten:**
  - [`concepts/wall-graph-topology.md`](concepts/wall-graph-topology.md)
  - [`architecture/app-state-and-views.md`](architecture/app-state-and-views.md)
  - [`README.md`](../README.md)
- **Geänderte Code-Module:**
  - `src/core/wallMath.ts` (`computeFloorPolygons`, `getInteriorWallIds`)
  - `src/core/presets.ts` (`studio-apartment` erweitert um rechts anschließenden `550 × 400 cm = 22,0 m²` Raum, Verbindungstür `op-door-connect`, Fenster und Doppelbett)
  - `src/components/viewer3d/FurnitureMesh3D.tsx` (`distanceFactor` entfernt für konsistente 1:1-Darstellung in `OrthographicCamera`)
  - `src/components/editor2d/FloorplanCanvas2D.tsx` & `src/components/viewer3d/Scene3D.tsx` (Mehrraum-Bodenpolygone, `m²`-Flächenanzeige & Innenwand-Cutaway-Schutz)
- **Zusammenfassung:** Erweiterung des Standard-Grundrisses auf zwei verbundene Räume (`25,9 m²` + `22,0 m²`), automatische Halbkanten-Facettenextraktion für beliebig viele Räume, Behebung des `<Html>`-Skalierungsfehlers in der 3D-Isometrie sowie vollständige Dokumentation für die nächste Session (24/24 Vitest-Tests grün).

---

## [2026-10-21] Lichte Wohnflächen nach WoFlV (`netAreaSqM`), 22,0 m² Innenmaß-Korrektur & Sicherheits-Polish

- **Action:** `ENHANCE`, `SECURITY` & `TEST`
- **Aktualisierte Wiki- & Doku-Seiten:**
  - [`concepts/coordinate-system-cm.md`](concepts/coordinate-system-cm.md) (§5 Wandachsen vs. Lichte Raumfläche)
  - [`concepts/wall-graph-topology.md`](concepts/wall-graph-topology.md) (§5 Lichte Wohnflächenberechnung & T-Verbindungs-Klarstellung)
  - [`architecture/app-state-and-views.md`](architecture/app-state-and-views.md) (Lichte Wohnflächen in 2D & Dev-Server-Bindung 127.0.0.1)
  - [`README.md`](../README.md) (VPS-IP/Root-Redaktion, 127.0.0.1 Dev-Server, 29 Tests)
- **Geänderte Code-Module:**
  - `src/core/wallMath.ts` (`computeFloorPolygons` um wandindividuelles Inward-Offsetting `thicknessCm / 2` erweitert: liefert `netCorners` und `netAreaSqM`; `computeFitViewBox` hinzugefügt)
  - `src/core/presets.ts` (`c8` auf `(1185, 0)`, `c9` auf `(1185, 415)`, `c7` auf `(620, 415)` korrigiert für exakt `550 × 400 cm = 22,00 m²` lichte Innenmaße; `op-win-4` frische ID)
  - `src/components/editor2d/FloorplanCanvas2D.tsx` (Flächen-Badge nutzt `netAreaSqM` mit deutscher Lokalisierung `toLocaleString('de-DE')`; Reset-View passt ViewBox dynamisch an Grundrissgrenzen an)
  - `tests/wallMath.test.ts` (Präzise Assertions für `netAreaSqM`, Rechteck 400×300 mit 10 cm Wänden = 11,31 m², Mischwandstärken, Studio-Preset mit 22,00 m² und 24,29 m², `getInteriorWallIds`)
- **Zusammenfassung:** Umstellung aller angezeigten Raumflächen auf die lichte Wohnfläche nach DIN/WoFlV, saubere Trennung zwischen Wandachsen (`Achsmaß`) und lichten Innenmaßen, Behebung des ViewBox-Abschneidens beim Reset-Button, automatisches Aufspalten von Wänden an T-Knoten (`splitWallsAtCorner`) beim Hinzufügen neuer Wände sowie Sicherheitsbereinigung der Dokumentation (31/31 Vitest-Tests grün).

---

## [2026-10-21] Fotorealistischer 3D-Architektur-Visualizer (Referenz-Transformation)

- **Action:** `MAJOR_FEAT`, `RENDER_ENGINE` & `PBR_MATERIALS`
- **Aktualisierte Wiki- & Doku-Seiten:**
  - [`README.md`](../README.md)
  - [`docs/superpowers/plans/2026-10-21-architectural-3d-visualizer-plan.md`](../docs/superpowers/plans/2026-10-21-architectural-3d-visualizer-plan.md)
- **Geänderte & Neue Code-Module:**
  - `src/components/viewer3d/StudioStage3D.tsx` (Architektur-Studiobühne, weiche `ContactShadows`, warmes Sonnenlicht)
  - `src/core/materials/proceduralTextures.ts` (Asset-freie PBR-Texturen: Mikrozement, Eichenparkett, Fliesen, Wollbouclé-Teppiche, Akzent-Holzlamellen)
  - `src/components/viewer3d/RugMesh3D.tsx` (Zonen-Teppiche mit abgerundeten Kanten)
  - `src/components/viewer3d/furniture/*.tsx` (Detaillierte Möbel: Sofa, Bett, Esstisch, Kücheninsel, Pflanzen, Designer-Wanne)
  - `src/core/dimensionMath.ts` & `src/components/viewer3d/ArchitecturalDimensionLines3D.tsx` (DIN-Außenbemaßungsketten)
  - `src/components/layout/TopBar.tsx` (Kamera-Presets 65°/45°/Top-Down, 4K-PNG-Export, Theme-Toggle)
  - `src/core/presets.ts` (Neues Flagship-Preset `luxury-villa`)
- **Zusammenfassung:** Vollständige Transformation des 3D-Viewers zu einer hochwertigen Architektur-Schnittvisualisierung analog zur Referenz `RapidFloorPlanGeneration.jpg` mit Studiobeleuchtung, PBR-Materialien, detailreichen Möbeln, DIN-Bemaßung und PNG-Export (72/72 Vitest-Tests grün).

---

## [2026-10-21] Architektonische Beleuchtung (ACES Filmic), Wellengardinen, Möbel-Inventar & Designer-Möbel (BoConcept Osaka, Vitsœ 606)

- **Action:** `ATMOSPHERE`, `LIGHTING`, `INVENTORY` & `DESIGNER_FURNITURE`
- **Referenzierte Spezifikationen:**
  - `docs/superpowers/plans/2026-10-21-atmosphere-lighting-shelving-plan.md`
- **Geänderte & Neue Code-Module:**
  - `src/components/viewer3d/Scene3D.tsx` (ACESFilmicToneMapping, Exposure 1.15)
  - `src/components/viewer3d/StudioStage3D.tsx` (38° warmes Sonnen-Schräglicht, Hemisphere Fill `#e0f2fe`/`#f0e6d8`)
  - `src/components/viewer3d/WallMesh3D.tsx` (Architektonische Fußleisten mit Türaussparungen, 100% solide Cutaways)
  - `src/components/viewer3d/decor/ProceduralCurtain3D.tsx` (Bodenlange S-Fold Wellengardinen mit belgischer Slub-Yarn Leinentextur)
  - `src/core/types.ts`, `src/store/useFloorplanStore.ts`, `src/components/sidebar/InspectorSidebar.tsx` (Möbel-Inventar-System für reale Stücke vs. Platzhalter)
  - `src/components/viewer3d/furniture/BoConceptOsakaModel.tsx` (Originalgetreue Anders Nørgaard Osaka 2-Sitzer Couch 170×87.5×77 cm)
  - `src/components/viewer3d/furniture/Vitsoe606Model.tsx` (Dieter Rams 606 Universal Shelving System mit Wandschienen & Smart-Staging)
  - `tests/lightingAtmosphere.test.ts`, `tests/textilesDecor.test.ts`, `tests/furnitureInventory.test.ts`, `tests/designerFurniture.test.ts`
- **Zusammenfassung:** Behebung der flachen/stumpfen 3D-Darstellung auf internationales Architektur-Visualizer-Niveau (Lazishvili / iso3d), Einführung der Leinen-Wellenvorhänge, Etablierung des zweistufigen Möbel-Inventars und 3D-Nachbau der ersten beiden Designklassiker (118/118 Vitest-Tests grün).

---

## [2026-10-21] Minimalistische weiße Küche, Designer-Essbereich & Artemide Tolomeo Decentrata

- **Action:** `KITCHEN_UNIT`, `LIGHTING_FIXTURE`, `SCANDI_DINING` & `TAGESABSCHLUSS`
- **Geänderte & Neue Code-Module:**
  - `src/components/viewer3d/furniture/ArtemideTolomeoModel.tsx` (Michele De Lucchi & Giancarlo Fassina Klassiker: Deckenbaldachin, auskragender Aluminium-Gelenkarm, Seilzüge, Pergamentschirm & 2700K Stimmungs-Lichtkegel auf den Esstisch)
  - `src/components/viewer3d/furniture/KitchenUnitModel.tsx` (Mattweiße grifflose Küchenzeile mit 10 cm Toe-Kick Sockel, Unterbauspüle mit Schwanenhals-Armatur, Induktionskochfeld und Hängeschränken mit LED-Unterboden-Lichtleiste)
  - `src/components/viewer3d/furniture/DiningTableModel.tsx` (Mattweißer Esstisch mit Schweizer Kante, ergonomisch geformte Designer-Schalenstühle und Keramik-Vase)
  - `src/components/viewer3d/furniture/ArchitecturalFurniture3D.tsx` (Dispatcher für `kitchen-unit` und `artemide-tolomeo`)
  - `src/core/presets.ts` (`Artemide Tolomeo Decentrata`, `Küchenzeile Mattweiß` und `Esstisch Weiß` in Katalog und Standard-Presets integriert)
  - `tests/kitchenDiningTolomeo.test.ts` (9 dedizierte Unit- & Kollisionstests)
- **Zusammenfassung:** Vollständige Umsetzung des gewünschten weißen Küchendesigns und des skandinavischen Essbereichs. Integration der real besessenen Artemide Tolomeo Decentrata Leuchte als echtes Inventarmöbel mit Deckenabhängung und stimmungsvoller Tischbeleuchtung. 0 Kollisionen über alle Grundrisse, 127/127 Vitest-Tests bestanden, sauberer Production-Build.

---

## [2026-10-21] Cinematische Archviz-Beleuchtung, Mood-Engine & Post-Processing-Pipeline

- **Action:** `CINEMATIC_LIGHTING`, `POST_PROCESSING`, `TIME_INTERPOLATION` & `ATMOSPHERE`
- **Referenzierte Spezifikationen:**
  - `docs/superpowers/plans/2026-10-21-cinematic-lighting-and-atmosphere-plan.md`
- **Aktualisierte Wiki-Seiten:**
  - [`wiki/concepts/cinematic-lighting-and-atmosphere.md`](concepts/cinematic-lighting-and-atmosphere.md)
  - [`wiki/index.md`](index.md)
- **Geänderte & Neue Code-Module:**
  - `src/core/lighting/moodPresets.ts` (Deterministische mathematische Mood-Engine mit stufenloser linearer & trigonometrischer Zeitinterpolation 6:00–22:00 Uhr und 5 Presets: Morgen, Mittag, Golden Hour, Blaue Stunde, Nacht)
  - `src/store/useFloorplanStore.ts` (Integration von `timeOfDay`, `activeMoodKey`, `qualityMode` (`performance` | `beauty`), `glowingWallCaps` und passenden Actions mit NaN-Guards)
  - `src/components/viewer3d/PostFX3D.tsx` (`@react-three/postprocessing` Pipeline mit N8AO 40cm `#3a2f28`, selektivem Bloom mit Luminance-Threshold 1.0, AgX Tonemapping, Vignette und SMAA)
  - `src/components/viewer3d/StudioStage3D.tsx` (Autarkes IBL mit 3 parametrischen `<Lightformer>`s für 100% Offline-Betrieb, dynamischer Sonnenvektor aus Elevation/Azimut, PCSS-Soft-Shadows, 20 cm gefaste Architektur-Plinthe `computePlinthBounds` und Mood-Gradient-Bühne)
  - `src/components/viewer3d/Scene3D.tsx` (Einbindung von `PostFX3D`, Deaktivierung des nativen Tone-Mappings zu Gunsten von AgX)
  - `src/components/viewer3d/WallMesh3D.tsx` (Warmweißer Putz `#f1ece4`, Schnittkappen mit glühender Fuge `#ffe4b5`, physikalisches Fensterglas via `meshPhysicalMaterial` mit `transmission: 0.92`, `ior: 1.5`, `roughness: 0.05`)
  - `src/components/viewer3d/furniture/ArtemideTolomeoModel.tsx` & `KitchenUnitModel.tsx` (Dynamische Leuchtmittel-Emissionsstärke mit selektivem Bloom ab Dämmerung und fokussierten Lichtkegeln)
  - `src/components/layout/TopBar.tsx` (Atmosphäre-Werkzeugleiste in 3D: 5 Schnellwahltasten, stufenloser Zeitschieberegler `6:00–22:00 Uhr`, Qualitäts-Umschalter `⚡ Performance` vs `✨ Schön`)
  - `tests/moodPresets.test.ts`, `tests/storeLighting.test.ts`, `tests/postFX.test.ts`, `tests/topbarLighting.test.ts`
- **Zusammenfassung:** Quantensprung in der visuellen Qualität der 3D-Architekturvisualisierung auf internationales Archviz-Niveau. 100% autark ohne externe CDN-Ressourcen. 167/167 Vitest-Tests über 18 Testdateien grün, sauberer Production-Build, visuelle Vorher-/Nachher-Verifikation via Playwright erfolgreich.

---

## [2026-10-22] Eliminierung des Schattenflackerns, 3D-Performance-Offensive & Detaillierte Architektur-Möbel

- **Action:** `PERFORMANCE`, `SHADOW_STABILITY`, `ISOMETRIC_OPTICS` & `DETAILED_FURNITURE`
- **Referenzierte Spezifikationen:**
  - [`docs/superpowers/plans/2026-10-22-isometric-optics-and-performance-plan.md`](../docs/superpowers/plans/2026-10-22-isometric-optics-and-performance-plan.md)
- **Aktualisierte Wiki-Seiten:**
  - [`wiki/concepts/cinematic-lighting-and-atmosphere.md`](concepts/cinematic-lighting-and-atmosphere.md)
- **Geänderte & Neue Code-Module:**
  - `src/components/viewer3d/StudioStage3D.tsx` & `src/components/viewer3d/Scene3D.tsx` (`PLINTH_TOP_OFFSET_CM = -0.5` senkt Plinthe unter $Y = 0$ gegen Boden-Z-Fighting; Höhenstaffelung für `ContactShadows` $-20.6$, `<Grid>` $-20.8$ und Bodenebene $-21.0$; OrthographicCamera `near={10}, far={5000}`; Entfernung von `<SoftShadows>` zugunsten von `SUN_SHADOW_BIAS = -0.0004` und `SUN_SHADOW_NORMAL_BIAS_CM = 1.2`; `ContactShadows frames={1}`)
  - `src/components/viewer3d/WallMesh3D.tsx`, `src/components/viewer3d/furniture/ArtemideTolomeoModel.tsx`, `src/components/viewer3d/decor/ProceduralCurtain3D.tsx` (Entfernung von `transmission={0.92}` auf Fenstern zugunsten von Single-Pass-Architekturglas; Deaktivierung von `castShadow` am Tolomeo-PointLight; Kamera-Delta-Checks in `useFrame`)
  - `src/components/viewer3d/PostFX3D.tsx` (`return null` im `⚡ Performance`- und `blueprint`-Modus für 0 PostFX-Pässe und natives Hardware-MSAA + `THREE.AgXToneMapping`; im `✨ Schön`-Modus `N8AO quality="low" halfRes`)
  - `src/store/useFloorplanStore.ts` (Neue Start-Defaults: `noon` / `12.5` Uhr, `glowingWallCaps: false`)
  - `src/components/viewer3d/furniture/WardrobeModel.tsx`, `DeskModel.tsx`, `CoffeeTableModel.tsx` & `ArchitecturalFurniture3D.tsx` (Detaillierte 3D-Modelle für PAX-Kleiderschränke mit Türen/Schattenfugen/Stangengriffen, Home-Office-Schreibtische mit Kufengestell/Rollcontainer/Monitor/Bürostuhl sowie Marmor-Couchtische, Sideboards und Waschtische)
  - `src/core/presets.ts` (Ersatz greller Alt-CAD-Farben durch natürliche skandinavische Farbtöne)
- **Zusammenfassung:** Vollständige Behebung des Schattenflackerns (Z-Fighting & Shadow-Acne), drastische Reduktion der GPU-Last im Performance- und Schön-Modus sowie Ersatz sämtlicher verbleibender Klotz-Platzhalter durch detaillierte 3D-Architekturmöbel (169/169 Vitest-Tests grün).

---

## [2026-10-22] Beseitigung des Spülen-Flackerns (Z-Fighting) & GPU-Pipeline-Optimierung

- **Action:** `SINK_FLICKER_FIX`, `DRAW_CALL_PRUNING`, `RAYCAST_OPTIMIZATION` & `THREE_DEDUPE`
- **Aktualisierte Wiki-Seiten:**
  - [`wiki/concepts/cinematic-lighting-and-atmosphere.md`](concepts/cinematic-lighting-and-atmosphere.md)
- **Geänderte Code-Module:**
  - `src/components/viewer3d/furniture/KitchenIslandModel.tsx` & `KitchenUnitModel.tsx` (Ersatz koplanares Spülenboxen durch erhabenen Metallkragen `+0.25 cm` mit `polygonOffsetFactor: -2` und versenkte 14 cm Beckenkavität mit 4 Innenwänden und Ablaufring; Induktionsfeld mit gestaffelten Kochzonen)
  - `vite.config.ts` (`resolve: { dedupe: ['three'] }` eliminiert doppelte Three.js-Instanzen und doppelte Shader-Kompilierung)
  - `src/components/viewer3d/FurnitureMesh3D.tsx` (Entfernung von `onPointerDown` von der Hauptgruppe zugunsten einer unsichtbaren 12-Dreieck-Hitbox; beendet massives Raycasting über hunderte Kind-Meshes bei Mausbewegungen)
  - `src/components/viewer3d/StudioStage3D.tsx` (Bedingtes Mounten von `<ContactShadows>` nur im `isBeauty`-Modus)
  - `src/components/viewer3d/Scene3D.tsx` (`preserveDrawingBuffer: false` zur Behebung von GPU-Swapchain-/ReadPixels-Stalls im Browser)
  - `src/components/viewer3d/furniture/Vitsoe606Model.tsx`, `DiningTableModel.tsx`, `BedModel.tsx`, `PlantModel.tsx`, `DeskModel.tsx`, `SofaModel.tsx`, `BoConceptOsakaModel.tsx` (Entfernung von `castShadow` an Mikrodeko, Büchern, Zweigen und Stuhlbeinen; Reduzierung der `RoundedBox`-Smoothness von 4 auf 2)
  - `tests/kitchenDiningTolomeo.test.ts` & `tests/lightingAtmosphere.test.ts` (Tests für Anti-Flacker-Offsets und `preserveDrawingBuffer: false`)
- **Zusammenfassung:** 100% flackerfreie Spülen und Kochfelder in beiden Küchenmodellen. Beseitigung von GPU-Stalls und massive Reduzierung der Draw-Calls und Raycasting-Latenzen bei gleichzeitiger Wahrung der fotorealistischen Optik (170/170 Vitest-Tests grün).

---

## [2026-10-23] Externes Architektur-Review & Konzeption der 4 Sprints

- **Action:** `REVIEW`, `ASSESSMENT` & `PLANNING`
- **Quellen:**
  - [`docs/reviews/2026-10-23-externes-review.md`](../docs/reviews/2026-10-23-externes-review.md)
  - [`docs/reviews/2026-10-23-prompt-fuer-antigravity.md`](../docs/reviews/2026-10-23-prompt-fuer-antigravity.md)
- **Erstellte Pläne:**
  - `sprint-1-implementation-plan.md` bis `sprint-4-implementation-plan.md`
- **Zusammenfassung:** Umfassendes externes Architektur- und Usability-Review. Identifikation kritischer Mängel in Bounding-Box-Kollisionen (Fehlalarme bei Stühlen, Ecksofas und Türschwenken), Datenmodell-Kopplung an Namen (`item.name.includes`), optischer Überromantisierung, Weitwinkelverzerrungen sowie fehlender 2D-Editor-Präzision und maßstabsgetreuem Planexport. Strukturierung der Behebung in 4 fokussierte Sprints.

---

## [2026-10-23] Sprint 1: Wahre Maße & Kollisionsgeometrie

- **Action:** `GEOMETRY`, `COMPOUND_OBB`, `DOOR_SECTOR` & `WALL_SYNC`
- **Aktualisierte Wiki-Seiten:**
  - [`wiki/concepts/collision-detection.md`](concepts/collision-detection.md)
- **Geänderte Code-Module:**
  - `src/core/collisionEngine.ts` (Einführung von Compound-OBBs für Esstische mit Stuhlkästen `getDiningTableOBBs` und Ecksofas `getSofaOBBs`; exakte 90°-Kreissektorprüfung `isPointInDoorSwingArcCm` zur Vermeidung von Fehlalarmen außerhalb des Aufschlagradius)
  - `src/components/viewer3d/furniture/BedModel.tsx` (Bereinigung der Doppelbett-Matratzenmaße auf 196 cm bei 200 cm Rahmen)
  - `src/store/useFloorplanStore.ts` (Wandlängen-Änderung `setWallLengthCm` führt anliegende Wände, Öffnungen und gesnappte Möbel unter Beibehaltung der Ausrichtung `side` mit)
  - `tests/sprint1Geometry.test.ts` (25 neue Unit-Tests für Compound-OBB, Kreissektoren und Wandnachführung)
- **Zusammenfassung:** Mathematisch exakte Kollisionsgeometrie ohne Bounding-Box-Fehlalarme. 21/21 Testdateien (209 Tests) 100% grün.

---

## [2026-10-23] Sprint 2: Datenmodell, Typentkopplung & Auszugszonen

- **Action:** `DATA_MODEL`, `VISUAL_RESOLVER`, `CLEARANCE_ZONES` & `PROCEDURAL_FALLBACK`
- **Aktualisierte Wiki-Seiten:**
  - [`wiki/concepts/furniture-inventory-and-design-specs.md`](concepts/furniture-inventory-and-design-specs.md)
  - [`wiki/concepts/collision-detection.md`](concepts/collision-detection.md)
- **Geänderte Code-Module:**
  - `src/core/types.ts` (`FurnitureVisualType` Union mit 22 Typen, `catalogDims`, `clearanceZoneCm`, `hasNightstands`)
  - `src/core/furnitureVisual.ts` (`resolveFurnitureVisual` als Single Source of Truth; vollständige Beseitigung von Namens-Sniffing wie `item.name.includes`)
  - `src/components/viewer3d/furniture/GenericArchitecturalModel.tsx` (Generische architektonische Annäherung für Sitzmöbel, Tische, Schränke und Betten ohne Klotz-Platzhalter)
  - `src/components/sidebar/InspectorSidebar.tsx` (Warnhinweis `⚠️ Maße weichen vom Katalog ab` mit 1-Klick-Reset-Button)
  - `src/core/collisionEngine.ts` (50 cm Schrank- und Küchenauszugszonen `clearance-blocked`; modulare Bett-Nachttische)
  - `tests/sprint2DataModel.test.ts` (44 neue Unit-Tests)
- **Zusammenfassung:** Vollständige Entkopplung von Datenmodell und visueller Darstellung. 22/22 Testdateien (254 Tests) 100% grün.

---

## [2026-10-24] Sprint 3: Ehrliche visuelle Wirkung & Menschliche Perspektive

- **Action:** `HONEST_LIGHTING`, `FIRST_PERSON_CAMERA`, `SUN_ALIGNMENT` & `CLEAN_STAGING`
- **Aktualisierte Wiki-Seiten:**
  - [`wiki/concepts/cinematic-lighting-and-atmosphere.md`](concepts/cinematic-lighting-and-atmosphere.md)
- **Geänderte Code-Module:**
  - `src/core/lighting/moodPresets.ts` (`MOOD_PRESETS.neutral` mit reinweißem 6500K-Licht, 0 Bloom, 0 Vignette und neutraler Exposure als Standard)
  - `src/components/viewer3d/Scene3D.tsx` (Kamera-Preset `first-person` auf 170 cm Erwachsenen-Augenhöhe und 115 cm Kind-Schnellwahl; automatische Positionierung 80 cm hinter der Zimmertür mit Blick in den Raum; menschliches 55° FOV zur Vermeidung von Weitwinkelverzerrungen)
  - `src/components/viewer3d/StudioStage3D.tsx` (`computeDominantWindowDirection` richtet Sonnenlicht dynamisch an realen Fenstern aus `alignSunWithWindows`)
  - `src/components/viewer3d/decor/ProceduralCurtain3D.tsx`, `BedModel.tsx`, `DeskModel.tsx`, `DiningTableModel.tsx` (Deko-Toggle `showDecor: false` blendet Beiwerk für nüchterne Stellproben aus; separate Raumlicht-Schaltung)
  - `tests/sprint3HonestVisuals.test.ts` (35 neue Unit-Tests)
- **Zusammenfassung:** Verlässliche, unromantisierte Raumwahrnehmung auf menschlicher Augenhöhe. 23/23 Testdateien (289 Tests) 100% grün.

---

## [2026-10-24] Sprint 4: UI, UX, Präzision & Maßstabsgetreuer Plan-Export

- **Action:** `TAPE_MEASURE`, `ORTHO_SNAP`, `UNDO_REDO`, `AUTOSAVE` & `SCALE_SVG_EXPORT`
- **Aktualisierte Wiki-Seiten:**
  - [`wiki/concepts/precision-editor-and-scale-export.md`](concepts/precision-editor-and-scale-export.md)
  - [`wiki/concepts/collision-detection.md`](concepts/collision-detection.md)
  - [`wiki/index.md`](index.md)
- **Geänderte & Neue Code-Module:**
  - `src/core/measureMath.ts` (Interaktives Maßband mit Punkt-zu-Punkt-Messung und Separating-Axis-Theorem Kante-zu-Kante-Minimaldistanzen zwischen Möbeln und Wänden)
  - `src/core/wallMath.ts` (90°-Orthogonal-Winkelfang `snapAngleToOrthogonal` mit grüner Einrastanzeige `#10b981`; konfigurierbares Fangraster 1/5/10/25 cm `snapValueToGrid`)
  - `src/store/useFloorplanStore.ts` (30-Schritt Undo/Redo `undoStack`/`redoStack` mit Tastatur-Shortcuts `Ctrl+Z`, `Ctrl+Y`; LocalStorage-Autosave bei `beforeunload`/`visibilitychange`; Startzustand als sauberer leerer Raum `empty-room`)
  - `src/core/export/planSvgExport.ts` (Maßstabsgetreuer Vektor-SVG-Export im Maßstab 1:50 und 1:100 für DIN A4/A3 mit normiertem Plankopf, grafischer Maßstabsleiste, Netto-Raumstempeln und Bemaßungsketten)
  - `src/components/layout/TopBar.tsx` (Plan-Export-Modal, Undo/Redo-Buttons, Maßband-Werkzeug)
  - `tests/measureMath.test.ts`, `tests/editorPrecisionSnap.test.ts`, `tests/storeUndoAutosave.test.ts`, `tests/planSvgExport.test.ts` (31 neue Unit-Tests)
- **Zusammenfassung:** Vollständige Fertigstellung aller 4 Sprints. Höchste Zeichenpräzision, Session-Sicherheit und druckfertiger Vektorexport nach DIN 1356. 27/27 Testdateien (320 Tests) 100% grün, sauberer TypeScript- und Vite-Build, gemergt auf `master`.
