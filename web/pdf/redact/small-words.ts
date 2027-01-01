const ENGLISH =
  'about above after against all also among and any are because been before behind being below between both but can could did does during each either every for from had has have her here him his how its may might more most must neither nor not off only other our out over own per same shall she should some such than that the their them then there these they this those through too under until upon very via was were what when where which while who whom whose why will with within without would you your'
const GERMAN =
  'aber als auch auf aus bei bis dass dem den der des diese dieser dieses durch ein eine einem einen einer eines fur gegen haben hatte ist kann mit nach nicht noch nur oder ohne sein seine seit sich sie sind soll uber und unter vom von vor wegen wenn werden wie wird wurde zum zur zwischen'
const FRENCH =
  'apres avant avec chez comme dans des dont entre est etait ete etre leur leurs les mais nos notre par pas pour que qui sans ses sont sous sur une vers votre'
const SPANISH =
  'como con cual del desde donde ella entre esta este estos fue hasta las los muy para pero por que segun sobre sus una uno'
const ITALIAN =
  'alla alle allo anche che con dal dalla degli dei del della delle dello era gli nel nella per piu questa questo sono sul sulla tra una uno'
const PORTUGUESE =
  'aos como das dos ela ele este foi mais mas nao nas nos pela pelo por sao sem seu sua uma'
const DUTCH =
  'aan bij dat deze die dit door een haar heeft het hun maar met naar niet ook ter uit van voor werd wordt zijn'
const CURRENCIES = 'chf cny eur gbp jpy krw usd'
const COMPANIES = 'corp gmbh inc llc ltd'

const SMALL_WORDS = new Set(
  [ENGLISH, GERMAN, FRENCH, SPANISH, ITALIAN, PORTUGUESE, DUTCH, CURRENCIES, COMPANIES].flatMap(
    (words) => words.split(' '),
  ),
)

export const isSmallWord = (letters: string) => SMALL_WORDS.has(letters)
