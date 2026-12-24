/**
 * How people write words that the rules in `hinglish.ts` would spell in another
 * way: everyday ones as they are usual in chats, names, and English ones, which
 * speech models write with Hindi letters.
 */
const EVERYDAY = `
  मैं-main मैंने-maine में-mein मे-mein है-hai हैं-hain हूँ-hoon हूं-hoon हु-hu थीं-thi नहीं-nahi
  नही-nahi यह-yeh वह-woh वो-wo यहाँ-yahan वहाँ-wahan वहीं-wahin यहीं-yahin कहीं-kahin
  हाँ-haan माँ-maa क्यों-kyun क्यूँ-kyun क्यूं-kyun क्योंकि-kyunki क्यूँकि-kyunki तो-toh
  दोनों-dono हम-hum हमें-humein हमने-humne हमको-humko हमसे-humse उन्हें-unhe इन्हें-inhe
  जिन्हें-jinhe तुम्हें-tumhe उन्होंने-unhone इन्होंने-inhone जिन्होंने-jinhone इसमें-isme
  उसमें-usme जिसमें-jisme किसमें-kisme इनमें-inme उनमें-unme जिनमें-jinme सबको-sabko
  वाला-wala वाले-wale वाली-wali वालों-walon वजह-wajah वक्त-waqt वापस-wapas वापिस-wapas
  वापसी-wapsi वैसे-waise वैसा-waisa वैसी-waisi वरना-warna वर्ना-warna वादा-wada वादे-wade
  आवाज-awaaz आवाजें-awaazein जवाब-jawab हवा-hawa हवाई-hawai दवा-dawa दवाई-dawai दवाइयां-dawaiyan
  सवाल-sawal सवालों-sawalon सवारी-sawari जवान-jawan जवानी-jawani नवाब-nawab तलवार-talwar
  जानवर-janwar जानवरों-janwaron चावल-chawal दीवाना-deewana दीवाने-deewane दीवानी-deewani
  दीवार-deewar दीवाली-Diwali दिवाली-Diwali भगवान-bhagwan बीवी-biwi बीबी-bibi गाँव-gaon पाँव-paon
  स्वाद-swad स्वागत-swagat स्वामी-swami स्वर्ग-swarg स्वयं-swayam स्वास्थ्य-swasthya स्वस्थ-swasth
  स्वतंत्र-swatantra स्वतंत्रता-swatantrata स्वीकार-sweekar स्वभाव-swabhav विश्वास-vishwas
  विश्व-vishwa ईश्वर-ishwar सोमवार-Somwar मंगलवार-Mangalwar बुधवार-Budhwar गुरुवार-Guruwar
  शुक्रवार-Shukrawar शनिवार-Shaniwar रविवार-Raviwar करवा-karwa करवाना-karwana करवाया-karwaya
  करवाने-karwane करवाते-karwate बनवाना-banwana बनवाया-banwaya
  कुछ-kuch अच्छा-accha अच्छे-acche अच्छी-acchi अच्छाई-acchai पीछे-peeche नीचे-neeche छह-chhah
  गई-gayi गयी-gayi नई-nayi नयी-nayi आई-aayi आयी-aayi हुए-hue हुये-hue छुए-chhue कई-kai
  पहले-pehle पहला-pehla पहली-pehli पहन-pehen पहना-pehna पहने-pehne पहनना-pehenna पहचान-pehchaan
  पहचाना-pehchana कहना-kehna कहने-kehne कहता-kehta कहते-kehte कहती-kehti रहना-rehna रहने-rehne
  रहता-rehta रहते-rehte रहती-rehti रहेगा-rahega सहना-sehna बहना-behna बहन-behen बहनों-behno
  शहर-shehar शहरों-shehron जहर-zeher लहर-leher ठहर-theher महंगा-mehnga महंगी-mehngi महंगे-mehnge
  महल-mahal दोपहर-dopahar गहरा-gehra गहरी-gehri गहरे-gehre चहल-chahal
  ज्यादा-zyada ज्यादातर-zyadatar जरूर-zaroor जरूरत-zaroorat जरूरी-zaroori जिंदगी-zindagi
  जिंदा-zinda जमीन-zameen जमाना-zamana जमाने-zamane जरा-zara जोर-zor चीज-cheez चीजें-cheezein
  चीजों-cheezon मजा-maza मजे-maze मजेदार-mazedaar मजाक-mazaak मजबूत-mazboot मजबूर-majboor
  आजाद-azaad आजादी-azaadi रोज-roz रोजाना-rozana बाजार-bazaar सब्जी-sabzi सब्जियां-sabziyan नजर-nazar
  हजार-hazaar हजारों-hazaaron इज्जत-izzat राज़-raaz अंदाज-andaaz अंदाजा-andaza तेज-tez तेजी-tezi
  गुजर-guzar गुजरात-Gujarat दरवाजा-darwaza दरवाजे-darwaze इजाजत-ijazat नाराज-naraaz कागज-kagaz
  लाजवाब-lajawab जिद-zid जहाज-jahaz चीजे-cheeze नमाज-namaaz जिम्मेदारी-zimmedari जिम्मेदार-zimmedar
  खत्म-khatam काफी-kaafi माफी-maafi फिर-phir फूल-phool फल-phal फैल-phail फैला-phaila फेंक-phenk
  फंस-phans फट-phat फटा-phata फिलहाल-filhaal खिलाफ-khilaaf
  बात-baat बातें-baatein बातों-baaton रातों-raaton सालों-saalon हाथों-haathon आँख-aankh आँखें-aankhein
  आँखों-aankhon पानी-paani गाना-gaana गाने-gaane गानों-gaanon दिमाग-dimaag
  इंसान-insaan इंसानों-insaanon लाख-lakh लाखों-lakhon करोड़-crore करोड़ों-croreon चाय-chai राय-rai
  गाय-gaay ओए-oye सीटी-seeti धन्यवाद-dhanyavaad सम्मान-samman मेहमान-mehmaan शैतान-shaitan
  पढ़ाई-padhai उम्मीद-ummeed तकलीफ-takleef तारीफ-tareef तारीख-tareekh जीवन-jeevan
  करीब-kareeb गरीब-gareeb अजीब-ajeeb नसीब-naseeb तरीका-tarika तरीके-tarike यकीन-yakeen
  महसूस-mehsoos महसूल-mahsul दूसरा-doosra दूसरे-doosre दूसरी-doosri दूसरों-doosron
  पूरा-poora पूरे-poore पूरी-poori भूल-bhool जूते-joote जादू-jaadu सूरज-sooraj खूबसूरत-khoobsurat
  शादी-shaadi गाड़ी-gaadi ताकत-taakat आदत-aadat साथी-saathi हाथी-haathi चाँदनी-chandni
  पापा-papa मम्मी-mummy दादा-dada दादी-dadi नाना-nana नानी-nani चाचा-chacha मामा-mama
  राम-Ram सीता-Sita श्याम-Shyam शिव-Shiv कृष्ण-Krishna कृष्णा-Krishna राधा-Radha हनुमान-Hanuman
  महादेव-Mahadev गणेश-Ganesh लक्ष्मी-Lakshmi अल्लाह-Allah होली-Holi ईद-Eid नवरात्रि-Navratri
  भारत-Bharat भारतीय-Bharatiya हिंदी-Hindi हिंदू-Hindu हिंदुस्तान-Hindustan हिंदुस्तानी-Hindustani
  मुसलमान-Musalman मुस्लिम-Muslim सिख-Sikh उर्दू-Urdu संस्कृत-Sanskrit दिल्ली-Delhi मुंबई-Mumbai
  कोलकाता-Kolkata चेन्नई-Chennai बेंगलुरु-Bengaluru बैंगलोर-Bangalore हैदराबाद-Hyderabad पुणे-Pune
  जयपुर-Jaipur लखनऊ-Lucknow कानपुर-Kanpur पटना-Patna इंदौर-Indore भोपाल-Bhopal गोवा-Goa
  वाराणसी-Varanasi बनारस-Banaras आगरा-Agra नोएडा-Noida गुड़गांव-Gurgaon अयोध्या-Ayodhya
  पंजाब-Punjab हरियाणा-Haryana राजस्थान-Rajasthan महाराष्ट्र-Maharashtra बिहार-Bihar बंगाल-Bengal
  केरल-Kerala कश्मीर-Kashmir उत्तराखंड-Uttarakhand झारखंड-Jharkhand असम-Assam हिमाचल-Himachal
  गंगा-Ganga हिमालय-Himalaya मोदी-Modi गांधी-Gandhi नेहरू-Nehru खान-Khan सिंह-Singh शर्मा-Sharma
  वर्मा-Verma गुप्ता-Gupta कुमार-Kumar यादव-Yadav पटेल-Patel मिश्रा-Mishra अंबानी-Ambani
  अडानी-Adani कोहली-Kohli धोनी-Dhoni सचिन-Sachin विराट-Virat रोहित-Rohit शाहरुख-Shahrukh
  सलमान-Salman आमिर-Aamir अमिताभ-Amitabh बच्चन-Bachchan कपूर-Kapoor चौधरी-Chaudhary शाह-Shah
  चीन-Cheen रूस-Rus अमेरिकी-Ameriki अंग्रेजी-Angrezi अंग्रेज-Angrez अंग्रेजों-Angrezon आंध्र-Andhra
  रुपये-rupaye कप्तान-kaptaan एक्स-ex चुटिया-chuttiya कुटिया-kutia चूजा-chooza चूजे-chooze चूजों-choozon
  लंड-lund लण्ड-lund गाण्ड-gaand गान्ड-gaand भड़वा-bhadwa भड़वे-bhadwe भड़वों-bhadwon कमीना-kameena
  कमीने-kameene कमीनी-kameeni कमीनो-kameeno कमीनों-kameenon
  पुते-putey
  पनीर-paneer
`;
const PLACES = `
  इंडिया-India इंडियन-Indian पाकिस्तान-Pakistan बांग्लादेश-Bangladesh नेपाल-Nepal श्रीलंका-Sri_Lanka
  चाइना-China जापान-Japan रशिया-Russia यूक्रेन-Ukraine अमेरिका-America अमेरिकन-American
  अमरीका-America यूनाइटेड-United स्टेट्स-States यूरोप-Europe एशिया-Asia अफ्रीका-Africa
  इंग्लैंड-England ब्रिटेन-Britain ब्रिटिश-British लंदन-London जर्मनी-Germany जर्मन-German
  फ्रांस-France फ्रेंच-French इटली-Italy स्पेन-Spain कनाडा-Canada ऑस्ट्रेलिया-Australia
  न्यूजीलैंड-New_Zealand दुबई-Dubai सिंगापुर-Singapore थाईलैंड-Thailand इजराइल-Israel ईरान-Iran
  इराक-Iraq कोरिया-Korea ब्राजील-Brazil मेक्सिको-Mexico कैलिफोर्निया-California वाशिंगटन-Washington
  टेक्सस-Texas टेक्सास-Texas फ्लोरिडा-Florida शिकागो-Chicago
  न्यूयॉर्क-New_York हॉलीवुड-Hollywood बॉलीवुड-Bollywood इंग्लिश-English
  एवरेस्ट-Everest टाइटैनिक-Titanic कांग्रेस-Congress बॉम्बे-Bombay आइंस्टीन-Einstein
  यूट्यूब-YouTube यूट्यूबर-YouTuber इंस्टाग्राम-Instagram इंस्टा-Insta फेसबुक-Facebook
  व्हाट्सएप-WhatsApp व्हाट्सऐप-WhatsApp वॉट्सऐप-WhatsApp टेलीग्राम-Telegram ट्विटर-Twitter
  स्नैपचैट-Snapchat टिकटॉक-TikTok डिस्कॉर्ड-Discord पॉडकास्ट-podcast गूगल-Google अमेज़न-Amazon
  अमेजन-Amazon एप्पल-Apple आईफोन-iPhone एंड्रॉयड-Android एंड्राइड-Android एंड्रॉइड-Android
  माइक्रोसॉफ्ट-Microsoft विंडोज-Windows सैमसंग-Samsung नोकिया-Nokia टेस्ला-Tesla एलन-Elon मस्क-Musk
  नेटफ्लिक्स-Netflix स्पॉटिफाई-Spotify फ्लिपकार्ट-Flipkart जियो-Jio एयरटेल-Airtel पेटीएम-Paytm
  जीमेल-Gmail चैटजीपीटी-ChatGPT क्रोम-Chrome फोटोशॉप-Photoshop बिटकॉइन-Bitcoin टाटा-Tata
  रिलायंस-Reliance होंडा-Honda मारुति-Maruti टोयोटा-Toyota फरारी-Ferrari बुगाटी-Bugatti
  माइनक्राफ्ट-Minecraft रोबलॉक्स-Roblox पबजी-PUBG फ्रीफायर-Free_Fire प्लेस्टेशन-PlayStation
  मार्वल-Marvel स्पाइडरमैन-Spider-Man सुपरमैन-Superman बैटमैन-Batman हल्क-Hulk थॉर-Thor
  नासा-NASA इसरो-ISRO नाटो-NATO आधार-Aadhaar
  जनवरी-January फरवरी-February मार्च-March अप्रैल-April मई-May जून-June जुलाई-July अगस्त-August
  सितंबर-September अक्टूबर-October नवंबर-November दिसंबर-December
  संडे-Sunday मंडे-Monday ट्यूजडे-Tuesday वेडनेसडे-Wednesday थर्सडे-Thursday फ्राइडे-Friday
  सैटरडे-Saturday क्रिसमस-Christmas
  एडसेंस-AdSense पायथन-Python अमेजॉन-Amazon लिंक्डइन-LinkedIn ट्विच-Twitch ब्लेंडर-Blender
  कैनवा-Canva कोविड-Covid कोरोना-Corona एसी-AC
`;
const ENGLISH = `
  वीडियो-video विडियो-video चैनल-channel चेनल-channel सब्सक्राइब-subscribe सब्सक्राइबर-subscriber
  सब्सक्रिप्शन-subscription लाइक-like शेयर-share कमेंट-comment कॉमेंट-comment बेल-bell आइकन-icon
  नोटिफिकेशन-notification फॉलो-follow फॉलोअर-follower फॉलोवर-follower व्यू-view व्यूअर-viewer
  व्यूज-views शॉर्ट-short शॉर्ट्स-shorts रील-reel स्टोरी-story पोस्ट-post लिंक-link बायो-bio
  डिस्क्रिप्शन-description थंबनेल-thumbnail टाइटल-title एडिट-edit एडिटर-editor एडिटिंग-editing
  क्लिप-clip कट-cut कंटेंट-content क्रिएटर-creator क्रिएट-create क्रिएटिव-creative वायरल-viral
  ट्रेंड-trend ट्रेंडिंग-trending अपलोड-upload डाउनलोड-download लाइव-live स्ट्रीम-stream
  स्ट्रीमिंग-streaming एल्गोरिदम-algorithm ऑडियंस-audience सोशल-social मीडिया-media इन्फ्लुएंसर-influencer
  ब्रांड-brand स्पॉन्सर-sponsor प्रमोशन-promotion प्रमोट-promote वॉच-watch स्किप-skip प्ले-play
  प्लेलिस्ट-playlist एपिसोड-episode सीरीज-series सीजन-season पार्ट-part इंट्रो-intro आउट्रो-outro
  म्यूजिक-music सॉन्ग-song साउंड-sound वॉइस-voice वॉयस-voice ऑडियो-audio रेडियो-radio माइक-mic
  कैमरा-camera कैमरे-camera लेंस-lens फोटो-photo फोटोग्राफी-photography पिक्चर-picture इमेज-image
  स्क्रीन-screen रिकॉर्ड-record रिकॉर्डिंग-recording इफेक्ट-effect फिल्टर-filter कलर-color
  एनिमेशन-animation स्क्रिप्ट-script डायलॉग-dialogue एक्टर-actor एक्ट्रेस-actress एक्टिंग-acting
  एक्शन-action मूवी-movie फिल्म-film ट्रेलर-trailer सीन-scene स्टूडियो-studio डायरेक्टर-director
  प्रोड्यूसर-producer हीरो-hero हीरोइन-heroine विलेन-villain कॉमेडी-comedy ड्रामा-drama हॉरर-horror
  स्टार-star फैन-fan फेमस-famous सेलिब्रिटी-celebrity शो-show टीजर-teaser थिएटर-theatre
  मोबाइल-mobile फोन-phone स्मार्टफोन-smartphone कंप्यूटर-computer लैपटॉप-laptop टैबलेट-tablet
  डिवाइस-device बैटरी-battery चार्जर-charger चार्ज-charge चार्जिंग-charging हेडफोन-headphone
  ईयरफोन-earphone स्पीकर-speaker कीबोर्ड-keyboard माउस-mouse मॉनिटर-monitor प्रोसेसर-processor
  ग्राफिक्स-graphics ग्राफिक-graphic स्टोरेज-storage मेमोरी-memory हार्डवेयर-hardware सॉफ्टवेयर-software
  ऐप-app एप-app एप्लीकेशन-application एप्लिकेशन-application वेबसाइट-website वेब-web साइट-site
  इंटरनेट-internet वाईफाई-WiFi ब्लूटूथ-Bluetooth नेटवर्क-network ऑनलाइन-online ऑफलाइन-offline
  सर्वर-server डेटा-data डाटा-data फाइल-file फोल्डर-folder पासवर्ड-password अकाउंट-account
  प्रोफाइल-profile पेज-page सर्च-search ब्राउजर-browser क्लिक-click बटन-button सेटिंग-setting
  अपडेट-update इंस्टॉल-install वर्जन-version सिस्टम-system प्रोग्राम-program कोड-code कोडिंग-coding
  डेवलपर-developer डिजाइन-design डिजाइनर-designer डिजिटल-digital टेक्नोलॉजी-technology टेक-tech
  मशीन-machine रोबोट-robot इंजन-engine टूल-tool टूल्स-tools मोड-mode मॉडल-model फीचर-feature
  एरर-error हैक-hack हैकर-hacker हैकिंग-hacking वायरस-virus स्कैन-scan स्कैम-scam प्रॉम्प्ट-prompt
  आर्टिफिशियल-artificial इंटेलिजेंस-intelligence चैट-chat मैसेज-message मेसेज-message कॉल-call
  कॉलिंग-calling ईमेल-email मेल-mail नंबर-number इमोजी-emoji
  गेम-game गेमर-gamer गेमिंग-gaming गेमप्ले-gameplay प्लेयर-player लेवल-level मिशन-mission टीम-team
  मैच-match स्कोर-score रैंक-rank किल-kill गन-gun चैलेंज-challenge क्रिकेट-cricket
  क्रिकेटर-cricketer फुटबॉल-football बॉल-ball बॉलर-bowler बैट-bat बैटिंग-batting बैट्समैन-batsman
  विकेट-wicket रन-run ओवर-over वनडे-one_day लीग-league कैप्टन-captain कोच-coach स्टेडियम-stadium
  चैंपियन-champion चैंपियनशिप-championship टूर्नामेंट-tournament वर्ल्ड-world कप-cup फाइनल-final
  सेमीफाइनल-semifinal ओलंपिक-Olympic मेडल-medal जीरो-zero पॉइंट-point प्वाइंट-point
  बिजनेस-business कंपनी-company कंपनियां-companiyan कंपनियों-companiyon ऑफिस-office जॉब-job
  इंटरव्यू-interview सैलरी-salary बॉस-boss मैनेजर-manager मैनेजमेंट-management कस्टमर-customer
  क्लाइंट-client प्रोडक्ट-product सर्विस-service सेल-sale सेल्स-sales मार्केट-market
  मार्केटिंग-marketing मनी-money प्रॉफिट-profit लॉस-loss इन्वेस्ट-invest इन्वेस्टमेंट-investment
  निवेश-nivesh इन्वेस्टर-investor स्टॉक-stock ट्रेडिंग-trading ट्रेडर-trader क्रिप्टो-crypto
  बैंक-bank बैंकों-bankon लोन-loan क्रेडिट-credit डेबिट-debit कार्ड-card टैक्स-tax बिल-bill
  पेमेंट-payment पे-pay फीस-fees प्राइस-price रेट-rate डिस्काउंट-discount ऑफर-offer फ्री-free
  ऑर्डर-order डिलीवरी-delivery शॉपिंग-shopping शॉप-shop मॉल-mall पोर्टफोलियो-portfolio डॉलर-dollar
  मिलियन-million बिलियन-billion ट्रिलियन-trillion करियर-career स्टार्टअप-startup पैसिव-passive
  इनकम-income बजट-budget प्लान-plan प्लानिंग-planning टारगेट-target गोल्स-goals ग्रोथ-growth
  सक्सेस-success सक्सेसफुल-successful फेल-fail फेलियर-failure रिस्क-risk रिजल्ट-result
  मोटिवेशन-motivation मोटिवेट-motivate इंस्पिरेशन-inspiration फोकस-focus हार्ड-hard वर्क-work
  वर्कआउट-workout जिम-gym फिटनेस-fitness फिट-fit बॉडी-body मसल-muscle वेट-weight डाइट-diet
  प्रोटीन-protein विटामिन-vitamin एक्सरसाइज-exercise योगा-yoga हेल्थ-health हेल्दी-healthy
  स्किन-skin हेयर-hair फेस-face ब्यूटी-beauty मेकअप-makeup फैशन-fashion स्टाइल-style लुक-look
  ड्रेस-dress शर्ट-shirt जींस-jeans शूज-shoes बैग-bag स्मार्ट-smart कूल-cool हैंडसम-handsome
  डॉक्टर-doctor डॉ॰-Dr. हॉस्पिटल-hospital मेडिकल-medical मेडिसिन-medicine ऑपरेशन-operation
  कैंसर-cancer डायबिटीज-diabetes ब्लड-blood प्रेशर-pressure हार्ट-heart अटैक-attack ब्रेन-brain
  माइंड-mind माइंडसेट-mindset स्ट्रेस-stress डिप्रेशन-depression पावर-power एनर्जी-energy
  स्कूल-school कॉलेज-college यूनिवर्सिटी-university क्लास-class टीचर-teacher स्टूडेंट-student
  स्टूडेंट्स-students एग्जाम-exam टेस्ट-test पेपर-paper मार्क्स-marks मैथ-math
  मैथ्स-maths साइंस-science फिजिक्स-physics केमिस्ट्री-chemistry बायोलॉजी-biology हिस्ट्री-history
  होमवर्क-homework नोट्स-notes नोट-note बुक-book आर्ट-art आर्टिस्ट-artist कॉपी-copy पेन-pen पेंसिल-pencil कोर्स-course
  ट्रेनिंग-training सब्जेक्ट-subject स्किल-skill टॉपिक-topic लेक्चर-lecture डिग्री-degree एडमिशन-admission
  इंजीनियर-engineer इंजीनियरिंग-engineering साइंटिस्ट-scientist प्रोफेसर-professor सर-sir मैम-ma'am
  मैडम-madam प्रिंसिपल-principal टॉपर-topper एक्सपेरिमेंट-experiment रिसर्च-research थ्योरी-theory
  एसिड-acid हाइड्रोजन-hydrogen फैक्ट-fact फैक्ट्स-facts इंफॉर्मेशन-information इनफॉर्मेशन-information नॉलेज-knowledge टिप-tip
  टिप्स-tips ट्रिक-trick ट्रिक्स-tricks सीक्रेट-secret मिस्ट्री-mystery हिडन-hidden रियल-real
  फेक-fake रियलिटी-reality रीजन-reason प्रॉब्लम-problem सॉल्यूशन-solution सॉल्व-solve क्वेश्चन-question
  आंसर-answer एग्जांपल-example इंपॉर्टेंट-important इम्पोर्टेन्ट-important इंटरेस्टिंग-interesting
  अमेजिंग-amazing परफेक्ट-perfect बेस्ट-best बेटर-better गुड-good बैड-bad नाइस-nice ग्रेट-great
  सुपर-super टॉप-top बेसिक-basic एडवांस-advance एडवांस्ड-advanced ईजी-easy इजी-easy सिंपल-simple
  डिफिकल्ट-difficult स्पेशल-special नॉर्मल-normal न्यू-new ओल्ड-old फर्स्ट-first सेकंड-second
  थर्ड-third लास्ट-last नेक्स्ट-next स्टार्ट-start स्टॉप-stop ओपन-open क्लोज-close फुल-full
  हाफ-half डबल-double सिंगल-single ट्रिपल-triple बिग-big स्मॉल-small लॉन्ग-long हाई-high लो-low फास्ट-fast
  स्लो-slow स्पीड-speed टाइम-time टाइमिंग-timing मिनट-minute मिनट्स-minutes सेकंड्स-seconds
  आवर-hour वीक-week मंथ-month ईयर-year डे-day नाइट-night मॉर्निंग-morning इवनिंग-evening टुडे-today
  डेली-daily कैलेंडर-calendar अलार्म-alarm क्लॉक-clock
  हेलो-hello हैलो-hello हाय-hi बाय-bye थैंक्स-thanks थैंक-thank थैंक्यू-thank_you प्लीज-please
  सॉरी-sorry वेलकम-welcome ओके-okay यस-yes नो-no गाइज-guys गाइस-guys फ्रेंड-friend फ्रेंड्स-friends
  ब्रो-bro ब्रदर-brother सिस्टर-sister डैड-dad मॉम-mom पेरेंट्स-parents फैमिली-family बेबी-baby
  गर्ल-girl गर्लफ्रेंड-girlfriend बॉय-boy बॉयफ्रेंड-boyfriend लेडीज-ladies मैन-man कपल-couple
  लव-love ब्रेकअप-breakup रिलेशनशिप-relationship मैरिज-marriage डेट-date डेटिंग-dating गिफ्ट-gift
  पार्टी-party बर्थडे-birthday हैप्पी-happy सैड-sad एंग्री-angry फनी-funny मीम-meme जोक-joke
  प्रैंक-prank रिएक्शन-reaction एक्सपीरियंस-experience कॉन्फिडेंस-confidence पर्सनल-personal
  पर्सनालिटी-personality लाइफ-life लाइफस्टाइल-lifestyle ड्रीम-dream हैबिट-habit रूटीन-routine
  होम-home हाउस-house रूम-room किचन-kitchen बाथरूम-bathroom बेड-bed टेबल-table चेयर-chair
  फ्रिज-fridge लाइट-light लाइट्स-lights फ्लोर-floor गेट-gate लिफ्ट-lift बिल्डिंग-building
  होटल-hotel रेस्टोरेंट-restaurant फूड-food ब्रेकफास्ट-breakfast लंच-lunch डिनर-dinner पिज्जा-pizza
  बर्गर-burger चिकन-chicken चॉकलेट-chocolate केक-cake आइसक्रीम-ice_cream कॉफी-coffee
  जूस-juice कोल्ड-cold ड्रिंक-drink वाटर-water बॉटल-bottle ग्लास-glass प्लेट-plate रेसिपी-recipe
  कार-car बाइक-bike बस-bas ट्रेन-train ट्रक-truck ऑटो-auto टैक्सी-taxi साइकिल-cycle एयरपोर्ट-airport
  फ्लाइट-flight प्लेन-plane एरोप्लेन-aeroplane हेलीकॉप्टर-helicopter रॉकेट-rocket शिप-ship स्टेशन-station
  रोड-road ट्रैफिक-traffic पेट्रोल-petrol डीजल-diesel इलेक्ट्रिक-electric ड्राइवर-driver ड्राइव-drive
  ड्राइविंग-driving एक्सीडेंट-accident टिकट-ticket ट्रिप-trip ट्रैवल-travel टूर-tour टूरिस्ट-tourist
  वीजा-visa पासपोर्ट-passport हॉलिडे-holiday बीच-beech आइलैंड-island सिटी-city विलेज-village
  पार्क-park मैप-map लोकेशन-location एरिया-area सेंटर-center कंट्री-country
  पुलिस-police हेल्पलाइन-helpline आर्मी-army ऑफिसर-officer कोर्ट-court केस-case लॉ-law लॉयर-lawyer जेल-jail
  क्राइम-crime क्रिमिनल-criminal मर्डर-murder वॉर-war बॉम्ब-bomb मिसाइल-missile गवर्नमेंट-government
  पॉलिटिक्स-politics फाउंडेशन-foundation मिनिस्टर-minister प्रेसिडेंट-president इलेक्शन-election वोट-vote
  न्यूज-news रिपोर्ट-report रिपोर्टर-reporter ब्रेकिंग-breaking इंटरनेशनल-international नेशनल-national
  पब्लिक-public प्राइवेट-private सिक्योरिटी-security पॉलिसी-policy सेफ-safe सेफ्टी-safety डेंजर-danger
  डेंजरस-dangerous जनरल-general इमरजेंसी-emergency हेल्प-help सपोर्ट-support फीडबैक-feedback आइडिया-idea
  ओपिनियन-opinion डिस्कशन-discussion मीटिंग-meeting प्रोजेक्ट-project प्रेजेंटेशन-presentation
  प्रोसेस-process प्रैक्टिस-practice स्टेप-step स्टेप्स-steps मेथड-method स्ट्रेटेजी-strategy
  साइज-size शेप-shape मटेरियल-material मेटल-metal प्लास्टिक-plastic गोल्ड-gold सिल्वर-silver
  आयरन-iron ऑक्सीजन-oxygen कार्बन-carbon गैस-gas फायर-fire आइस-ice टेंपरेचर-temperature
  एनिमल-animal डॉग-dog कैट-cat लायन-lion टाइगर-tiger एलियन-alien यूनिवर्स-universe स्पेस-space
  प्लैनेट-planet अर्थ-arth मून-moon सन-sun गैलेक्सी-galaxy ब्लैक-black होल-hole ब्लू-blue रेड-red
  एयर-air ईस्ट-east वेस्ट-west नॉर्थ-north साउथ-south वॉल-wall एक्सप्रेस-express
  ग्रीन-green वाइट-white व्हाइट-white येलो-yellow पिंक-pink ऑरेंज-orange
  गॉड-god लक-luck लकी-lucky चांस-chance मैजिक-magic पावरफुल-powerful स्ट्रॉन्ग-strong
  लग्जरी-luxury रिच-rich क्लियर-clear कन्फर्म-confirm कन्फ्यूज-confuse कन्फ्यूजन-confusion मिस्टेक-mistake
  मिस-miss चेंज-change चेक-check ट्राई-try यूज-use नीड-need वांट-want मीन-mean मीनिंग-meaning
  कनेक्ट-connect कनेक्शन-connection कंट्रोल-control कंपेयर-compare कंप्लीट-complete कंप्लीटली-completely
  एक्चुअली-actually एक्सएक्टली-exactly बेसिकली-basically सीरियसली-seriously सीरियस-serious
  फाइनली-finally ऑलरेडी-already ओनली-only ऑल-all एवरी-every एवरीथिंग-everything समथिंग-something
  एनीवे-anyway बट-but बिकॉज-because सो-so एंड-and ऑफ-of इन-in ऑन-on विद-with फॉर-for द-the इट-it
  यू-you माय-my योर-your दिस-this दैट-that व्हाट-what वॉट-what व्हाई-why हाउ-how विल-will
  राइट-right रॉन्ग-wrong लेफ्ट-left सेम-same डिफरेंट-different डिफरेंस-difference ग्रुप-group
  मेंबर-member लीडर-leader लिस्ट-list टाइप-type लाइन-line बॉक्स-box डोर-door विंडो-window की-ki
  सीट-seat सेट-set सेटअप-setup पैक-pack पैकेट-packet पैकेज-package लॉक-lock अनलॉक-unlock कवर-cover
  ब्रेक-break पुश-push पुल-pul जंप-jump डांस-dance डांसर-dancer सिंगर-singer रैप-rap
  रैपर-rapper गिटार-guitar बैंड-band कॉन्सर्ट-concert एल्बम-album हिट-hit सुपरहिट-superhit फ्लॉप-flop
  ब्लॉग-blog व्लॉग-vlog व्लॉगर-vlogger ब्लॉगर-blogger पब्लिश-publish राइटर-writer एजेंसी-agency
  एजेंट-agent एक्सपर्ट-expert प्रोफेशनल-professional क्वालिटी-quality क्वांटिटी-quantity लिमिट-limit
  लिमिटेड-limited अनलिमिटेड-unlimited एक्स्ट्रा-extra बोनस-bonus अवार्ड-award अवॉर्ड-award गारंटी-guarantee
  वारंटी-warranty रिव्यू-review रेटिंग-rating अनबॉक्सिंग-unboxing टेस्टिंग-testing ट्यूटोरियल-tutorial
  गाइड-guide सीक्रेट्स-secrets शॉर्टकट-shortcut लेसन-lesson चैप्टर-chapter इंडस्ट्री-industry
  अंडर-under इनसाइड-inside आउटसाइड-outside इंडेक्स-index इंजेक्शन-injection इंस्टिट्यूट-institute
  इनडोर-indoor आउटडोर-outdoor इनोवेशन-innovation इनोसेंट-innocent इनफिनिटी-infinity इनबॉक्स-inbox
  इंटरवल-interval इंडिपेंडेंट-independent इंटरफेस-interface इंक्रीज-increase इंग्रेडिएंट-ingredient
  इंस्ट्रूमेंट-instrument इंश्योरेंस-insurance इंटरेस्ट-interest इंप्रूव-improve इंप्रूवमेंट-improvement
  इमेजिन-imagine इंप्रेस-impress इग्नोर-ignore इनवाइट-invite इनविटेशन-invitation इन्वेंशन-invention
  किंग-king क्वीन-queen किंगडम-kingdom किडनी-kidney किक-kick किलर-killer किड्स-kids किलोमीटर-kilometer
  किलो-kilo मीटर-meter सेंटीमीटर-centimeter ग्राम-gram लीटर-litre डायमंड-diamond डायरेक्ट-direct
  डायरेक्टली-directly डायरेक्शन-direction डायट-diet डायरी-diary डिसीजन-decision डिपार्टमेंट-department
  डिस्टेंस-distance डिलीट-delete डिमांड-demand डिप्लोमा-diploma डिस्प्ले-display डिस्टर्ब-disturb
  डोनेट-donate डोनेशन-donation नोटिस-notice नोटबुक-notebook नोटपैड-notepad नोबेल-Nobel चैरिटी-charity
  अलर्ट-alert अटैच-attach अटेंशन-attention अफोर्ड-afford अवेलेबल-available अचीव-achieve अचीवमेंट-achievement
  अपार्टमेंट-apartment अपॉइंटमेंट-appointment अप्लाई-apply अप्रूव-approve अरेस्ट-arrest अलाउ-allow
  आउट-out आर्टिकल-article आर्मर-armor आइटम-item आइडेंटिटी-identity आउटफिट-outfit आयुर्वेद-Ayurveda
  एंगल-angle एंट्री-entry एंजॉय-enjoy एंटी-anti एंपायर-empire एक्टिव-active एक्टिविटी-activity
  एक्सेप्ट-accept एक्सेस-access एक्सप्लेन-explain एक्सप्लोर-explore एक्सपोज-expose एक्साइटेड-excited
  एक्साइटिंग-exciting एजुकेशन-education एडल्ट-adult एड-ad एड्स-ads एनीमे-anime एनर्जेटिक-energetic
  एफर्ट-effort एलिमेंट-element एवरेज-average ऐड-add ऐक्सेस-access ओरिजिनल-original
  ओवरऑल-overall ओवरथिंकिंग-overthinking ओनर-owner कंडीशन-condition कंफर्टेबल-comfortable कंसेप्ट-concept
  कंसिस्टेंसी-consistency कंसिस्टेंट-consistent कंपटीशन-competition कंपीटिशन-competition कंपलीट-complete
  कम्युनिटी-community कम्युनिकेशन-communication कमांड-command कमाल-kamaal कल्चर-culture कॉमन-common
  कॉलोनी-colony कॉन्टेस्ट-contest कॉन्टैक्ट-contact कॉन्ट्रैक्ट-contract कॉपीराइट-copyright काउंट-count
  काउंटर-counter कार्टून-cartoon कार्पेट-carpet कैटेगरी-category कैरेक्टर-character कैलोरी-calorie
  कैश-cash कैमरामैन-cameraman कोलैब-collab क्यूट-cute क्राउड-crowd क्रेजी-crazy क्रेन-crane क्रैश-crash
  क्लीन-clean क्लब-club क्वेरी-query गवर्नर-governor गार्ड-guard गार्डन-garden गैजेट-gadget गैप-gap
  ग्राउंड-ground ग्रेड-grade ग्रेजुएट-graduate ग्लोबल-global चाइल्ड-child चीट-cheat चीटिंग-cheating चीप-cheap
  चीफ-chief चेहरे-chehre चैट्स-chats जंक-junk जनरेशन-generation जनरेट-generate जर्नी-journey जस्ट-just
  जस्टिस-justice जेंडर-gender जेनरेटर-generator जैकेट-jacket जॉइन-join जोन-zone टच-touch टफ-tough
  टर्न-turn टर्म-term टायर-tyre टावर-tower टास्क-task टिश्यू-tissue टेंशन-tension टेलीविजन-television
  टैलेंट-talent टैलेंटेड-talented टैटू-tattoo टॉक-talk टॉपर्स-toppers टॉय-toy टोटल-total टोटली-totally
  ट्रांसफर-transfer ट्रांसफॉर्म-transform ट्रांसफॉर्मेशन-transformation ट्रांजैक्शन-transaction ट्रेडिशनल-traditional
  ट्रैक-track ट्रैक्टर-tractor ट्विस्ट-twist डाउन-down डाउट-doubt डायनासोर-dinosaur डिटेल-detail
  डिटेल्स-details डिस्कस-discuss डिस्कवर-discover डिस्कवरी-discovery डिस्क-disk डीप-deep डील-deal
  डीलर-dealer डेड-dead डेथ-death डेडिकेशन-dedication डेस्टिनेशन-destination डेवलप-develop
  डेवलपमेंट-development डॉक्यूमेंट-document डॉक्यूमेंट्री-documentary डोज-dose डोमेन-domain ड्यूटी-duty
  ड्रग्स-drugs ड्रोन-drone ड्रॉप-drop थीम-theme थेरेपी-therapy नर्स-nurse नर्वस-nervous नेगेटिव-negative
  नेचर-nature नेचुरल-natural नेम-name नेटवर्किंग-networking न्यूट्रल-neutral न्यूक्लियर-nuclear न्यूज़-news
  पजल-puzzle पर्पल-purple पर्सन-person परसेंट-percent परसेंटेज-percentage परमानेंट-permanent
  परमिशन-permission परफॉर्म-perform परफॉर्मेंस-performance पार्टनर-partner पार्टिकल-particle
  पासवर्ड्स-passwords पॉजिटिव-positive पॉज-pause पॉपुलर-popular पॉसिबल-possible इंपॉसिबल-impossible
  पॉपकॉर्न-popcorn पोजीशन-position पोटेंशियल-potential पोर्टल-portal पोलाइट-polite पोस्टर-poster
  प्राइम-prime प्राइज-prize प्राइमरी-primary प्राइवेसी-privacy प्रूफ-proof प्रूव-prove प्रेग्नेंट-pregnant
  प्रेजेंट-present प्रेफर-prefer प्रोटेक्शन-protection प्रोटेक्ट-protect प्रोवाइड-provide प्लग-plug
  प्लैटफॉर्म-platform प्लेटफॉर्म-platform फन-fun फंड-fund फंडिंग-funding फनल-funnel फर्नीचर-furniture
  फाइट-fight फाइटर-fighter फाइंड-find फाइनेंस-finance फाइनेंशियल-financial फाउंडर-founder फिगर-figure
  फिक्स-fix फिक्स्ड-fixed फिजिकल-physical फिक्शन-fiction फिंगर-finger फिनिश-finish फीमेल-female मेल्स-mails
  फीलिंग-feeling फील-feel फुटेज-footage फुली-fully फेवरेट-favourite फेज-phase फैंसी-fancy फैंस-fans फैट-fat
  फॉर्म-form फॉर्मेट-format फॉर्मूला-formula फॉरेन-foreign फॉरेस्ट-forest फोर्स-force फ्यूचर-future
  फ्यूल-fuel फ्रंट-front फ्रीज-freeze फ्रीडम-freedom फ्रूट-fruit फ्रेम-frame फ्रेश-fresh फ्लैट-flat बजट्स-budgets
  बिगिनर-beginner बिहाइंड-behind बिहेवियर-behaviour बैकअप-backup बैकग्राउंड-background बैलेंस-balance बैलून-balloon
  बैन-ban बोट-boat बोर-bore बोरिंग-boring बोल्ड-bold ब्राइट-bright ब्राउन-brown ब्रिज-bridge ब्लॉक-block
  ब्लास्ट-blast ब्लेड-blade मंथली-monthly मदर-mother फादर-father मल्टीपल-multiple मसाज-massage
  मार्जिन-margin मास्क-mask मास्टर-master मिक्स-mix मिडिल-middle मिनरल-mineral मिनिमम-minimum
  मैक्सिमम-maximum मिरर-mirror मिल्क-milk मीटिंग्स-meetings मूड-mood मूव-move मूवमेंट-movement मेंटल-mental
  मेंटली-mentally मेजर-major मेन-main मेनू-menu मैगजीन-magazine मैग्नेट-magnet मैनेज-manage मैसिव-massive
  मॉडर्न-modern मॉर्डन-modern मोटर-motor मोमेंट-moment यंग-young यूनिक-unique यूनिट-unit यूजर-user
  यूजफुल-useful यूज्ड-used राइड-ride राइडर-rider राइटिंग-writing राउंड-round रिक्वेस्ट-request
  रिक्वायरमेंट-requirement रिकमेंड-recommend रिकवर-recover रिकवरी-recovery रिजेक्ट-reject रिटर्न-return
  रिटायर-retire रिटायरमेंट-retirement रिड्यूस-reduce रिपीट-repeat रिप्लाई-reply रिफंड-refund
  रिमूव-remove रिमोट-remote रिलीज-release रिलेटेड-related रिलैक्स-relax रिस्पॉन्स-response रिस्पेक्ट-respect
  रीजनेबल-reasonable रीच-reach रीड-read रीडिंग-reading रीसेंट-recent रीसेट-reset रेंट-rent
  रेंडम-random रेगुलर-regular रेडी-ready रेयर-rare रेस-race रेसिंग-racing रेसलिंग-wrestling रेस्ट-rest रॉयल-royal
  रोमांटिक-romantic रोल-role लंग्स-lungs लर्न-learn लर्निंग-learning लाइसेंस-license लार्ज-large लिक्विड-liquid
  लिटरली-literally लिटिल-little लिमिट्स-limits लिसन-listen लीव-leave लेबल-label लेट-late लेदर-leather
  लैंग्वेज-language लैंड-land लैब-lab लॉटरी-lottery लॉजिक-logic लॉन्च-launch लोकल-local लोड-load लोगो-logo
  वर्चुअल-virtual वर्कर-worker वाइफ-wife हसबैंड-husband वाइब-vibe वाइल्ड-wild वार्निंग-warning वॉक-walk
  वॉल्यूम-volume वॉलेट-wallet विनर-winner विन-win विजिट-visit विजन-vision विंटर-winter वीकेंड-weekend
  वीकली-weekly वेपन-weapon वेरिफाई-verify वेरी-very वैल्यू-value वैल्यूएबल-valuable वैक्सीन-vaccine
  शुगर-sugar शूट-shoot शूटिंग-shooting शॉक-shock शॉकिंग-shocking शॉट-shot शार्क-shark शार्प-sharp
  संडेज-Sundays सक्सेसफुली-successfully सजेशन-suggestion सजेस्ट-suggest सब्सटेंस-substance समर-summer
  सरप्राइज-surprise सर्टिफिकेट-certificate सर्जरी-surgery सर्वाइव-survive सर्वाइवल-survival साइकोलॉजी-psychology
  साइड-side साइन-sign साइलेंट-silent सिंक-sync सिचुएशन-situation सिग्नल-signal सिग्नेचर-signature
  सिमिलर-similar सिलेक्ट-select सिलेक्शन-selection सीनियर-senior जूनियर-junior सीमेंट-cement सूटकेस-suitcase
  सूट-suit सेंस-sense सेंसर-sensor सेक्शन-section सेक्टर-sector सेटिंग्स-settings सेपरेट-separate सेफली-safely
  सेल्फ-self सेल्फी-selfie सेलिब्रेट-celebrate सेलिब्रेशन-celebration सेव-save सेविंग्स-savings सेशन-session
  सैंपल-sample सॉफ्ट-soft सॉलिड-solid सोर्स-source सोसाइटी-society स्कोप-scope स्क्वायर-square स्टेज-stage
  स्टेट-state स्टेटस-status स्टेटमेंट-statement स्टैंड-stand स्टैंडर्ड-standard स्टैच्यू-statue स्टोर-store
  स्टोन-stone स्टिकर-sticker स्टिक-stick स्ट्रांग-strong स्ट्रीट-street स्ट्रक्चर-structure स्ट्रगल-struggle
  स्नेक-snake स्नैक्स-snacks स्पाइसी-spicy स्पाइडर-spider स्पीच-speech स्पेलिंग-spelling स्पोर्ट्स-sports
  स्पोर्ट-sport स्मोकिंग-smoking स्माइल-smile स्लाइड-slide स्लीप-sleep स्वीट-sweet स्विच-switch स्विमिंग-swimming
  हंड्रेड-hundred हर्ट-hurt हाईवे-highway हाइट-height हाइलाइट-highlight हार्मोन-hormone हिंट-hint हिट्स-hits
  हीट-heat हेड-head हेडलाइन-headline हेवी-heavy हेलमेट-helmet हैंड-hand हैंडल-handle हैपी-happy हैंग-hang
  होल्ड-hold होस्ट-host ह्यूमन-human ह्यूमैनिटी-humanity
  वन-one टू-two थ्री-three फोर-four फाइव-five सिक्स-six सेवन-seven एट-eight नाइन-nine टेन-ten थाउजेंड-thousand
  फैक्ट्री-factory फैक्टरी-factory फार्म-farm प्लांट-plant वेल्डिंग-welding स्टील-steel मशीनरी-machinery
  एंटीना-antenna कोटिंग-coating ग्रेवी-gravy क्रीम-cream बटर-butter टर्नओवर-turnover टेस्टी-tasty
  ओवन-oven माइक्रोवेव-microwave कुकर-cooker मिक्सर-mixer ग्राइंडर-grinder बिस्किट-biscuit
  ब्रेड-bread सैंडविच-sandwich नूडल्स-noodles सूप-soup ट्रेनर-trainer स्टेमिना-stamina
  इन्फेक्शन-infection एंग्जायटी-anxiety सेविंग-saving प्रॉपर्टी-property ब्रोकर-broker
  एडवर्टाइजमेंट-advertisement कूपन-coupon प्रोग्रामिंग-programming गेस्ट-guest कोचिंग-coaching
  सिलेबस-syllabus रिज्यूमे-resume डेडलाइन-deadline सीरियल-serial वर्ल्डकप-World_Cup बुकिंग-booking
  स्कूटर-scooter जज-judge केमिकल-chemical सैटेलाइट-satellite इलेक्ट्रिसिटी-electricity करंट-current
  वोल्टेज-voltage बैक्टीरिया-bacteria ज्वेलरी-jewellery डिवोर्स-divorce अंकल-uncle आंटी-aunty
  पर्सनैलिटी-personality डिसिप्लिन-discipline कॉम्पिटिशन-competition एडवेंचर-adventure पेंट-paint
  पाइप-pipe वायर-wire बेकरी-bakery बेकिंग-baking टोस्ट-toast ऑमलेट-omelette सॉस-sauce केचप-ketchup
  मेयोनीज-mayonnaise मटन-mutton एग-egg राइस-rice लेमन-lemon मैंगो-mango पैकिंग-packing टिफिन-tiffin
  कैफे-cafe मेन्यू-menu वेटर-waiter शेफ-chef क्लच-clutch गियर-gear सर्विसिंग-servicing टोल-toll
  रिजर्वेशन-reservation लगेज-luggage एयरलाइन-airline पायलट-pilot कैंप-camp कैंपिंग-camping
  ट्रेकिंग-trekking रबर-rubber बोर्ड-board जियोग्राफी-geography इकोनॉमिक्स-economics
  अकाउंटेंसी-accountancy ट्यूशन-tuition स्कॉलरशिप-scholarship इंटर्नशिप-internship
  ग्रेजुएशन-graduation पासिंग-passing एंट्रेंस-entrance पार्टनरशिप-partnership एम्प्लॉई-employee
  एम्प्लॉयी-employee एक्सपोर्ट-export मैन्युफैक्चरिंग-manufacturing सप्लायर-supplier सप्लाई-supply
  कॉस्ट-cost रेवेन्यू-revenue एसेट-asset लायबिलिटी-liability म्यूचुअल-mutual इन्फ्लेशन-inflation
  रुपीज-rupees स्कैनर-scanner फ्रॉड-fraud प्लगइन-plugin एक्सटेंशन-extension ब्लॉगिंग-blogging
  कीवर्ड-keyword रैंकिंग-ranking एनालिटिक्स-analytics मोनेटाइजेशन-monetization स्ट्राइक-strike
  ऑटोमेशन-automation क्लाउड-cloud डेटाबेस-database अल्गोरिथम-algorithm स्क्रीनशॉट-screenshot
  सॉकेट-socket केबल-cable एडॉप्टर-adapter पेनड्राइव-pendrive प्रिंटर-printer ट्राइपॉड-tripod
  लाइटिंग-lighting रेजोल्यूशन-resolution रेंडर-render ट्रांजिशन-transition सबटाइटल-subtitle
  कैप्शन-caption टेम्पलेट-template नॉइज-noise बीट-beat बेस-bass रीमिक्स-remix मेडिटेशन-meditation
  इमोशन-emotion इमोशनल-emotional लोनली-lonely पोस्चर-posture स्ट्रेचिंग-stretching कार्डियो-cardio
  पुशअप्स-pushups स्क्वाट्स-squats बेली-belly एब्स-abs बाइसेप्स-biceps सप्लीमेंट-supplement
  क्रिएटिन-creatine व्हे-whey सिरप-syrup एलर्जी-allergy फीवर-fever थेरेपिस्ट-therapist
  क्लिनिक-clinic पेशेंट-patient एम्बुलेंस-ambulance नेवी-navy सोल्जर-soldier कमांडो-commando बम-bomb
  बॉर्डर-border टेररिस्ट-terrorist लीडरशिप-leadership अनलकी-unlucky किडनैप-kidnap
  किडनैपिंग-kidnapping एविडेंस-evidence इन्वेस्टिगेशन-investigation सस्पेंस-suspense हॉन्टेड-haunted
  टाइटेनियम-titanium एल्युमिनियम-aluminium कॉपर-copper नाइट्रोजन-nitrogen एटम-atom ग्रेविटी-gravity
  वैक्यूम-vacuum फ्रिक्शन-friction एस्ट्रोनॉट-astronaut टेलीस्कोप-telescope पैनल-panel पंप-pump
  जनरेटर-generator ऑयल-oil वेल्ड-weld वेल्डर-welder मैकेनिक-mechanic क्लाइमेट-climate
  एनवायरनमेंट-environment पॉल्यूशन-pollution ओजोन-ozone वेदर-weather साइक्लोन-cyclone
  अर्थक्वेक-earthquake फ्लड-flood एलिफेंट-elephant फार्मर-farmer एड्रेस-address कॉर्नर-corner
  एक्साइटमेंट-excitement कन्फ्यूज्ड-confused ग्रो-grow टीच-teach कम्फर्ट-comfort ऑनेस्टली-honestly
  डेफिनेटली-definitely ऑब्वियसली-obviously प्रॉपर-proper प्रॉपरली-properly एग्जैक्टली-exactly
  वाओ-wow एस्टेरॉयड-asteroid मीटियोर-meteor कॉमेट-comet वॉल्केनो-volcano सुनामी-tsunami
  रेडिएशन-radiation एक्सप्लोजन-explosion कोर-core एटमॉस्फेयर-atmosphere मैग्नेटिक-magnetic
  फील्ड-field ग्लेशियर-glacier ओशन-ocean व्हेल-whale मॉन्स्टर-monster एलियंस-aliens
  ट्रैवलिंग-travelling डाइमेंशन-dimension पैरेलल-parallel क्वांटम-quantum मॉलिक्यूल-molecule
  क्लोन-clone इवोल्यूशन-evolution स्केलेटन-skeleton बोन-bone लिवर-liver इम्यूनिटी-immunity
  एंटीबायोटिक-antibiotic वेव-wave लेजर-laser बीम-beam सिमुलेशन-simulation हैशटैग-hashtag ट्वीट-tweet
  प्रीमियर-premiere मॉडलिंग-modeling टेक्सचर-texture बैनर-banner मर्चेंडाइज-merchandise
  ब्लूप्रिंट-blueprint लेसंस-lessons वेबिनार-webinar वर्कशॉप-workshop मास्टरक्लास-masterclass
  मेंबरशिप-membership फ्रीलांसर-freelancer फ्रीलांसिंग-freelancing फ्रेंचाइजी-franchise
  होलसेल-wholesale रिटेल-retail कमीशन-commission लीड-lead लीड्स-leads कन्वर्जन-conversion
  ट्रैकिंग-tracking इनवॉइस-invoice पैनकार्ड-pancard एक्सपायर-expire कैजुअल-casual क्लासिक-classic
  डुप्लीकेट-duplicate मिथ-myth मिथ्स-myths सोल-soul स्पिरिचुअल-spiritual रिलीजन-religion
  टेंपल-temple पैशन-passion विजुअल-visual ऑपर्च्युनिटी-opportunity पेशेंस-patience ट्रस्ट-trust
  ब्रेव-brave करेज-courage फियर-fear रिग्रेट-regret एटीट्यूड-attitude ईगो-ego एनिवर्सरी-anniversary
  वेडिंग-wedding इवेंट-event फंक्शन-function क्रश-crush प्रपोज-propose हेयरकट-haircut सैलून-salon
  शैम्पू-shampoo सनस्क्रीन-sunscreen फेसवॉश-facewash लिपस्टिक-lipstick परफ्यूम-perfume
  क्लीनिंग-cleaning डस्ट-dust क्लीनर-cleaner वॉशिंग-washing रिपेयर-repair प्लंबर-plumber
  इलेक्ट्रीशियन-electrician कारपेंटर-carpenter कंस्ट्रक्शन-construction बिल्डर-builder ब्रिक-brick
  टाइल-tile टाइल्स-tiles इंटीरियर-interior कर्टन-curtain लॉकडाउन-lockdown पैंडेमिक-pandemic
  क्वारंटाइन-quarantine जर्नलिस्ट-journalist स्कैंडल-scandal कॉन्ट्रोवर्सी-controversy रूमर-rumour
  एंटीवायरस-antivirus
`;

