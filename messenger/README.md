# Kimbo

Ein privater Messenger nur für eingeladene Mitglieder. Web-App, die man sich
ohne App Store aufs Handy oder den Rechner installiert. Alle Chats sind
Ende-zu-Ende-verschlüsselt.

Dieses Verzeichnis ist ein eigenständiges Projekt und hat mit dem Rest des
Repositorys nichts zu tun. Es kann jederzeit in ein eigenes Repository umziehen.

## Was drin ist

- Anmeldung nur mit Einladungscode, Einladungslinks mit Ablaufdatum
- Einzel- und Gruppenchats, immer verschlüsselt; „Neue Gruppe“ direkt oben in der Chatliste
- Sicherheits-Anzeige oben in der Mitte, Antippen zeigt, was geschützt ist
- Fotos, Videos, Dateien und Sprachnachrichten, ebenfalls verschlüsselt; Vorschau vor dem Senden, Sprachnachrichten mit echter Wellenform
- Antworten, Reaktionen, Bearbeiten, Weiterleiten, „Für alle löschen“
- Haken für gesendet und gelesen, „schreibt …“, online / zuletzt online
- Online-Status und Lesebestätigungen abschaltbar
- Aktivität („Am Essen“, „Schlafe“ …) mit Vorschlägen oder eigenem Text, sichtbar in der Lobby über der Chatliste, auf Wunsch mit Ablaufzeit
- Vollständige Emoji-Auswahl mit Suche und Hauttönen, für Nachrichten, Reaktionen und Aktivität
- Reiter „Du“ unten rechts mit eigenem Profilbild: Bild, Name, Aktivität, QR-Code, Geräte, Abmelden; die Einstellungen der App liegen im Reiter daneben
- Profilbild und Name, Gruppenbild, Mitglieder hinzufügen und entfernen
- Blockieren, Chat löschen, Gruppe verlassen
- Mehrere Geräte pro Konto, Geräte aus der Ferne abmelden
- Wiederherstellungsschlüssel für neue Geräte, Zurücksetzen bei Verlust
- Sprach- und Videoanrufe zu zweit, verschlüsselt, mit Stummschalten und Kamera aus
- Schwarzes Erscheinungsbild mit graviertem Hintergrundmuster, kurzes Logo beim Öffnen mit Lichtstreifen, installierbar als App
- Eigene Schriften (Inter für den Text, Jost für Titel und Namenszug), mitgeliefert, kein Nachladen aus dem Netz
- Sechs Farbstimmungen (Dark Mode, Midnight, Gold, Platin, Pink, Creme), umschaltbar oben in der Leiste und in den Einstellungen; Pink und Creme ändern auch die Formen von Schaltflächen und Sprechblasen, Creme ist das eine helle Aussehen
- Chat-Hintergrund mit sieben Vorlagen und „Ohne“ (Einstellungen): scharf auf dem Sperrbildschirm, verschwommen hinter Chatliste und Nachrichten; erzeugt mit Seedream 5.5, als Bilder in `public/backdrops/`
- Selbstlöschende Nachrichten pro Chat (1 Stunde, 1 Tag, 1 Woche), mit Countdown an der Nachricht
- Eigener QR-Code zum Abfotografieren, öffnet beim Gegenüber direkt einen Chat
- App-Sperre mit Code, automatisches Sperren, Inhalt im App-Umschalter verborgen
- Notfall-Code: ein zweiter Code, der das Gerät beim Entsperren sofort leert
- Tarn-Bereich: ein eigener Code öffnet eine harmlose Version der App mit selbst geschriebenen Chats; getrennt verschlüsselt, nur auf dem Gerät, kein Weg von dort zum echten Konto
- Getarnte Mitteilungen: frei wählbarer Titel und Text, pro Kontakt eigener Text oder stumm, mit Beispielbild vom Sperrbildschirm
- Mitteilungen auch bei geschlossener App (Push), abschaltbar und standardmäßig aus; der Server gibt dabei weder Absender noch Inhalt heraus, nur „in diesem Chat ist etwas angekommen“
- Suche in den Nachrichten, nicht nur in Chat-Namen; läuft auf dem Gerät, der Server erfährt nichts davon, abschaltbar
- Ein Suchtreffer springt direkt zur Nachricht und lässt sie kurz aufleuchten
- Chats oben anheften oder ins Archiv legen (Zeile gedrückt halten oder Rechtsklick); gilt nur für das eigene Konto
- Linie „Neue Nachrichten“ beim Öffnen eines Chats mit Ungelesenem
- Nach rechts wischen zum Antworten
- Fotos und Dateien ohne Verbindung auswählen: sie warten und gehen von selbst raus, solange die App offen bleibt
- Erwähnungen mit @Name in Gruppen, mit „@“-Zeichen in der Chatliste
- „Gelesen von …“ für eigene Nachrichten in Gruppen
- Umfragen (eine Stimme pro Person, änderbar); Stimmen reisen verschlüsselt wie Nachrichten
- Nachrichten merken (Stern), Liste im Reiter „Du“, bleibt nur auf dem Gerät
- Eine Nachricht im Chat anpinnen (in Gruppen nur die Verwaltung)
- Standort senden: ein einzelner Punkt, kein Live-Standort, keine eingebettete Karte
- Entwürfe in der Chatliste, „Als ungelesen markieren“, stumm für 8 Stunden / 1 Woche
- Mehrere Nachrichten auswählen (merken, weiterleiten, löschen)
- Medien, Dateien und Links eines Chats auf einer Seite
- „Notizen an mich“: ein verschlüsselter Chat nur mit sich selbst
- Foto vor dem Senden drehen, zuschneiden, mit Bildunterschrift versehen
- „Einmal ansehen“ für ein Foto im Zweier-Chat: nach dem Öffnen wird es auf dem Server gelöscht (ein Bildschirmfoto lässt sich nicht verhindern)
- Sprachnachrichten in 1×, 1,5× und 2×
- Chat-Hintergrund: Vorlagen, eigenes Foto (bleibt auf dem Gerät), Regler fürs Verschwimmen, anderer Hintergrund pro Chat; das Bild bewegt sich beim Neigen des Geräts leicht mit
- Schriftgröße in Chats einstellbar
- Einzelne Chats sperren: beim Öffnen wird der App-Code erneut verlangt (setzt die Code-Sperre voraus)
- Gruppen: Admins können weitere Personen zur Verwaltung machen
- Text hervorheben: `*fett*`, `_kursiv_`, `~durchgestrichen~` und `` `Code` ``
- Zweimal tippen setzt ein Herz
- „Später senden“: die Nachricht wartet verschlüsselt auf dem Gerät und geht raus, wenn die App zum Zeitpunkt offen ist, sonst beim nächsten Öffnen
- Sprachnachricht anhalten, fortsetzen und vor dem Senden anhören
- Foto-Betrachter mit Zoom (zwei Finger, Doppeltipp), Wischen zum nächsten Foto, Sichern und Teilen; einmalige Fotos bleiben davon ausgenommen
- Knopf zurück nach unten mit Zähler für neue Nachrichten; Tipp auf ein Zitat springt zur ursprünglichen Nachricht
- Entwürfe überleben das Schließen der App, sofern ein App-Code gesetzt ist (nur dann liegt der Speicher verschlüsselt auf dem Gerät)
- Kleiner Pfeil an jeder Nachricht öffnet das Menü; dort neu: Teilen, Sichern (auch Sprachnachrichten), Text kopieren bei Fotos, Info zur Nachricht
- Textfeld in gewohnter Größe: eine Zeile 36 px hoch, Schrift 17 px, wächst bis fünf Zeilen
- Tempo-Einstellung: „Leicht und schnell“ lässt Milchglas und Unschärfe weg (auf schwachen Handys automatisch)
- Weiterleiten an mehrere Chats auf einmal
- Suche in einem Chat, eingrenzbar auf Fotos & Videos, Links, Dateien, Sprachnachrichten
- Sticker aus eigenen Fotos
- Angeheftete Chats lassen sich nach oben und unten schieben; die Reihenfolge gilt auf allen Geräten
- Lesebestätigung für einzelne Chats abschaltbar
- Halten einer Nachricht öffnet die Emoji-Auswahl zuverlässig (ein leicht zitternder Finger bricht nicht mehr ab); eine Reaktion pro Person, eine neue ersetzt die alte
- Wischen: Nachricht nach links zeigt die Info; Chat in der Liste nach links archiviert, nach rechts markiert als ungelesen
- Leiste zum Hervorheben markierter Wörter (fett, kursiv, durchgestrichen, Schreibmaschine)
- Warnung auf allen eigenen Geräten, wenn sich ein neues Gerät ins Konto einloggt
- Fünf weitere Farbvarianten: Smaragd und Bordeaux (dunkel), Champagner und Silber (hell, mit Schaltflächen wie gebürstetes Metall), Hell
- Reiter „Anrufe“ mit Liste der letzten Anrufe (bleibt auf dem Gerät) und Zähler für verpasste
- Einladen per QR-Code oder Link direkt in der App (Einstellungen → „Jemanden einladen“): für eine Person oder bis zu 10 bzw. 50 Anmeldungen, gültig 7 Tage. Erstellen kann sie nur das Konto, das den Server betreibt
- Wer eine Einladung öffnet, sieht zuerst eine Seite, die erklärt, was ihn erwartet, dann die Anmeldung
- Nach der Anmeldung: eigenen Code festlegen, Fingerabdruck oder Gesicht einschalten, kurze Einführung in fünf Karten (jederzeit wieder unter Einstellungen → „Kurze Einführung“)
- Wischen mit Widerstand und sichtbarem Ziel; an der Marke rastet es ein und tickt kurz
- Fühlbares Tippen: kurzes Vibrieren beim Wischen, Halten, Senden, Reiterwechsel und Umschalten (Android über die Vibration, iPhones über echte Schalter; abschaltbar und mit Test unter Einstellungen → „Fühlen“)
- Das Bild hinter dem Code treibt sehr langsam (ersetzt das Mitbewegen beim Neigen; ohne Ladezeit, aus bei „Bewegung reduzieren“ und im Tempo „Leicht und schnell“)
- Auf Fotos malen, schreiben und Stellen schwärzen; mehrere Fotos erscheinen als ein Block
- Kontakt teilen: eine Karte, über die der andere direkt einen Chat beginnt
- Ordner über der Chatliste (Alle, Ungelesen, Gruppen, eigene); eigene Ordner bleiben auf dem Gerät
- Zu einem Tag springen; Chat als Datei sichern, verschlossen mit eigenem Passwort (nur Texte)
- Entsperren mit Fingerabdruck oder Gesicht (WebAuthn mit PRF): der Code bleibt gültig, die App sieht nie den Fingerabdruck
- Sicherheits-Check: eine Seite, die zeigt, was eingerichtet ist und was fehlt
- Neue Chats können von Anfang an selbstlöschend sein
- Töne für neue Nachrichten bei offener App, pro Chat wählbar; Farbe der eigenen Nachrichten wählbar
- Speicher-Übersicht; sanfte Bewegungen (abgeschaltet, wenn das Gerät „Bewegung reduzieren“ meldet)

