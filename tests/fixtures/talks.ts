import type { Language } from "@/lib/spoken-language";

/**
 * A short talk in each language that ClipRune knows how people talk in. They
 * all say hello first, tell a story, and ask to subscribe in the end.
 */
export const TALKS: readonly (readonly [Language, string])[] = [
  [
    "es",
    `¡Hola a todos y bienvenidos a un nuevo episodio! ¿Cómo estás? Muy bien, gracias por
    invitarme. Bueno, cuéntame, ¿cómo empezaste con la panadería? Pues mira, yo trabajaba en un
    banco y odiaba mi trabajo. Tenía seis mil euros ahorrados y ninguna experiencia. El primer año
    fue un desastre total. Perdí casi todo el dinero en tres meses. Nadie te cuenta esto, pero
    abrir un negocio es muchísimo más duro de lo que parece. El problema no era el pan. El
    problema era que nadie sabía que existíamos. Así que empecé a regalar pan a los vecinos cada
    mañana. En seis meses teníamos cola en la puerta. La gente no compra pan, compra confianza.
    Muchas gracias por venir. Y no olvidéis suscribiros al canal.`,
  ],
  [
    "pt",
    `Fala, galera, tudo bem com vocês? Hoje eu vou contar como eu saí das dívidas. Há três anos eu
    devia quarenta mil reais no cartão de crédito. Hum, eu não dormia direito. Um dia minha filha
    pediu um presente e eu não tinha dinheiro. Então eu fiz uma coisa muito simples. Anotei cada
    gasto durante trinta dias, até o cafezinho. A maioria das pessoas não sabe para onde vai o
    próprio dinheiro. O segundo passo foi ligar para o banco e negociar os juros. Ninguém te fala
    isso, mas o banco quer negociar. Eles baixaram minha dívida em quarenta por cento. Se você tem
    uma dívida, pare de usar o cartão hoje. Se esse vídeo te ajudou, deixa o like e se inscreve no
    canal. Um abraço e até o próximo vídeo.`,
  ],
  [
    "fr",
    `Bonjour à tous et bienvenue dans ce nouvel épisode. Comment ça va ? Ça va très bien, merci de
    m'avoir invitée. Alors, euh, raconte-nous, pourquoi tu as quitté ton travail ? En fait, j'étais
    comptable et je m'ennuyais à mourir. J'avais huit mille euros de côté et aucune expérience. La
    première année, c'était l'enfer. J'ai perdu tout mon argent en quatre mois. Personne ne vous le
    dit, mais la farine, c'est dix pour cent du prix du pain. Le vrai coût, c'est le loyer et les
    salaires. Du coup, j'ai arrêté de faire trente sortes de pain. Aujourd'hui, on vend six cents
    baguettes par jour. Les gens n'achètent pas du pain, ils achètent un moment de bonheur. Merci
    beaucoup d'être venue. N'oubliez pas de vous abonner et à bientôt.`,
  ],
  [
    "de",
    `Hallo zusammen und herzlich willkommen auf meinem Kanal. Heute backen wir ein Brot. Ähm, fast
    alle machen dabei denselben Fehler. Du brauchst nur Mehl, Wasser und Salz. Zuerst mischst du
    fünfhundert Gramm Mehl mit dreihundert Gramm Wasser. Warum kneten so viele Leute ihren Teig
    zehn Minuten lang? Das ist gar nicht nötig. Die Zeit macht die Arbeit, nicht deine Hände. Um
    acht Uhr abends stelle ich den Teig in den Kühlschrank, und da bleibt er bis zum Morgen. Und
    hier ist das Geheimnis für eine knusprige Kruste. Ihr müsst das Brot in einem heißen Topf
    backen, mit Deckel. Nach zwanzig Minuten nehmt ihr den Deckel ab, und die Kruste reißt auf.
    Vergesst nicht, den Kanal zu abonnieren. Bis zum nächsten Mal, tschüss.`,
  ],
  [
    "it",
    `Ciao a tutti e benvenuti nella mia cucina. Oggi prepariamo la vera carbonara romana. La panna
    non esiste, dimenticatela. Allora, ehm, cominciamo con il guanciale. Taglialo a listarelle e
    mettilo in una padella fredda, senza olio. Intanto sbatti quattro tuorli con cento grammi di
    pecorino. Perché tutti sbagliano la carbonara? Perché mettono le uova sul fuoco. E così viene
    fuori una frittata. Il segreto è spegnere il fuoco prima di aggiungere le uova. L'acqua di
    cottura fa la crema, non la panna. Mia nonna la faceva così ogni domenica. Se il video vi è
    piaciuto, lasciate un like e iscrivetevi al canale. Alla prossima, ciao.`,
  ],
  [
    "nl",
    `Hoi allemaal, welkom terug op mijn kanaal. Vandaag vertel ik hoe ik tienduizend euro heb
    gespaard. Ik werk gewoon in een winkel. Eh, twee jaar geleden had ik helemaal niks op mijn
    spaarrekening. Toen ging mijn wasmachine kapot en moest ik geld lenen van mijn zus. Dat was het
    moment waarop ik dacht: dit wil ik nooit meer. De meeste mensen weten niet eens waar ze voor
    betalen. De grootste fout die mensen maken is sparen wat er overblijft. Er blijft namelijk
    nooit iets over. Ik zette elke maand meteen driehonderd euro van mijn salaris op de
    spaarrekening. Als je het geld niet ziet, dan mis je het ook niet. Vergeet niet te abonneren en
    laat hieronder een reactie achter. Tot de volgende keer, doei.`,
  ],
  [
    "hi",
    `नमस्ते दोस्तों, मेरे चैनल में आपका स्वागत है। आज मैं आपको अंतरिक्ष की एक कहानी बताऊंगा। तो क्या आपको पता है कि अंतरिक्ष
    में धातु के दो टुकड़े अपने आप चिपक जाते हैं? धरती पर ऐसा कभी नहीं होता। हवा की वजह से हर धातु पर एक पतली परत बनती
    है। लेकिन अंतरिक्ष में कोई हवा नहीं है। उन्नीस सौ इक्यानवे में एक सैटेलाइट का एंटीना खुला ही नहीं। सोचिए, एक छोटी सी
    गलती की वजह से पूरा मिशन खतरे में पड़ गया। इंजीनियरों ने कई महीने मेहनत की। धातु को चिपकने से रोकने के लिए अब उस पर
    खास कोटिंग लगाते हैं। अगर वीडियो अच्छी लगी तो चैनल को सब्सक्राइब करो। मिलते हैं अगली वीडियो में, धन्यवाद।`,
  ],
];
