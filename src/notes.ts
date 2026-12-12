// Scraps of paper left behind by the people of Nadeschda.

export const NOTES: { title: string; text: string; sign: string }[] = [
  { title: 'Einkaufszettel', text: 'Brot, Milch, Kerzen, Batterien. Viele Batterien. Papa sagt, das Radio lügt nicht. Und Nägel – die großen.', sign: '– für Oma Jadwiga' },
  { title: 'An meine Frau', text: 'Liebe Hanna, ich bin mit den anderen zur Kirche. Der Pfarrer sagt, dort ist es sicher. Wenn du das liest, komm nach. Nimm den Weg am Feld, nicht die Hauptstraße. Ich liebe dich.', sign: '– Piotr' },
  { title: 'Tagebuch, Tag 2', text: 'Herr Kowalczyk von nebenan steht seit heute Nacht im Garten und starrt auf unser Fenster. Er hat nur noch einen Schuh. Mama hat die Vorhänge zugezogen und weint.', sign: '– Ania, 11 Jahre' },
  { title: 'Warnung', text: 'NICHT IN DEN KELLER. Wir haben die Tür zugenagelt. Wer sie aufmacht, ist selbst schuld.', sign: '' },
  { title: 'Polizeiprotokoll', text: 'Ereignis 0417: Bürger meldet Bissverletzung, Fieber, Verwirrtheit. Kollege Brandt beim Transport angegriffen. Brandt jetzt ebenfalls fiebrig. Erbitte Anweisung. Keine Antwort aus Kaltenmost.', sign: '– Wachtmeister Lenz' },
  { title: 'Zettel an der Tür', text: 'Wir sind zum Strand. Die Marine soll kommen. Falls jemand das liest: Rennt nicht. Sie hören euch, wenn ihr rennt.', sign: '– Familie Wendt' },
  { title: 'Rezept', text: 'Piroggen nach Babcia: Teig dünn ausrollen, Kartoffeln mit Quark und Zwiebeln, am Rand gut andrücken. Hab das hier aufgeschrieben, falls ich es vergesse. Ich vergesse in letzter Zeit so viel.', sign: '' },
  { title: 'Notiz aus der Werkstatt', text: 'Benzinkanister im Schuppen hinter der Halle. Der blaue Transporter springt nur an, wenn man zweimal Gas gibt. Schlüssel steckt.', sign: '– Mirek' },
  { title: 'Gebet', text: 'Heilige Mutter Gottes, beschütze uns in dieser Nacht. Sie kratzen an den Fenstern. Die Kinder schlafen endlich. Ich habe die Axt neben dem Bett.', sign: '' },
  { title: 'Liste der Toten', text: 'Gerhard. Teresa. Der kleine Janek. Frau Nowak. Der Postbote. Ich höre auf zu schreiben. Es sind zu viele, und die Toten bleiben nicht liegen.', sign: '' },
  { title: 'Tipp', text: 'Feuer hilft. Ein Lappen in einer Flasche Wodka, anzünden, werfen. Sie brennen wie trockenes Stroh. Aber nicht im Haus, du Idiot.', sign: '– T.' },
  { title: 'Kinderzeichnung', text: '(Ein Haus, eine Sonne, vier Strichmenschen. Einer davon ist grau angemalt und hat die Arme ausgestreckt. Darunter steht in krakeliger Schrift: PAPA IST KRANK)', sign: '' },
  { title: 'Abschiedsbrief', text: 'Ich wurde gebissen. Es brennt unter der Haut und ich habe solchen Durst. Ich gehe hinaus aufs Feld, weit weg von euch. Bitte sucht mich nicht. Und wenn ihr mich seht – zögert nicht.', sign: '– Karl' },
  { title: 'Weihnachtswunsch', text: 'Lieber Weihnachtsmann, ich wünsche mir dieses Jahr nur, dass alle wieder normal sind. Und ein Fahrrad. Aber vor allem das mit normal.', sign: '– Lena' },
  { title: 'Funkfrequenz', text: 'Notfunk auf der Kurzwelle, jeden Morgen um halb neun. Kurbel drehen, bis die rote Lampe leuchtet. Batterien halten nicht lange.', sign: '' },
  { title: 'Werkstattbuch', text: 'Fischerboot von Jurek: Motor zerlegt, zwei Teile fehlen noch (Vergaser, Zündung). Tank leer. Liegt am Strand bei der Stadt. Wenn ich die Teile finde, bin ich weg von hier.', sign: '– Mirek' },
  { title: 'Für Jurek', text: 'Dein Boot liegt noch da, wo du es gelassen hast. Mit zwei Kanistern kommt man bis zum Festland, sagst du immer. Ich hoffe, du hast recht.', sign: '– deine Agnieszka' },
  { title: 'Verlorene Wette', text: 'Hab Darek zehn Złoty gegeben, weil er gesagt hat, die Fähre kommt nicht mehr. Er hatte recht. Er schuldet mir trotzdem noch ein Bier. Wenn er jemals zurückkommt.', sign: '' },
];

export function noteFor(n: number) {
  return NOTES[((n % NOTES.length) + NOTES.length) % NOTES.length];
}

/** which note a number stands for, as an index */
export function noteIndex(n: number) {
  return ((n % NOTES.length) + NOTES.length) % NOTES.length;
}