- Fotos bekommen beim Senden eine kleine, ebenfalls verschlüsselte Kopie; im Chat lädt nur sie, das volle Foto erst beim Öffnen (Einmal-Fotos haben keine Kopie)
- Fünf falsche Codes an einem gesperrten Chat sperren die ganze App; dort zählen die Versuche endgültig
- Zeichnet ein Bildschirm nicht, erscheint ein Hinweis mit „Neu laden“ statt einer leeren Seite

Bewusst nicht eingebaut: Link-Vorschau (der Server müsste fremde Seiten abrufen und erführe die Links;
`url_preview_enabled` bleibt aus), Sprachnachricht als Text (ginge im Browser nur über die Spracherkennung
des Herstellers, also außer Haus) und Video-Schnitt (im Browser nicht verlässlich auf allen Geräten).
- Nachrichten ohne Internet bleiben im Chat stehen und gehen von selbst raus, sobald wieder Verbindung da ist
- Neutrales Erscheinungsbild: Name und Symbol der App wählbar (Notizen, Kalender, Wetter, Fitness, Musik, Sounds, Podcasts, Rechner; eigene Symbole, keine Kopien fremder Marken)
- Sicherheitsnummer zum Abgleich mit dem Kontakt, Warnung bei geändertem Schlüssel

