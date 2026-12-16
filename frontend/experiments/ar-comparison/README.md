# Markerloser AR-Test für die Klimawoche

| Testseite | Kamera und Tracking | Darstellung |
| --- | --- | --- |
| [ReactVision](./reactvision.html) | tinyvio über ViroArSession aus ReactVision 1.5.0 | Viro |
| [tinyvio](./tinyvio.html) | dieselbe Version von tinyvio und dieselbe Kameraverarbeitung | Three.js aus dem Projekt |

Der Vergleich zeigt Unterschiede zwischen Renderern und ihrer Anbindung an denselben Tracker. Beide Seiten laden die originalen GLB-Dateien und Platzierungseinstellungen der Szenarien A und B. Die Seiten liegen außerhalb des Produktions-Builds.

## Ablauf auf dem Handy

Im Verzeichnis `frontend` einen vertrauenswürdigen HTTPS-Server für das lokale Netzwerk starten. Zum Beispiel lässt sich dafür der bereits dokumentierte Testserver verwenden.

```powershell
npx @zappar/zapworks-cli serve . --lan
```

Auf dem Handy an die angezeigte HTTPS-Adresse `/experiments/ar-comparison/reactvision.html` oder `/experiments/ar-comparison/tinyvio.html` anhängen. Die CLI stellt hier nur Dateien über HTTPS bereit. ReactVision und tinyvio werden über das CDN geladen und brauchen keinen Lizenzschlüssel.

1. Szenario A wählen, den AR-Test starten und Kamera- sowie gegebenenfalls Bewegungssensor-Zugriff erlauben.
2. Die Kamera langsam über einen Boden mit sichtbarer Struktur schwenken. Der Kreis erscheint nur innerhalb der vom Tracker gemeldeten Kontur einer aufwärts gerichteten horizontalen Fläche unterhalb der Kamera. Bei hinreichend ruhiger Position wird er grün.
3. Auf den Kreis oder auf **Hier platzieren** tippen. Dieser Tipp speichert die Position als Ursprung im lokalen Koordinatensystem. Weitere Treffer verschieben die platzierte Szene nicht.
4. Seitwärts gehen, kurz vom Anker wegschauen und zurückblicken. Höhe, Zittern und Versatz getrennt bewerten. **Neu platzieren** löscht den Anker.

Die Testseiten verlangen metrisches Tracking und eine vom SDK gelieferte Flächenkontur. Das SDK klassifiziert die Fläche geometrisch. Ob sie tatsächlich der Boden ist, entscheidet der Nutzer durch das Anvisieren und Bestätigen. Der Anker gilt für die laufende Sitzung.

Der Anbieter liefert die MIT-Lizenz und die Drittlizenzhinweise mit der gepinnten Version. Bei eigener Verteilung die Originalhinweise mitliefern. [MIT-Lizenz des Pakets](https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/LICENSE) · [Drittlizenzen](https://cdn.jsdelivr.net/npm/@reactvision/viro-web-renderer@1.5.0/THIRD-PARTY-LICENSES.md)