/** Different ways to write the same, which speech models do not agree on. */
export const plainLetters = (word: string) =>
  word
    .replace(/़/g, "")
    .replace(/ँ/g, "ं")
    .replace(/[ङञणनम]्(?=[क-भ])/g, "ं");
/** Vowels that are easily taken for each other in words from other languages. */
export const looseLetters = (word: string) =>
  plainLetters(word)
    .replace(/ई/g, "इ")
    .replace(/ी/g, "ि")
    .replace(/ऊ/g, "उ")
    .replace(/ू/g, "ु")
    .replace(/[ऐऍ]/g, "ए")
    .replace(/[ैॅ]/g, "े")
    .replace(/[ऑऔ]/g, "ओ")
    .replace(/[ॉौ]/g, "ो")
    .replace(/य(?=[ािीेैुू])/g, "इ");

const listed = (text: string) =>
  text
    .split(/\s+/)
    .filter(Boolean)
    .map((pair): [string, string] => {
      const at = pair.indexOf("-");
      return [pair.slice(0, at), pair.slice(at + 1).replace(/_/g, " ")];
    });
/** Hindi words first, since a listed word may mean something in both. */
export const spellings = {
  hindi: listed(EVERYDAY),
  foreign: [...listed(PLACES), ...listed(ENGLISH)],
};