Noch nicht drin: Gruppenanrufe, Warnung bei Bildschirmfotos (im
Browser technisch nicht möglich).

## Vorgemerkt (noch nicht gebaut)

Beides braucht den eigenen Server und wird mit ihm zusammen umgesetzt.

- **Jedes Mitglied darf einladen, höchstens drei Personen.** Heute kann nur das
  Betreiber-Konto Einladungen erstellen. Geplant ist ein kleines Zusatzstück auf dem
  Server, das pro Konto mitzählt und Einladungen für genau eine Anmeldung ausgibt.
- **Light und Pro.** Light ist kostenlos, Pro wird einmalig oder im Abo freigeschaltet
  und enthält die zusätzlichen Schutzfunktionen (zum Beispiel Notfall-Code, Tarnung,
  gesperrte Chats, selbstlöschende Nachrichten, Warnung bei neuem Gerät). Welche
  Funktion wohin gehört und wie bezahlt wird, ist noch offen. Fest steht: Die
  Verschlüsselung von Nachrichten, Fotos und Anrufen bleibt in beiden Versionen gleich.

## Anrufe

Sprach- und Videoanrufe gibt es in Einzelchats, über die Symbole oben im Chat.
Ton und Bild sind zwischen den beiden Geräten verschlüsselt.

