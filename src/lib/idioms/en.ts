import type { Phrases } from "../idiom";

export const en: Phrases = {
  small: `a about above after again all also am an and any are as at be because
    been before being below between both but by can could did do does doing down
    during each few for from further had has have having he her here hers him his
    how i if in into is it its just like me more most my no nor not now of off on
    once only or other our out over own really same she should so some such than
    that the their them then there these they this those through to too under
    until up very was we were what when where which while who why will with would
    you your yours yeah okay right know going gonna got get one thing things way
    lot much many even still actually basically literally let
    don't doesn't didn't isn't aren't wasn't weren't haven't hasn't hadn't
    wouldn't shouldn't couldn't can't won't ain't`,
  vague: `able add added almost already always anyone anything around ask asked away awful back bad
    beautiful become begin believe better big biggest bit bring call called came care certain
    change cheap clear come comes coming common couple corner course crazy cut dangerous day days
    deal decide deep different done dumb easiest easy end enough entire ever every everybody
    everyone everything exactly example expensive fact fake far fast faster fastest feel feels felt
    final find first five forget forever forty found four full fun gave give given gives giving
    gone good great guess guy guys half happen happened happens hard harder hardest head hear heard
    heavy hello help high hold honest honestly hope hour hours huge hundred idea important
    impossible insane instantly instead keep kept kind knew known large last later learn learned
    least leave left less life line listen little live long longer look looked looking looks lose
    lost love mad made main make makes making massive matter maybe mean means meant mind minute
    minutes moment month months morning move name need needed needs never new next nice night nine
    nobody none normal nothing number old ones open part pay people percent perfect person pick
    piece place play please plus point possible powerful pretty probably problem proven public put
    question quick quit quite reach read ready real reason remember rest rich run said saw say
    saying says second seconds see seem seems seen sense set seven short side similar simple simply
    since single six slow small smaller somebody someone something sometimes somewhere soon sort
    sound sounds special spend spent stand start started starts stay step stop stopped stories
    story strange strong stuff stupid sudden suddenly super sure take taken takes taking talk
    talked talking team tell telling ten terms thank thanks think thinking third thought thousand
    three time times today together told tomorrow tonight took top topic total tried true truth try
    trying turn turned twelve twenty twice two type understand unless used using usually video wait
    walk walked wanna want wanted wants watch weak week weeks welcome went whatever whole win wish
    won wonder word words work worked working works world worry worse worst worth write writes
    wrong wrote year years yes yesterday yet young answer answers lesson lessons mistake mistakes
    secret secrets trick tricks tip tips subscribe subscribers weekend afternoon evening`,
  strong: `never always secret secrets free money best worst biggest fastest
    easiest mistake mistakes truth lie lies hack hacks stop start win fail failure
    failing love hate crazy insane huge massive powerful simple easy hard
    impossible instantly nobody everyone everything nothing real fake proven
    guaranteed dangerous warning why how new now today first last only`,
  emoji: `💰 money 💵 cash dollar 🤑 rich 🎁 free ❤️ love heart 🔥 fire hot
    💡 idea 🤔 think 🧠 brain smart 📚 learn study 📖 book ⏰ time clock
    ⚡ fast quick speed ⚠️ warning mistake danger 🤫 secret quiet
    🏆 win winner best 🎯 goal target focus 📈 grow growth increase
    🚀 rocket launch start 😂 laugh funny 😊 happy smile 😢 sad cry
    🤯 crazy insane mind 😮 wow 😱 shock scary 💪 strong power
    💼 work business job 🏠 home house 🍕 food 🍽️ eat ☕ coffee 😴 sleep tired
    🩺 health doctor 📱 phone 🎬 video 🎥 camera 🎵 music song 🌍 world earth
    ⭐ star ✨ magic amazing beautiful ❓ question ✅ answer right correct
    ❌ wrong fail 🛑 stop 👀 eye look watch 👂 listen 🌱 plant 💧 water
    🎓 student 🍎 teach 🔁 practice repeat`,
  forms: [
    [/(?:ing|ed|es|s)$/u, ""],
    [/(?:ing|ed)$/u, "e"],
  ],
  leadIns: "so, and, but, okay, ok",
  pausedLeadIns: `right, look, listen, now, like, well, actually, honestly,
    basically, yes, yeah, no, exactly, you know, i mean`,
  openings: `here's, heres, here is, this is (how|why|what|the),
    the (best|worst|biggest|one|only|real|first|secret|reason|problem|truth),
    the (thing|fastest|easiest|hardest|mistake),
    if you, stop, never, don't, dont, do not, nobody, no one, everyone,
    everybody, most people, imagine, what if, how to, why, let me (tell|show),
    i (was|used to|spent|made|lost|quit|learned|thought|almost),
    you (need|don't|dont|do not|can|should|have to)`,
  dangling: `he, she, they, it, its, it's, that, thats, those, these, which, him,
    her, them, also, then, or, because, as i said, like i said`,
  takeaways: `(that's|thats) (why|how|it|what),
    the (point|lesson|takeaway|key|answer|trick) is, remember, in the end,
    at the end of the day, which is why, so (if|start|go|stop|just), the moral`,
  smallTalk: `how are you, how have you been, (nice|good|great) to see,
    nice to meet, (good|great) to have,
    (thanks|thank you)(| so much| again) for (having|coming|joining|watching),
    (thanks|thank you)(| so much| again) for (listening|being),
    welcome (back|to), coming on, (link|links) (below|in the),
    in the description, in the show notes, subscribe, follow us, sponsor,
    where can (people|we|they) find you, see you (next|soon),
    (let's|lets) get (into it|started)`,
  numbers: "hundred, thousand, million, billion, percent, twice, half, double",
  you: "you, your",
  clauses: `(is|was|are|were) that, because, which, when, while, so that,
    and then, but`,
  articles: `a an the my your our his her their this these those each every some
    any`,
  beforeThings: `of about for with without no more own first new good great best
    two three four five six seven eight nine ten twenty thirty forty fifty
    hundred thousand million`,
  attached: /'(?:s|m|re|ve|ll|d)$/iu,
  endings: /(?:ing|ers?|ed|es|s|ly)$/u,
  noThings: /(?:ly|ing|ed)$/u,
};
