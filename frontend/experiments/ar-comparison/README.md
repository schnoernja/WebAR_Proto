# Markerloser AR-Test für die Klimawoche

| Testseite | Kamera und Tracking | Darstellung |
| --- | --- | --- |
| [ReactVision](./reactvision.html) | tinyvio über ViroArSession aus ReactVision 1.5.0 | Viro |
| [tinyvio](./tinyvio.html) | dieselbe Version von tinyvio und dieselbe Kameraverarbeitung | Three.js aus dem Projekt |

Der Vergleich zeigt Unterschiede zwischen Renderern und ihrer Anbindung an denselben Tracker. Beide Seiten laden die originalen GLB-Dateien und Platzierungseinstellungen der Szenarien A und B.

## GitHub Pages

Der bestehende Workflow **Deploy GitHub Pages** veröffentlicht die Testseiten mit dem Projekt. Nach einem Push auf `develop` und erfolgreichem Workflow sind sie direkt per HTTPS erreichbar.

- [ReactVision auf GitHub Pages](https://schnoernja.github.io/WebAR_Proto/experiments/ar-comparison/reactvision.html)
- [tinyvio auf GitHub Pages](https://schnoernja.github.io/WebAR_Proto/experiments/ar-comparison/tinyvio.html)

Die öffentlichen Test-URLs können auf dem Handy ohne USB-Debugging geöffnet werden.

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
2. Die Kamera langsam über einen Boden mit sichtbarer Struktur schwenken. Der Kreis erscheint nur innerhalb der vom Tracker gemeldeten Kontur einer aufwärts gerichteten horizontalen Fläche unterhalb der Kamera. Bei hinreichend ruhiger Position wird er grün.
3. Auf den Kreis oder auf **Hier platzieren** tippen. Dieser Tipp speichert die Position als Ursprung im lokalen Koordinatensystem und startet das Laden des 3D-Modells. Weitere Treffer verschieben die platzierte Szene nicht.
4. Seitwärts gehen, kurz vom Anker wegschauen und zurückblicken. Höhe, Zittern und Versatz getrennt bewerten. **Neu platzieren** löscht den Anker.

Die Testseiten verlangen metrisches Tracking und eine vom SDK gelieferte Flächenkontur. Das SDK klassifiziert die Fläche geometrisch. Ob sie tatsächlich der Boden ist, entscheidet der Nutzer durch das Anvisieren und Bestätigen. Der Anker gilt für die laufende Sitzung.

Der Anbieter liefert die MIT-Lizenz und die Drittlizenzhinweise mit der gepinnten Version. Bei eigener Verteilung die Originalhinweise mitliefern. [MIT-Lizenz des Pakets](https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/LICENSE) · [Drittlizenzen](https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/THIRD-PARTY-LICENSES.md)
