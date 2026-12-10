# Prüfung: Materialbibliothek mit Daten von ubakus erweitern?

Stand der Recherche: 2026-12-09. Nur gelesen, nichts abgezogen. Keine Rechtsberatung.

**Hinweise zur Methode**

- Alle Seiten wurden über ein Abruf-Werkzeug gelesen, das den Seitentext zusammenfasst und nur kurze wörtliche Zitate liefert. Die Zitate unten sind daher Ausschnitte, keine vollständigen Klauseln. Vor einer Entscheidung die verlinkten Originale selbst lesen.
- Der direkte Abruf aus der Arbeitsumgebung (curl) war für ubakus.de und u-wert.net gesperrt; gelesen wurde ausschließlich über das Web-Abruf-Werkzeug, teils aus zwischengespeicherten Kopien (Wikipedia-Kopien von 04/2025).
- Rechtliche und bauphysikalische Aussagen brauchen eine menschliche Prüfung, bevor man sich darauf verlässt.

---

## 1. Ergebnis in Kürze

| Frage | Antwort |
|---|---|
| ubakus-Baustoffdaten systematisch übernehmen (Datenbank kopieren, automatisiert abrufen, ins Repo legen) | **Nicht erlaubt** nach den AGB (§ 11, § 12). |
| Einzelne Werte von Hand nachschlagen und für das eigene Haus verwenden | **Unklar.** Die AGB erlauben nur „online abrufen und anzeigen", lassen aber § 53 UrhG (Privatkopie) ausdrücklich unberührt. |
| Offizieller Export / API / Datenlizenz für Baustoffdaten | **Nicht gefunden** (AGB, Preisseite, Funktionsübersicht, Copyright-Hinweise). |
| Beste erlaubte Alternative | Herstellerdatenblätter je Produkt (Quelle am Datensatz vermerken) plus eigene Eingabe generischer Normwerte; ÖKOBAUDAT für Ökobilanzwerte. |

---

## 2. ubakus / u-wert.net: was dort steht (Fakt)

Betreiber laut Impressum: „u-wert.net GmbH", Neuenwegstr. 13, 76703 Kraichtal; Verantwortlicher Dr. Ralf Plag. Kontakt: info@u-wert.net.
Quelle: https://www.ubakus.de/impressum/

### AGB (Stand 28.01.2025)

Quelle: https://www.ubakus.de/agb.pdf (deutsche Fassung maßgeblich; englische Übersetzung: https://www.ubakus.de/agb-english.pdf)

