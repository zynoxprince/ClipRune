import type { Phrases } from "../idiom";

/** Dutch. */
export const nl: Phrases = {
  small: `de het een 't 'n en of maar want dus omdat doordat zodat als dan dat die dit deze wat wie
    waar wanneer waarom hoe welke welk toen terwijl voordat nadat totdat hoewel ik jij je u hij zij
    ze wij we jullie mij me jou hem haar ons hen hun zich mijn m'n jouw zijn z'n onze zelf elkaar
    iemand iets iedereen alles al alle allemaal elk elke ieder iedere geen niet wel ook nog nu er
    hier daar ergens nergens overal toch even eens gewoon eigenlijk echt heel hele helemaal erg
    zeer zo zoals zulke zo'n te om aan af op in uit van voor naar bij met zonder over onder door
    tegen tussen tijdens sinds tot rond langs binnen buiten boven beneden achter naast vanaf via
    volgens ben bent is was waren geweest heb hebt heeft hebben had hadden gehad word wordt worden
    werd werden geworden kan kun kunt kunnen kon konden gekund zal zult zullen zou zouden moet
    moeten moest moesten mag mogen mocht mochten wil wilt willen wilde wilden wou ga gaat gaan ging
    gingen gegaan doe doet doen deed deden gedaan meer minder veel weinig meest meeste minste
    genoeg bijna ongeveer alleen slechts misschien natuurlijk waarschijnlijk inderdaad namelijk
    daarom daarna daarvoor daarmee daarvan daardoor daarbij daarin daarop hierin hiervoor waarmee
    waarvan waarop waardoor waarbij erop erin eraan ervan ervoor ermee eruit erbij erover eronder
    weer weg terug samen verder vooral trouwens overigens tenminste sowieso best ja nee oké ok okay
    hoor ding dingen zeg nou andere anderen ander anders mee net steeds toe graag per eerst zelfs
    paar ten ter beetje echter geleden zit zitten zat zoveel hoeveel dezelfde sommige sommigen
    bezig vele bijvoorbeeld vanwege alsof ooit vast opnieuw eerder precies zichzelf jezelf mezelf
    hemzelf haarzelf onszelf heen beide beiden inmiddels voorbij ondanks behalve daarnaast
    bovendien tegenwoordig liever geheel gedurende dankzij bepaalde diverse meerdere helaas
    vervolgens aantal tevens zowel etc uiteindelijk hopelijk nauwelijks voornamelijk tegelijk
    tuurlijk hoofdzakelijk respectievelijk alweer alvast waarin waaruit waarover hieruit hierdoor
    hierbij daaruit daartoe erdoor ervandoor ertussen`,
  vague: `kom komt komen kwam kwamen gekomen maak maakt maken maakte maakten gemaakt zegt zeggen
    zei zeiden gezegd weet weten wist wisten geweten denk denkt denken dacht dachten gedacht geloof
    gelooft geloven vind vindt vinden vond vonden gevonden zie ziet zien zag zagen gezien geef
    geeft geven gaf gegeven neem neemt nemen nam genomen laat laten liet gelaten blijf blijft
    blijven bleef gebleven sta staat staan stond gestaan zet zetten zette gezet leg legt leggen
    gelegd lig ligt liggen lag houd hou houdt houden hield gehouden breng brengt brengen bracht
    gebracht heet heten praat praten gepraat spreek spreekt spreken vraag vraagt vragen vroeg
    gevraagd vertel vertelt vertellen verteld vertelde hoort horen hoorde gehoord kijk kijkt kijken
    keek gekeken luister luistert luisteren begrijp begrijpt begrijpen begrepen snap snapt snappen
    nodig gebruik gebruikt gebruiken gebruikte begin begint beginnen begon begonnen stop stopt
    stoppen gestopt probeer probeert proberen geprobeerd help helpt helpen hielp geholpen gebeurt
    gebeuren gebeurde gebeurd betekent werkt werkte klinkt lijkt lijken leek ken kent kennen kende
    leef leeft leven voel voelt voelen voelde bedoel bedoelt bedoelen wacht wachten herinner
    vergeet vergeten duurt krijg krijgt krijgen kreeg gekregen loop loopt lopen liep schrijf
    schrijft schrijven werk werken verdien verdient verdienen stel stelt stellen dag dagen nacht
    avond ochtend middag vandaag gisteren morgen week weken maand maanden jaar jaren uur uren
    minuut minuten seconde seconden moment momenten tijd tijden keer keren kant kanten plek plekken
    plaats plaatsen deel delen punt punten vorm vormen manier manieren soort soorten geval gevallen
    voorbeeld voorbeelden onderwerp idee ideeën reden redenen antwoord antwoorden feit feiten
    situatie resultaat resultaten probleem problemen waarheid werkelijkheid schuld woord woorden
    naam namen nummer getal getallen hoeveelheid rest groep helft meerderheid einde eind midden
    persoon personen mens mensen wereld man meneer vrouw mevrouw jongen jongens meisje meisjes
    vriend vrienden vriendin video video's aflevering afleveringen hoofdstuk reactie reacties
    opmerking link bedankt dank dankjewel dankuwel hallo hoi hey doei welkom kanaal beschrijving
    abonnees abonneer abonneren like duimpje nooit altijd niks niets niemand eerste tweede derde
    vierde laatste volgende vorige beste beter slechtste ergste grootste groter kleinste groot
    grote klein kleine nieuw nieuwe oud oude jong jonge goed goede slecht slechte lang lange langer
    kort korte hoog hoge laag lage hard harde sterk sterke zwaar zware moeilijk moeilijke makkelijk
    makkelijke gemakkelijk mogelijk mogelijke onmogelijk belangrijk belangrijke belangrijkste
    interessant interessante bijzonder bijzondere speciaal speciale normaal normale verschillend
    verschillende hetzelfde zelfde gelijk gezamenlijk ware echte fout juist juiste goeie zeker
    zekere volledig volledige compleet totaal enige enkel enkele eigen perfect perfecte
    ongelooflijk ongelofelijk geweldig geweldige leuk leuke mooi mooie gek gekke tof vet blij
    gelukkig verdrietig raar rare vreemd klaar snel snelle sneller langzaam vroeger later
    binnenkort meteen direct eindelijk plotseling soms vaak meestal zelden eerlijk duidelijk simpel
    simpele eenvoudig twee drie vier vijf zes zeven acht negen tien elf twaalf dertien veertien
    vijftien zestien zeventien achttien negentien twintig dertig veertig vijftig zestig zeventig
    tachtig negentig honderd honderden duizend duizenden miljoen miljoenen miljard miljarden
    procent dubbel halve half graden graad gram kilo meter liter euro dollar gebied reeks verschil
    doel zin thuis open vol los mis hoop fijn prima moeite kans kansen zaak zaken basis hulp stuk
    stukken stap stappen blijkt vallen valt gaaf zorg lijst begrip rust bang geheim geheimen fouten
    les lessen truc trucs trucje tip tips advies detail details duidelijke samenvatting niveau orde
    richting rol verschillen gevoel aandacht actie abonne*`,
  noTopics: [
    // "Gespaard", "opgezegd", but not "het geld" or "een gezicht".
    /^(?:aan|af|op|in|uit|mee|weg|terug|door|over|vast|na|voor|toe)?ge(?!(?:ld|luid|bied|duld|weld|zicht|wicht|recht|dicht|bit|slacht|vecht|rucht)$|meente|\p{L}+heid$)\p{L}{3,}[dt]$/iu,
    // "Belangrijkste", "vriendelijke", "dagelijks", but not "het huwelijk".
    /^(?!(?:huwe|verge)?lijk$)\p{L}*(?:lijke?|lijks)$/iu,
    /\p{L}{3}ste$/iu,
    // "Luisterde", "blokkeerden", "ontdekte", but not "de ziekte".
    /\p{L}{2}e?erden?$/iu,
    /^(?!(?:ziek|sterk|druk|diep|\p{L}*vlak)te$)\p{L}{2,}[kp]te$/iu,
  ],
  strong: `nooit altijd geheim geheimen gratis geld beste ergste slechtste grootste fout fouten
    waarheid leugen leugens gelogen truc trucs trucje winnen wint gewonnen verliezen verliest
    verloren verlies mislukt mislukking falen haat liefde houd hou gek gekke waanzin krankzinnig
    ongelooflijk enorm enorme gigantisch bizar simpel makkelijk moeilijk zwaar onmogelijk meteen
    niemand iedereen alles niks niets echt echte nep bewezen gegarandeerd gevaar gevaarlijk
    gevaarlijke pas voorzichtig verboden dringend krachtig sleutel enige nieuw nieuwe vandaag
    eerste laatste waarom hoe nu alleen goedkoop duur dure schulden schuld failliet ramp hel succes
    bang angst dood miljoen miljoenen miljard miljarden duizend duizenden kapot stop`,
  emoji: `💰 geld spaar* sparen gespaard spaarrekening investe* salaris omzet 💵 dollar 🤑 rijk
    miljonair* 💳 creditcard pinpas krediet schulden bank rekening 🎁 gratis cadeau ❤️ liefde hart 🔥
    vuur heet hitte 💡 idee 🤔 denk denken nadenken 🧠 brein hersenen slim intelligen* geheugen 📚
    leren geleerd studeren studeer studeert student* studie studies gestudeerd 📖 boek lezen 🎓
    universiteit diploma school ⏰ tijd uur klok wekker ⚡ snel snelheid energie stroom ⚠️ fout
    gevaar gevaarlijk voorzichtig risico 🤫 geheim stilte 🏆 winnen gewonnen winnaar winst 🎯 doel 📈
    groei* gegroeid stijg* succes 📉 crisis verlies 🚀 raket lancer* 😂 lachen gelachen grap grappig 😊
    blij gelukkig geluk vreugde glimlach 😢 verdrietig verdriet huilen gehuild 🤯 waanzin gek bizar
    ongelooflijk 😱 bang angst schok 💪 sterk kracht spier 💼 werk werken baan bedrijf kantoor zaak 🏠
    huis woning thuis 👨‍👩‍👧 familie gezin ouders 🍕 pizza eten 🍽️ ontbijt lunch diner restaurant 🍞
    brood bakk* deeg 🥔 aardappel 🥚 ei eieren 🍳 kook* koken gekookt recept pan keuken 🧀 kaas ☕
    koffie 😴 slaap slapen geslapen moe bed 🩺 gezondheid gezond dokter arts ziekenhuis 💊 medicijn
    pil 📱 telefoon mobiel smartphone app 💻 computer laptop programmeer* programmeren programmeur* 🎬
    film bioscoop 🎥 camera filmen gefilmd 🎵 muziek lied liedje 🌍 wereld aarde planeet ✈️ reis*
    gereisd vlucht vliegtuig 🚗 auto 🚲 fiets* fietspad 🏖️ strand zomer vakantie zee ⭐ ster ✨ magie
    magisch ❓ vraag ✅ juist oplossing antwoord ❌ verkeerd 🛑 stop stoppen 👀 ogen oog kijk* 👂 oor
    luister* 🌱 plant tuin 🐶 hond 🐱 kat poes 💧 water ☀️ zon 🌙 nacht maan ❄️ koud kou sneeuw ijs 🌧️
    regen 🍎 appel fruit 🍷 wijn 🍺 bier 🎂 verjaardag taart 🎉 feest vieren viering gevierd ⚽ voetbal 🏃
    rennen hardlopen 🏋️ sportschool train* 👶 baby 👧 dochter 👦 zoon 👵 oma 👴 opa 🤝 klant klanten
    vertrouwen contract 🗳️ stemmen gestemd stembus verkiezing* verkiezingen ⚖️ wet rechter
    rechtbank 🔑 sleutel 🛒 kopen gekocht winkel supermarkt boodschappen`,
  forms: [
    [/s$/u, ""],
    [/en$/u, ""],
    [/tjes?$/u, ""],
    [/e$/u, ""],
  ],
  leadIns: `en, maar, dus, en toen, en dus, nou ja, het punt is dat, de waarheid is dat, ik bedoel`,
  pausedLeadIns: `ja, nee, nou, oké, ok, okay, goed, kijk, luister, hé, hey, weet je, weet je wat,
    zeg, tuurlijk, natuurlijk, eerlijk, eerlijk gezegd, eigenlijk, echt, serieus, in feite, in
    principe, precies, klopt, juist, inderdaad, exact, dat wil zeggen, zeg maar, bijvoorbeeld,
    uiteraard, vertel, vertel eens, ten eerste, eerst, nu, jongens, mensen, gast, ach, oh, let op,
    en nee, en ja, toch`,
  openings: `(dit|dat) is (de|het|een|hoe|waarom|mijn|wat), dit zijn, hier (is|zijn|komt), zo
    (kun|doe|maak), de
    (beste|ergste|grootste|enige|echte|eerste|tweede|derde|reden|fout|truc|waarheid|meeste), het
    (beste|ergste|grootste|enige|eerste|tweede|geheim|probleem|belangrijkste), als
    (je|jij|jullie|u|iemand|ik), nooit, nooit meer, stop (met|nu), koop (nooit|geen), niemand,
    iedereen, bijna (iedereen|niemand|niks), stel je voor, wat als, wat gebeurt er, hoe
    (je|ik|kun|vaak), hoe (kan|krijg|maak|word|veel), waarom, wist je (dat|waarom), wisten jullie,
    weet je (waarom|hoe|dat), ik
    (heb|had|dacht|wilde|was|laat|leg|vertel|verdien|kocht|verloor|stopte|spaarde|leerde),
    (vandaag|nu) (laat|vertel|leg|maken|gaan|bakken|leer|deel), je
    (moet|kunt|kan|hebt|hoeft|mag|doet|bent), jullie (moeten|kunnen|hebben), laat (me|mij), er
    (is|zijn|was|waren) (maar|een|geen|drie|twee|vijf)`,
  dangling: `hij, zij, ze, het, hem, hen, hun, die, dat, deze, dit, daar, daarna, daarom, daardoor,
    daarmee, ook, toen, dan, of, omdat, want, maar, zoals (ik|gezegd), wat, waardoor, waarmee,
    anders, er`,
  takeaways: `daarom (is|zijn|moet|heb|kun|nooit|altijd), dat is (waarom|het|de reden|de
    les|precies), dit is (waarom|de les|de reden), de (les|moraal|sleutel|truc|oplossing|conclusie)
    is, het (geheim|punt|probleem|verschil|antwoord|belangrijkste|advies) is, wat ik (geleerd
    heb|heb geleerd), uiteindelijk, aan het (eind|einde) van de (dag|rit), kortom, samengevat,
    onthoud, vergeet niet, het gaat (niet |)om, dus (als|stop|begin|ga|doe|de volgende keer)`,
  smallTalk: `hoe (gaat het|is het|gaat ie|gaat 't), alles goed, welkom, bedankt (voor|dat), dank
    (je|jullie|u) (wel |)(voor|dat), dankjewel, dank je wel, fijn (dat|om), leuk (dat je|om je|je
    te), aangenaam kennis, (link|links) (in|staat|vind|hieronder), in de beschrijving, in de
    comments, in de reacties, (laat|zet|schrijf) (het |)hieronder, abonneer (je|jullie|op), te
    abonneren, abonneren op, (laat|geef|geven|laten) (een|dit|deze|me|even) (|een |video een
    )(like|duimpje|reactie|duim), het belletje, volg (me|mij|ons), deel deze, tot (de
    volgende|snel|ziens|morgen|zo|dan|later), sponsor*, waar kunnen (mensen|we|ze) (je|jou|jullie),
    hallo, hoi, hey, goedemorgen, goedemiddag, goedenavond, nieuwe (aflevering|video), groetjes,
    doei`,
  turns: `(volgende|nieuwe|andere|laatste|eerste|tweede|derde) vraag,
    (ander|nieuw|volgend|volgende|laatste) onderwerp, (iets|wat) (|heel )anders, tot slot, nog
    (een|één) (|laatste )(vraag|ding), (ik wil|ik wilde|ik zou)
    (|je |jullie |graag )(|nog )(vragen|weten), dan (gaan|komen) we, we gaan (door|verder), om (af
    te sluiten|te beginnen)`,
  steps: `(volgende|laatste|eerste|tweede|derde|vierde|vijfde)
    (stap|tip|fout|reden|deel|regel|onderdeel|ding|les),
    (stap|tip|nummer|fout|deel|hoofdstuk|regel|reden)
    (één|een|twee|drie|vier|vijf|zes|zeven|acht|negen|tien),
    (stap|tip|nummer|fout|deel|hoofdstuk|regel|reden) (1|2|3|4|5|6|7|8|9|10)`,
  about: `(praten|hebben|spreken) (|we |het |vandaag |nu |even )over (|het onderwerp )_, over _
    (praten|hebben|spreken), (vertel|vertellen)
    (|eens |ons |me |mij |even )(|iets |wat |meer )over _, (vraag|vragen) (|is |gaat )over _, het
    onderwerp (|van vandaag )is _, gaat (|het )(|vandaag |nu )over _, (gaan|komen) we
    (|nu |dan |even |verder |door ) (naar|met) _, hoe zit het (|dan )met _, (laten we|we gaan)
    (|even |eens |nu )kijken naar _`,
  numbers: `tien, elf, twaalf, dertien, veertien, vijftien, zestien, zeventien, achttien,
    negentien, twintig, dertig, veertig, vijftig, zestig, zeventig, tachtig, negentig, honderd*,
    duizend*, miljoen, miljoenen, miljard, miljarden, procent, dubbel, dubbele, half, halve, helft,
    tweehonderd*, driehonderd*, vierhonderd*, vijfhonderd*, zeshonderd*, zevenhonderd*,
    achthonderd*, negenhonderd*, tweeduizend*, drieduizend*, vijfduizend*, tienduizend*,
    twintigduizend*,
    (een|vier|vijf|zes|zeven|acht|negen)en(twintig|dertig|veertig|vijftig|zestig|zeventig),
    (een|vier|vijf|zes|zeven|acht|negen)en(tachtig|negentig),
    (twee|drie)ën(twintig|dertig|veertig|vijftig|zestig|zeventig|tachtig|negentig)`,
  you: `je, jij, jou, jouw, jullie, u, uw`,
  clauses: `omdat, want, maar, als, wanneer, terwijl, zodat, hoewel, voordat, nadat, dat, dus, waar,
    en (dan|toen|dus|daarom|zo)`,
  articles: `de het een 't mijn m'n jouw je zijn z'n haar onze ons hun uw deze dit die elk elke
    ieder iedere geen welke welk`,
  beforeThings: `van met voor op in uit over zonder tegen naar bij twee drie vier vijf zes zeven
    acht negen tien twintig honderd duizend veel weinig meer eerste tweede derde beste grootste
    nieuwe goede grote kleine`,
  endings: /(?:en|s|e)$/u,
  noThings: /(?:end|ende|ig|ige|isch|ische|[dt]e?)$/u,
};