- Es klingelt nur, solange die App beim Gegenüber geöffnet oder im Hintergrund
  ist. Die Mitteilung dazu zeigt den Tarntext, nicht „Anruf“.
- „IP-Adresse bei Anrufen verbergen“ (Einstellungen, standardmäßig an) leitet
  Anrufe über den eigenen Server. Das Gegenüber sieht dann nur dessen Adresse.
- Der Server braucht dafür offene Ports: 3478 (UDP und TCP) und 49160–49200
  (UDP). `setup.sh` richtet den Vermittler (coturn) mit ein.
- Mit `test-lokal.sh` gibt es keinen Vermittler: Anrufe klappen dort nur, wenn
  beide Geräte im selben WLAN sind.

Stand der Prüfung: Sprach- und Videoanruf, Stummschalten, Auflegen, Ablehnen
und Abbrechen sind zwischen zwei Browsern getestet. Der Vermittler ist mit
dessen eigenem Prüfwerkzeug getestet (leitet mit richtigem Schlüssel weiter,
lehnt falsche ab), aber noch nicht mit einem echten Anruf zwischen zwei Handys
in verschiedenen Netzen.

## Aufbau

| Teil | Aufgabe |
|---|---|
| `src/` | Die App (React, TypeScript). `mx.ts` enthält alles, was mit dem Server spricht. |
| Matrix-Server (Synapse) | Speichert Konten und verschlüsselte Nachrichten. Klartext sieht er nie. |
| `src/emoji.json` | Emoji-Liste mit deutschen Suchbegriffen, erzeugt mit `node scripts/emoji.mjs`. Gezeichnet werden die Emojis vom Gerät: auf iPhone und Mac die von Apple. |
| `deploy/` | Fertiges Paket für einen eigenen Server: Synapse, Caddy (HTTPS), Einladungs-Skript. |

Die Verschlüsselung ist nicht selbst gebaut. Sie kommt aus der offiziellen
Matrix-Bibliothek (`matrix-js-sdk` mit der auditierten Rust-Kryptografie
vodozemac, Verfahren Olm/Megolm). Schlüssel gehen nur an Geräte, die ihr
Besitzer mit dem Wiederherstellungsschlüssel bestätigt hat.

## Lokal starten

Die App braucht einen Matrix-Server. Für die Entwicklung reicht ein lokaler
Synapse auf Port 8008, konfiguriert mit den Zeilen aus `deploy/kimbo.yaml`.

```sh
npm ci
npm run dev          # http://localhost:5199, leitet /_matrix an localhost:8008 weiter
```

Ein anderer Server: `KIMBO_HOMESERVER=http://host:port npm run dev`.

## Klick-Vorschau ohne Server

Die echten Bildschirme mit Beispieldaten, als eine einzelne HTML-Datei. Zum
Zeigen und Beurteilen der Oberfläche: nichts wird gesendet, nichts ist
verschlüsselt, Antworten sind gespielt.

```sh
npx vite build -c vite.demo.config.ts && node scripts/demo-page.mjs
# Ergebnis: dist-demo/kimbo-vorschau.html
```

