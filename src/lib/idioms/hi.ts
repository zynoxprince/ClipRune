import { latinHindiSound } from "../hindi";
import type { Phrases } from "../idiom";

type Same = readonly [written: RegExp, sound: string][];
/** Signs that are written in more than one way: "चाहिये", "हिन्दी", "यहाँ". */
const SAME: Same = [
  // The dot below a letter, which not everybody writes.
  [/\u093c/g, ""],
  [/ँ|[ङञणनम]्(?=[क-ह])/g, "ं"],
  [/(?<=.)ये$/, "ए"],
  [/(?<=.)यी$/, "ई"],
];
/** The same for Latin letters: "pyaar" and "pyar", "sacchai" and "sachai". */
const SAME_LATIN: Same = [
  [/a+/g, "a"],
  [/ee|ii/g, "i"],
  [/oo|uu/g, "u"],
  [/w/g, "v"],
  [/z/g, "j"],
  [/c+h+(?:ch+)?/g, "ch"],
  [/(?<=.)ah(?=[^aeiouh])/g, "eh"],
  [/(?<=[aeiou])y(?=[ei])/g, ""],
  [/^ky[ou]n?$/, "kyu"],
];
const isLatin = (word: string) => /^[a-z]+$/.test(word);
const written = (word: string, same: Same) =>
  same.reduce((text, [written, sound]) => text.replace(written, sound), word);