- § 2 Abs. 1: „Der Diensteanbieter bietet einen kostenlosen Basis-Zugang an, der für private Zwecke" (weiter: selbst genutzte Immobilie, Ausbildung/Lehre) genutzt werden darf.
- § 7 Abs. 1: Inhalte sind überwiegend urheberrechtlich geschützt; die Zusammenstellung kann als Datenbank geschützt sein (§§ 4 Abs. 2, 87a Abs. 1 UrhG). „Sie dürfen diese Inhalte lediglich gemäß diesen Teilnahme- und Nutzungsbedingungen" nutzen.
- § 11: „dürfen Sie die auf dem Portal verfügbaren Inhalte ausschließlich für persönliche Zwecke online abrufen und" anzeigen. Untersagt ist, Inhalte „ganz oder teilweise zu bearbeiten" und sie „zu vervielfältigen oder zu verbreiten". Mehr ist nur erlaubt, wenn das Portal es als Funktion vorsieht (genannt: „Download-Button oder Druck"). Das Nutzungsrecht ist auf die Dauer der Teilnahme begrenzt (englische Fassung: „This right of use is limited to the duration of your contractual participation in the portal").
- § 11, letzter Teil: Zwingende gesetzliche Rechte bleiben unberührt, „einschließlich der Vervielfältigung zum privaten" und sonstigen eigenen Gebrauch (§ 53 UrhG).
- § 12 Abs. 3: untersagt ist „die Verbreitung und/oder öffentliche Wiedergabe von auf dem Portal verfügbaren Inhalten", soweit nicht ausdrücklich gestattet.
- § 12 Abs. 4: untersagt ist „jede Handlung, die geeignet ist, den reibungslosen Betrieb des Portals zu beeinträchtigen", insbesondere „die Systeme des Diensteanbieters übermäßig zu belasten".
- § 10 (Baustoffdaten von Herstellern), englische Fassung: „The data record can now be used by the manufacturer / supplier (but not by any other user)" (bezogen auf den Stand vor Veröffentlichung).
- Zu Crawlern, automatisiertem Abruf oder einer API enthält der AGB-Text **keine ausdrückliche Klausel**.

### robots.txt

Quelle: https://www.ubakus.de/robots.txt

```
User-agent: *
Disallow:/bauteilkatalog/
Disallow:/abo/
```

### Hinweise zum Copyright

Quelle: https://www.ubakus.de/hinweise-zum-copyright/

- Mit kostenpflichtigem Zugang: „dürfen Sie alle erzeugten Dokumente und Grafiken ohne Einschränkung verwenden".
- Kostenlos, private Veröffentlichung von Grafiken: nur wenn „der Schriftzug „www.ubakus.de" in der veröffentlichten Grafik sichtbar ist".
- „Für jede andere Art von Veröffentlichung kontaktieren Sie uns bitte."
- Baustoffdaten, Datenbank oder automatisierter Abruf werden dort nicht erwähnt.

### Preise und Funktionen

Quellen: https://www.ubakus.de/preisuebersicht/ und https://www.ubakus.de/berechnung/u-wert-rechner/?page=faq

- Tarife: Basiskonto (privat, kostenlos), Plus-, PDF-, Profi-Option (kostenpflichtig; Beträge siehe Preisseite).
- Genannte Ausgabefunktionen: „Berechnungen lokal speichern (Download)", „Anpassbares PDF-Dokument", „Eigene Baustoffe (Anzahl)" (Basis 0, sonst 100).
- Export von Baustoffdaten, API, Schnittstelle, Datenlizenz: auf beiden Seiten **nicht erwähnt**.
- Die Funktionsübersicht nennt als Datenbestand u. a. „Baustoffe aus DIN 4108-4 & DIN 10456" (nur in PDF-/Profi-Option).

### Einschätzung (Interpretation, keine Rechtsberatung)

- Das Kopieren der Baustoffdatenbank oder wesentlicher Teile in eine eigene Datenbank und erst recht das Ablegen in einem GitHub-Repo fällt unter „vervielfältigen oder verbreiten" und ist nach § 11 untersagt. Ein privates Repo ändert daran aus meiner Sicht nichts, weil schon die Vervielfältigung untersagt ist und die Daten bei einem Dritten (GitHub) liegen.
- Automatisiertes Abrufen ist nicht ausdrücklich verboten, aber nur „online abrufen und anzeigen" ist erlaubt; dazu kommt § 12 Abs. 4 (Systemlast). Die robots.txt sperrt nur zwei Pfade; daraus folgt keine Erlaubnis.
- Reine Messwerte (λ, ρ, μ, c) sind als Fakten nicht urheberrechtlich geschützt. Geschützt sein können die Datenbank als Ganzes (§ 87a UrhG) und die vertragliche Bindung über die AGB. Ob das händische Übernehmen weniger Werte für den Eigenbedarf zulässig ist, bleibt **unklar**; die AGB selbst verweisen auf § 53 UrhG.
- Sauberer Weg, falls ubakus-Daten gewünscht sind: schriftlich bei u-wert.net anfragen (info@u-wert.net) und die Antwort aufbewahren.

---

## 3. Datenfelder bei ubakus (nur Feldliste, nichts abgezogen)

Angesehen: Eingabemaske des U-Wert-Rechners und zwei Blogbeiträge.
Quellen: https://www.ubakus.de/u-wert-rechner/ , https://www.ubakus.de/was-bedeuten-lambda-mu-und-rho/ , https://www.ubakus.de/ihre-produkte-auf-u-wert-net-gerne/

Je Schicht bzw. Baustoff sichtbar:

- Name / Produktbezeichnung, Beschreibung (Freitext), Status (Entwurf / veröffentlicht / geprüft)
- Dicke (mm)
- λ Wärmeleitfähigkeit (W/mK), als Bemessungswert
- μ Wasserdampfdiffusionswiderstandszahl (in Rechner-Links als Wertepaar, z. B. trocken/feucht)
- sd-Wert (m), alternativ zu μ, z. B. für Bahnen
- ρ Rohdichte (kg/m³)
- c spezifische Wärmekapazität (J/(kg·K))
- ε Emissionsgrad (0,01 bis 0,99)
- Bei inhomogenen Schichten: Balkenanteil (%), Breite (mm), Abstand bzw. Achsmaß (mm)

Ergebnisgrößen: U-Wert, Tauwasser, Holzfeuchte, Trocknungsdauer, Trocknungsreserve, sd-Wert gesamt, Gewicht, Oberflächentemperatur innen, Temperaturamplitudendämpfung (1/TAV), Phasenverschiebung, Speicherfähigkeit innen, Beitrag zum Treibhauseffekt (Ökobilanz-Reiter).

Nicht gesehen: Feuchtespeicherfunktion, Brandklasse, Preis, Primärenergie als Baustofffeld. Das Feld für den Treibhausbeitrag existiert als Ergebnis; das zugehörige Baustofffeld wurde nicht eingesehen.

---

## 4. Alternativen

| Quelle | Inhalt | Bedingung im Wortlaut | Übernahme in eigene App | URL |
|---|---|---|---|---|
| **Herstellerdatenblätter** | λ-Bemessungswert, ρ, μ, c, Brandklasse, Formate | je Hersteller verschieden; nicht einzeln geprüft | Einzelwerte mit Quellenangabe übernehmen ist gängige Praxis; Dokumente selbst nicht weiterverbreiten | je Produkt |
| **ÖKOBAUDAT** (BMWSB/BBSR) | Ökobilanz-Datensätze (GWP, Primärenergie u. a.); als Materialeigenschaften Rohdichte, Schüttdichte, Flächengewicht, Schichtdicke, Umrechnungsfaktor. **Keine Wärmeleitfähigkeit** im Handbuch genannt | „The BMWSB provides the ÖKOBAUDAT data free of charge and without any restrictions." / „The free distribution of unmodified data is permitted, provided that the source is named." | Ja, mit Quellenangabe. ZIP (ILCD+EPD/XML), CSV, Lese-API ohne Anmeldung | https://oekobaudat.de/en/guidance/data-users.html , https://oekobaudat.de/en/service/downloads.html , Handbuch: https://www.oekobaudat.de/fileadmin/downloads/2021-06-28_OEBD-Handbuch.pdf |
| **MASEA** (Fraunhofer IBP u. a.) | hygrothermische Materialkennwerte, auch Altbaustoffe | „ist vorab eine schriftliche Genehmigung des Fraunhofer-Instituts für Bauphysik IBP erforderlich" (für Softwareeinbindung, Weitergabe, kommerzielle Nutzung); „MASEA-Daten sind unverändert zu übernehmen." | **Nur mit schriftlicher Genehmigung.** Nachschlagen für den persönlichen Gebrauch laut Seite erlaubt | https://www.masea-ensan.de/nutzung.html |
| **baubook** (AT) | Richtwerte und Produktkennwerte; XML- und REST-Schnittstelle | AGB Abschnitt 3: „Den Nutzer*innen ist es insbesondere untersagt, die abgefragten Daten in eine eigene Datenbank einzubringen." Schnittstelle: „please sign the baubook interface agreement." | **Nicht ohne Schnittstellenvereinbarung.** Diese richtet sich an Softwarehersteller und Forschung | https://www.baubook.info/en/characteristic-values/baubook-data-and-interface , AGB: https://www.baubook.info/de/service/downloads/agb/baubook_agb_de.pdf/@@download/file/baubook_AGB_2022-12_de.pdf |
| **WUFI-Materialdatenbank** | hygrothermische Kennwerte inkl. Feuchtespeicher | AGB § 12 Abs. 3: „Eine Weitergabe der Datensätze an Dritte ist nicht zulässig." | **Nein** | https://www.irbnet.de/daten/wufi/AGB_WUFI.pdf |
| **Normtabellen** (DIN 4108-4, DIN EN ISO 10456, ÖNORM B 8110-7) | Bemessungswerte λ, μ, ρ, c generischer Baustoffe | Normtexte und ihre Tabellen sind kostenpflichtig und urheberrechtlich geschützt; Lizenztext nicht abgerufen | Tabellen nicht als Ganzes kopieren. Einzelne Kennwerte als Fakten selbst eintragen, Quelle „eigene Eingabe nach Norm X" vermerken (Einschätzung) | – |
| **Wikipedia / Wikibooks** | Einzelwerte, Formeln | Lizenztext in dieser Recherche **nicht abgerufen** (üblich: CC BY-SA, Namensnennung und Weitergabe unter gleichen Bedingungen; bitte am Seitenfuß prüfen) | Möglich unter Lizenzbedingungen; Datenqualität uneinheitlich | https://de.wikipedia.org/wiki/W%C3%A4rme%C3%BCbergangswiderstand |
| **BFE U-Wert-Berechnung / U-Werte-Katalog** (CH) | Rechenverfahren, Rsi/Rse, Luftschichttabelle, Bauteilkatalog | amtliche Publikation; ausdrückliche Lizenz im gelesenen Auszug nicht gefunden | als Beleg für Rechenkonstanten gut geeignet | https://www.fr.ch/sites/default/files/contens/sde/_www/files/pdf67/U-Wert-Berechnung_und_Bauteilekatalog_Sanierungen_d.pdf |

Unsicherheit zu MASEA: Die Zitate stammen aus der Seite „Nutzung der Daten"; das Impressum selbst ließ sich nicht lesen (nur als externer Download). Vor Nutzung dort selbst nachlesen.

**Empfehlung:** Bibliothek aus Herstellerdatenblättern aufbauen (das geschieht für STEICO & Co. ohnehin), je Datensatz Quelle und Abrufdatum speichern, generische Baustoffe mit eigenen Normwerten ergänzen. ÖKOBAUDAT nur anbinden, wenn Ökobilanzwerte gewünscht sind.

---

## 5. Benötigte Rechengrößen

### 5.1 U-Wert nach DIN EN ISO 6946

Je Schicht: Dicke d (m), Bemessungswert λ (W/(m·K)); R = d/λ.
Bauteil: R_T = Rsi + ΣR + Rse; U = 1/R_T.
Quelle: https://de.wikipedia.org/wiki/Glaser-Verfahren (Abschnitt Rechengang), https://de.wikipedia.org/wiki/W%C3%A4rmedurchgangskoeffizient

**Wärmeübergangswiderstände (m²K/W)**

| Wärmestromrichtung | Rsi | Rse |
|---|---|---|
| aufwärts (Decke, Dach) | 0,10 | 0,04 |
| horizontal (Wand) | 0,13 | 0,04 |
| abwärts (Boden) | 0,17 | 0,04 |

Quellen: https://www.haustechnikdialog.de/SHKwissen/1325/Waermeuebergangswiderstand (mit Zusatz: „Die Werte für die horizontale Lage gelten bis ± 30° Abweichung"), gleiche Zahlen in https://de.wikipedia.org/wiki/W%C3%A4rme%C3%BCbergangswiderstand . Beide nennen DIN EN ISO 6946 ohne Ausgabejahr. Laut https://de.wikipedia.org/wiki/ISO_6946 ist die aktuelle Fassung DIN EN ISO 6946:2018-03 (die Seite nennt an anderer Stelle Juni 2017).

Sonderfälle laut BFE-Dokument (Schweiz, SIA 180 / SN EN ISO 6946, 2001): gegen Erdreich Rse = 0; hinterlüftete Fassaden und Dächer: Luftschicht und alle Schichten außerhalb davon vernachlässigen, außen den gleichen Übergangswiderstand wie innen ansetzen.

**Ruhende Luftschichten, Wärmedurchlasswiderstand (m²K/W)**

| Dicke | aufwärts | horizontal | abwärts |
|---|---|---|---|
| 5 mm | 0,11 | 0,11 | 0,11 |
| 10 mm | 0,15 | 0,15 | 0,15 |
| 25 mm | 0,16 | 0,18 | 0,19 |
| 50 mm | 0,16 | 0,18 | 0,21 |
| 100 mm | 0,16 | 0,18 | 0,22 |

Quelle: BFE, „U-Wert-Berechnung und Bauteilekatalog Sanierungen", Tabelle 3 (2001), https://www.fr.ch/sites/default/files/contens/sde/_www/files/pdf67/U-Wert-Berechnung_und_Bauteilekatalog_Sanierungen_d.pdf

Offen: Die Norm kennt weitere Dicken sowie die Klassen „schwach belüftet" und „stark belüftet" mit Grenzwerten für die Öffnungsfläche. Dafür wurde **keine abrufbare Quelle** gefunden; diese Zahlen fehlen hier bewusst und müssen aus der Norm kommen.

**Inhomogene Schichten (Gefach / Holzanteil)**

- Flächenanteile f je Abschnitt (z. B. Holz 0,06 m auf 0,63 m Achsmaß = 9,5 %).
- Oberer Grenzwert: je Abschnitt R_Tm = Rsi + ΣR_mj + Rse; 1/R'_T = Σ f_m / R_Tm.
- Unterer Grenzwert: je Schicht 1/R_j = Σ f_m / R_mj; R''_T = Rsi + ΣR_j + Rse.
- R_T = (R'_T + R''_T) / 2; U = 1/R_T.
- Gültigkeitsprüfung laut Lignum/Ragonesi: Verhältnis oberer zu unterer Grenzwert < 1,5.

Quellen: Höttges, Bauphysik 22 (2000) H. 2, https://www.uni-kassel.de/fb6/bpy/de/forschung/veroeffentlichungen/Publikationen00/Hoettges_UWert6946 (Normstand 11/1996); Ragonesi, https://www.lignum.ch/files/_migrated/content_uploads/U-Wert-Berechnung_bei_inhomogenen_Holzbaukonstruktionen_01.pdf

Hinweis: ubakus rechnet laut eigener Seite alternativ „per 2D-Finite-Elemente-Verfahren".

### 5.2 Feuchteschutz, Glaser-Verfahren nach DIN 4108-3

Je Schicht: d, λ, μ; daraus sd = μ · d (m). Für Bahnen direkt sd.
Bauteil: Rsi, Rse, Temperaturverlauf, Sättigungsdampfdruck je Schichtgrenze.

Klimarandbedingungen (Standardfall laut Wikipedia, Normausgabe dort nicht genannt):

| Periode | außen | innen | Dauer |
|---|---|---|---|
| Tauperiode | −5 °C, 80 % r. F. | 20 °C, 50 % r. F. | 90 Tage |
| Verdunstungsperiode | 12 °C, 70 % r. F. | 12 °C, 70 % r. F. | 90 Tage |

Bewertung laut gleicher Quelle: Tauwassermenge < 1 kg/m², an kapillar nicht wasseraufnahmefähigen Schichten < 0,5 kg/m², Verdunstungsmenge größer als Tauwassermenge; für Holzbauteile gelten Sonderregeln (dort nicht beziffert).
Quelle: https://de.wikipedia.org/wiki/Glaser-Verfahren

Grenzen: stationär, eindimensional, keine Feuchtespeicherung, kein Kapillartransport, keine Konvektion durch Leckagen. ubakus dazu: „welches nur unter statischen Bedingungen (konstante Temperaturen und Luftfeuchtigkeiten) gültig ist."

Offen: Der Rsi-Wert für den Feuchte- bzw. Schimmelnachweis weicht nach DIN 4108-2/-3 vom U-Wert-Rsi ab; dafür wurde keine Quelle abgerufen.

### 5.3 Sommerlicher Hitzeschutz

Je Schicht: d, λ, ρ (kg/m³), c (J/(kg·K)).

- Temperaturleitfähigkeit a = λ / (ρ · c).
- Phasenverschiebung: Zeit zwischen Temperaturmaximum außen und innen, bezogen auf eine 24-h-Periode.
- Temperaturamplitudendämpfung = 1/TAV (Verhältnis der Schwankung außen zu innen).
- Rechenverfahren laut Quelle: Heindl-Verfahren, „umgesetzt u. a. in den Programmen „Dämmwerk" und „Ubakus"".
- Richtwert aus der Quelle (Herstellersicht): Maximum innen mindestens zehn Stunden nach dem äußeren.

Quelle: G. Hartmann, GEG Baupraxis 07/24, S. 28–30 (Autor arbeitet für STEICO), https://steico.com/fileadmin/user_upload/importer/downloads/fachartikel/GEGBaupraxis_2024-07_Temperaturleitfaehigkeit.pdf

Offen: Die Formeln des Heindl-Verfahrens bzw. der DIN EN ISO 13786 (periodische Eindringtiefe, Wärmedurchgangsmatrix) wurden nicht aus einer abrufbaren Quelle belegt.

### 5.4 Daraus folgende Felder je Material in der Bibliothek

| Feld | Einheit | gebraucht für |
|---|---|---|
| λ (Bemessungswert) | W/(m·K) | U-Wert, Glaser, Hitzeschutz |
| ρ | kg/m³ | Hitzeschutz, Gewicht |
| c | J/(kg·K) | Hitzeschutz |
| μ (trocken / feucht) | – | Glaser |
| sd (bei Bahnen, ggf. feuchtevariabel als Bereich) | m | Glaser |
| Dicke bzw. lieferbare Dicken | mm | alle |
| Quelle, Abrufdatum, Art des Werts (Hersteller / Norm / Schätzung) | Text | Nachvollziehbarkeit |
| optional: ε, Brandklasse, GWP, Primärenergie | – | Luftschichten, Ökobilanz |

Je Bauteil zusätzlich: Wärmestromrichtung, Rsi/Rse, Luftschichttyp, Gefachanteil (Breite und Achsmaß), Klimarandbedingungen.

---

## 6. Offene Punkte

1. Öffnungsflächen-Grenzen für schwach und stark belüftete Luftschichten und die vollständige Luftschichttabelle: nur aus der Norm.
2. Rsi für den Feuchtenachweis nach DIN 4108-2/-3: nicht belegt.
3. Formeln für Phasenverschiebung und TAV (Heindl bzw. DIN EN ISO 13786): nicht belegt.
4. Aktuelle Ausgabe von DIN 4108-3 und deren Randbedingungen: gegen die Norm prüfen.
5. Wikipedia-Lizenztext und MASEA-Impressum: nicht direkt gelesen.
6. Wer ubakus-Daten dennoch nutzen möchte: schriftliche Erlaubnis von u-wert.net einholen.