Die Beispielwelt liegt in `src/demo/`.

## Demo auf den Home-Bildschirm

`node scripts/demo-site.mjs` (nach dem Vorschau-Build) legt die Vorschau als
kleine Webseite in `../docs` ab. Auf GitHub unter Settings → Pages als Quelle
den Branch und den Ordner `/docs` wählen, dann ist sie unter
`https://<name>.github.io/JARV/` erreichbar und lässt sich in Safari über
Teilen → „Zum Home-Bildschirm“ wie eine App ablegen, auch getarnt. Es bleiben
Beispieldaten: nichts wird gesendet.

## Auf dem Handy testen, ohne Server

Kostenlos, nur mit einem Computer und Docker Desktop. Ein Cloudflare-Tunnel
gibt der App eine vorübergehende HTTPS-Adresse.

```sh
cd deploy
./test-lokal.sh          # baut, startet und zeigt den Einladungslink fürs Handy
./test-lokal.sh link     # weiterer Einladungslink
./test-lokal.sh stop     # anhalten, Daten bleiben
./test-lokal.sh reset    # anhalten und alle Testdaten löschen
```

Nur zum Ausprobieren: Es läuft, solange der Computer an ist, und jeder Start
bringt eine neue Adresse. Dann muss die App auf dem Handy neu hinzugefügt und
neu angemeldet werden.

## Auf einen eigenen Server bringen

Voraussetzungen: ein kleiner Linux-Server mit Docker (ab etwa 2 GB RAM), eine
Domain, deren DNS auf den Server zeigt, und Node.js zum Bauen der App.

```sh
npm ci && npm run build
cd deploy
./setup.sh chat.deine-domain.de
```

Danach einmal das Admin-Konto anlegen und Einladungen erzeugen:

```sh
docker compose exec synapse register_new_matrix_user -c /data/homeserver.yaml -a http://localhost:8008
./invite.sh          # ein Link, eine Anmeldung, 7 Tage gültig
./invite.sh 5 2      # ein Link für 5 Anmeldungen, 2 Tage gültig
```

HTTPS-Zertifikate holt Caddy selbst. Von außen müssen die Ports 80 und 443
erreichbar sein, für Anrufe zusätzlich 3478 (UDP/TCP) und 49160–49200 (UDP).

Stand der Prüfung: App, Serverkonfiguration (`kimbo.yaml`), Einladungs-Skript
und die Sicherheits-Header aus dem `Caddyfile` sind gegen einen echten Synapse
getestet. `test-lokal.sh` ist mit Docker durchgelaufen (Einrichten, Anmelden,
Anhalten, Neustart, Löschen), nur der Cloudflare-Tunnel selbst nicht. `setup.sh`
nutzt dieselben Schritte, ist aber noch nicht auf einem Server mit echter Domain
gelaufen.

## Sicherheit: was schützt, was du selbst tun musst

Eingebaut:

- Ende-zu-Ende-Verschlüsselung für Text, Medien und Sprachnachrichten
- Neue Geräte lesen erst nach Eingabe des Wiederherstellungsschlüssels mit
- Kein Kontakt zu anderen Servern, keine öffentlichen Räume, keine Gäste
- Strenge Browser-Regeln (CSP): kein fremder Code, kein Einbetten in andere Seiten
- Admin-Schnittstelle von außen gesperrt
- Mitteilungen sind standardmäßig aus und zeigen nie Absender oder Inhalt,
  sondern einen Tarntext. Global einstellbar, pro Kontakt überschreibbar.
- Push bei geschlossener App ist ebenfalls standardmäßig aus. Eingeschaltet
  gibt der Server dem Mitteilungs-Dienst nur die Chat-Adresse und die Nummer
  der Nachricht; der Inhalt ist serverseitig abgeschaltet (`include_content:
  false`) und die Zustellung ist zusätzlich mit Schlüsseln verschlüsselt, die
  nur der empfangende Browser hat. Das Tarnzitat liegt dafür unverschlüsselt
  auf dem Gerät, weil der Hintergrund-Helfer den Code nicht kennt.
- Die Suche in Nachrichten legt eine Liste der Texte auf dem Gerät ab. Sie
  verlässt das Gerät nie, wird beim Löschen des Geräts mitgelöscht, und
  gelöschte sowie selbstlöschende Nachrichten fallen sofort heraus.
