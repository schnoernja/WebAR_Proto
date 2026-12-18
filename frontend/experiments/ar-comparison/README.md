# Markerloser AR-Test für die Klimawoche

| Testseite | Kamera und Tracking | Darstellung |
| --- | --- | --- |
| [ReactVision](./reactvision.html) | ReactVision 1.5.0 übernimmt Kamera, Sensoren und Tracking über `ViroArSession` | Viro |
| [tinyvio](./tinyvio.html) | Eigene Kameravorschau und Sensorverarbeitung, tinyvio direkt als WebAssembly im Web Worker | Three.js aus dem Projekt |

Der Vergleich prüft das vollständige ReactVision-SDK gegen die direkte Einbindung von tinyvio. [ReactVision verwendet intern ebenfalls tinyvio](https://github.com/ReactVision/viro-web-renderer). Die direkte Variante lädt aus dem Paket nur `slam/tinyvio-slam.js` und `slam/tinyvio-slam.wasm`. Sie reicht erst nach der Antwort des Workers das nächste Kamerabild weiter. Die Videovorschau läuft unabhängig davon.

Beide Seiten verwenden die originalen GLB-Dateien der Szenarien A und B. ReactVision legt die Bodenfläche beider Modelle (lokal Y = 0) auf die erkannte Ebene. Der feste Höhenversatz von −1,86 m in Szenario B entfällt bei diesem lokalen Test. Maßstab, Drehung und horizontale Versätze bleiben erhalten.

Für einen Vergleich auf demselben Gerät im selben Browser das gleiche Szenario auswählen und dieselbe Stelle aus derselben Höhe anvisieren. Bildfluss vor der Platzierung und Stabilität nach dem Setzen getrennt beurteilen. Unterschiede können auch durch die Kameraverarbeitung oder die Darstellung entstehen.

## GitHub Pages

Der bestehende Workflow **Deploy GitHub Pages** veröffentlicht die Testseiten mit dem Projekt. Nach einem Push auf `develop` und erfolgreichem Workflow sind sie direkt per HTTPS erreichbar.

- [ReactVision auf GitHub Pages](https://schnoernja.github.io/WebAR_Proto/experiments/ar-comparison/reactvision.html)
- [tinyvio auf GitHub Pages](https://schnoernja.github.io/WebAR_Proto/experiments/ar-comparison/tinyvio.html)

Die öffentlichen Test-URLs können auf dem Handy ohne USB-Debugging geöffnet werden.

[Kameradiagnose auf GitHub Pages](https://schnoernja.github.io/WebAR_Proto/experiments/ar-comparison/camera-diagnose.html) ermöglicht den Vergleich **Nur Kamera** und **Kamera und tinyvio**. Beide Messungen verwenden die native Videovorschau. Die zweite Messung ergänzt die Flächenerkennung, ohne 3D-Renderer oder Modell. Die Seite zeigt Kamera-FPS, Tracking-Updates und die Dauer der längsten Browser-Frame-Pause an.

## Ablauf auf dem Handy

**Android per USB.** USB-Debugging aktivieren, das Handy anschließen und den Entwicklungsserver im Projektverzeichnis starten.

```powershell
npm --prefix frontend run dev
```

In einem zweiten Terminal die Portweiterleitung einrichten.

```powershell
adb reverse tcp:5173 tcp:5173
```

Auf dem Android-Handy `http://127.0.0.1:5173` öffnen und den Testpfad anhängen.

**iPhone oder Test im WLAN.** Das Verzeichnis `frontend` über einen für das Handy erreichbaren HTTPS-Testserver mit vertrauenswürdigem Zertifikat bereitstellen. Die HTTPS-Adresse als Basis für den Testpfad verwenden.

Die Testpfade lauten `/experiments/ar-comparison/reactvision.html` und `/experiments/ar-comparison/tinyvio.html`. ReactVision und tinyvio werden über das CDN geladen und brauchen keinen Lizenzschlüssel.

1. Szenario A wählen, den AR-Test starten und Kamera- sowie gegebenenfalls Bewegungssensor-Zugriff erlauben.
2. Einen Boden mit sichtbarer Struktur anvisieren und das Handy langsam seitlich bewegen. Drehen auf der Stelle reicht für die Tiefenschätzung nicht aus. Der Kreis erscheint innerhalb der erfassten Kontur einer nach oben gerichteten Fläche mindestens 35 cm unter der Kamera. Bei hinreichend ruhiger Position wird er grün.
3. Bei ReactVision wird der Kreis nach mindestens sechs stabilen Messungen über mindestens 300 ms grün. Auf den grünen Kreis oder auf **Hier platzieren** tippen. Dieser Tipp speichert die Position als Ursprung im lokalen Koordinatensystem und startet das Laden des 3D-Modells. Weitere Treffer verschieben die platzierte Szene nicht.
4. An einer markanten Bodenstelle platzieren, seitwärts gehen, den Startpunkt vollständig aus dem Bild drehen und zurückgehen. Dabei Höhe, Zittern und den Versatz zur ursprünglichen Stelle getrennt bewerten. **Neu platzieren** löscht den Anker.
5. Vor dem Wechsel zur anderen Testseite auf **Beenden** tippen. Beim Wechsel in den Hintergrund beendet die Testseite ebenfalls die laufende Sitzung und gibt die Kamera frei. Der Anker geht dabei verloren.

Die Testseiten verlangen metrisches Tracking und eine vom Tracker gelieferte Flächenkontur. Der Tracker klassifiziert die Fläche geometrisch. Ob sie tatsächlich der Boden ist, entscheidet der Nutzer durch das Anvisieren und Bestätigen. Der Anker gilt für die laufende Sitzung.

Bei ReactVision bleibt der Kreis bei kurzen Messlücken bis zu 200 ms gelb sichtbar. Ein Tipp erfordert weiterhin einen aktuellen Treffer. Nach der Platzierung darf der Startpunkt außerhalb des Bildes liegen. Solange nur noch Drehungen gemessen werden, hält der Renderer die letzte Position höchstens 250 ms. Bei längerem Verlust blendet die Seite die Szene aus, bis wieder drei aufeinanderfolgende vollständige Messungen vorliegen. Ob die ursprüngliche Position dann noch stimmt, muss der Rundgang zeigen.

Firefox für Android liefert die Drehgeschwindigkeiten in der Reihenfolge X, Y, Z als alpha, beta, gamma. Die ReactVision-Seite korrigiert die Zuordnung für Viro 1.5.0 beim Aufruf von `feedImu`. Bei einem SDK-Wechsel die Reihenfolge erneut prüfen. [Firefox-Sensorverarbeitung](https://github.com/mozilla-firefox/firefox/blob/main/dom/system/nsDeviceSensors.cpp) · [Viro 1.5.0](https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/dist/arSession.js)

Der Anbieter liefert die MIT-Lizenz und die Drittlizenzhinweise mit der gepinnten Version. Bei eigener Verteilung die Originalhinweise mitliefern. [MIT-Lizenz des Pakets](https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/LICENSE) · [Drittlizenzen](https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/THIRD-PARTY-LICENSES.md)