/** Hindi, in its own letters and in Latin ones. */
export const hi: Phrases = {
  small: `है हैं हूं हो था थे थी थीं गा गे गी का के की को में मे से ने पर तक और या तो भी
    ही कि जो वो वह ये यह इस उस इन उन इसे उसे इन्हें उन्हें इसका इसकी इसके उसका उसकी उसके
    इनका इनकी इनके उनका उनकी उनके इसमें उसमें इनमें उनमें इससे उससे इनसे उनसे इसको उसको
    इसने उसने इन्होंने उन्होंने इसी उसी यही वही इतना इतनी इतने उतना उतनी उतने ऐसा ऐसी ऐसे
    वैसा वैसी वैसे जैसा जैसी जैसे जिस जिसे जिसका जिसकी जिसके जिसमें जिससे जिसने जिन जिनका
    मैं मैंने मुझे मुझको मुझसे मेरा मेरी मेरे हम हमने हमें हमको हमसे हमारा हमारी हमारे
    तू तूने तुझे तुझको तेरा तेरी तेरे तुम तुमने तुम्हें तुमको तुमसे तुम्हारा तुम्हारी तुम्हारे
    आप आपने आपको आपसे आपका आपकी आपके अपना अपनी अपने खुद क्या कौन कौनसा कौनसी कहां कब कैसे
    कैसा कैसी क्यों कितना कितनी कितने किस किसने किसे किसको किसका किसकी किसके किसी कुछ कोई
    नहीं न ना मत कर करके करना करने करते करता करती किया किए करो करें करेगा करेगी करेंगे
    करूंगा करूंगी कीजिए करिए होना होने होता होती होते हुआ हुई हुए होगा होगी होंगे हों
    रहा रही रहे रहना रहने रहता रहती रहते गया गई गए जाना जाने जाता जाती जाते जा जाओ जाए
    जाएगा जाएगी जाएंगे आना आने आता आती आते आ आओ आया आई आए आएगा आएगी दिया दी दिए दे देना
    देने देता देती देते दूंगा देंगे लिया ली लिए ले लेना लेने लेता लेती लेते लेंगे सकता सकती
    सकते सकूं सके पाया पाई पाए पाता पाती पाते चाहिए चाहते चाहता चाहती अब अभी तब जब तभी फिर
    बाद पहले यहां वहां जहां इधर उधर ऊपर नीचे अंदर बाहर साथ बीच पास दूर सामने पीछे आगे बहुत
    ज्यादा थोड़ा थोड़ी थोड़े कम सिर्फ केवल बस सा सी सब सभी सारा सारी सारे सबसे सबको हर एक
    दूसरा दूसरी दूसरे लेकिन मगर किंतु परंतु बल्कि क्योंकि इसलिए इसीलिए ताकि अगर यदि वरना
    चाहे हालांकि जबकि मतलब यानी यानि हां जी अच्छा ठीक ओके चलो चलिए अरे यार वाला वाली
    वाले तरह बिना लगभग शायद तरफ अलावा दौरान जरा भले कहीं कभीकभी
    hai hain hoon ho tha the thi thin ga ge gi ka ke ki ko mein se ne par tak aur ya toh
    bhi hi jo woh wah yeh is us in un ise use inhe unhe iska iski iske uska uski uske inka
    inki inke unka unki unke ismein usmein inmein unmein isse usse inse unse isko usko isne
    usne inhone unhone isi usi yahi wahi itna itni itne utna utni utne aisa aisi aise waisa
    waisi waise jaisa jaisi jaise jis jise jiska jiski jiske jismein jisse jisne main maine
    mujhe mujhko mujhse mera meri mere hum humne humein hamein humko humse hamara hamari
    hamare humara humari humare tu tune tujhe tera teri tere tum tumne tumhe tumko tumse
    tumhara tumhari tumhare aap aapne aapko aapse aapka aapki aapke apna apni apne khud kya
    kaun kaunsa kaunsi kahan kab kaise kaisa kaisi kyun kyon kitna kitni kitne kis kisne kise
    kisko kiska kiski kiske kisi kuch kuchh koi nahi nahin na mat kar karke karna karne
    karte karta karti kiya kiye karo karein karega karegi karenge karunga karungi kijiye
    kariye hona hone hota hoti hote hua hui hue hoga hogi honge raha rahi rahe rehna rehne
    rehta rehti rehte gaya gayi gaye jana jane jata jati jate ja jao jaye jayega jayegi
    jayenge aana aane aata aati aate aa aao aaya aayi aaye aayega aayegi diya di diye de
    dena dene deta deti dete dunga denge liya li liye le lena lene leta leti lete lenge
    sakta sakti sakte sakun sake paya payi paye pata pati pate chahiye chahte chahta chahti
    ab abhi tab jab tabhi phir fir baad pehle yahan wahan jahan idhar udhar upar neeche
    andar bahar saath beech paas door samne peeche aage bahut zyada jyada thoda thodi thode
    kam sirf kewal bas sa si sab sabhi sara sari sare sabse sabko har ek doosra doosri doosre
    lekin magar kintu parantu balki kyunki isliye isiliye taki agar yadi warna chahe halanki
    jabki matlab yani haan ji accha achha theek thik okay chalo chaliye are arre yaar wala
    wali wale tarah bina lagbhag shayad taraf alawa dauran zara bhale kahin`,
  vague: `लोग लोगों चीज चीजें चीजों बात बातें बातों काम कामों दिन दिनों साल सालों महीना महीने
    महीनों हफ्ता हफ्ते हफ्तों घंटा घंटे घंटों मिनट मिनटों सेकंड समय वक्त टाइम बार जगह तरीका
    तरीके तरीकों हिस्सा हिस्से वजह कारण मामला मामले सवाल जवाब नाम नंबर वीडियो चैनल पार्ट
    एपिसोड पॉडकास्ट दोस्त दोस्तों भाई भाइयों बहन बहनों आदमी औरत इंसान व्यक्ति दुनिया जिंदगी
    मौका हाल हालत देखो देखा देखी देखना देखने देखते देखता देखती देखिए देखें देखेंगे सुनो सुना
    सुनी सुनना सुनने सुनते सुनिए बोला बोली बोले बोलो बोलना बोलने बोलते बोलता बोलती कहा कही
    कहे कहो कहना कहने कहते कहता कहती कहूं कहूंगा बताओ बताया बताई बताए बताना बताने बताते
    बताता बताऊं बताऊंगा बताऊंगी बताइए बताएं पूछा पूछो पूछना पूछने पूछते सोचा सोचो सोचना
    सोचने सोचते सोचता सोचती सोचिए सोच लगता लगती लगते लगा लगी लगे लगाया लगाई लगाए लगाना
    लगाने लगाओ मिलता मिलती मिलते मिला मिली मिले मिलना मिलने मिलेगा मिलेगी मिलेंगे चलता चलती
    चलते चला चली चले चलना चलने चलाया चलाना रखा रखी रखे रखो रखना रखने रखते रखिए डालो डाला
    डाली डालना डालने डालिए डालें डालकर निकला निकली निकले निकाला निकालना निकालो शुरू शुरुआत
    खत्म बनता बनती बनते बना बनी बने बनना बनने बनाया बनाई बनाए बनाना बनाने बनाते बनाओ बनाकर
    समझ समझा समझो समझना समझने समझते समझाया समझाना पता मालूम जानते जानता जानती जानना जानने
    माना मानते मानना मानो खोला खोलो बंद उठाया उठाना रोका आजमाया छोड़ा छोड़ो छोड़ना छोड़ने
    छोड़ी छोड़कर भूलना भूल भूलो बदला बदलना बदलने बदल पहुंचा पहुंचे बैठा बैठे खड़ा खड़े गिरा
    बड़ा बड़ी बड़े छोटा छोटी छोटे नया नई नए पुराना पुरानी पुराने अच्छी अच्छे बेहतर बुरा बुरी बुरे
    सही गलत पूरा पूरी पूरे आधा आधी आधे काफी बिल्कुल बिलकुल एकदम जरूर जरूरत जरूरी हमेशा अक्सर
    अचानक जल्दी धीरे धीमे तेज आज कल परसों रोज सुबह शाम रात दोपहर दो तीन चार पांच छह छः सात आठ
    नौ दस ग्यारह बारह पंद्रह बीस तीस चालीस पचास सौ हजार लाख करोड़ अरब प्रतिशत परसेंट दोनों
    तीनों पहला पहली दूसरों आखिर आखिरी अंत अगला अगली अगले पिछला पिछली पिछले मुश्किल आसान खास
    अलग असली सच सच्ची साफ सीधा सीधे सीधी मेन पक्का कमाल मजा मजेदार खुश दुखी प्लीज थैंक्यू
    धन्यवाद शुक्रिया नमस्ते नमस्कार हेलो हैलो हाय बाय गाइज लाइक शेयर कमेंट सब्सक्राइब
    log logon cheez cheezein cheezon baat baatein baaton din dinon saal saalon mahina
    mahine mahinon hafta hafte hafton ghanta ghante ghanton minute second samay waqt time
    baar jagah tarika tareeka tarike hissa hisse wajah karan mamla sawaal jawab naam number
    video channel part episode podcast dost doston bhai bhaiyon behan aadmi aurat insaan
    vyakti duniya zindagi mauka haal halat dekho dekha dekhi dekhna dekhne dekhte dekhta
    dekhiye dekhein dekhenge suno suna sunna sunne sunte suniye bola boli bole bolo bolna
    bolne bolte bolta kahe kaho kehna kehne kehte kehta kahun kahunga batao bataya
    batayi bataye batana batane batate batata bataun bataunga bataungi bataiye pucha poocha
    poocho poochna socha socho sochna sochne sochte sochta sochiye soch lagta lagti lagte
    laga lagi lage lagaya lagayi lagaye lagana lagane lagao milta milti milte mila mili mile
    milna milne milega milegi milenge chalta chalti chalte chala chali chale chalna chalne
    chalaya chalana rakha rakhi rakhe rakho rakhna rakhne rakhte rakhiye dalo dala dali
    dalna dalne daliye dalein dalkar nikla nikli nikle nikala nikalna nikalo shuru shuruaat
    khatam banta banti bante bana bani bane banna banne banaya banayi banaye banana banane
    banate banao banakar samajh samjha samjho samajhna samajhne samajhte samjhaya maloom
    jante janta janti mana mante maanna khola kholo band uthaya uthana roka
    chhoda chhodo chhodna chhodne chhodi chhodkar bhoolna bhool bhoolo badla badalna
    badalne badal pahuncha pahunche baitha baithe khada khade gira bada badi bade chhota
    chhoti chhote naya naye purana purani purane acchi acche behtar bura buri bure sahi
    galat poora poori poore aadha aadhi aadhe kaafi bilkul ekdam zaroor zaroorat zaroori
    hamesha aksar achanak jaldi dheere tez aaj kal parson roz subah shaam raat dopahar do
    teen chaar paanch chhah saat aath nau das gyarah barah pandrah bees tees chalis pachas
    hazaar lakh crore arab pratishat percent dono teeno pehla pehli doosron aakhir aakhiri
    ant agla agli agle pichla pichli pichle mushkil aasan khaas alag asli sach sacchi saaf
    seedha seedhe seedhi pakka kamaal maza mazedar khush dukhi please thank thanks
    dhanyawad shukriya namaste namaskar hello bye guys like share comment subscribe`,
  strong: `कभी हमेशा राज सीक्रेट सच सच्चाई झूठ झूठी गलती गलतियां पैसा पैसे पैसों मुफ्त फ्री बेस्ट
    खतरा खतरे खतरनाक असली नकली आसान मुश्किल नामुमकिन असंभव नुकसान फायदा फायदे जीत जीता जीते
    हार हारा पागल प्यार नफरत गारंटी चेतावनी सावधान रुको रुकिए नया नई आज अब पहला पहली आखिरी
    क्यों कैसे सौ हजार हजारों लाख लाखों करोड़ करोड़ों अरब प्रतिशत परसेंट दोगुना दोगुनी आधा जबरदस्त
    कमाल हैरान शानदार मौत जिंदा दर्द डर ताकत ताकतवर सफलता सफल असफल फेल मेहनत सपना सपने
    भरोसा धोखा सबक बर्बाद तबाह गायब अजीब अमीर गरीब अकेला अकेले करोड़पति हिम्मत
    kabhi hamesha raaz secret sach sachai sacchai jhooth jhoothi galti galtiyan paisa paise
    paison muft free best khatra khatre khatarnak asli nakli aasan mushkil namumkin asambhav
    nuksan fayda fayde jeet jeeta jeete pagal pyaar nafrat guarantee chetavani
    savdhan ruko rukiye naya nayi aaj ab pehla pehli aakhiri kyun kaise hazaar hazaron lakh
    lakhon crore croreon arab pratishat percent doguna dugna aadha zabardast kamaal hairan
    shandar maut zinda dard darr takat safalta safal asafal fail mehnat sapna sapne bharosa
    dhokha sabak barbaad tabah gayab ajeeb ameer gareeb akela akele crorepati himmat`,
  emoji: `💰 पैसा पैसे पैसों रुपए रुपयों धन दौलत कमाई paisa paise paison rupaye daulat kamai
    🤑 अमीर करोड़पति ameer crorepati 🎁 मुफ्त फ्री तोहफा गिफ्ट muft tohfa gift
    ❤️ प्यार दिल मोहब्बत pyaar dil mohabbat 🔥 आग गर्म गरम गर्मी aag garam garmi
    💡 आइडिया विचार तरकीब vichar tarkeeb 🤔 सोचो सोचिए socho sochiye
    🧠 दिमाग बुद्धि dimag buddhi 📚 पढ़ाई सीखो सीखा सीखना padhai seekho seekha seekhna
    📖 किताब किताबें kitab kitabein ⏰ समय वक्त टाइम घड़ी samay waqt ghadi
    ⚡ तेज स्पीड बिजली रफ्तार tez bijli raftaar
    ⚠️ खतरा खतरे खतरनाक गलती सावधान चेतावनी khatra khatre khatarnak galti savdhan
    🤫 राज सीक्रेट चुप raaz chup 🏆 जीत जीता जीते विजेता jeet jeeta jeete vijeta
    🎯 लक्ष्य मकसद फोकस निशाना lakshya maqsad nishana
    📈 तरक्की ग्रोथ मुनाफा प्रॉफिट tarakki munafa profit
    🚀 रॉकेट अंतरिक्ष लॉन्च antariksh 😂 हंसी मजाक मजेदार hansi mazak mazedar
    😊 खुश खुशी khush khushi 😢 दुख रोना रोया रोई dukh rona roya royi
    🤯 पागल हैरान pagal hairan 😱 डर डरावना darr daravna
    💪 ताकत ताकतवर मजबूत मेहनत हिम्मत takat mazboot mehnat himmat
    💼 नौकरी बिजनेस धंधा कंपनी naukri dhandha company 🏠 घर मकान ghar makaan
    🍽️ खाना भोजन khana bhojan ☕ चाय कॉफी chai 😴 नींद neend
    🩺 सेहत डॉक्टर बीमारी इलाज sehat bimari ilaaj 📱 फोन मोबाइल mobile
    🎬 फिल्म फिल्में मूवी film movie 🎥 कैमरा 🎵 गाना गाने संगीत म्यूजिक gaana gaane sangeet
    🌍 दुनिया धरती पृथ्वी duniya dharti prithvi ⭐ तारा तारे सितारे taare sitare
    ✨ जादू खूबसूरत सुंदर jaadu khoobsurat sundar ❓ सवाल sawaal ✅ सही जवाब sahi jawab
    ❌ गलत फेल galat 🛑 रुको रुकिए ruko rukiye 👂 सुनो सुनिए suno suniye
    🌱 पौधा पौधे पेड़ paudha paudhe ped 💧 पानी pani 🎓 छात्र विद्यार्थी स्टूडेंट chhatra
    🍎 शिक्षक टीचर shikshak teacher 🔁 प्रैक्टिस अभ्यास abhyas`,
  leadIns: `तो, और, लेकिन, पर, मगर, हां, अरे, ओके, सच (बताऊं|कहूं|बोलूं) तो,
    toh, aur, lekin, par, magar, haan, are, arre, okay, ok,
    sach (bataun|kahun|bolun) toh`,
  pausedLeadIns: `अच्छा, देखो, देखिए, सुनो, सुनिए, यार, भाई, दोस्तों, जी, जी हां, हां जी, नहीं,
    मतलब, असल में, सच में, वैसे, अब, बिल्कुल, दरअसल, यानी, ठीक है, चलो, चलिए, सही में, सही है,
    (देखो|सुनो) (यार|भाई), सच (बताऊं|कहूं|बोलूं),
    accha, dekho, dekhiye, suno, suniye, yaar, bhai, doston, ji, ji haan, haan ji, nahi,
    matlab, asal mein, sach mein, waise, ab, bilkul, darasal, yani, theek hai, chalo,
    chaliye, sahi mein, sahi hai, (dekho|suno) (yaar|bhai), sach (bataun|kahun|bolun)`,
  openings: `क्या (आपको|तुम्हें|तुमको) (|ये |यह )(पता|मालूम), क्या (आप|तुम) (जानते|जानती|कभी),
    क्या (आपने|तुमने) कभी, क्या (होगा|होता|हो) (अगर|जब), (सोचिए|सोचो), जरा (सोचिए|सोचो),
    कल्पना (कीजिए|करो|करिए), अगर (आप|आपको|आपका|आपकी|आपके|आपने|तुम|तुम्हें|तुमने|तुम्हारा),
    कभी (भी|मत|नहीं), (रुको|रुकिए), कैसे, क्यों, मैंने, एक (दिन|बार|ऐसा|ऐसी),
    सबसे (बड़ा|बड़ी|बड़े|अच्छा|अच्छी|खतरनाक|तेज|आसान|ज्यादा|मुश्किल|महंगा|सस्ता),
    (ज्यादातर|अधिकतर) लोग, बहुत कम लोग, कोई नहीं, कोई भी, किसी को (भी |)नहीं, किसी ने (भी |)नहीं,
    लोग (सोचते|कहते|समझते), दुनिया (का|की|के|में) सबसे, (भारत|इंडिया) (का|की|के|में) सबसे,
    असली (राज|वजह|कारण|सच|बात), (राज|सच|समस्या|प्रॉब्लम|दिक्कत) (ये|यह|तो ये) है,
    मेरी सबसे बड़ी, मेरा सबसे बड़ा, सिर्फ (एक|दो|तीन|चार|पांच), (ये|यह) (है|वो), यही (है|वो),
    आप (नहीं जानते|कभी|गलत), आपको (नहीं|कभी|शायद), पूरी दुनिया,
    kya (aapko|tumhe|tumko) (|ye )(pata|maloom), kya (aap|tum) (jante|janti|kabhi),
    kya (aapne|tumne) kabhi, kya (hoga|hota|ho) (agar|jab), (sochiye|socho),
    zara (sochiye|socho), kalpana (kijiye|karo|kariye), imagine (karo|kijiye),
    agar (aap|aapko|aapka|aapki|aapke|aapne|tum|tumhe|tumne|tumhara), kabhi (bhi|mat|nahi),
    (ruko|rukiye), kaise, kyun, maine, ek (din|baar|aisa|aisi),
    sabse (bada|badi|bade|accha|acchi|khatarnak|tez|aasan|zyada|mushkil|mehnga|sasta),
    (zyadatar|adhiktar) log, bahut kam log, koi nahi, koi bhi, kisi ko (bhi |)nahi,
    kisi ne (bhi |)nahi, log (sochte|kehte|samajhte), duniya (ka|ki|ke|mein) sabse,
    (bharat|india) (ka|ki|ke|mein) sabse, asli (raaz|wajah|karan|sach|baat),
    (raaz|sach|samasya|problem|dikkat) (ye|toh ye) hai, meri sabse badi, mera sabse bada,
    sirf (ek|do|teen|chaar|paanch), ye (hai|wo), yahi (hai|wo),
    aap (nahi jante|kabhi|galat), aapko (nahi|kabhi|shayad), poori duniya`,
  dangling: `वो, वह, उसने, उसका, उसकी, उसके, उसे, उसको, उसमें, उससे, उन्होंने, उनका, उनकी, उनके,
    उन्हें, उनको, उनसे, इसलिए, इसीलिए, क्योंकि, फिर, या, इससे, इसका, इसकी, इसके, इसे, इसने,
    इसमें, इन्हें, इनका, तब, तभी, ऐसा, ऐसी, ऐसे, वहां, वही, बल्कि, ताकि, जिससे, जिसमें,
    जिसका, जिसकी, जैसा कि, यही, ये भी, वो भी,
    wo, wah, usne, uska, uski, uske, use, usko, usmein, usse, unhone, unka, unki, unke,
    unhe, unko, unse, isliye, isiliye, kyunki, phir, ya, isse, iska, iski, iske, ise, isne,
    ismein, inhe, inka, tab, tabhi, aisa, aisi, aise, wahan, wahi, balki, taki, jisse,
    jismein, jiska, jiski, jaisa ki, yahi, ye bhi, wo bhi`,
  takeaways: `यही (वजह|कारण|राज|सच) है, यही सबसे, इसीलिए, सबसे (बड़ा सबक|बड़ी सीख|बड़ी बात),
    (सबक|सीख|राज|बात|मतलब|सच) (ये|यह) (है|कि|हुआ), याद (रखना|रखिए|रखो|रखें|रखिएगा),
    कुल मिलाकर, इसका (मतलब|नतीजा), तो अगर (आप|तुम), मैंने (सीखा|यही सीखा|ये सीखा),
    yahi (wajah|karan|raaz|sach) hai, yahi sabse, isiliye,
    sabse (bada sabak|badi seekh|badi baat),
    (sabak|seekh|raaz|baat|matlab|sach) ye (hai|ki|hua),
    yaad (rakhna|rakhiye|rakho|rakhein|rakhiyega), kul milakar, iska (matlab|natija),
    toh agar (aap|tum), maine (seekha|yahi seekha|ye seekha)`,
  smallTalk: `नमस्ते, नमस्कार, (हेलो|हैलो|हाय) (दोस्तों|गाइज|एवरीवन|फ्रेंड्स|भाई), स्वागत
    (है|करता|करती|करते), कैसे (हैं|हो) (आप|तुम|सब), (आप|तुम|आप सब|आप लोग|सब) कैसे (हैं|हो),
    सब्सक्राइब, लाइक (करो|करें|कर|कीजिए|करना|और|शेयर), (शेयर|कमेंट) (करो|करें|कर|कीजिए|करना|जरूर),
    कमेंट (में|बॉक्स|सेक्शन|करके), बेल आइकन, घंटी, शुक्रिया, धन्यवाद, थैंक्यू,
    (मिलते|मिलेंगे|मिलता|मिलती) (हैं|हूं|है) (अगली|अगले|आपसे|नई|फिर), (अगली|अगले) वीडियो,
    डिस्क्रिप्शन, (नीचे|ऊपर) लिंक, लिंक (नीचे|डिस्क्रिप्शन), स्पॉन्सर, (हमारे|मेरे|इस|अपने) चैनल,
    वीडियो (अच्छी|अच्छा|पसंद|को), मजा आ गया, जय हिंद, अलविदा, शुभ (प्रभात|रात्रि), तो चलिए शुरू, तो
    चलो शुरू, चलिए शुरू करते, चलो शुरू करते, namaste, namaskar, (hello|hi)
    (doston|dosto|guys|everyone|friends|bhai), swagat (hai|karta|karti|karte), kaise (hain|ho)
    (aap|tum|sab), (aap|tum|aap sab|aap log|sab) kaise (hain|ho), subscribe, like
    (karo|karein|kar|kijiye|karna|aur|share), (share|comment) (karo|karein|kar|kijiye),
    (share|comment) (karna|zaroor), comment (mein|box|section|karke), bell icon, ghanti, shukriya,
    dhanyawad, thank you, (milte|milenge|milta|milti) (hain|hoon) (agli|agle|aapse),
    (milte|milenge|milta|milti) (hain|hoon) (nayi|phir), (agli|agle) video, description,
    (neeche|upar) link, link (neeche|description), sponsor, (hamare|mere|is|apne) channel, video
    (acchi|accha|pasand|ko), maza aa gaya, jai hind, alvida, shubh (prabhat|ratri), toh chaliye
    shuru, toh chalo shuru, chaliye shuru karte, chalo shuru karte`,
  turns: `(अगला|अगली|अगले|दूसरा|दूसरी|दूसरे|तीसरा|पहला|पहली|आखिरी|नया|नई) (सवाल|प्रश्न|टॉपिक), (आगे|अब)
    (बढ़ते|चलते|देखते) हैं, एक (और|आखिरी) (सवाल|बात|चीज), मेरा (|अगला )सवाल, (पूछना|जानना)
    (चाहता|चाहती|चाहूंगा|चाहूंगी), (agla|agli|agle|doosra|doosri|teesra|pehla|pehli|aakhiri|naya)
    (sawaal|topic), (aage|ab) (badhte|chalte|dekhte) hain, ek (aur|aakhiri) (sawaal|baat|cheez),
    mera (|agla )sawaal, (poochhna|jaanna) (chahta|chahti|chahunga|chahungi)`,
  steps: `(अगला|अगली|अगले|दूसरा|दूसरी|दूसरे|तीसरा|तीसरी|चौथा|चौथी|पहला|पहली|आखिरी)
    (स्टेप|पॉइंट|तरीका|कारण|गलती|टिप), (स्टेप|नंबर|टिप|पॉइंट)
    (एक|दो|तीन|चार|पांच|छह|सात|वन|टू|थ्री|फोर|फाइव), (स्टेप|नंबर|टिप|पॉइंट)
    (1|2|3|4|5|6|7|8|9|10),
    (agla|agli|agle|doosra|doosri|teesra|teesri|chautha|pehla|pehli|aakhiri)
    (step|point|tareeka|kaaran|galti|tip), (step|number|tip|point)
    (ek|do|teen|chaar|paanch|chhah|saat|one|two|three|four|five), (step|number|tip|point)
    (1|2|3|4|5|6|7|8|9|10)`,
  about: `_ के बारे में, _ (पर|के ऊपर) (|हम )(बात|चर्चा) (करते|करेंगे|करने|करूंगा|करूंगी|करें), _ की बात
    (करते|करेंगे|करें), _ ke baare mein, _ (par|ke upar) (|hum )(baat|charcha)
    (karte|karenge|karne|karunga|karein), _ ki baat (karte|karenge|karein)`,
  numbers: `सौ, हजार, हजारों, लाख, लाखों, करोड़, करोड़ों, अरब, अरबों, खरब, प्रतिशत, परसेंट, फीसदी,
    दोगुना, दोगुनी, दोगुने, दुगना, दुगनी, तिगुना, आधा, आधी, आधे, मिलियन, बिलियन, डबल, सैकड़ों,
    (ek|do|teen|chaar|paanch|chhah|saat|aath|nau) sau, hazaar, hazaron, lakh, lakhon, crore,
    croreon, karod, karodon, arab, arabon, pratishat, percent, feesadi, doguna, doguni,
    dugna, dugni, tiguna, aadha, aadhi, aadhe, million, billion, double, saikdon`,
  you: `आप, आपको, आपका, आपकी, आपके, आपने, आपसे, तुम, तुम्हें, तुमको, तुमने, तुमसे, तुम्हारा,
    तुम्हारी, तुम्हारे, तू, तुझे, तेरा, तेरी, तेरे,
    aap, aapko, aapka, aapki, aapke, aapne, aapse, tum, tumhe, tumko, tumne, tumse, tumhara,
    tumhari, tumhare, tu, tujhe, tera, teri, tere`,
  clauses: `लेकिन, क्योंकि, जब, जो, जिससे, जिसमें, ताकि, और फिर, या फिर, मगर, इसलिए, जबकि, बल्कि,
    lekin, kyunki, jab, jo, jisse, jismein, taki, aur phir, ya phir, magar, isliye, jabki, balki`,
  beforeThings: `इस उस हर मेरा मेरी मेरे हमारा हमारी हमारे आपका आपकी आपके अपना अपनी अपने एक
    is us har mera meri mere hamara hamari hamare aapka aapki aapke apna apni apne ek`,
  afterThings: `का के की को में से पर ने तक वाला वाली वाले
    ka ke ki ko mein se par ne tak wala wali wale`,
  long: 3,
  endings:
    /(?:ियों|ियां|ियाँ|[ाुू]?ओं|ों|ें|[ाुू]?एं|[ाुू]?एँ|[ाीुूेो]|(?<=[a-z]{3})(?:iyon|iyan|[au]on|on|ein|[aei]))$/u,
  verbs:
    /(?:ने|ना|ता|ते|ती|कर|के|गा|गी|गे|िए|िये|ाओ|(?<=[a-z]{2})(?:n[ae]|t[aei]|kar|ke|g[aei]|iye|ao))$/u,
  inflected: /(?:ों|(?<=[a-z]{2})on)$/u,
  singular: [
    [/ियों$/u, "ी"],
    [/ुओं$/u, "ु"],
    [/ाओं$/u, "ा"],
    [/iyon$/u, "i"],
    [/uon$/u, "u"],
    [/aon$/u, "a"],
  ],
  sound: (word) =>
    isLatin(word) ? latinHindiSound(word) : written(word, SAME),
  spelling: (word) => written(word, isLatin(word) ? SAME_LATIN : SAME),
};