- App-Sperre: Mit Code sind Anmeldung und Schlüssel auf dem Gerät verschlüsselt
  gespeichert. Sperrt nach Zeit im Hintergrund, nach 10 falschen Codes wird das
  Gerät geleert.
- Fotos verlieren vor dem Senden Ort, Kameradaten und Dateinamen
- Warnung im Chat, wenn sich der Schlüssel eines Kontakts ändert
- Anmelde- und Registrierversuche sind gedrosselt, IP-Adressen werden nach
  einem Tag gelöscht, der Server protokolliert nur Warnungen
- Keine Suchmaschinen, kein öffentliches Nutzer- oder Raumverzeichnis

Deine Aufgabe, alles ohne oder mit wenig Kosten:

1. **Server-Zugang absichern.** SSH nur mit Schlüssel, Passwort-Login und Root-Login aus. Firewall auf 22, 80, 443.
2. **Automatische Updates.** `unattended-upgrades` fürs System, einmal im Monat `docker compose pull && docker compose up -d`.
3. **Hoster-Konto mit Zwei-Faktor.** Wer das Hoster-Konto übernimmt, übernimmt den Server.
4. **Langes Admin-Passwort**, nur im Passwortmanager. Das Admin-Konto nicht zum Chatten benutzen.
   Für Einladungen aus der App leitet `deploy/Caddyfile` genau eine Adresse der
   Verwaltung durch (`POST /_synapse/admin/v1/registration_tokens/new`); der Server
   verlangt dort weiterhin die Anmeldung des Betreiber-Kontos. Alles andere unter
   `/_synapse/` bleibt von außen gesperrt.
   Einladen aus der App heißt also: mit dem Betreiber-Konto angemeldet sein. Wer das
   nicht möchte, erzeugt Einladungen weiter mit dem Skript auf dem Server.
5. **Einladungen kurzlebig halten.** Ein Link pro Person, über einen anderen Kanal schicken.
6. **Backups verschlüsseln.** Der Ordner `deploy/synapse/` enthält die Datenbank. Nachrichten darin sind verschlüsselt, Metadaten (wer mit wem, wann) nicht.
7. **Mitglieder anleiten:** Wiederherstellungsschlüssel in den Passwortmanager, Gerätesperre aktiv, unbekannte Geräte in den Einstellungen abmelden.

Grenzen, die du kennen solltest:

- Die App-Sperre ist so stark wie der Code. Sechs Ziffern halten neugierige
  Blicke ab, aber niemanden, der das entsperrte Handy kopieren und in Ruhe
  probieren kann. Dafür einen längeren Code mit Buchstaben wählen.
- Push verrät dem Mitteilungs-Dienst des Browser-Herstellers (Google, Apple,
  Mozilla), dass dieses Gerät geweckt wurde, und wann. Was, von wem und in
  welchem Chat erfährt er nicht. Das lässt sich nicht vermeiden, so
  funktionieren Mitteilungen auf jedem Handy. Wer das nicht will, lässt den
  Schalter aus und bekommt Mitteilungen nur bei offener App.
- Auf dem iPhone geht Push nur, wenn die App auf dem Home-Bildschirm liegt.
- Solange die App gesperrt ist, kommt die Mitteilung mit Tarntext an, der
  Inhalt bleibt hinter dem Code.
- Videos und andere Dateien behalten ihre Metadaten, nur Fotos werden bereinigt.
- Eine Web-App kann Bildschirmfotos nicht verhindern.
- Das neutrale Symbol tarnt den Home-Bildschirm. Im Browserverlauf und im
  Netzwerk bleibt die Adresse des Servers sichtbar, also eine unauffällige
  Domain wählen.

- Eine Web-App bekommt ihren Code vom Server. Wer den Server übernimmt, kann
  manipulierten Code ausliefern. Die Punkte 1 bis 3 sind deshalb die wichtigsten.
- Der Server sieht Metadaten: Mitgliederliste, wer wann mit wem schreibt,
  Dateigrößen, Profilbilder, Gruppennamen, Online-Status und Aktivität.
- Es gab kein unabhängiges Sicherheits-Audit dieser App. Vor einem öffentlichen
  Start gehört eines dazu.
